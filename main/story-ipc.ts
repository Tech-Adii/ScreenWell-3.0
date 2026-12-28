import { shell } from 'electron';
import { z } from 'zod';
import {
  storyCredentialsSchema,
  storyDiscoveryConfigSchema,
  storySearchRequestSchema,
  validateExternalHttpsUrl,
  validatePlaybackUrl,
  validateYoutubeUrl,
  type StoryCandidate,
} from '../shared/story-discovery';
import type { StoryCacheManager } from './story-cache';
import type { StoryDiscoveryEngine } from './story-engine';

const candidateSchema: z.ZodType<StoryCandidate> = z.object({
  id: z.string().min(1).max(180),
  title: z.string().min(1).max(300),
  description: z.string().max(1000).default(''),
  category: z.string().max(60).default('moral'),
  language: z.string().min(2).max(12).default('en'),
  durationSeconds: z.number().min(0).max(86400).default(0),
  source: z.string().max(120).default(''),
  sourceId: z.enum(['bundled', 'librivox', 'archive', 'gutendex', 'podcasts', 'youtube', 'cache']),
  sourceType: z.enum(['bundled', 'cache', 'direct-api', 'llm-assisted']),
  playbackKind: z.enum(['local-audio', 'stream-audio', 'tts-text', 'youtube-external']),
  license: z.string().max(240).default(''),
  verified: z.boolean().default(false),
  cached: z.boolean().default(false),
  pinned: z.boolean().default(false),
  score: z.number().min(0).max(1).default(0),
  matchReasons: z.array(z.string().max(80)).max(20).default([]),
  tags: z.array(z.string().max(80)).max(20).default([]),
  localFile: z.string().max(500).optional(),
  remoteUrl: z.string().max(2048).optional(),
  textUrl: z.string().max(2048).optional(),
  youtubeVideoId: z.string().max(20).optional(),
  youtubeUrl: z.string().max(200).optional(),
  paragraphs: z.array(z.string().max(10000)).max(200).optional(),
  sizeBytes: z.number().min(0).optional(),
  contentHash: z.string().max(128).optional(),
  lastAccessedAt: z.number().min(0).optional(),
});

export function createStoryStreamProxy(engine: StoryDiscoveryEngine) {
  return async (request: Request): Promise<Response> => {
    try {
      const config = engine.getConfig();
      if (!config.featureEnabled || !config.onlineSearchEnabled) {
        return new Response('Online story streaming is disabled.', { status: 403 });
      }
      const reqUrl = new URL(request.url);
      const target = reqUrl.searchParams.get('url');
      // Only stream URLs either on allowlisted hosts OR explicitly returned by a verified provider search.
      const safeUrl =
        validatePlaybackUrl(target) ?? (engine.isVerifiedStreamUrl(target) ? target : null);
      if (!safeUrl) {
        return new Response('Blocked unauthorized stream URL.', { status: 403 });
      }

      const headers: Record<string, string> = {
        'User-Agent': 'ScreenWell-StoryDiscovery/3.5 (+audio-stories)',
      };
      const range = request.headers.get('Range');
      if (range && /^bytes=\d*-\d*$/.test(range)) headers.Range = range;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      let upstream: Response | null = null;
      let currentUrl = safeUrl;
      try {
        // Safely follow up to 4 HTTPS redirects (e.g., anchor.fm -> cloudfront CDN), blocking SSRF/private IPs.
        for (let hop = 0; hop <= 4; hop++) {
          upstream = await fetch(currentUrl, {
            method: 'GET',
            headers,
            signal: controller.signal,
            redirect: 'manual',
          });
          if (upstream.status >= 300 && upstream.status < 400) {
            const loc = upstream.headers.get('location');
            const nextUrl = loc
              ? validateExternalHttpsUrl(new URL(loc, currentUrl).toString())
              : null;
            if (!nextUrl) {
              return new Response('Blocked redirect to unauthorized URL.', { status: 403 });
            }
            currentUrl = nextUrl;
            continue;
          }
          break;
        }
      } finally {
        clearTimeout(timer);
      }

      if (!upstream || (!upstream.ok && upstream.status !== 206)) {
        return new Response('Upstream stream unavailable.', { status: 502 });
      }
      const contentType = (upstream.headers.get('content-type') ?? 'audio/mpeg').toLowerCase();
      if (!contentType.startsWith('audio/') && contentType !== 'application/octet-stream') {
        return new Response('Invalid media content type.', { status: 415 });
      }
      const outHeaders = new Headers({
        'Content-Type': contentType.startsWith('audio/') ? contentType : 'audio/mpeg',
        'Accept-Ranges': upstream.headers.get('accept-ranges') ?? 'bytes',
        'Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
      });
      const len = upstream.headers.get('content-length');
      const cr = upstream.headers.get('content-range');
      if (len) outHeaders.set('Content-Length', len);
      if (cr) outHeaders.set('Content-Range', cr);
      return new Response(upstream.body, {
        status: upstream.status === 206 ? 206 : 200,
        headers: outHeaders,
      });
    } catch {
      return new Response('Stream unavailable.', { status: 502 });
    }
  };
}

export function registerStoryDiscoveryIpc(
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void,
  engine: StoryDiscoveryEngine,
  _cache: StoryCacheManager,
) {
  void _cache;
  handle('story:config-get', () => engine.getConfig());
  handle('story:config-set', (value) =>
    engine.setConfig(storyDiscoveryConfigSchema.partial().parse(value)),
  );
  handle('story:search', (value) => engine.search(storySearchRequestSchema.parse(value)));
  handle('story:cancel-search', (value) => {
    engine.cancelSearch(z.string().min(1).max(80).parse(value));
  });
  handle('story:pin', (value) => engine.pinStory(candidateSchema.parse(value)));
  handle('story:unpin', (value) => engine.unpinStory(z.string().min(1).max(180).parse(value)));
  handle('story:cache-remove', (value) =>
    engine.removeCached(z.string().min(1).max(180).parse(value)),
  );
  handle('story:cache-clear', (value) => engine.clearCache(value === true));
  handle('story:cache-stats', () => engine.cacheStats());
  handle('story:cache-list', () => engine.listCached());
  handle('story:history-get', (value) =>
    engine.history(z.number().int().min(1).max(100).optional().parse(value)),
  );
  handle('story:history-save', (value) => engine.saveHistory(value));
  handle('story:history-clear', () => engine.clearHistory());
  handle('story:transcript', (value) => engine.fetchTranscript(candidateSchema.parse(value)));
  handle('story:telemetry', () => engine.telemetry());
  handle('story:secrets-status', () => engine.getSecretsStatus());
  handle('story:credentials-save', (value) =>
    engine.saveCredentials(storyCredentialsSchema.parse(value)),
  );
  handle('story:credentials-clear', () => engine.clearCredentials());
  handle('story:llm-test', () => engine.testLlm());
  handle('story:open-youtube', async (value) => {
    const cfg = engine.getConfig();
    if (!cfg.featureEnabled || !cfg.onlineSearchEnabled || !cfg.youtubeSearchEnabled)
      throw new Error('YouTube discovery is disabled.');
    const videoId = z.string().min(11).max(20).parse(value);
    const safeUrl = validateYoutubeUrl(videoId);
    if (!safeUrl) throw new Error('Invalid YouTube video ID.');
    await shell.openExternal(safeUrl);
    return true;
  });
}
