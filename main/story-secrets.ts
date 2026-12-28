import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type {
  StoryCredentialsInput,
  StoryLlmProvider,
  StorySecretsStatus,
} from '../shared/story-discovery';

interface StoredSecrets {
  llmProvider?: StoryLlmProvider;
  llmApiKey?: string;
  llmEndpointUrl?: string;
  llmModel?: string;
  youtubeApiKey?: string;
}

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  getSelectedStorageBackend?(): string;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

export class StorySecretsManager {
  private readonly filePath: string | null;
  private readonly safeStorage?: SafeStorageLike;
  private memory: StoredSecrets = {};
  private loaded = false;

  constructor(options: { filePath?: string; safeStorage?: SafeStorageLike } = {}) {
    this.filePath = options.filePath ? path.resolve(options.filePath) : null;
    this.safeStorage =
      process.platform === 'linux' &&
      options.safeStorage?.getSelectedStorageBackend?.() === 'basic_text'
        ? undefined
        : options.safeStorage;
  }

  private ensureLoaded() {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.filePath || !existsSync(this.filePath)) return;
    if (!this.safeStorage?.isEncryptionAvailable()) return;
    try {
      const raw = readFileSync(this.filePath);
      const decrypted = this.safeStorage.decryptString(raw);
      const parsed = JSON.parse(decrypted) as StoredSecrets;
      if (parsed && typeof parsed === 'object') this.memory = parsed;
    } catch {
      this.memory = {};
    }
  }

  private persist() {
    if (!this.filePath || !this.safeStorage?.isEncryptionAvailable()) return;
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    const encrypted = this.safeStorage.encryptString(JSON.stringify(this.memory));
    writeFileSync(this.filePath, encrypted, { mode: 0o600 });
  }

  save(input: StoryCredentialsInput): StorySecretsStatus {
    this.ensureLoaded();
    if (
      input.llmEndpointUrl &&
      input.llmEndpointUrl !== this.memory.llmEndpointUrl &&
      !input.llmApiKey
    ) {
      throw new Error('Enter the matching API key when changing the provider endpoint.');
    }
    if (input.llmApiKey) {
      this.memory.llmEndpointUrl = input.llmEndpointUrl?.trim() || undefined;
      this.memory.llmModel = input.llmModel?.trim() || undefined;
      this.memory.llmProvider = input.llmProvider ?? 'auto';
    }
    if (input.llmApiKey) this.memory.llmApiKey = input.llmApiKey.trim();
    if (input.llmEndpointUrl !== undefined) {
      this.memory.llmEndpointUrl = input.llmEndpointUrl.trim() || undefined;
    }
    if (input.llmModel !== undefined) {
      this.memory.llmModel = input.llmModel.trim() || undefined;
    }
    if (input.youtubeApiKey) this.memory.youtubeApiKey = input.youtubeApiKey.trim();
    this.persist();
    return this.status();
  }

  clear(): StorySecretsStatus {
    this.memory = {};
    this.loaded = true;
    if (this.filePath && existsSync(this.filePath)) {
      try {
        unlinkSync(this.filePath);
      } catch {
        // ignore
      }
    }
    return this.status();
  }

  getLlmConfig(endpointOverride?: string): {
    provider: StoryLlmProvider;
    endpointUrl: string | undefined;
    apiKey: string | undefined;
    model: string;
  } {
    this.ensureLoaded();
    const apiKey = endpointOverride
      ? undefined
      : this.memory.llmApiKey ||
        (!this.memory.llmEndpointUrl ? process.env.SCREENWELL_LLM_API_KEY : undefined);
    const rawEndpoint =
      endpointOverride ||
      this.memory.llmEndpointUrl ||
      (!this.memory.llmApiKey ? process.env.SCREENWELL_LLM_API_URL : undefined);
    const requestedProvider = this.memory.llmProvider ?? 'auto';

    let provider: StoryLlmProvider = requestedProvider;
    if (provider === 'auto') {
      if (
        (rawEndpoint && rawEndpoint.includes('generativelanguage.googleapis.com')) ||
        (apiKey && apiKey.startsWith('AIza'))
      ) {
        provider = 'gemini';
      } else {
        provider = 'openai-compat';
      }
    }

    let endpointUrl = rawEndpoint;
    if (!endpointUrl && provider === 'gemini' && apiKey) {
      const model =
        this.memory.llmModel || process.env.SCREENWELL_LLM_MODEL || DEFAULT_GEMINI_MODEL;
      endpointUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    } else if (!endpointUrl && provider === 'openai-compat' && apiKey) {
      endpointUrl = 'https://api.openai.com/v1/chat/completions';
    }

    const model =
      this.memory.llmModel ||
      process.env.SCREENWELL_LLM_MODEL ||
      (provider === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_OPENAI_MODEL);

    return { provider, endpointUrl, apiKey, model };
  }

  getYoutubeApiKey(): string | undefined {
    this.ensureLoaded();
    return this.memory.youtubeApiKey || process.env.SCREENWELL_YOUTUBE_API_KEY || undefined;
  }

  status(endpointOverride?: string): StorySecretsStatus {
    this.ensureLoaded();
    const llm = this.getLlmConfig(endpointOverride);
    const hasEnv = Boolean(
      process.env.SCREENWELL_LLM_API_KEY ||
      process.env.SCREENWELL_LLM_API_URL ||
      process.env.SCREENWELL_YOUTUBE_API_KEY,
    );
    const hasStored = Boolean(
      this.memory.llmApiKey || this.memory.llmEndpointUrl || this.memory.youtubeApiKey,
    );
    let llmEndpointHost: string | null = null;
    if (llm.endpointUrl) {
      try {
        llmEndpointHost = new URL(llm.endpointUrl).hostname;
      } catch {
        llmEndpointHost = null;
      }
    }
    const llmConfigured = Boolean(
      llm.endpointUrl &&
      (llm.apiKey || Boolean(endpointOverride) || Boolean(this.memory.llmEndpointUrl)),
    );
    const youtubeConfigured = Boolean(this.getYoutubeApiKey());
    const storageMode: StorySecretsStatus['storageMode'] = hasStored
      ? this.safeStorage?.isEncryptionAvailable()
        ? 'safeStorage'
        : 'memory'
      : hasEnv
        ? 'env'
        : 'none';

    return {
      llmConfigured,
      llmProvider: llm.provider,
      llmModel: llm.model,
      llmEndpointHost,
      youtubeConfigured,
      storageMode,
    };
  }
}
