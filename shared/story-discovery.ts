import { z } from 'zod';

export type StorySourceType = 'bundled' | 'cache' | 'direct-api' | 'llm-assisted';
export type StoryPlaybackKind = 'local-audio' | 'stream-audio' | 'tts-text' | 'youtube-external';
export type StoryDiscoveryPath = 'local-cache' | 'direct-api' | 'llm-fallback' | 'offline-fallback';
export type StoryLlmProvider = 'auto' | 'gemini' | 'openai-compat';

export type StoryDurationFilter = 'any' | 'under-60' | '60-120' | '120-300' | 'over-300';

export const authorizedHosts = [
  'librivox.org',
  'www.librivox.org',
  'archive.org',
  'gutendex.com',
  'gutenberg.org',
  'www.gutenberg.org',
  'itunes.apple.com',
  'podcasts.apple.com',
  'www.googleapis.com',
  'generativelanguage.googleapis.com',
] as const;

export const defaultCacheLimitMb = 100;
export const minCacheLimitMb = 25;
export const maxCacheLimitMb = 1000;
export const defaultRelevanceThreshold = 0.35;
export const defaultDirectTimeoutMs = 2800;
export const defaultLlmTimeoutMs = 8500;
export const defaultAudioDownloadLimitBytes = 25 * 1024 * 1024; // 25 MB per story guard
export const defaultTextDownloadLimitBytes = 512 * 1024; // 512 KB text cap

export interface StoryDiscoveryConfig {
  /** Master feature flag. When false, classic offline BreakStories view is used untouched. */
  featureEnabled: boolean;
  /** Explicit opt-in for querying legitimate audio APIs (Apple Podcasts, LibriVox, Internet Archive, Gutendex). */
  onlineSearchEnabled: boolean;
  /** Explicit opt-in for YouTube Data API v3 search (requires optional API key). */
  youtubeSearchEnabled: boolean;
  /** Explicit opt-in for lightweight cloud LLM fallback when direct search fails or query is complex. */
  llmFallbackEnabled: boolean;
  /** Maximum non-pinned disk cache size in megabytes (LRU eviction). */
  cacheLimitMb: number;
  /** Minimum relevance score (0..1) required to accept a local or direct match without escalating. */
  relevanceThreshold: number;
  /** Optional non-secret custom proxy URL for LLM requests. */
  llmEndpointOverride?: string;
}

export const defaultStoryDiscoveryConfig: StoryDiscoveryConfig = {
  featureEnabled: true,
  onlineSearchEnabled: false,
  youtubeSearchEnabled: false,
  llmFallbackEnabled: false,
  cacheLimitMb: defaultCacheLimitMb,
  relevanceThreshold: defaultRelevanceThreshold,
};

export const storyDiscoveryConfigSchema = z.object({
  featureEnabled: z.boolean(),
  onlineSearchEnabled: z.boolean(),
  youtubeSearchEnabled: z.boolean().default(false),
  llmFallbackEnabled: z.boolean(),
  cacheLimitMb: z.number().int().min(minCacheLimitMb).max(maxCacheLimitMb),
  relevanceThreshold: z.number().min(0.1).max(0.95),
  llmEndpointOverride: z
    .string()
    .max(300)
    .optional()
    .refine((value) => {
      if (!value) return true;
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
      } catch {
        return false;
      }
    }, 'LLM endpoint must be an HTTPS URL without embedded credentials.'),
});

export interface StorySecretsStatus {
  llmConfigured: boolean;
  llmProvider: StoryLlmProvider;
  llmModel: string;
  llmEndpointHost: string | null;
  youtubeConfigured: boolean;
  storageMode: 'safeStorage' | 'env' | 'memory' | 'none';
}

export interface StoryCredentialsInput {
  llmProvider?: StoryLlmProvider;
  llmApiKey?: string;
  llmEndpointUrl?: string;
  llmModel?: string;
  youtubeApiKey?: string;
}

export const storyCredentialsSchema = z.object({
  llmProvider: z.enum(['auto', 'gemini', 'openai-compat']).optional(),
  llmApiKey: z.string().trim().max(400).optional(),
  llmEndpointUrl: z
    .string()
    .trim()
    .max(300)
    .optional()
    .refine((value) => {
      if (!value) return true;
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
      } catch {
        return false;
      }
    }, 'Endpoint must be a valid HTTPS URL.'),
  llmModel: z.string().trim().max(120).optional(),
  youtubeApiKey: z.string().trim().max(400).optional(),
});

export interface StoryCandidate {
  id: string;
  title: string;
  description: string;
  category: string;
  language: string;
  durationSeconds: number;
  source: string;
  sourceId: 'bundled' | 'librivox' | 'archive' | 'gutendex' | 'podcasts' | 'youtube' | 'cache';
  sourceType: StorySourceType;
  playbackKind: StoryPlaybackKind;
  license: string;
  verified: boolean;
  cached: boolean;
  pinned: boolean;
  score: number;
  matchReasons: string[];
  tags: string[];
  /** Relative bundled path (./stories/...) or cached path (screenwell://app/story-cache/...) */
  localFile?: string;
  /** Validated HTTPS remote URL for streaming/downloading permitted audio content. */
  remoteUrl?: string;
  /** Validated HTTPS remote text URL for Gutenberg/Archive text retrieval. */
  textUrl?: string;
  /** Official YouTube video ID for external playback (never scraped/stripped). */
  youtubeVideoId?: string;
  /** Official YouTube watch URL. */
  youtubeUrl?: string;
  /** Story text paragraphs for transcript & native offline TTS playback. */
  paragraphs?: string[];
  sizeBytes?: number;
  contentHash?: string;
  lastAccessedAt?: number;
}

export interface StorySearchRequest {
  query: string;
  language: string;
  category: string;
  durationFilter?: StoryDurationFilter;
  maxDurationSeconds?: number;
  minDurationSeconds?: number;
  forceOnline?: boolean;
  forceLlm?: boolean;
  offlineOnly?: boolean;
  page?: number;
  pageSize?: number;
  requestId?: string;
}

export const storySearchRequestSchema = z.object({
  query: z.string().max(300).default(''),
  language: z.string().min(2).max(12).default('en'),
  category: z.string().min(1).max(40).default('any'),
  durationFilter: z.enum(['any', 'under-60', '60-120', '120-300', 'over-300']).optional(),
  maxDurationSeconds: z.number().positive().max(36000).optional(),
  minDurationSeconds: z.number().min(0).max(36000).optional(),
  forceOnline: z.boolean().optional(),
  forceLlm: z.boolean().optional(),
  offlineOnly: z.boolean().optional(),
  page: z.number().int().min(1).max(20).default(1),
  pageSize: z.number().int().min(1).max(50).default(24),
  requestId: z.string().max(80).optional(),
});

export interface StoryDiscoveryMetrics {
  pathUsed: StoryDiscoveryPath;
  latencyMs: number;
  localCheckedMs: number;
  directApiMs: number;
  llmMs: number;
  networkRequests: number;
  llmInvocations: number;
  cacheHits: number;
  deduplicatedCount: number;
  rejectedInvalidUrls: number;
  rejectedLicenses: number;
}

export interface StorySearchResponse {
  requestId: string;
  results: StoryCandidate[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  metrics: StoryDiscoveryMetrics;
  notice?: string;
  offline: boolean;
  llmConfigured: boolean;
  extractedParams?: ExtractedStoryParams;
}

export interface StoryCacheEntry {
  id: string;
  title: string;
  description: string;
  category: string;
  language: string;
  durationSeconds: number;
  source: string;
  sourceId: 'librivox' | 'archive' | 'gutendex' | 'podcasts' | 'cache';
  playbackKind: 'local-audio' | 'tts-text';
  license: string;
  localFile: string | null;
  remoteUrl: string | null;
  textJson: string | null;
  tagsJson: string;
  sizeBytes: number;
  contentHash: string | null;
  pinned: boolean;
  createdAt: number;
  lastAccessedAt: number;
}

export interface StoryHistoryEntry {
  storyId: string;
  title: string;
  language: string;
  category: string;
  source: string;
  positionSeconds: number;
  durationSeconds: number;
  completed: boolean;
  playCount: number;
  lastPlayedAt: number;
  playbackKind: StoryPlaybackKind;
}

export interface StoryCacheStats {
  totalItems: number;
  pinnedItems: number;
  evictableItems: number;
  totalBytes: number;
  pinnedBytes: number;
  evictableBytes: number;
  limitBytes: number;
  corruptedCleaned: number;
}

export interface StoryTelemetrySummary {
  totalSearches: number;
  localCacheHits: number;
  directApiHits: number;
  llmFallbacks: number;
  offlineFallbacks: number;
  totalNetworkRequests: number;
  totalLlmInvocations: number;
  avgLocalLatencyMs: number;
  avgDirectLatencyMs: number;
  avgLlmLatencyMs: number;
  llmConfigured: boolean;
}

export const extractedStoryParamsSchema = z.object({
  keywords: z.array(z.string().min(1).max(40)).min(1).max(8),
  category: z.string().max(40).optional(),
  mood: z.string().max(40).optional(),
  language: z.string().min(2).max(12).optional(),
  maxDurationSeconds: z.number().int().min(10).max(7200).optional(),
  minDurationSeconds: z.number().int().min(0).max(3600).optional(),
  searchQueries: z.array(z.string().min(2).max(80)).min(1).max(3),
  reasoning: z.string().max(240),
});
export type ExtractedStoryParams = z.infer<typeof extractedStoryParamsSchema>;

export const llmRerankSchema = z.object({
  rankedIds: z.array(z.string().min(1).max(160)).max(20),
  bestReason: z.string().max(240),
});
export type LlmRerankResult = z.infer<typeof llmRerankSchema>;

export const saveHistorySchema = z.object({
  storyId: z.string().min(1).max(180),
  title: z.string().min(1).max(200),
  language: z.string().min(2).max(12),
  category: z.string().max(40).default('any'),
  source: z.string().max(120).default(''),
  positionSeconds: z.number().min(0).max(86400),
  durationSeconds: z.number().min(0).max(86400),
  completed: z.boolean().default(false),
  playbackKind: z
    .enum(['local-audio', 'stream-audio', 'tts-text', 'youtube-external'])
    .default('local-audio'),
});

const privateHostPattern =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[::1\]|\[fc|\[fd|\[fe80)/i;

export function isAllowedStoryHost(hostname: string): boolean {
  const host = hostname.toLowerCase().trim();
  if (!host || privateHostPattern.test(host) || host.endsWith('.local')) return false;
  return authorizedHosts.some((allowed) => host === allowed || host.endsWith('.' + allowed));
}

/** Validates any public HTTPS media/API URL while strictly blocking SSRF, credentials, HTTP, and non-443 ports. */
export function validateExternalHttpsUrl(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    const host = parsed.hostname.toLowerCase().trim();
    if (!host || !host.includes('.') || privateHostPattern.test(host) || host.endsWith('.local'))
      return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function validateYoutubeVideoId(videoId: string | undefined | null): string | null {
  if (!videoId || typeof videoId !== 'string') return null;
  const clean = videoId.trim();
  return /^[a-zA-Z0-9_-]{11}$/.test(clean) ? clean : null;
}

export function validateYoutubeUrl(videoId: string | undefined | null): string | null {
  const clean = validateYoutubeVideoId(videoId);
  return clean ? `https://www.youtube.com/watch?v=${clean}` : null;
}

export function validatePlaybackUrl(
  rawUrl: string | undefined | null,
  options: { allowLocal?: boolean } = {},
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (
    options.allowLocal &&
    (trimmed.startsWith('./stories/') || trimmed.startsWith('screenwell://app/'))
  )
    return trimmed.includes('..') ? null : trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    if (!isAllowedStoryHost(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

const allowedLicenseTokens = [
  'public domain',
  'publicdomain',
  'cc0',
  'zero/1.0',
  'cc by',
  'cc-by',
  'licenses/by/',
  'creative commons attribution',
  'screenwell bundled',
  'project gutenberg',
  'librivox',
];

const blockedLicenseTokens = [
  'all rights reserved',
  'proprietary',
  'restricted',
  'non-commercial',
  'nc-',
];

export function isAuthorizedLicense(
  license: string | undefined | null,
  sourceId: StoryCandidate['sourceId'],
): boolean {
  if (sourceId === 'bundled' || sourceId === 'podcasts' || sourceId === 'youtube') return true;
  const norm = (license ?? '').toLowerCase().trim();
  if (blockedLicenseTokens.some((token) => norm.includes(token))) return false;
  if (!norm) return sourceId === 'librivox' || sourceId === 'gutendex';
  return allowedLicenseTokens.some((token) => norm.includes(token));
}

export function normalizeText(input: string): string {
  return input
    .toLocaleLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const stopWords = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'of',
  'to',
  'in',
  'for',
  'on',
  'with',
  'about',
  'me',
  'find',
  'story',
  'stories',
  'tale',
  'tales',
  'want',
  'need',
  'play',
  'listen',
  'give',
  'some',
  'something',
  'under',
  'less',
  'than',
  'minute',
  'minutes',
  'min',
  'mins',
  'second',
  'seconds',
  'sec',
]);

export function tokenizeQuery(query: string): string[] {
  const norm = normalizeText(query);
  if (!norm) return [];
  const words = norm.split(' ').filter((w) => w.length >= 2);
  const meaningful = words.filter((w) => !stopWords.has(w) && !/^\d+$/.test(w));
  return Array.from(new Set(meaningful.length > 0 ? meaningful : words));
}

export function durationBoundsForFilter(filter?: StoryDurationFilter): {
  min?: number;
  max?: number;
} {
  switch (filter) {
    case 'under-60':
      return { max: 60 };
    case '60-120':
      return { min: 60, max: 120 };
    case '120-300':
      return { min: 120, max: 300 };
    case 'over-300':
      return { min: 300 };
    default:
      return {};
  }
}

export function parseDurationHint(query: string): { min?: number; max?: number } {
  const lower = query.toLowerCase();
  const underMin =
    /(?:under|less than|within|max|<=?)\s*(\d{1,3})\s*[-\s]?(?:min|minute|minutes|m)\b/.exec(lower);
  if (underMin) return { max: Number(underMin[1]) * 60 };
  const underSec =
    /(?:under|less than|within|max|<=?)\s*(\d{1,4})\s*[-\s]?(?:sec|second|seconds|s)\b/.exec(lower);
  if (underSec) return { max: Number(underSec[1]) };
  const overMin =
    /(?:over|more than|at least|>=?)\s*(\d{1,3})\s*[-\s]?(?:min|minute|minutes|m)\b/.exec(lower);
  if (overMin) return { min: Number(overMin[1]) * 60 };
  const exactMin = /\b(\d{1,3})\s*[-\s]?(?:min|minute|minutes)\b/.exec(lower);
  if (exactMin) {
    const target = Number(exactMin[1]) * 60;
    const spread = Math.max(60, Math.round(target * 0.35));
    return { min: Math.max(30, target - spread), max: target + spread };
  }
  if (/\b(?:very short|tiny|micro)\b/.test(lower)) return { max: 45 };
  if (/\b(?:short|quick|brief)\b/.test(lower)) return { max: 90 };
  if (/\b(?:long|bedtime|extended)\b/.test(lower)) return { min: 120 };
  return {};
}

const moodOrComplexHints =
  /\b(calm|calming|soothing|gentle|relax|relaxing|peaceful|sleep|sleepy|bedtime|cozy|uplifting|inspiring|courage|bravery|kindness|forgiveness|patience|friendship|focus|stress|anxious|tired|sad|happy|cheerful|mindful|reflective|warm|hopeful|moral lesson|comforting|heartwarming|mystery|adventure|funny|humorous|wisdom|grateful|gratitude|under \d+|less than \d+|more than \d+|recommend|suggest|something like|mood|feeling)\b/i;

export function detectComplexQuery(query: string, request?: Partial<StorySearchRequest>): boolean {
  const trimmed = query.trim();
  if (!trimmed) return false;
  const words = trimmed.split(/\s+/);
  const hasMoodHint = moodOrComplexHints.test(trimmed);
  const hasDurationHint =
    /\b(?:(?:under|less than|more than|around|about)\s+)?\d+\s*[-\s]?(?:min|sec|minute|second)/i.test(
      trimmed,
    );
  const hasLanguagePhrase =
    /\b(in english|in hindi|in kannada|in french|in spanish|in german)\b/i.test(trimmed);
  const constraintCount =
    Number(hasMoodHint) +
    Number(hasDurationHint) +
    Number(hasLanguagePhrase) +
    Number(Boolean(request?.category && request.category !== 'any'));
  return words.length >= 6 || constraintCount >= 2 || (hasMoodHint && words.length >= 4);
}

export function storyCategoryMatches(
  storyCategory: string,
  storyId: string,
  requested: string,
): boolean {
  if (!requested || requested === 'any') return true;
  if (storyCategory === requested) return true;
  if (requested === 'moral' && storyCategory === 'panchatantra') return true;
  if (requested === 'krishna' && storyCategory === 'krishnaEpic') return true;
  if (requested === 'purana' && storyCategory === 'krishna' && storyId.startsWith('tale-'))
    return true;
  if (
    requested === 'epic' &&
    (storyCategory === 'krishnaEpic' ||
      ['ocean-churning', 'matsya-fish', 'tale-55', 'tale-58', 'tale-61'].includes(storyId))
  )
    return true;
  return false;
}

export function scoreCandidate(
  candidate: Omit<StoryCandidate, 'score' | 'matchReasons'>,
  request: StorySearchRequest,
  extraKeywords: string[] = [],
): { score: number; matchReasons: string[] } {
  const reasons: string[] = [];
  const rawQuery = request.query.trim();
  const tokens = Array.from(
    new Set([...tokenizeQuery(rawQuery), ...extraKeywords.map(normalizeText)]),
  );
  const titleNorm = normalizeText(candidate.title);
  const descNorm = normalizeText(
    [candidate.description, candidate.source, candidate.category, ...candidate.tags].join(' '),
  );
  const bodyNorm = normalizeText((candidate.paragraphs ?? []).slice(0, 6).join(' '));

  let score = 0;

  if (tokens.length === 0) {
    score = 0.55;
    reasons.push('Browse match');
  } else {
    const queryNorm = normalizeText(rawQuery);
    if (queryNorm && titleNorm.includes(queryNorm)) {
      score += 0.6;
      reasons.push('Exact title match');
    }
    let matchedTokens = 0;
    let titleHits = 0;
    let anyHitCount = 0;
    for (const token of tokens) {
      if (!token) continue;
      if (titleNorm.includes(token)) {
        matchedTokens += 1;
        titleHits += 1;
        anyHitCount += 1;
      } else if (descNorm.includes(token)) {
        matchedTokens += 0.8;
        anyHitCount += 1;
      } else if (bodyNorm.includes(token)) {
        matchedTokens += 0.45;
        anyHitCount += 1;
      }
    }
    const coverage = matchedTokens / tokens.length;
    score += coverage * 0.65;
    if (tokens.length >= 2 && anyHitCount === tokens.length) {
      score += 0.12;
      reasons.push('All keywords matched');
    } else if (
      tokens.length >= 2 &&
      anyHitCount < tokens.length &&
      !titleNorm.includes(queryNorm)
    ) {
      // Partial multi-word hits should not prematurely block Direct API search.
      score -= 0.18;
    }
    if (titleHits > 0 && !reasons.includes('Exact title match')) reasons.push('Title keyword');
    else if (matchedTokens > 0) reasons.push('Content keyword');
  }

  // Category alignment
  if (request.category && request.category !== 'any') {
    if (storyCategoryMatches(candidate.category, candidate.id, request.category)) {
      score += 0.14;
      reasons.push('Category match');
    } else {
      score -= 0.25;
    }
  }

  // Language alignment
  const reqLang = request.language.toLowerCase().split(/[-_]/)[0];
  const candLang = candidate.language.toLowerCase().split(/[-_]/)[0];
  if (reqLang === 'any' || reqLang === candLang) {
    score += 0.08;
  } else {
    score -= 0.35;
  }

  // Duration constraints
  const filterBounds = durationBoundsForFilter(request.durationFilter);
  const hintBounds = parseDurationHint(rawQuery);
  const minD = request.minDurationSeconds ?? filterBounds.min ?? hintBounds.min;
  const maxD = request.maxDurationSeconds ?? filterBounds.max ?? hintBounds.max;

  if (candidate.durationSeconds > 0) {
    if (minD !== undefined && candidate.durationSeconds < minD) score -= 0.3;
    else if (maxD !== undefined && candidate.durationSeconds > maxD) score -= 0.35;
    else if (minD !== undefined || maxD !== undefined) {
      score += 0.12;
      reasons.push('Fits duration');
    }
  }

  // Preference for ready local playback
  if (candidate.pinned) {
    score += 0.05;
    reasons.push('Downloaded offline');
  } else if (candidate.cached || candidate.sourceType === 'bundled') {
    score += 0.03;
  }

  return {
    score: Math.max(0, Math.min(1, Number(score.toFixed(4)))),
    matchReasons: reasons,
  };
}

function candidatePriority(item: StoryCandidate): number {
  if (item.pinned) return 6;
  if (item.sourceType === 'cache') return 5;
  if (item.sourceType === 'bundled') return 4;
  if (item.playbackKind === 'stream-audio') return 3;
  if (item.playbackKind === 'tts-text') return 2;
  return 1;
}

/** Zero-key deterministic natural-language query analyzer used when no cloud LLM key is configured. */
export function analyzeQueryLocally(
  query: string,
  preferredLanguage: string,
): ExtractedStoryParams {
  const lower = query.toLowerCase();
  const duration = parseDurationHint(query);
  let language = preferredLanguage;
  if (/\bhindi\b|हिन्दी|हिंदी/.test(lower)) language = 'hi';
  else if (/\bkannada\b|ಕನ್ನಡ/.test(lower)) language = 'kn';
  else if (/\benglish\b/.test(lower)) language = 'en';

  const moodWords = [
    'calm',
    'calming',
    'soothing',
    'gentle',
    'relax',
    'relaxing',
    'peaceful',
    'bedtime',
    'sleep',
    'sleepy',
    'inspiring',
    'uplifting',
    'moral',
    'funny',
    'humorous',
    'wisdom',
    'kindness',
    'courage',
    'friendship',
    'patience',
    'adventure',
    'comforting',
    'mystery',
  ];
  const matchedMood = moodWords.find((w) => lower.includes(w));
  const rawTokens = tokenizeQuery(query).filter(
    (t) => !['english', 'hindi', 'kannada', 'audio', 'youtube', 'podcast'].includes(t),
  );
  const keywords = rawTokens.length > 0 ? rawTokens.slice(0, 6) : ['moral', 'story'];
  const core = keywords.slice(0, 4).join(' ');
  const langLabel = language === 'hi' ? 'hindi ' : language === 'kn' ? 'kannada ' : '';
  const searchQueries = Array.from(
    new Set(
      [
        `${langLabel}${core} story`.trim(),
        matchedMood ? `${langLabel}${matchedMood} audio story`.trim() : '',
        core !== 'moral story' ? `${langLabel}moral story ${keywords[0]}`.trim() : '',
      ].filter((q) => q.length >= 3),
    ),
  ).slice(0, 3);

  return {
    keywords,
    mood: matchedMood,
    language,
    maxDurationSeconds: duration.max,
    minDurationSeconds: duration.min,
    searchQueries: searchQueries.length > 0 ? searchQueries : [`${langLabel}moral story`.trim()],
    reasoning: `Smart local query refinement (${matchedMood ? `mood: ${matchedMood}, ` : ''}language: ${language.toUpperCase()}${duration.max ? `, ≤ ${Math.round(duration.max / 60)} min` : ''}).`,
  };
}

export function deduplicateCandidates(candidates: StoryCandidate[]): {
  items: StoryCandidate[];
  removed: number;
} {
  const map = new Map<string, StoryCandidate>();
  let removed = 0;
  for (const item of candidates) {
    const key = [
      normalizeText(item.title),
      item.language.toLowerCase().split(/[-_]/)[0],
      Math.round((item.durationSeconds || 0) / 30),
    ].join('|');
    const existing = map.get(key);
    if (!existing) {
      map.set(key, item);
      continue;
    }
    removed++;
    if (
      item.score > existing.score + 0.05 ||
      (Math.abs(item.score - existing.score) <= 0.05 &&
        candidatePriority(item) > candidatePriority(existing))
    ) {
      map.set(key, item);
    }
  }
  return { items: Array.from(map.values()), removed };
}

export function formatDurationCompact(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${String(mins % 60).padStart(2, '0')}m`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface StoryDiscoveryAPI {
  getConfig(): Promise<StoryDiscoveryConfig>;
  setConfig(config: Partial<StoryDiscoveryConfig>): Promise<StoryDiscoveryConfig>;
  search(request: StorySearchRequest): Promise<StorySearchResponse>;
  cancelSearch(requestId: string): Promise<void>;
  pinStory(candidate: StoryCandidate): Promise<StoryCandidate>;
  unpinStory(storyId: string): Promise<boolean>;
  removeCached(storyId: string): Promise<boolean>;
  clearCache(includePinned?: boolean): Promise<StoryCacheStats>;
  cacheStats(): Promise<StoryCacheStats>;
  listCached(): Promise<StoryCacheEntry[]>;
  history(limit?: number): Promise<StoryHistoryEntry[]>;
  saveHistory(
    entry: Omit<StoryHistoryEntry, 'playCount' | 'lastPlayedAt'>,
  ): Promise<StoryHistoryEntry[]>;
  clearHistory(): Promise<void>;
  fetchTranscript(candidate: StoryCandidate): Promise<string[]>;
  telemetry(): Promise<StoryTelemetrySummary>;
  getSecretsStatus(): Promise<StorySecretsStatus>;
  saveCredentials(input: StoryCredentialsInput): Promise<StorySecretsStatus>;
  clearCredentials(): Promise<StorySecretsStatus>;
  testLlm(): Promise<{ ok: boolean; message: string }>;
  openYoutube(videoId: string): Promise<boolean>;
}
