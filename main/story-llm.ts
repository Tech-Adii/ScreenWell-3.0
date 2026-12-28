import {
  defaultLlmTimeoutMs,
  extractedStoryParamsSchema,
  llmRerankSchema,
  safeJsonParse,
  type ExtractedStoryParams,
  type LlmRerankResult,
  type StoryCandidate,
  type StoryLlmProvider,
} from '../shared/story-discovery';
import type { FetchLike } from './story-providers';
import type { StorySecretsManager } from './story-secrets';

export interface LlmClientConfig {
  endpointUrl?: string;
  apiKey?: string;
  model?: string;
  provider?: StoryLlmProvider;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
  secrets?: StorySecretsManager;
}

const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

function extractJsonBlock(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced) return fenced[1].trim();
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first >= 0 && last > first) return trimmed.slice(first, last + 1);
  return trimmed;
}

export class StoryLlmClient {
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private readonly envEndpoint?: string;
  private readonly envApiKey?: string;
  private readonly envModel?: string;
  private readonly envProvider?: StoryLlmProvider;
  private readonly secrets?: StorySecretsManager;

  constructor(config: LlmClientConfig = {}) {
    this.fetchImpl = config.fetchImpl ?? ((input, init) => fetch(input, init));
    this.timeoutMs = config.timeoutMs ?? defaultLlmTimeoutMs;
    this.envEndpoint = config.endpointUrl ?? process.env.SCREENWELL_LLM_API_URL;
    this.envApiKey = config.apiKey ?? process.env.SCREENWELL_LLM_API_KEY;
    this.envModel = config.model ?? process.env.SCREENWELL_LLM_MODEL;
    this.envProvider = config.provider;
    this.secrets = config.secrets;
  }

  private resolveConfig(endpointOverride?: string): {
    provider: StoryLlmProvider;
    endpointUrl: string | undefined;
    apiKey: string | undefined;
    model: string;
  } {
    if (this.secrets) {
      return this.secrets.getLlmConfig(endpointOverride);
    }
    const endpointUrl = endpointOverride || this.envEndpoint;
    const apiKey = endpointOverride ? undefined : this.envApiKey;
    const inferredGemini =
      this.envProvider === 'gemini' ||
      Boolean(endpointUrl?.includes('generativelanguage.googleapis.com')) ||
      Boolean(apiKey?.startsWith('AIza'));
    const provider: StoryLlmProvider =
      this.envProvider && this.envProvider !== 'auto'
        ? this.envProvider
        : inferredGemini
          ? 'gemini'
          : 'openai-compat';
    const model =
      this.envModel ?? (provider === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_OPENAI_MODEL);
    return { provider, endpointUrl, apiKey, model };
  }

  isConfigured(endpointOverride?: string): boolean {
    const cfg = this.resolveConfig(endpointOverride);
    if (!cfg.endpointUrl) return false;
    try {
      const parsed = new URL(cfg.endpointUrl);
      return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
    } catch {
      return false;
    }
  }

  private async completeJson(
    systemPrompt: string,
    userPrompt: string,
    endpointOverride: string | undefined,
    signal: AbortSignal,
  ): Promise<unknown> {
    signal.throwIfAborted();
    const cfg = this.resolveConfig(endpointOverride);
    if (!cfg.endpointUrl || !this.isConfigured(endpointOverride)) {
      throw new Error('Cloud LLM fallback is not configured.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort();
    signal.addEventListener('abort', onAbort, { once: true });

    try {
      let rawText = '';
      if (cfg.provider === 'gemini') {
        const geminiUrl = new URL(cfg.endpointUrl);
        const res = await this.fetchImpl(geminiUrl.toString(), {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(cfg.apiKey ? { 'x-goog-api-key': cfg.apiKey } : {}),
          },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 256,
              responseMimeType: 'application/json',
            },
          }),
        });
        if (!res.ok) throw new Error(`Gemini API returned HTTP ${res.status}.`);
        const payload = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      } else {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        if (cfg.apiKey && !endpointOverride) {
          headers.Authorization = `Bearer ${cfg.apiKey}`;
        }
        const res = await this.fetchImpl(cfg.endpointUrl, {
          method: 'POST',
          redirect: 'error',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            model: cfg.model,
            temperature: 0.1,
            max_tokens: 256,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        if (!res.ok) throw new Error(`LLM service returned HTTP ${res.status}.`);
        const payload = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          content?: string;
        };
        rawText = payload.choices?.[0]?.message?.content ?? payload.content ?? '';
      }

      if (!rawText) throw new Error('LLM returned an empty response.');
      const parsed = safeJsonParse<unknown>(extractJsonBlock(rawText), null);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('LLM returned malformed JSON.');
      }
      return parsed;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }

  async extractSearchParams(
    query: string,
    language: string,
    category: string,
    signal: AbortSignal,
    endpointOverride?: string,
  ): Promise<ExtractedStoryParams> {
    const systemPrompt = [
      'You are a structured search query extractor for an audio-only story discovery app (Podcasts, LibriVox, Internet Archive, and optional YouTube audio stories).',
      'Return ONLY valid JSON with keys: keywords (string[]), category (optional string), mood (optional string), language (optional 2-letter ISO code like en, hi, kn), maxDurationSeconds (optional integer), minDurationSeconds (optional integer), searchQueries (1-3 short concise audio-story search phrases that match real podcast/audiobook/YouTube story titles), reasoning (brief 1-sentence string).',
      'Do NOT invent story titles, URLs, or personal advice.',
    ].join(' ');
    const userPrompt = JSON.stringify({
      request: query.slice(0, 280),
      preferredLanguage: language,
      preferredCategory: category,
    });
    const raw = await this.completeJson(systemPrompt, userPrompt, endpointOverride, signal);
    return extractedStoryParamsSchema.parse(raw);
  }

  async rerankCandidates(
    query: string,
    candidates: StoryCandidate[],
    signal: AbortSignal,
    endpointOverride?: string,
  ): Promise<LlmRerankResult> {
    const allowedIds = new Set(candidates.map((c) => c.id));
    // Send ONLY verified public metadata — zero personal info or unrelated app state.
    const compactCandidates = candidates.slice(0, 12).map((c) => ({
      id: c.id,
      title: c.title.slice(0, 120),
      description: c.description.slice(0, 160),
      category: c.category,
      language: c.language,
      durationSeconds: c.durationSeconds,
      source: c.source,
      playbackKind: c.playbackKind,
    }));
    const systemPrompt = [
      'Rank the provided verified audio-story candidates for the user request.',
      'Prefer candidates that match topic, mood, language, and duration, and slightly prefer direct in-app audio streams.',
      'Return ONLY valid JSON: { "rankedIds": string[], "bestReason": string }.',
      'You MUST only include IDs copied verbatim from the provided candidates array. Never fabricate IDs or URLs.',
    ].join(' ');
    const userPrompt = JSON.stringify({
      request: query.slice(0, 280),
      candidates: compactCandidates,
    });
    const raw = await this.completeJson(systemPrompt, userPrompt, endpointOverride, signal);
    const validated = llmRerankSchema.parse(raw);
    return {
      rankedIds: validated.rankedIds.filter((id) => allowedIds.has(id)),
      bestReason: validated.bestReason,
    };
  }

  async testConnection(endpointOverride?: string): Promise<{ ok: boolean; message: string }> {
    const cfg = this.resolveConfig(endpointOverride);
    if (!this.isConfigured(endpointOverride)) {
      return { ok: false, message: 'No cloud LLM endpoint/key configured yet.' };
    }
    try {
      const result = await this.extractSearchParams(
        'short calm moral story',
        'en',
        'moral',
        new AbortController().signal,
        endpointOverride,
      );
      return {
        ok: true,
        message: `Connected to ${cfg.provider} (${cfg.model}). Sample query: "${result.searchQueries[0]}".`,
      };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : 'LLM connection test failed.',
      };
    }
  }
}
