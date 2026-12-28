import { randomUUID } from 'node:crypto';
import type { StoryStore } from '../data/story-store';
import rawCatalog from '../shared/stories.json';
import rawAudio from '../shared/story-audio.json';
import {
  analyzeQueryLocally,
  deduplicateCandidates,
  detectComplexQuery,
  saveHistorySchema,
  scoreCandidate,
  storyCredentialsSchema,
  storyDiscoveryConfigSchema,
  storySearchRequestSchema,
  validatePlaybackUrl,
  type ExtractedStoryParams,
  type StoryCandidate,
  type StoryCredentialsInput,
  type StoryDiscoveryConfig,
  type StoryDiscoveryPath,
  type StoryHistoryEntry,
  type StorySearchRequest,
  type StorySearchResponse,
  type StorySecretsStatus,
  type StoryTelemetrySummary,
} from '../shared/story-discovery';
import { StoryCacheManager } from './story-cache';
import { StoryLlmClient } from './story-llm';
import { StoryProviders } from './story-providers';
import { StorySecretsManager } from './story-secrets';

type RawStory = {
  id: string;
  category: string;
  source?: string;
  translations: Record<string, { title: string; paragraphs: string[] } | undefined>;
};
type RawAudio = Record<string, Record<string, { file: string; seconds: number } | undefined>>;

const defaultCatalog: RawStory[] = rawCatalog as RawStory[];
const defaultAudio: RawAudio = rawAudio as RawAudio;

const MAX_MEMORY_CACHE_ENTRIES = 48;

export interface StoryEngineOptions {
  store: StoryStore;
  cache: StoryCacheManager;
  providers?: StoryProviders;
  llm?: StoryLlmClient;
  secrets?: StorySecretsManager;
  isOnline?: () => boolean;
  bundledCatalog?: RawStory[];
  bundledAudio?: RawAudio;
}

export class StoryDiscoveryEngine {
  private readonly store: StoryStore;
  private readonly cache: StoryCacheManager;
  private readonly providers: StoryProviders;
  private readonly secrets: StorySecretsManager;
  private readonly llm: StoryLlmClient;
  private readonly isOnline: () => boolean;
  private readonly bundledCatalog: RawStory[];
  private readonly bundledAudio: RawAudio;
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly activeSearches = new Map<string, Promise<StorySearchResponse>>();
  private readonly resultMemoryCache = new Map<
    string,
    { at: number; response: StorySearchResponse }
  >();
  private readonly memoryTtlMs = 2 * 60 * 1000;

  private stats = {
    totalSearches: 0,
    localCacheHits: 0,
    directApiHits: 0,
    llmFallbacks: 0,
    offlineFallbacks: 0,
    totalNetworkRequests: 0,
    totalLlmInvocations: 0,
    localLatencySum: 0,
    directLatencySum: 0,
    llmLatencySum: 0,
  };

  constructor(options: StoryEngineOptions) {
    this.store = options.store;
    this.cache = options.cache;
    this.secrets = options.secrets ?? new StorySecretsManager();
    this.providers = options.providers ?? new StoryProviders();
    this.llm = options.llm ?? new StoryLlmClient({ secrets: this.secrets });
    this.isOnline = options.isOnline ?? (() => true);
    this.bundledCatalog = options.bundledCatalog ?? defaultCatalog;
    this.bundledAudio = options.bundledAudio ?? defaultAudio;
  }

  getConfig(): StoryDiscoveryConfig {
    return this.store.getConfig();
  }

  setConfig(partial: Partial<StoryDiscoveryConfig>): StoryDiscoveryConfig {
    const validated = storyDiscoveryConfigSchema
      .partial()
      .omit({ llmEndpointOverride: true })
      .parse(partial);
    this.cancelAll();
    const next = this.store.setConfig(validated);
    this.resultMemoryCache.clear();
    return next;
  }

  cancelAll(): void {
    for (const controller of this.activeControllers.values()) controller.abort();
    this.resultMemoryCache.clear();
  }

  getSecretsStatus(): StorySecretsStatus {
    return this.secrets.status(this.getConfig().llmEndpointOverride);
  }

  saveCredentials(input: StoryCredentialsInput): StorySecretsStatus {
    this.cancelAll();
    const parsed = storyCredentialsSchema.parse(input);
    const status = this.secrets.save(parsed);
    this.resultMemoryCache.clear();
    return status;
  }

  clearCredentials(): StorySecretsStatus {
    this.resultMemoryCache.clear();
    this.cancelAll();
    return this.secrets.clear();
  }

  async testLlm(): Promise<{ ok: boolean; message: string }> {
    const cfg = this.getConfig();
    if (!cfg.featureEnabled || !cfg.onlineSearchEnabled || !cfg.llmFallbackEnabled)
      return { ok: false, message: 'Enable online search and cloud AI to test the connection.' };
    return this.llm.testConnection(this.getConfig().llmEndpointOverride);
  }

  isVerifiedStreamUrl(url: string | null | undefined): boolean {
    return this.providers.isVerifiedStreamUrl(url);
  }

  private memoryGet(key: string): StorySearchResponse | null {
    const entry = this.resultMemoryCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.at > this.memoryTtlMs) {
      this.resultMemoryCache.delete(key);
      return null;
    }
    this.resultMemoryCache.delete(key);
    this.resultMemoryCache.set(key, entry);
    return entry.response;
  }

  private memorySet(key: string, response: StorySearchResponse) {
    if (this.resultMemoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
      const oldestKey = this.resultMemoryCache.keys().next().value;
      if (oldestKey !== undefined) this.resultMemoryCache.delete(oldestKey);
    }
    this.resultMemoryCache.set(key, { at: Date.now(), response });
  }

  private bundledCandidates(language: string): StoryCandidate[] {
    const langs = language === 'any' ? ['en', 'hi', 'kn'] : [language];
    const out: StoryCandidate[] = [];
    for (const lang of langs) {
      for (const story of this.bundledCatalog) {
        const text = story.translations[lang];
        const rec = this.bundledAudio[story.id]?.[lang];
        if (!text?.title || !rec) continue;
        out.push({
          id: lang === 'en' || language !== 'any' ? story.id : `${story.id}-${lang}`,
          title: text.title,
          description: story.source
            ? `Retelling from ${story.source}`
            : (text.paragraphs[0] ?? '').slice(0, 160),
          category: story.category,
          language: lang,
          durationSeconds: rec.seconds,
          source: story.source ?? 'ScreenWell Library',
          sourceId: 'bundled',
          sourceType: 'bundled',
          playbackKind: 'local-audio',
          license: 'ScreenWell Bundled',
          verified: true,
          cached: true,
          pinned: true,
          score: 0,
          matchReasons: [],
          tags: [story.category],
          localFile: `./stories/${rec.file}`,
          paragraphs: text.paragraphs,
        });
      }
    }
    return out;
  }

  private scoreAndSort(
    items: StoryCandidate[],
    request: StorySearchRequest,
    extraKeywords: string[] = [],
  ): { sorted: StoryCandidate[]; deduplicated: number } {
    const scored = items.map((item) => {
      const { score, matchReasons } = scoreCandidate(item, request, extraKeywords);
      return { ...item, score, matchReasons };
    });
    const { items: deduped, removed } = deduplicateCandidates(scored);
    deduped.sort((a, b) => b.score - a.score || a.durationSeconds - b.durationSeconds);
    return { sorted: deduped, deduplicated: removed };
  }

  private paginate(
    items: StoryCandidate[],
    page: number,
    pageSize: number,
  ): { slice: StoryCandidate[]; hasMore: boolean } {
    const start = (page - 1) * pageSize;
    return {
      slice: items.slice(start, start + pageSize),
      hasMore: start + pageSize < items.length,
    };
  }

  private recordTelemetry(
    pathUsed: StoryDiscoveryPath,
    latencyMs: number,
    networkRequests: number,
    llmInvocations: number,
  ) {
    this.stats.totalSearches++;
    this.stats.totalNetworkRequests += networkRequests;
    this.stats.totalLlmInvocations += llmInvocations;
    if (pathUsed === 'local-cache') {
      this.stats.localCacheHits++;
      this.stats.localLatencySum += latencyMs;
    } else if (pathUsed === 'direct-api') {
      this.stats.directApiHits++;
      this.stats.directLatencySum += latencyMs;
    } else if (pathUsed === 'llm-fallback') {
      this.stats.llmFallbacks++;
      this.stats.llmLatencySum += latencyMs;
    } else {
      this.stats.offlineFallbacks++;
      this.stats.localLatencySum += latencyMs;
    }
  }

  cancelSearch(requestId: string): void {
    const controller = this.activeControllers.get(requestId);
    if (controller) {
      controller.abort();
      this.activeControllers.delete(requestId);
    }
  }

  async search(rawRequest: StorySearchRequest): Promise<StorySearchResponse> {
    const request = storySearchRequestSchema.parse(rawRequest);
    const requestId = request.requestId ?? randomUUID();
    const config = this.getConfig();
    const dedupeKey = JSON.stringify([
      request.query.trim().toLowerCase(),
      request.language,
      request.category,
      request.durationFilter ?? 'any',
      request.maxDurationSeconds ?? null,
      request.minDurationSeconds ?? null,
      Boolean(request.forceOnline),
      Boolean(request.forceLlm),
      Boolean(request.offlineOnly),
      request.page,
      request.pageSize,
      config.onlineSearchEnabled,
      config.youtubeSearchEnabled,
      config.llmFallbackEnabled,
    ]);

    if (!request.forceOnline && !request.forceLlm) {
      const cached = this.memoryGet(dedupeKey);
      if (cached) {
        const localMs = 1;
        this.recordTelemetry('local-cache', localMs, 0, 0);
        return {
          ...cached,
          requestId,
          metrics: {
            ...cached.metrics,
            pathUsed: 'local-cache',
            latencyMs: localMs,
            networkRequests: 0,
            llmInvocations: 0,
            cacheHits: cached.results.length,
          },
        };
      }
    }

    const inflight = this.activeSearches.get(dedupeKey);
    if (inflight) return inflight;

    const controller = new AbortController();
    this.activeControllers.set(requestId, controller);

    const task = this.executePipeline({ ...request, requestId }, config, controller.signal);
    this.activeSearches.set(dedupeKey, task);
    try {
      const response = await task;
      controller.signal.throwIfAborted();
      if (response.results.length > 0 && !request.forceOnline && !request.forceLlm) {
        this.memorySet(dedupeKey, response);
      }
      return response;
    } finally {
      this.activeSearches.delete(dedupeKey);
      this.activeControllers.delete(requestId);
    }
  }

  private async executePipeline(
    request: StorySearchRequest & { requestId: string },
    config: StoryDiscoveryConfig,
    signal: AbortSignal,
  ): Promise<StorySearchResponse> {
    const startMs = performance.now();
    const offline =
      !config.featureEnabled ||
      !config.onlineSearchEnabled ||
      !this.isOnline() ||
      Boolean(request.offlineOnly);
    const llmConfigured = this.llm.isConfigured(config.llmEndpointOverride);
    const youtubeKey = this.secrets.getYoutubeApiKey();
    const providerOpts = {
      youtubeEnabled: config.youtubeSearchEnabled && Boolean(youtubeKey),
      youtubeApiKey: youtubeKey,
    };
    const hasQuery = request.query.trim().length > 0;
    const isComplex =
      Boolean(request.forceLlm) || (hasQuery && detectComplexQuery(request.query, request));

    let networkRequests = 0;
    let llmInvocations = 0;
    let directApiMs = 0;
    let llmMs = 0;
    let rejectedInvalidUrls = 0;
    let rejectedLicenses = 0;
    let deduplicatedCount = 0;
    let extractedParams: ExtractedStoryParams | undefined;
    let notice: string | undefined;

    // ------------------------------------------------------------------
    // TIER 1: Local catalogue & persistent SQLite/disk cache (First Priority)
    // ------------------------------------------------------------------
    const localStart = performance.now();
    const cachedItems = await this.cache.listValidCandidates();
    const bundledItems = this.bundledCandidates(request.language);
    const localScored = this.scoreAndSort([...cachedItems, ...bundledItems], request);
    deduplicatedCount += localScored.deduplicated;
    const localCheckedMs = Number((performance.now() - localStart).toFixed(2));
    const localMatches = hasQuery
      ? localScored.sorted.filter((item) => item.score >= config.relevanceThreshold)
      : localScored.sorted;
    const bestLocalScore = localMatches[0]?.score ?? 0;

    const shouldReturnLocalImmediately =
      offline ||
      !hasQuery ||
      (!request.forceOnline &&
        !request.forceLlm &&
        bestLocalScore >= config.relevanceThreshold &&
        localMatches.length > 0 &&
        !isComplex);

    if (shouldReturnLocalImmediately) {
      const { slice, hasMore } = this.paginate(
        localMatches,
        request.page ?? 1,
        request.pageSize ?? 24,
      );
      const latencyMs = Number((performance.now() - startMs).toFixed(2));
      const pathUsed: StoryDiscoveryPath =
        hasQuery && localMatches.length === 0 && (offline || !config.onlineSearchEnabled)
          ? 'offline-fallback'
          : 'local-cache';
      if (hasQuery && localMatches.length === 0) {
        notice = offline
          ? 'No exact local match. Showing nearby titles from your library.'
          : !config.onlineSearchEnabled
            ? 'No exact local match. Try another title or enable online search in Engine & API keys.'
            : undefined;
      }
      const response: StorySearchResponse = {
        requestId: request.requestId,
        results: hasQuery && localMatches.length === 0 ? localScored.sorted.slice(0, 6) : slice,
        total: hasQuery && localMatches.length === 0 ? 0 : localMatches.length,
        page: request.page ?? 1,
        pageSize: request.pageSize ?? 24,
        hasMore: hasQuery && localMatches.length === 0 ? false : hasMore,
        metrics: {
          pathUsed,
          latencyMs,
          localCheckedMs,
          directApiMs: 0,
          llmMs: 0,
          networkRequests: 0,
          llmInvocations: 0,
          cacheHits: localMatches.length,
          deduplicatedCount,
          rejectedInvalidUrls: 0,
          rejectedLicenses: 0,
        },
        notice,
        offline,
        llmConfigured,
      };
      this.recordTelemetry(pathUsed, latencyMs, 0, 0);
      return response;
    }

    // ------------------------------------------------------------------
    // TIER 2: Direct Public Audio API Search (Second Priority)
    // Apple Podcasts (zero-key MP3) + LibriVox + Internet Archive + Gutendex + Optional YouTube Data API
    // ------------------------------------------------------------------
    let remoteCandidates: StoryCandidate[] = [];
    const allowOnline = !offline;
    if (allowOnline && hasQuery && !signal.aborted && !request.forceLlm) {
      const directStart = performance.now();
      const directRes = await this.providers.searchAll(
        request.query,
        request.language,
        signal,
        providerOpts,
      );
      directApiMs = Number((performance.now() - directStart).toFixed(2));
      networkRequests += directRes.networkRequests;
      rejectedInvalidUrls += directRes.rejectedInvalidUrls;
      rejectedLicenses += directRes.rejectedLicenses;
      remoteCandidates = directRes.candidates;
      if (directRes.errors.length > 0 && remoteCandidates.length === 0) {
        notice = `Online audio search unavailable (${directRes.errors[0]}). Showing local results.`;
      }
    }

    const combinedDirect = this.scoreAndSort(
      [...localScored.sorted.filter((c) => c.score >= 0.2), ...remoteCandidates],
      request,
    );
    deduplicatedCount += combinedDirect.deduplicated;
    const directMatches = combinedDirect.sorted.filter(
      (item) => item.score >= config.relevanceThreshold,
    );
    const hasSuitableRemote = remoteCandidates.some((item) => {
      const s = scoreCandidate(item, request);
      return s.score >= config.relevanceThreshold;
    });

    if (
      !signal.aborted &&
      !request.forceLlm &&
      (hasSuitableRemote || (directMatches.length > 0 && !isComplex))
    ) {
      const { slice, hasMore } = this.paginate(
        directMatches,
        request.page ?? 1,
        request.pageSize ?? 24,
      );
      const latencyMs = Number((performance.now() - startMs).toFixed(2));
      const pathUsed: StoryDiscoveryPath = hasSuitableRemote ? 'direct-api' : 'local-cache';
      const response: StorySearchResponse = {
        requestId: request.requestId,
        results: slice,
        total: directMatches.length,
        page: request.page ?? 1,
        pageSize: request.pageSize ?? 24,
        hasMore,
        metrics: {
          pathUsed,
          latencyMs,
          localCheckedMs,
          directApiMs,
          llmMs: 0,
          networkRequests,
          llmInvocations: 0,
          cacheHits: localMatches.length,
          deduplicatedCount,
          rejectedInvalidUrls,
          rejectedLicenses,
        },
        notice,
        offline,
        llmConfigured,
      };
      this.recordTelemetry(pathUsed, latencyMs, networkRequests, 0);
      return response;
    }

    // ------------------------------------------------------------------
    // TIER 3: Lightweight Cloud LLM Fallback (or zero-key local query refinement when forceLlm)
    // ------------------------------------------------------------------
    let finalCandidates = combinedDirect.sorted;
    let pathUsed: StoryDiscoveryPath = offline ? 'offline-fallback' : 'direct-api';

    const shouldUseCloudLlm =
      config.llmFallbackEnabled &&
      !request.forceOnline &&
      llmConfigured &&
      !offline &&
      hasQuery &&
      !signal.aborted;

    const shouldUseLocalSmartRefine =
      !shouldUseCloudLlm && Boolean(request.forceLlm) && allowOnline && hasQuery && !signal.aborted;

    if (shouldUseCloudLlm) {
      const llmStart = performance.now();
      try {
        llmInvocations++;
        extractedParams = await this.llm.extractSearchParams(
          request.query,
          request.language,
          request.category,
          signal,
          config.llmEndpointOverride,
        );

        const refinedRequest: StorySearchRequest = {
          ...request,
          category: extractedParams.category ?? request.category,
          language: extractedParams.language ?? request.language,
          maxDurationSeconds: request.maxDurationSeconds ?? extractedParams.maxDurationSeconds,
          minDurationSeconds: request.minDurationSeconds ?? extractedParams.minDurationSeconds,
        };

        const improvedRemote: StoryCandidate[] = [...remoteCandidates];
        if (allowOnline && !signal.aborted) {
          for (const improvedQuery of extractedParams.searchQueries.slice(0, 2)) {
            if (signal.aborted) break;
            const res = await this.providers.searchAll(
              improvedQuery,
              refinedRequest.language,
              signal,
              providerOpts,
            );
            networkRequests += res.networkRequests;
            rejectedInvalidUrls += res.rejectedInvalidUrls;
            rejectedLicenses += res.rejectedLicenses;
            improvedRemote.push(...res.candidates);
          }
        }

        const rerankPool = this.scoreAndSort(
          [...cachedItems, ...this.bundledCandidates(refinedRequest.language), ...improvedRemote],
          refinedRequest,
          extractedParams.keywords,
        );
        deduplicatedCount += rerankPool.deduplicated;

        let ordered = rerankPool.sorted.slice(0, 20);
        finalCandidates = ordered;
        if (ordered.length > 1 && !signal.aborted) {
          llmInvocations++;
          const reranked = await this.llm.rerankCandidates(
            request.query,
            ordered,
            signal,
            config.llmEndpointOverride,
          );
          const byId = new Map(ordered.map((item) => [item.id, item]));
          const prioritized: StoryCandidate[] = [];
          for (const id of reranked.rankedIds) {
            const match = byId.get(id);
            if (!match) continue;
            prioritized.push({
              ...match,
              sourceType: match.sourceType === 'direct-api' ? 'llm-assisted' : match.sourceType,
              matchReasons: Array.from(new Set(['AI ranked', ...match.matchReasons])),
            });
            byId.delete(id);
          }
          ordered = [...prioritized, ...byId.values()];
          notice = reranked.bestReason || extractedParams.reasoning;
        } else {
          notice = extractedParams.reasoning;
        }

        finalCandidates = ordered;
        pathUsed = 'llm-fallback';
      } catch (error) {
        const message = error instanceof Error ? error.message : 'LLM fallback unavailable';
        if (request.forceLlm && allowOnline && !signal.aborted) {
          const retry = await this.providers.searchAll(
            request.query,
            request.language,
            signal,
            providerOpts,
          );
          networkRequests += retry.networkRequests;
          remoteCandidates = retry.candidates;
          const pool = this.scoreAndSort([...localScored.sorted, ...remoteCandidates], request);
          finalCandidates = pool.sorted;
          deduplicatedCount += pool.deduplicated;
        }
        notice = `AI refinement unavailable (${message}). Showing available matches.`;
        pathUsed = remoteCandidates.length > 0 ? 'direct-api' : 'offline-fallback';
      } finally {
        llmMs = Number((performance.now() - llmStart).toFixed(2));
      }
    } else if (shouldUseLocalSmartRefine) {
      // Zero-key smart natural-language query refinement so AI Smart Search works out-of-the-box.
      extractedParams = analyzeQueryLocally(request.query, request.language);
      const refinedRequest: StorySearchRequest = {
        ...request,
        language: extractedParams.language ?? request.language,
        maxDurationSeconds: request.maxDurationSeconds ?? extractedParams.maxDurationSeconds,
        minDurationSeconds: request.minDurationSeconds ?? extractedParams.minDurationSeconds,
      };
      const directStart = performance.now();
      const improvedRemote: StoryCandidate[] = [];
      for (const q of extractedParams.searchQueries.slice(0, 2)) {
        if (signal.aborted) break;
        const res = await this.providers.searchAll(
          q,
          refinedRequest.language,
          signal,
          providerOpts,
        );
        networkRequests += res.networkRequests;
        rejectedInvalidUrls += res.rejectedInvalidUrls;
        rejectedLicenses += res.rejectedLicenses;
        improvedRemote.push(...res.candidates);
      }
      directApiMs = Number((performance.now() - directStart).toFixed(2));
      const pool = this.scoreAndSort(
        [...cachedItems, ...this.bundledCandidates(refinedRequest.language), ...improvedRemote],
        refinedRequest,
        extractedParams.keywords,
      );
      deduplicatedCount += pool.deduplicated;
      finalCandidates = pool.sorted;
      pathUsed = improvedRemote.length > 0 ? 'direct-api' : 'local-cache';
      notice = `${extractedParams.reasoning} Using local rules to refine online searches.`;
    } else if (hasQuery && directMatches.length === 0) {
      notice =
        notice ??
        (offline
          ? 'Offline mode active. Showing local stories.'
          : !config.llmFallbackEnabled
            ? 'No strong match found. Try "AI Smart Search" or add a Gemini/OpenAI key in Engine settings.'
            : !llmConfigured
              ? 'Add a Gemini or OpenAI-compatible API key in Engine settings for full LLM search.'
              : 'No strong matches found. Try simpler keywords.');
    }

    const filteredFinal = finalCandidates.filter(
      (c) => c.score >= 0.15 || pathUsed === 'llm-fallback' || request.forceLlm,
    );
    const { slice, hasMore } = this.paginate(
      filteredFinal,
      request.page ?? 1,
      request.pageSize ?? 24,
    );
    const latencyMs = Number((performance.now() - startMs).toFixed(2));

    const response: StorySearchResponse = {
      requestId: request.requestId,
      results: slice,
      total: filteredFinal.length,
      page: request.page ?? 1,
      pageSize: request.pageSize ?? 24,
      hasMore,
      metrics: {
        pathUsed,
        latencyMs,
        localCheckedMs,
        directApiMs,
        llmMs,
        networkRequests,
        llmInvocations,
        cacheHits: localMatches.length,
        deduplicatedCount,
        rejectedInvalidUrls,
        rejectedLicenses,
      },
      notice,
      offline,
      llmConfigured,
      extractedParams,
    };
    this.recordTelemetry(pathUsed, latencyMs, networkRequests, llmInvocations);
    return response;
  }

  async pinStory(candidate: StoryCandidate): Promise<StoryCandidate> {
    if (candidate.sourceId === 'bundled') {
      return { ...candidate, cached: true, pinned: true };
    }
    if (candidate.sourceId === 'podcasts')
      throw new Error('Podcast episodes are available for streaming only.');
    if (candidate.playbackKind === 'youtube-external') {
      throw new Error('YouTube stories cannot be downloaded offline — open on YouTube instead.');
    }
    const existing = this.store.getCacheEntry(candidate.id);
    if (existing && (await this.cache.verifyEntry(existing))) {
      this.store.setPinned(existing.id, true);
      return this.cache.entryToCandidate({ ...existing, pinned: true });
    }
    if (
      !this.isOnline() ||
      !this.getConfig().featureEnabled ||
      !this.getConfig().onlineSearchEnabled
    )
      throw new Error('Enable online search before downloading.');
    const config = this.getConfig();
    const limitBytes = config.cacheLimitMb * 1024 * 1024;
    const controller = new AbortController();

    if (candidate.playbackKind === 'stream-audio' && candidate.remoteUrl) {
      const valid =
        validatePlaybackUrl(candidate.remoteUrl) ??
        (this.providers.isVerifiedStreamUrl(candidate.remoteUrl) ? candidate.remoteUrl : null);
      if (!valid) throw new Error('Story URL failed security validation.');
      const { bytes, ext } = await this.providers.downloadAudio(valid, controller.signal);
      const entry = await this.cache.storeAudio(candidate, bytes, ext, true, limitBytes);
      return this.cache.entryToCandidate(entry);
    }

    if (candidate.paragraphs && candidate.paragraphs.length > 0) {
      const entry = await this.cache.storeText(candidate, candidate.paragraphs, true, limitBytes);
      return this.cache.entryToCandidate(entry);
    }

    if (candidate.textUrl) {
      const valid = validatePlaybackUrl(candidate.textUrl);
      if (!valid) throw new Error('Story text URL failed security validation.');
      const paragraphs = await this.providers.downloadTextParagraphs(valid, controller.signal);
      if (!paragraphs.length) throw new Error('No readable text found for this story.');
      const entry = await this.cache.storeText(candidate, paragraphs, true, limitBytes);
      return this.cache.entryToCandidate(entry);
    }

    throw new Error('Story has no permitted downloadable audio or text.');
  }

  unpinStory(storyId: string): boolean {
    return this.store.setPinned(storyId, false);
  }

  async removeCached(storyId: string): Promise<boolean> {
    this.resultMemoryCache.clear();
    return this.cache.remove(storyId);
  }

  async clearCache(includePinned = false) {
    this.resultMemoryCache.clear();
    await this.cache.clear(includePinned);
    return this.cacheStats();
  }

  cacheStats() {
    const config = this.getConfig();
    return this.cache.stats(config.cacheLimitMb * 1024 * 1024);
  }

  async listCached() {
    await this.cache.removeExpired();
    return this.store.listCacheEntries();
  }

  history(limit = 30): StoryHistoryEntry[] {
    return this.store.getHistory(limit);
  }

  saveHistory(raw: unknown): StoryHistoryEntry[] {
    const parsed = saveHistorySchema.parse(raw);
    if (this.store.getCacheEntry(parsed.storyId)) {
      this.store.touchCacheEntry(parsed.storyId);
    }
    return this.store.saveHistory(parsed);
  }

  clearHistory(): void {
    this.store.clearHistory();
  }

  async fetchTranscript(candidate: StoryCandidate): Promise<string[]> {
    if (candidate.paragraphs && candidate.paragraphs.length > 0) return candidate.paragraphs;
    const cached = this.store.getCacheEntry(candidate.id);
    if (cached?.textJson) {
      const parsed = JSON.parse(cached.textJson) as string[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
    if (
      !candidate.textUrl ||
      !this.getConfig().featureEnabled ||
      !this.getConfig().onlineSearchEnabled ||
      !this.isOnline()
    )
      return [];
    const valid = validatePlaybackUrl(candidate.textUrl);
    if (!valid) return [];
    const paragraphs = await this.providers.downloadTextParagraphs(
      valid,
      new AbortController().signal,
    );
    if (paragraphs.length > 0) {
      const limitBytes = this.getConfig().cacheLimitMb * 1024 * 1024;
      await this.cache.storeText(candidate, paragraphs, false, limitBytes).catch(() => undefined);
    }
    return paragraphs;
  }

  telemetry(): StoryTelemetrySummary {
    const avg = (sum: number, count: number) => (count > 0 ? Number((sum / count).toFixed(2)) : 0);
    return {
      totalSearches: this.stats.totalSearches,
      localCacheHits: this.stats.localCacheHits,
      directApiHits: this.stats.directApiHits,
      llmFallbacks: this.stats.llmFallbacks,
      offlineFallbacks: this.stats.offlineFallbacks,
      totalNetworkRequests: this.stats.totalNetworkRequests,
      totalLlmInvocations: this.stats.totalLlmInvocations,
      avgLocalLatencyMs: avg(
        this.stats.localLatencySum,
        this.stats.localCacheHits + this.stats.offlineFallbacks,
      ),
      avgDirectLatencyMs: avg(this.stats.directLatencySum, this.stats.directApiHits),
      avgLlmLatencyMs: avg(this.stats.llmLatencySum, this.stats.llmFallbacks),
      llmConfigured: this.llm.isConfigured(this.getConfig().llmEndpointOverride),
    };
  }
}
