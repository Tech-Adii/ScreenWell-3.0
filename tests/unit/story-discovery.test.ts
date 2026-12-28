import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../../data/store';
import {
  StoryCacheManager,
  hasValidAudioHeader,
  sanitizeCacheFilename,
} from '../../main/story-cache';
import { StoryDiscoveryEngine } from '../../main/story-engine';
import { StoryLlmClient } from '../../main/story-llm';
import { StoryProviders, type FetchLike } from '../../main/story-providers';
import { StorySecretsManager } from '../../main/story-secrets';
import {
  analyzeQueryLocally,
  deduplicateCandidates,
  detectComplexQuery,
  isAuthorizedLicense,
  parseDurationHint,
  validateExternalHttpsUrl,
  validatePlaybackUrl,
  validateYoutubeUrl,
  type StoryCandidate,
} from '../../shared/story-discovery';

const tempDirs: string[] = [];
function makeTempEnv() {
  const dir = mkdtempSync(path.join(tmpdir(), 'screenwell-story-test-'));
  tempDirs.push(dir);
  const store = new Store(path.join(dir, 'test.sqlite'));
  const cache = new StoryCacheManager(path.join(dir, 'story-cache'), store.stories);
  return { dir, store, cache };
}

function makeFakeOgg(size = 2048, seed = 1): Uint8Array {
  const buf = new Uint8Array(size);
  buf[0] = 'O'.charCodeAt(0);
  buf[1] = 'g'.charCodeAt(0);
  buf[2] = 'g'.charCodeAt(0);
  buf[3] = 'S'.charCodeAt(0);
  for (let i = 4; i < size; i++) buf[i] = (i + seed) % 251;
  return buf;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('Security: URL, host, license & filename validation', () => {
  it('accepts only authorized HTTPS public-domain hosts and blocks SSRF/invalid schemes', () => {
    expect(validatePlaybackUrl('https://librivox.org/api/feed/audiobooks/')).toBeTruthy();
    expect(validatePlaybackUrl('https://archive.org/download/tale1/story.mp3')).toBeTruthy();
    expect(validatePlaybackUrl('https://ia800100.us.archive.org/12/items/x/y.mp3')).toBeTruthy();
    expect(validatePlaybackUrl('https://www.gutenberg.org/files/1234/1234-0.txt')).toBeTruthy();

    // Reject insecure, fabricated, private, credentialed, or unauthorized URLs
    expect(validatePlaybackUrl('http://archive.org/download/tale/a.mp3')).toBeNull();
    expect(validatePlaybackUrl('javascript:alert(1)')).toBeNull();
    expect(validatePlaybackUrl('file:///etc/passwd')).toBeNull();
    expect(validatePlaybackUrl('https://user:pass@archive.org/a.mp3')).toBeNull();
    expect(validatePlaybackUrl('https://127.0.0.1/secret.mp3')).toBeNull();
    expect(validatePlaybackUrl('https://localhost:8080/a.mp3')).toBeNull();
    expect(validatePlaybackUrl('https://169.254.169.254/latest/meta-data')).toBeNull();
    expect(validatePlaybackUrl('https://evil-story-site.example.com/fake.mp3')).toBeNull();
    expect(validatePlaybackUrl('https://archive.org:9443/a.mp3')).toBeNull();
  });

  it('validates licenses and rejects restricted/proprietary content', () => {
    expect(isAuthorizedLicense('Public Domain', 'archive')).toBe(true);
    expect(isAuthorizedLicense('https://creativecommons.org/licenses/by/4.0/', 'archive')).toBe(
      true,
    );
    expect(isAuthorizedLicense('LibriVox Public Domain', 'librivox')).toBe(true);
    expect(isAuthorizedLicense('All rights reserved', 'archive')).toBe(false);
    expect(isAuthorizedLicense('Proprietary', 'librivox')).toBe(false);
    expect(isAuthorizedLicense('CC-BY-NC-4.0', 'archive')).toBe(false);
    expect(isAuthorizedLicense('', 'archive')).toBe(false);
  });

  it('sanitizes cache filenames against path traversal', () => {
    const safe = sanitizeCacheFilename('../../etc/passwd?foo=bar', '.ogg');
    expect(safe).not.toContain('..');
    expect(safe).not.toContain('/');
    expect(safe).not.toContain('\\');
    expect(safe.endsWith('.ogg')).toBe(true);
  });

  it('validates audio magic headers', () => {
    expect(hasValidAudioHeader(makeFakeOgg(64), '.ogg')).toBe(true);
    expect(hasValidAudioHeader(new TextEncoder().encode('not-an-audio-file-at-all'), '.ogg')).toBe(
      false,
    );
    const fakeMp3 = new Uint8Array(64);
    fakeMp3.set([0x49, 0x44, 0x33, 0x03]); // ID3
    expect(hasValidAudioHeader(fakeMp3, '.mp3')).toBe(true);
  });
});

describe('Hybrid 3-tier discovery pipeline', () => {
  it('Path 1: local cache hit resolves immediately with 0 API and 0 LLM calls', async () => {
    const { store, cache } = makeTempEnv();
    const fetchSpy = vi.fn<FetchLike>(async () => {
      throw new Error('Network should NOT be called on local hit');
    });
    const engine = new StoryDiscoveryEngine({
      store: store.stories,
      cache,
      providers: new StoryProviders({ fetchImpl: fetchSpy }),
      llm: new StoryLlmClient({
        endpointUrl: 'https://llm.example.com/v1/chat',
        apiKey: 'sk-test',
        fetchImpl: fetchSpy,
      }),
      isOnline: () => true,
    });
    engine.setConfig({ onlineSearchEnabled: true, llmFallbackEnabled: true });

    const res = await engine.search({
      query: 'clockmaker',
      language: 'en',
      category: 'any',
    });

    expect(res.metrics.pathUsed).toBe('local-cache');
    expect(res.metrics.networkRequests).toBe(0);
    expect(res.metrics.llmInvocations).toBe(0);
    expect(res.metrics.latencyMs).toBeLessThan(500);
    expect(res.results.length).toBeGreaterThan(0);
    expect(res.results[0].title).toContain('Clockmaker');
    expect(fetchSpy).not.toHaveBeenCalled();
    store.close();
  });

  it('keeps local searches private and refuses forced network requests without permission', async () => {
    const { store, cache } = makeTempEnv();
    const fetchSpy = vi.fn<FetchLike>(async () => {
      throw new Error('Unexpected network call');
    });
    const engine = new StoryDiscoveryEngine({
      store: store.stories,
      cache,
      providers: new StoryProviders({ fetchImpl: fetchSpy }),
      llm: new StoryLlmClient({
        endpointUrl: 'https://llm.example.com/v1/chat',
        apiKey: 'test',
        fetchImpl: fetchSpy,
      }),
      isOnline: () => true,
    });
    const request = {
      query: 'unmatched bedtime story for 7 minutes',
      language: 'en',
      category: 'any',
    } as const;
    engine.setConfig({ onlineSearchEnabled: false, llmFallbackEnabled: true });
    await engine.search({ ...request, forceOnline: true });
    await engine.search({ ...request, forceLlm: true });
    expect((await engine.testLlm()).ok).toBe(false);
    engine.setConfig({ onlineSearchEnabled: true });
    await engine.search({ ...request, offlineOnly: true });
    engine.setConfig({ featureEnabled: false });
    await engine.search({ ...request, forceLlm: true });
    expect(fetchSpy).not.toHaveBeenCalled();
    store.close();
  });

  it('Path 2: cache miss with successful direct API search makes 0 LLM calls', async () => {
    const { store, cache } = makeTempEnv();
    const fetchSpy = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      if (url.includes('librivox.org')) {
        return jsonResponse({
          books: [
            {
              id: '9001',
              title: 'Zephyr Mountain Tales',
              description: 'A public domain classic story about Zephyr mountain.',
              language: 'English',
              totaltimesecs: 150,
              sections: [
                {
                  listen_url: 'https://archive.org/download/zephyr9001/zephyr.mp3',
                  playtime: '150',
                },
              ],
              genres: [{ name: 'Short Stories' }],
            },
            {
              id: '9002',
              title: 'Fabricated Bad Host',
              description: 'Zephyr mountain malicious link',
              language: 'English',
              sections: [{ listen_url: 'https://evil.example.org/malware.mp3', playtime: '120' }],
            },
          ],
        });
      }
      if (url.includes('archive.org')) {
        return jsonResponse({
          response: {
            docs: [
              {
                identifier: 'zephyr-bad-license',
                title: 'Zephyr Restricted Story',
                licenseurl: 'https://example.com/all-rights-reserved',
                language: 'English',
                length: '180',
              },
            ],
          },
        });
      }
      if (url.includes('gutendex.com') || url.includes('itunes.apple.com')) {
        return jsonResponse({ results: [] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    const llmFetch = vi.fn<FetchLike>(async () => {
      throw new Error('LLM must NOT be called when direct API succeeds');
    });

    const engine = new StoryDiscoveryEngine({
      store: store.stories,
      cache,
      providers: new StoryProviders({ fetchImpl: fetchSpy }),
      llm: new StoryLlmClient({
        endpointUrl: 'https://llm.example.com/v1/chat',
        apiKey: 'sk-test',
        fetchImpl: llmFetch,
      }),
      isOnline: () => true,
    });
    engine.setConfig({ onlineSearchEnabled: true, llmFallbackEnabled: true });

    try {
      const res = await engine.search({
        query: 'zephyr mountain',
        language: 'en',
        category: 'any',
      });

      expect(res.metrics.pathUsed).toBe('direct-api');
      expect(res.metrics.networkRequests).toBe(4);
      expect(res.metrics.llmInvocations).toBe(0);
      expect(res.metrics.rejectedInvalidUrls).toBeGreaterThanOrEqual(1);
      expect(res.metrics.rejectedLicenses).toBeGreaterThanOrEqual(1);
      expect(res.results[0].id).toBe('librivox-9001');
      expect(res.results.some((r) => r.id === 'librivox-9002')).toBe(false);
      expect(llmFetch).not.toHaveBeenCalled();
    } finally {
      store.close();
    }
  });

  it('Path 3: cache miss + poor direct search escalates to LLM fallback and discards hallucinated IDs', async () => {
    const { store, cache } = makeTempEnv();
    const providerFetch = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      if (url.includes('librivox.org') && url.toLowerCase().includes('lantern')) {
        return jsonResponse({
          books: [
            {
              id: '777',
              title: 'The Quiet Lantern',
              description: 'A calming bedtime tale about courage in gentle rain.',
              language: 'English',
              totaltimesecs: 165,
              sections: [
                {
                  listen_url: 'https://archive.org/download/quietlantern777/lantern.mp3',
                  playtime: '165',
                },
              ],
            },
          ],
        });
      }
      if (url.includes('librivox.org')) return jsonResponse({ books: [] });
      if (url.includes('archive.org')) return jsonResponse({ response: { docs: [] } });
      return jsonResponse({ results: [] });
    });

    let llmCalls = 0;
    const llmFetch = vi.fn<FetchLike>(async (_input, init) => {
      llmCalls++;
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        messages: Array<{ content: string }>;
      };
      // Ensure zero personal info leaks to LLM
      expect(payload.messages[1].content).not.toContain('profilePhoto');
      expect(payload.messages[1].content).not.toContain('screenwell.sqlite');

      if (llmCalls === 1) {
        return jsonResponse({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  keywords: ['lantern', 'courage', 'calm'],
                  mood: 'calm',
                  language: 'en',
                  maxDurationSeconds: 240,
                  searchQueries: ['quiet lantern'],
                  reasoning: 'Matched calming bedtime courage request to lantern tales.',
                }),
              },
            },
          ],
        });
      }
      return jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                // Include a hallucinated ID that MUST be filtered out!
                rankedIds: ['hallucinated-99999', 'librivox-777'],
                bestReason: 'Best fit for calm courage under 4 minutes.',
              }),
            },
          },
        ],
      });
    });

    const engine = new StoryDiscoveryEngine({
      store: store.stories,
      cache,
      providers: new StoryProviders({ fetchImpl: providerFetch }),
      llm: new StoryLlmClient({
        endpointUrl: 'https://llm.example.com/v1/chat',
        apiKey: 'sk-test-only',
        fetchImpl: llmFetch,
      }),
      isOnline: () => true,
    });
    engine.setConfig({ onlineSearchEnabled: true, llmFallbackEnabled: true });

    const res = await engine.search({
      query: 'calming bedtime story about courage under 4 minutes in english',
      language: 'en',
      category: 'any',
    });

    expect(
      detectComplexQuery('calming bedtime story about courage under 4 minutes in english'),
    ).toBe(true);
    expect(res.metrics.pathUsed).toBe('llm-fallback');
    expect(res.metrics.llmInvocations).toBe(2);
    expect(res.results.some((r) => r.id === 'hallucinated-99999')).toBe(false);
    expect(res.results[0].id).toBe('librivox-777');
    expect(res.results[0].matchReasons).toContain('AI ranked');
    expect(res.extractedParams?.mood).toBe('calm');
    store.close();
  });

  it('gracefully handles complete offline operation, API errors, and malformed LLM JSON', async () => {
    const { store, cache } = makeTempEnv();

    // 1. Offline
    const offlineEngine = new StoryDiscoveryEngine({
      store: store.stories,
      cache,
      isOnline: () => false,
    });
    offlineEngine.setConfig({ onlineSearchEnabled: true, llmFallbackEnabled: true });
    const offRes = await offlineEngine.search({
      query: 'xyznonexistentquantumtale',
      language: 'en',
      category: 'any',
    });
    expect(offRes.offline).toBe(true);
    expect(offRes.metrics.networkRequests).toBe(0);
    expect(offRes.metrics.llmInvocations).toBe(0);
    expect(offRes.metrics.pathUsed).toBe('offline-fallback');

    // 2. Failing API + malformed LLM JSON
    const failingFetch: FetchLike = async () => new Response('Server error', { status: 500 });
    const badLlmFetch: FetchLike = async () =>
      jsonResponse({ choices: [{ message: { content: 'not valid json {{{' } }] });

    const resilientEngine = new StoryDiscoveryEngine({
      store: store.stories,
      cache,
      providers: new StoryProviders({ fetchImpl: failingFetch, timeoutMs: 300 }),
      llm: new StoryLlmClient({
        endpointUrl: 'https://llm.example.com/v1/chat',
        apiKey: 'sk-test',
        fetchImpl: badLlmFetch,
        timeoutMs: 300,
      }),
      isOnline: () => true,
    });
    resilientEngine.setConfig({ onlineSearchEnabled: true, llmFallbackEnabled: true });
    const failRes = await resilientEngine.search({
      query: 'calming obscure fable under 3 minutes',
      language: 'en',
      category: 'any',
    });
    expect(failRes.notice).toBeTruthy();
    expect(failRes.metrics.pathUsed).toBe('offline-fallback');
    store.close();
  });

  it('deduplicates concurrent identical requests and duplicate candidates across sources', async () => {
    const { store, cache } = makeTempEnv();
    let hits = 0;
    const fetchSpy: FetchLike = async (input) => {
      hits++;
      await new Promise((r) => setTimeout(r, 40));
      const url = String(input);
      if (url.includes('librivox.org')) {
        return jsonResponse({
          books: [
            {
              id: '501',
              title: 'Cobalt Nebula Song',
              language: 'English',
              totaltimesecs: 120,
              sections: [
                { listen_url: 'https://archive.org/download/cns/cns.mp3', playtime: '120' },
              ],
            },
          ],
        });
      }
      return jsonResponse({ response: { docs: [] }, results: [] });
    };

    const engine = new StoryDiscoveryEngine({
      store: store.stories,
      cache,
      providers: new StoryProviders({ fetchImpl: fetchSpy }),
      isOnline: () => true,
    });
    engine.setConfig({ onlineSearchEnabled: true });

    try {
      const [a, b] = await Promise.all([
        engine.search({ query: 'cobalt nebula', language: 'en', category: 'any' }),
        engine.search({ query: 'cobalt nebula', language: 'en', category: 'any' }),
      ]);
      expect(a.results[0].id).toBe(b.results[0].id);
      // 4 provider endpoints called ONCE total across both concurrent requests
      expect(hits).toBe(4);
    } finally {
      store.close();
    }

    const dupSample: StoryCandidate[] = [
      {
        id: 'api-1',
        title: 'The Clockmaker’s Kite',
        description: '',
        category: 'moral',
        language: 'en',
        durationSeconds: 122,
        source: 'LibriVox',
        sourceId: 'librivox',
        sourceType: 'direct-api',
        playbackKind: 'stream-audio',
        license: 'Public Domain',
        verified: true,
        cached: false,
        pinned: false,
        score: 0.8,
        matchReasons: [],
        tags: [],
      },
      {
        id: 'the-clockmaker',
        title: "The Clockmaker's Kite",
        description: '',
        category: 'moral',
        language: 'en',
        durationSeconds: 122,
        source: 'ScreenWell Library',
        sourceId: 'bundled',
        sourceType: 'bundled',
        playbackKind: 'local-audio',
        license: 'ScreenWell Bundled',
        verified: true,
        cached: true,
        pinned: true,
        score: 0.82,
        matchReasons: [],
        tags: [],
      },
    ];
    const deduped = deduplicateCandidates(dupSample);
    expect(deduped.removed).toBe(1);
    expect(deduped.items[0].id).toBe('the-clockmaker');
  });
});

describe('LRU Cache, Pin Protection, Corruption Detection & Range Streaming', () => {
  it('evicts oldest unpinned entries under limit while protecting pinned downloads', async () => {
    const { store, cache } = makeTempEnv();
    const limitBytes = 5000;
    const base = (id: string): StoryCandidate => ({
      id,
      title: `Story ${id}`,
      description: 'Test',
      category: 'moral',
      language: 'en',
      durationSeconds: 60,
      source: 'LibriVox',
      sourceId: 'librivox',
      sourceType: 'direct-api',
      playbackKind: 'local-audio',
      license: 'Public Domain',
      verified: true,
      cached: false,
      pinned: false,
      score: 1,
      matchReasons: [],
      tags: [],
    });

    await cache.storeAudio(base('pinned-1'), makeFakeOgg(2200, 1), '.ogg', true, limitBytes);
    await cache.storeAudio(base('lru-old'), makeFakeOgg(2200, 2), '.ogg', false, limitBytes);
    await new Promise((r) => setTimeout(r, 10));
    await cache.storeAudio(base('lru-mid'), makeFakeOgg(2200, 3), '.ogg', false, limitBytes);
    await new Promise((r) => setTimeout(r, 10));
    // Touch lru-old so lru-mid becomes oldest evictable!
    store.stories.touchCacheEntry('lru-old', Date.now() + 500);
    await cache.storeAudio(base('lru-new'), makeFakeOgg(2200, 4), '.ogg', false, limitBytes);

    expect(store.stories.getCacheEntry('pinned-1')?.pinned).toBe(true);
    expect(store.stories.getCacheEntry('lru-mid')).toBeNull();
    expect(store.stories.getCacheEntry('lru-old')).not.toBeNull();
    expect(store.stories.getCacheEntry('lru-new')).not.toBeNull();

    const stats = cache.stats(limitBytes);
    expect(stats.pinnedItems).toBe(1);
    expect(stats.evictableBytes).toBeLessThanOrEqual(limitBytes);
    const expiry = store.stories.getCacheEntry('lru-new')!.createdAt + 30 * 86400000;
    await cache.removeExpired(expiry - 1);
    expect(store.stories.getCacheEntry('lru-new')).not.toBeNull();
    await cache.removeExpired(expiry);
    expect(store.stories.getCacheEntry('lru-new')).toBeNull();
    expect(store.stories.getCacheEntry('pinned-1')).not.toBeNull();
    store.close();
  });

  it('detects and removes corrupted cache files and supports HTTP 206 Range streaming', async () => {
    const { store, cache } = makeTempEnv();
    const candidate: StoryCandidate = {
      id: 'corrupt-check',
      title: 'Range Test Story',
      description: 'Test',
      category: 'moral',
      language: 'en',
      durationSeconds: 30,
      source: 'LibriVox',
      sourceId: 'librivox',
      sourceType: 'direct-api',
      playbackKind: 'local-audio',
      license: 'Public Domain',
      verified: true,
      cached: false,
      pinned: false,
      score: 1,
      matchReasons: [],
      tags: [],
    };
    const entry = await cache.storeAudio(
      candidate,
      makeFakeOgg(1024, 9),
      '.ogg',
      false,
      1024 * 1024,
    );
    const fullPath = path.join(cache.cacheDir, entry.localFile!);
    expect(existsSync(fullPath)).toBe(true);

    // Valid range request
    const rangeRes = await cache.serveRequest(
      new Request(`screenwell://app/story-cache/${entry.localFile}`, {
        headers: { Range: 'bytes=0-127' },
      }),
    );
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get('Content-Range')).toBe('bytes 0-127/1024');
    expect((await rangeRes.arrayBuffer()).byteLength).toBe(128);

    // Path traversal blocked
    const travRes = await cache.serveRequest(
      new Request('screenwell://app/story-cache/..%2Ftest.sqlite'),
    );
    expect(travRes.status).toBe(404);

    // Corrupt file on disk -> auto-detected & cleaned
    writeFileSync(fullPath, 'corrupted-bytes-12345');
    const valid = await cache.listValidCandidates();
    expect(valid).toHaveLength(0);
    expect(store.stories.getCacheEntry('corrupt-check')).toBeNull();
    expect(cache.stats(1024 * 1024).corruptedCleaned).toBe(1);
    store.close();
  });

  it('persists listening history and playback position across database reopen', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'screenwell-hist-'));
    tempDirs.push(dir);
    const dbPath = path.join(dir, 'hist.sqlite');
    let s = new Store(dbPath);
    s.stories.saveHistory({
      storyId: 'the-clockmaker',
      title: 'The Clockmaker’s Kite',
      language: 'en',
      category: 'moral',
      source: 'ScreenWell Library',
      positionSeconds: 48,
      durationSeconds: 122,
      completed: false,
      playbackKind: 'local-audio',
    });
    s.close();

    s = new Store(dbPath);
    const list = s.stories.getHistory(10);
    expect(list).toHaveLength(1);
    expect(list[0].positionSeconds).toBe(48);
    expect(list[0].completed).toBe(false);
    s.stories.clearHistory();
    expect(s.stories.getHistory(10)).toHaveLength(0);
    s.close();
  });
});

describe('Duration hint parser & real latency/memory benchmark', () => {
  it('parses natural-language duration hints accurately', () => {
    expect(parseDurationHint('short story under 2 minutes')).toEqual({ max: 120 });
    expect(parseDurationHint('quick break tale')).toEqual({ max: 90 });
    expect(parseDurationHint('over 5 minutes bedtime')).toEqual({ min: 300 });
    expect(parseDurationHint('Play a 10-minute bedtime story about space.')).toEqual({
      min: 390,
      max: 810,
    });
    expect(detectComplexQuery('Play a 10-minute bedtime story about space.')).toBe(true);
    const spaceParams = analyzeQueryLocally('Play a 10-minute bedtime story about space.', 'en');
    expect(spaceParams.keywords).toContain('space');
    expect(spaceParams.mood).toBe('bedtime');
    expect(spaceParams.minDurationSeconds).toBe(390);
    expect(spaceParams.maxDurationSeconds).toBe(810);
  });

  it('benchmarks local cold, local warm, direct API, and LLM-fallback paths', async () => {
    const { store, cache } = makeTempEnv();
    const memBefore = process.memoryUsage().heapUsed;

    const mockDirect: FetchLike = async (input) => {
      const url = String(input);
      if (url.includes('librivox.org')) {
        return jsonResponse({
          books: [
            {
              id: 'b1',
              title: 'Bench Star Tale',
              language: 'English',
              totaltimesecs: 90,
              sections: [{ listen_url: 'https://archive.org/download/b1/b1.mp3', playtime: '90' }],
            },
          ],
        });
      }
      return jsonResponse({ response: { docs: [] }, results: [] });
    };
    const mockLlm: FetchLike = async () =>
      jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                keywords: ['bench', 'star'],
                searchQueries: ['bench star'],
                reasoning: 'Benchmark match',
              }),
            },
          },
        ],
      });

    const engine = new StoryDiscoveryEngine({
      store: store.stories,
      cache,
      providers: new StoryProviders({ fetchImpl: mockDirect }),
      llm: new StoryLlmClient({
        endpointUrl: 'https://llm.example.com/v1/chat',
        apiKey: 'k',
        fetchImpl: mockLlm,
      }),
      isOnline: () => true,
    });
    engine.setConfig({ onlineSearchEnabled: true, llmFallbackEnabled: true });

    const coldLocal = await engine.search({ query: 'clockmaker', language: 'en', category: 'any' });
    const warmLocal = await engine.search({ query: 'clockmaker', language: 'en', category: 'any' });
    const directRes = await engine.search({ query: 'bench star', language: 'en', category: 'any' });
    const llmRes = await engine.search({
      query: 'calming reflective tale about stars under 2 minutes',
      language: 'en',
      category: 'any',
    });

    const memAfter = process.memoryUsage().heapUsed;
    console.log(
      'BENCHMARK_RESULTS',
      JSON.stringify({
        coldLocalMs: coldLocal.metrics.latencyMs,
        warmLocalMs: warmLocal.metrics.latencyMs,
        directApiMs: directRes.metrics.latencyMs,
        llmFallbackMs: llmRes.metrics.latencyMs,
        heapDeltaKb: Number(((memAfter - memBefore) / 1024).toFixed(1)),
      }),
    );

    expect(coldLocal.metrics.latencyMs).toBeLessThan(500);
    expect(warmLocal.metrics.latencyMs).toBeLessThan(50);
    expect(directRes.metrics.latencyMs).toBeLessThan(3000);
    expect(llmRes.metrics.latencyMs).toBeLessThan(10000);
    store.close();
  });

  it('supports Podcasts MP3, Archive metadata resolution, YouTube API v3, Gemini LLM, and encrypted secrets', async () => {
    const { dir, store } = makeTempEnv();

    // 1. URL validators
    expect(
      validateExternalHttpsUrl('https://d3ctxlq1ktw2nl.cloudfront.net/story.mp3'),
    ).toBeTruthy();
    expect(validateExternalHttpsUrl('http://d3ctxlq1ktw2nl.cloudfront.net/story.mp3')).toBeNull();
    expect(validateExternalHttpsUrl('https://127.0.0.1/story.mp3')).toBeNull();
    expect(validateYoutubeUrl('dQw4w9WgXcQ')).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(validateYoutubeUrl('bad;id')).toBeNull();

    // 2. Encrypted secrets manager never exposes plaintext keys in status
    const mockSafeStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (text: string) =>
        Buffer.from(Buffer.from(text, 'utf8').toString('base64'), 'utf8'),
      decryptString: (buf: Buffer) => Buffer.from(buf.toString('utf8'), 'base64').toString('utf8'),
    };
    const secrets = new StorySecretsManager({
      filePath: path.join(dir, 'story-secrets.bin'),
      safeStorage: mockSafeStorage,
    });
    const saved = secrets.save({
      llmProvider: 'gemini',
      llmApiKey: 'AIzaSyFakeTestKey123456',
      youtubeApiKey: 'AIzaSyFakeYoutubeKey999',
    });
    expect(() => secrets.save({ llmEndpointUrl: 'https://example.com/chat' })).toThrow(
      /matching API key/,
    );
    expect(saved.llmConfigured).toBe(true);
    expect(saved.youtubeConfigured).toBe(true);
    expect(saved.storageMode).toBe('safeStorage');
    expect(JSON.stringify(saved)).not.toContain('AIzaSyFakeTestKey123456');
    expect(JSON.stringify(saved)).not.toContain('AIzaSyFakeYoutubeKey999');

    // 3. Providers: Podcasts + Archive /metadata + LibriVox 404 + YouTube Data API v3
    const providerFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.includes('itunes.apple.com')) {
        return jsonResponse({
          results: [
            {
              trackId: 888123,
              trackName: 'Gentle Rain Story | Bedtime Stories',
              collectionName: 'Quiet Night Stories',
              description: 'A relaxing audio bedtime tale.',
              trackTimeMillis: 195000,
              episodeUrl: 'https://anchor.fm/s/test/podcast/play/123/rain.mp3',
              episodeFileExtension: 'mp3',
            },
          ],
        });
      }
      if (url.includes('librivox.org')) return new Response('Not Found', { status: 404 });
      if (url.includes('archive.org/advancedsearch.php')) {
        return jsonResponse({
          response: {
            docs: [
              {
                identifier: 'arch-rain-1',
                title: 'Archive Rain Fable',
                licenseurl: 'https://creativecommons.org/publicdomain/mark/1.0/',
                language: 'English',
              },
            ],
          },
        });
      }
      if (url.includes('archive.org/metadata/arch-rain-1/files')) {
        return jsonResponse({
          result: [{ name: 'rain-fable.mp3', length: '142.5', size: '1234567' }],
        });
      }
      if (url.includes('googleapis.com/youtube/v3/search')) {
        return jsonResponse({
          items: [
            {
              id: { videoId: 'AbCdEf12345' },
              snippet: {
                title: 'Peaceful Rain Audio Story',
                description: 'Relaxing audio story',
                channelTitle: 'Calm Tales',
              },
            },
          ],
        });
      }
      if (url.includes('googleapis.com/youtube/v3/videos')) {
        return jsonResponse({
          items: [{ id: 'AbCdEf12345', contentDetails: { duration: 'PT4M15S' } }],
        });
      }
      return jsonResponse({ results: [] });
    };

    const providers = new StoryProviders({ fetchImpl: providerFetch });
    const searchRes = await providers.searchAll('rain', 'en', new AbortController().signal, {
      youtubeEnabled: true,
      youtubeApiKey: 'AIzaSyFakeYoutubeKey999',
    });

    const podcastItem = searchRes.candidates.find((c) => c.sourceId === 'podcasts');
    const archiveItem = searchRes.candidates.find((c) => c.sourceId === 'archive');
    const youtubeItem = searchRes.candidates.find((c) => c.sourceId === 'youtube');
    expect(podcastItem?.remoteUrl).toBe('https://anchor.fm/s/test/podcast/play/123/rain.mp3');
    expect(providers.isVerifiedStreamUrl(podcastItem?.remoteUrl)).toBe(true);
    expect(archiveItem?.remoteUrl).toBe('https://archive.org/download/arch-rain-1/rain-fable.mp3');
    expect(archiveItem?.durationSeconds).toBe(143);
    expect(youtubeItem?.youtubeUrl).toBe('https://www.youtube.com/watch?v=AbCdEf12345');
    expect(youtubeItem?.durationSeconds).toBe(255);
    expect(searchRes.errors).toHaveLength(0);

    // 4. Gemini native JSON format
    const geminiFetch: FetchLike = async (input) => {
      expect(String(input)).toContain('generativelanguage.googleapis.com');
      return jsonResponse({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    keywords: ['rain', 'calm'],
                    mood: 'calm',
                    language: 'en',
                    searchQueries: ['calm rain audio story'],
                    reasoning: 'Matched rain story request.',
                  }),
                },
              ],
            },
          },
        ],
      });
    };
    const geminiClient = new StoryLlmClient({ secrets, fetchImpl: geminiFetch });
    const testOut = await geminiClient.testConnection();
    expect(testOut.ok).toBe(true);
    expect(testOut.message).toContain('gemini');

    // 5. Zero-key local smart query refinement
    const localRefined = analyzeQueryLocally(
      'calm bedtime story about friendship under 5 minutes in hindi',
      'en',
    );
    expect(localRefined.language).toBe('hi');
    expect(localRefined.mood).toBe('calm');
    expect(localRefined.maxDurationSeconds).toBe(300);
    expect(localRefined.searchQueries.length).toBeGreaterThan(0);

    store.close();
  });
});
