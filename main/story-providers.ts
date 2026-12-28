import {
  defaultAudioDownloadLimitBytes,
  defaultDirectTimeoutMs,
  defaultTextDownloadLimitBytes,
  isAuthorizedLicense,
  validateExternalHttpsUrl,
  validatePlaybackUrl,
  validateYoutubeUrl,
  validateYoutubeVideoId,
  type StoryCandidate,
} from '../shared/story-discovery';

const API_BASES = {
  librivox: 'https://librivox.org',
  archive: 'https://archive.org',
  gutendex: 'https://gutendex.com',
  itunes: 'https://itunes.apple.com',
  youtube: 'https://www.googleapis.com',
} as const;

const USER_AGENT = 'ScreenWell-StoryDiscovery/3.5 (+audio-stories)';
const MAX_VERIFIED_STREAM_URLS = 250;

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface ProviderSearchResult {
  candidates: StoryCandidate[];
  networkRequests: number;
  rejectedInvalidUrls: number;
  rejectedLicenses: number;
  errors: string[];
}

export interface ProviderSearchOptions {
  youtubeApiKey?: string;
  youtubeEnabled?: boolean;
}

function langNameForLibrivox(code: string): string {
  switch (code.toLowerCase().split(/[-_]/)[0]) {
    case 'hi':
      return 'Hindi';
    case 'kn':
      return 'Kannada';
    case 'en':
      return 'English';
    default:
      return '';
  }
}

function normalizeIsoLanguage(raw: string | undefined, fallback = 'en'): string {
  const lower = (raw ?? fallback).toLowerCase().trim();
  if (lower.startsWith('hin') || lower === 'hi') return 'hi';
  if (lower.startsWith('kan') || lower === 'kn') return 'kn';
  if (lower.startsWith('eng') || lower === 'en') return 'en';
  if (lower.length === 2) return lower;
  return lower.slice(0, 2) || fallback;
}

function stripHtml(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDurationSeconds(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
  if (typeof raw === 'string') {
    // ISO 8601 duration (YouTube: PT1H2M15S)
    const iso = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(raw.trim());
    if (iso) {
      return Number(iso[1] ?? 0) * 3600 + Number(iso[2] ?? 0) * 60 + Number(iso[3] ?? 0);
    }
    const parts = raw.split(':').map((p) => Number(p));
    if (parts.length === 3 && parts.every(Number.isFinite))
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2 && parts.every(Number.isFinite)) return parts[0] * 60 + parts[1];
    const num = Number(raw);
    if (Number.isFinite(num)) return Math.max(0, Math.round(num));
  }
  return 0;
}

function cleanPodcastTitle(raw: string): string {
  // Trim repetitive SEO pipe suffixes common in story podcasts while keeping meaningful title.
  const parts = raw
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);
  return (parts[0] || raw).slice(0, 140);
}

export class StoryProviders {
  private readonly fetchImpl: FetchLike;
  private readonly inFlight = new Map<string, Promise<Response>>();
  private readonly timeoutMs: number;
  private readonly verifiedStreams = new Set<string>();

  constructor(options: { fetchImpl?: FetchLike; timeoutMs?: number } = {}) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? defaultDirectTimeoutMs;
  }

  registerVerifiedStreamUrl(url: string) {
    if (this.verifiedStreams.size >= MAX_VERIFIED_STREAM_URLS) {
      const oldest = this.verifiedStreams.values().next().value;
      if (oldest) this.verifiedStreams.delete(oldest);
    }
    this.verifiedStreams.add(url);
  }

  isVerifiedStreamUrl(url: string | null | undefined): boolean {
    if (!url) return false;
    return this.verifiedStreams.has(url) && validateExternalHttpsUrl(url) !== null;
  }

  private async fetchWithRetry(url: URL, signal: AbortSignal, maxRetries = 1): Promise<Response> {
    const key = url.toString();
    const existing = this.inFlight.get(key);
    if (existing) return (await existing).clone();

    const run = async (): Promise<Response> => {
      let lastError: unknown;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        signal.throwIfAborted();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        const onAbort = () => controller.abort();
        signal.addEventListener('abort', onAbort, { once: true });
        try {
          const response = await this.fetchImpl(url.toString(), {
            method: 'GET',
            headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
            signal: controller.signal,
            redirect: 'manual',
          });
          if (response.status >= 300 && response.status < 400) {
            const loc = response.headers.get('location');
            const safeLoc = validatePlaybackUrl(loc);
            if (!safeLoc) throw new Error('Blocked redirect to unauthorized host.');
            return await this.fetchImpl(safeLoc, {
              method: 'GET',
              headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
              signal: controller.signal,
            });
          }
          if ((response.status === 429 || response.status >= 500) && attempt < maxRetries) {
            await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
            continue;
          }
          return response;
        } catch (error) {
          lastError = error;
          if (signal.aborted || attempt >= maxRetries) break;
          await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
        } finally {
          clearTimeout(timer);
          signal.removeEventListener('abort', onAbort);
        }
      }
      throw lastError ?? new Error('Request failed');
    };

    const promise = run();
    this.inFlight.set(key, promise);
    try {
      const response = await promise;
      return response.clone();
    } finally {
      this.inFlight.delete(key);
    }
  }

  async searchAll(
    query: string,
    language: string,
    signal: AbortSignal,
    options: ProviderSearchOptions = {},
  ): Promise<ProviderSearchResult> {
    const cleanQuery = query.trim();
    if (!cleanQuery) {
      return {
        candidates: [],
        networkRequests: 0,
        rejectedInvalidUrls: 0,
        rejectedLicenses: 0,
        errors: [],
      };
    }

    const tasks: Array<Promise<ProviderSearchResult>> = [
      this.searchPodcasts(cleanQuery, language, signal),
      this.searchLibriVox(cleanQuery, language, signal),
      this.searchInternetArchive(cleanQuery, language, signal),
      this.searchGutendex(cleanQuery, language, signal),
    ];

    if (options.youtubeEnabled && options.youtubeApiKey) {
      tasks.push(this.searchYouTube(cleanQuery, language, signal, options.youtubeApiKey));
    }

    const settled = await Promise.allSettled(tasks);
    const merged: ProviderSearchResult = {
      candidates: [],
      networkRequests: 0,
      rejectedInvalidUrls: 0,
      rejectedLicenses: 0,
      errors: [],
    };
    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        merged.candidates.push(...outcome.value.candidates);
        merged.networkRequests += outcome.value.networkRequests;
        merged.rejectedInvalidUrls += outcome.value.rejectedInvalidUrls;
        merged.rejectedLicenses += outcome.value.rejectedLicenses;
        merged.errors.push(...outcome.value.errors);
      } else {
        merged.errors.push(
          outcome.reason instanceof Error ? outcome.reason.message : 'Provider unavailable',
        );
      }
    }
    return merged;
  }

  /** Zero-key Apple Podcasts / iTunes Search API returning real direct MP3/M4A audio story episodes. */
  async searchPodcasts(
    query: string,
    language: string,
    signal: AbortSignal,
  ): Promise<ProviderSearchResult> {
    const out: ProviderSearchResult = {
      candidates: [],
      networkRequests: 1,
      rejectedInvalidUrls: 0,
      rejectedLicenses: 0,
      errors: [],
    };
    try {
      const lower = query.toLowerCase();
      const langPrefix =
        language === 'hi' && !lower.includes('hindi')
          ? 'hindi '
          : language === 'kn' && !lower.includes('kannada')
            ? 'kannada '
            : '';
      const storySuffix = /\b(story|stories|tale|fable|audiobook)\b/i.test(query) ? '' : ' story';
      const term = `${langPrefix}${query}${storySuffix}`.trim();

      const url = new URL('/search', API_BASES.itunes);
      url.searchParams.set('media', 'podcast');
      url.searchParams.set('entity', 'podcastEpisode');
      url.searchParams.set('limit', '10');
      url.searchParams.set('country', language === 'hi' || language === 'kn' ? 'IN' : 'US');
      url.searchParams.set('term', term);

      const res = await this.fetchWithRetry(url, signal);
      if (!res.ok) {
        out.errors.push(`Podcasts returned ${res.status}`);
        return out;
      }
      const data = (await res.json()) as {
        results?: Array<{
          trackId?: number;
          trackName?: string;
          collectionName?: string;
          description?: string;
          shortDescription?: string;
          trackTimeMillis?: number;
          episodeUrl?: string;
          episodeContentType?: string;
          episodeFileExtension?: string;
          genres?: Array<{ name?: string } | string>;
        }>;
      };
      for (const item of data.results ?? []) {
        if (!item.trackId || !item.trackName || !item.episodeUrl) continue;
        const ext = (item.episodeFileExtension ?? '').toLowerCase();
        if (ext && !['mp3', 'm4a', 'ogg', 'opus', 'wav'].includes(ext)) continue;
        const validUrl = validateExternalHttpsUrl(item.episodeUrl);
        if (!validUrl) {
          out.rejectedInvalidUrls++;
          continue;
        }
        this.registerVerifiedStreamUrl(validUrl);
        const durationSeconds = item.trackTimeMillis
          ? Math.max(10, Math.round(item.trackTimeMillis / 1000))
          : 0;
        const showName = stripHtml(item.collectionName) || 'Audio Story Podcast';
        const genreTags = (item.genres ?? [])
          .map((g) => (typeof g === 'string' ? g : (g.name ?? '')))
          .filter(Boolean)
          .slice(0, 4);
        out.candidates.push({
          id: `podcast-${item.trackId}`,
          title: cleanPodcastTitle(stripHtml(item.trackName)),
          description: stripHtml(item.shortDescription || item.description || showName).slice(
            0,
            280,
          ),
          category: 'moral',
          language: normalizeIsoLanguage(language, 'en'),
          durationSeconds,
          source: showName.slice(0, 80),
          sourceId: 'podcasts',
          sourceType: 'direct-api',
          playbackKind: 'stream-audio',
          license: 'Public Podcast Stream (Streaming Only)',
          verified: true,
          cached: false,
          pinned: false,
          score: 0,
          matchReasons: [],
          tags: ['audio', 'podcast', ...genreTags],
          remoteUrl: validUrl,
        });
      }
    } catch (error) {
      out.errors.push(error instanceof Error ? error.message : 'Podcast search failed');
    }
    return out;
  }

  /** Official YouTube Data API v3 search for audio stories (external playback; never scrapes streams). */
  async searchYouTube(
    query: string,
    language: string,
    signal: AbortSignal,
    apiKey: string,
  ): Promise<ProviderSearchResult> {
    const out: ProviderSearchResult = {
      candidates: [],
      networkRequests: 1,
      rejectedInvalidUrls: 0,
      rejectedLicenses: 0,
      errors: [],
    };
    try {
      const langHint = language === 'hi' ? 'hindi ' : language === 'kn' ? 'kannada ' : '';
      const audioHint = /\baudio\b/i.test(query) ? '' : ' audio story';
      const searchUrl = new URL('/youtube/v3/search', API_BASES.youtube);
      searchUrl.searchParams.set('part', 'snippet');
      searchUrl.searchParams.set('type', 'video');
      searchUrl.searchParams.set('videoEmbeddable', 'true');
      searchUrl.searchParams.set('safeSearch', 'strict');
      searchUrl.searchParams.set('maxResults', '6');
      searchUrl.searchParams.set('q', `${langHint}${query}${audioHint}`.trim());
      searchUrl.searchParams.set('key', apiKey);

      const res = await this.fetchWithRetry(searchUrl, signal);
      if (!res.ok) {
        out.errors.push(`YouTube API returned ${res.status}`);
        return out;
      }
      const data = (await res.json()) as {
        items?: Array<{
          id?: { videoId?: string };
          snippet?: {
            title?: string;
            description?: string;
            channelTitle?: string;
          };
        }>;
      };
      const items = data.items ?? [];
      const ids = items
        .map((i) => validateYoutubeVideoId(i.id?.videoId))
        .filter((v): v is string => Boolean(v));

      const durations = new Map<string, number>();
      if (ids.length > 0) {
        out.networkRequests++;
        const metaUrl = new URL('/youtube/v3/videos', API_BASES.youtube);
        metaUrl.searchParams.set('part', 'contentDetails');
        metaUrl.searchParams.set('id', ids.join(','));
        metaUrl.searchParams.set('key', apiKey);
        const metaRes = await this.fetchWithRetry(metaUrl, signal).catch(() => null);
        if (metaRes?.ok) {
          const metaJson = (await metaRes.json()) as {
            items?: Array<{ id?: string; contentDetails?: { duration?: string } }>;
          };
          for (const v of metaJson.items ?? []) {
            if (v.id && v.contentDetails?.duration) {
              durations.set(v.id, parseDurationSeconds(v.contentDetails.duration));
            }
          }
        }
      }

      for (const item of items) {
        const videoId = validateYoutubeVideoId(item.id?.videoId);
        const youtubeUrl = validateYoutubeUrl(videoId);
        const title = stripHtml(item.snippet?.title);
        if (!videoId || !youtubeUrl || !title) {
          out.rejectedInvalidUrls++;
          continue;
        }
        out.candidates.push({
          id: `youtube-${videoId}`,
          title: title.slice(0, 140),
          description: stripHtml(item.snippet?.description).slice(0, 260),
          category: 'moral',
          language: normalizeIsoLanguage(language, 'en'),
          durationSeconds: durations.get(videoId) ?? 0,
          source: stripHtml(item.snippet?.channelTitle) || 'YouTube',
          sourceId: 'youtube',
          sourceType: 'direct-api',
          playbackKind: 'youtube-external',
          license: 'YouTube (Official External Link)',
          verified: true,
          cached: false,
          pinned: false,
          score: 0,
          matchReasons: [],
          tags: ['youtube', 'audio-story'],
          youtubeVideoId: videoId,
          youtubeUrl,
        });
      }
    } catch (error) {
      out.errors.push(error instanceof Error ? error.message : 'YouTube search failed');
    }
    return out;
  }

  async searchLibriVox(
    query: string,
    language: string,
    signal: AbortSignal,
  ): Promise<ProviderSearchResult> {
    const out: ProviderSearchResult = {
      candidates: [],
      networkRequests: 1,
      rejectedInvalidUrls: 0,
      rejectedLicenses: 0,
      errors: [],
    };
    try {
      const url = new URL('/api/feed/audiobooks/', API_BASES.librivox);
      url.searchParams.set('format', 'json');
      url.searchParams.set('extended', '1');
      url.searchParams.set('limit', '8');
      url.searchParams.set('title', `^${query}`);
      const res = await this.fetchWithRetry(url, signal, 0);
      // LibriVox returns 404 when no title matches the prefix.
      if (res.status === 404) return out;
      if (!res.ok) {
        out.errors.push(`LibriVox returned ${res.status}`);
        return out;
      }
      const data = (await res.json()) as {
        books?: Array<{
          id?: string | number;
          title?: string;
          description?: string;
          language?: string;
          totaltimesecs?: number | string;
          totaltime?: string;
          url_iarchive?: string;
          url_librivox?: string;
          sections?: Array<{ listen_url?: string; playtime?: string | number; title?: string }>;
          genres?: Array<{ name?: string }>;
        }>;
      };
      const expectedLang = langNameForLibrivox(language);
      for (const book of data.books ?? []) {
        if (!book.title) continue;
        if (
          expectedLang &&
          book.language &&
          book.language.toLowerCase() !== expectedLang.toLowerCase()
        )
          continue;
        const firstAudio = book.sections?.[0]?.listen_url;
        const rawUrl = firstAudio ?? book.url_iarchive ?? book.url_librivox;
        const validUrl = validatePlaybackUrl(rawUrl);
        if (!validUrl) {
          out.rejectedInvalidUrls++;
          continue;
        }
        const license = 'LibriVox Public Domain';
        if (!isAuthorizedLicense(license, 'librivox')) {
          out.rejectedLicenses++;
          continue;
        }
        if (firstAudio) this.registerVerifiedStreamUrl(validUrl);
        const sectionSecs = parseDurationSeconds(book.sections?.[0]?.playtime);
        const totalSecs = sectionSecs || parseDurationSeconds(book.totaltimesecs ?? book.totaltime);
        const genres = (book.genres ?? []).map((g) => g.name ?? '').filter(Boolean);
        out.candidates.push({
          id: `librivox-${book.id ?? encodeURIComponent(book.title.slice(0, 32))}`,
          title: stripHtml(book.title),
          description: stripHtml(book.description).slice(0, 280),
          category: genres[0]?.toLowerCase() || 'moral',
          language: normalizeIsoLanguage(book.language),
          durationSeconds: totalSecs,
          source: 'LibriVox',
          sourceId: 'librivox',
          sourceType: 'direct-api',
          playbackKind: firstAudio ? 'stream-audio' : 'tts-text',
          license,
          verified: true,
          cached: false,
          pinned: false,
          score: 0,
          matchReasons: [],
          tags: genres,
          remoteUrl: firstAudio ? validUrl : undefined,
        });
      }
    } catch (error) {
      out.errors.push(error instanceof Error ? error.message : 'LibriVox search failed');
    }
    return out;
  }

  private async resolveArchiveAudioFile(
    identifier: string,
    signal: AbortSignal,
  ): Promise<{ url: string; durationSeconds: number } | null> {
    try {
      const metaUrl = new URL(
        `/metadata/${encodeURIComponent(identifier)}/files`,
        API_BASES.archive,
      );
      const res = await this.fetchWithRetry(metaUrl, signal, 0);
      if (!res.ok) return null;
      const json = (await res.json()) as {
        result?: Array<{
          name?: string;
          format?: string;
          length?: string | number;
          size?: string | number;
        }>;
      };
      const files = (json.result ?? []).filter((f) => {
        const name = (f.name ?? '').toLowerCase();
        return (
          /\.(mp3|ogg|m4a|opus)$/.test(name) &&
          !name.includes('_sample') &&
          Number(f.size ?? 1) < 60 * 1024 * 1024
        );
      });
      if (files.length === 0) return null;
      // Prefer VBR MP3 or OGG Vorbis with reasonable story duration.
      files.sort((a, b) => {
        const extScore = (n: string) => (n.endsWith('.mp3') ? 0 : n.endsWith('.ogg') ? 1 : 2);
        return extScore((a.name ?? '').toLowerCase()) - extScore((b.name ?? '').toLowerCase());
      });
      const chosen = files[0];
      if (!chosen.name) return null;
      const rawUrl = `${API_BASES.archive}/download/${encodeURIComponent(identifier)}/${encodeURIComponent(chosen.name)}`;
      const valid = validatePlaybackUrl(rawUrl);
      if (!valid) return null;
      this.registerVerifiedStreamUrl(valid);
      return { url: valid, durationSeconds: parseDurationSeconds(chosen.length) };
    } catch {
      return null;
    }
  }

  async searchInternetArchive(
    query: string,
    language: string,
    signal: AbortSignal,
  ): Promise<ProviderSearchResult> {
    const out: ProviderSearchResult = {
      candidates: [],
      networkRequests: 1,
      rejectedInvalidUrls: 0,
      rejectedLicenses: 0,
      errors: [],
    };
    try {
      const langFilter =
        language === 'hi'
          ? ' AND language:(Hindi OR hin OR hi)'
          : language === 'kn'
            ? ' AND language:(Kannada OR kan OR kn)'
            : '';
      const q = `(${query}) AND mediatype:audio AND (licenseurl:*publicdomain* OR licenseurl:*creativecommons.org/licenses/by/*)${langFilter}`;
      const url = new URL('/advancedsearch.php', API_BASES.archive);
      url.searchParams.set('q', q);
      url.searchParams.set('output', 'json');
      url.searchParams.set('rows', '5');
      url.searchParams.append('fl[]', 'identifier');
      url.searchParams.append('fl[]', 'title');
      url.searchParams.append('fl[]', 'description');
      url.searchParams.append('fl[]', 'language');
      url.searchParams.append('fl[]', 'licenseurl');
      url.searchParams.append('fl[]', 'length');
      url.searchParams.append('fl[]', 'subject');

      const res = await this.fetchWithRetry(url, signal, 0);
      if (!res.ok) {
        out.errors.push(`Internet Archive returned ${res.status}`);
        return out;
      }
      const data = (await res.json()) as {
        response?: {
          docs?: Array<{
            identifier?: string;
            title?: string;
            description?: string | string[];
            language?: string | string[];
            licenseurl?: string;
            length?: string | number;
            subject?: string | string[];
          }>;
        };
      };
      const docs = (data.response?.docs ?? []).slice(0, 5);
      for (const doc of docs) {
        if (!doc.identifier || !doc.title) continue;
        const license = doc.licenseurl ?? '';
        if (!isAuthorizedLicense(license, 'archive')) {
          out.rejectedLicenses++;
          continue;
        }
        // Resolve the actual playable MP3/OGG file URL instead of an HTML directory page.
        out.networkRequests++;
        const audioMeta = await this.resolveArchiveAudioFile(doc.identifier, signal);
        const fallbackUrl = validatePlaybackUrl(
          `${API_BASES.archive}/download/${encodeURIComponent(doc.identifier)}`,
        );
        if (!audioMeta && !fallbackUrl) {
          out.rejectedInvalidUrls++;
          continue;
        }
        if (!audioMeta) continue;
        const desc = Array.isArray(doc.description) ? doc.description.join(' ') : doc.description;
        const lang = Array.isArray(doc.language) ? doc.language[0] : doc.language;
        const subjects = Array.isArray(doc.subject)
          ? doc.subject
          : doc.subject
            ? [doc.subject]
            : [];
        out.candidates.push({
          id: `archive-${doc.identifier}`,
          title: stripHtml(doc.title),
          description: stripHtml(desc).slice(0, 280),
          category: 'moral',
          language: normalizeIsoLanguage(lang),
          durationSeconds: audioMeta.durationSeconds || parseDurationSeconds(doc.length),
          source: 'Internet Archive',
          sourceId: 'archive',
          sourceType: 'direct-api',
          playbackKind: 'stream-audio',
          license: license.includes('publicdomain') ? 'Public Domain' : license,
          verified: true,
          cached: false,
          pinned: false,
          score: 0,
          matchReasons: [],
          tags: subjects.slice(0, 5),
          remoteUrl: audioMeta.url,
        });
      }
    } catch (error) {
      out.errors.push(error instanceof Error ? error.message : 'Internet Archive search failed');
    }
    return out;
  }

  async searchGutendex(
    query: string,
    language: string,
    signal: AbortSignal,
  ): Promise<ProviderSearchResult> {
    const out: ProviderSearchResult = {
      candidates: [],
      networkRequests: 1,
      rejectedInvalidUrls: 0,
      rejectedLicenses: 0,
      errors: [],
    };
    try {
      const url = new URL('/books/', API_BASES.gutendex);
      url.searchParams.set('search', query);
      if (['en', 'hi', 'kn'].includes(language)) url.searchParams.set('languages', language);
      const res = await this.fetchWithRetry(url, signal, 0);
      if (!res.ok) {
        out.errors.push(`Gutendex returned ${res.status}`);
        return out;
      }
      const data = (await res.json()) as {
        results?: Array<{
          id?: number;
          title?: string;
          copyright?: boolean | null;
          languages?: string[];
          subjects?: string[];
          formats?: Record<string, string>;
          authors?: Array<{ name?: string }>;
        }>;
      };
      for (const book of (data.results ?? []).slice(0, 6)) {
        if (!book.id || !book.title) continue;
        if (book.copyright === true) {
          out.rejectedLicenses++;
          continue;
        }
        const formats = book.formats ?? {};
        const rawTextUrl =
          formats['text/plain; charset=utf-8'] ??
          formats['text/plain; charset=us-ascii'] ??
          formats['text/plain'];
        const validTextUrl = validatePlaybackUrl(rawTextUrl);
        if (!validTextUrl) {
          out.rejectedInvalidUrls++;
          continue;
        }
        const author = book.authors?.[0]?.name;
        const subjects = (book.subjects ?? []).slice(0, 4);
        out.candidates.push({
          id: `gutendex-${book.id}`,
          title: stripHtml(book.title),
          description: stripHtml(
            [author ? `By ${author}` : '', ...subjects].filter(Boolean).join(' · '),
          ).slice(0, 280),
          category: 'moral',
          language: normalizeIsoLanguage(book.languages?.[0]),
          durationSeconds: 180,
          source: 'Project Gutenberg',
          sourceId: 'gutendex',
          sourceType: 'direct-api',
          playbackKind: 'tts-text',
          license: 'Project Gutenberg Public Domain',
          verified: true,
          cached: false,
          pinned: false,
          score: 0,
          matchReasons: [],
          tags: subjects,
          textUrl: validTextUrl,
        });
      }
    } catch (error) {
      out.errors.push(error instanceof Error ? error.message : 'Gutendex search failed');
    }
    return out;
  }

  async downloadAudio(
    rawUrl: string,
    signal: AbortSignal,
    redirectsLeft = 3,
  ): Promise<{ bytes: Uint8Array; ext: string }> {
    const valid = validatePlaybackUrl(rawUrl) ?? (this.isVerifiedStreamUrl(rawUrl) ? rawUrl : null);
    if (!valid) throw new Error('Playback URL is not on an authorized HTTPS host.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 10000));
    const onAbort = () => controller.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await this.fetchImpl(valid, {
        method: 'GET',
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal,
        redirect: 'manual',
      });
      if (res.status >= 300 && res.status < 400 && redirectsLeft > 0) {
        const nextUrl = validatePlaybackUrl(res.headers.get('location'));
        if (!nextUrl) throw new Error('Redirect target is not authorized.');
        return await this.downloadAudio(nextUrl, signal, redirectsLeft - 1);
      }
      if (!res.ok) throw new Error(`Audio download failed with status ${res.status}.`);
      const contentLength = Number(res.headers.get('content-length') ?? '0');
      if (contentLength > defaultAudioDownloadLimitBytes)
        throw new Error('Audio exceeds 25 MB safety limit.');
      const buffer = new Uint8Array(await res.arrayBuffer());
      if (buffer.byteLength > defaultAudioDownloadLimitBytes)
        throw new Error('Audio exceeds 25 MB safety limit.');
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      const pathname = new URL(valid).pathname.toLowerCase();
      const ext =
        pathname.endsWith('.ogg') || contentType.includes('ogg')
          ? '.ogg'
          : pathname.endsWith('.wav') || contentType.includes('wav')
            ? '.wav'
            : pathname.endsWith('.m4a') || contentType.includes('mp4')
              ? '.m4a'
              : pathname.endsWith('.flac') || contentType.includes('flac')
                ? '.flac'
                : '.mp3';
      return { bytes: buffer, ext };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }

  async downloadTextParagraphs(
    rawUrl: string,
    signal: AbortSignal,
    redirectsLeft = 4,
  ): Promise<string[]> {
    const valid = validatePlaybackUrl(rawUrl);
    if (!valid) throw new Error('Text URL is not on an authorized HTTPS host.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 6000));
    const onAbort = () => controller.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await this.fetchImpl(valid, {
        method: 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          Range: `bytes=0-${defaultTextDownloadLimitBytes - 1}`,
        },
        signal: controller.signal,
        redirect: 'manual',
      });
      if (res.status >= 300 && res.status < 400) {
        const nextUrl = validatePlaybackUrl(res.headers.get('location'));
        if (!nextUrl) throw new Error('Redirect target is not authorized.');
        if (redirectsLeft <= 0) throw new Error('Too many text redirects.');
        return await this.downloadTextParagraphs(nextUrl, signal, redirectsLeft - 1);
      }
      if (!res.ok) throw new Error(`Text download failed with status ${res.status}.`);
      const text = (await res.text()).slice(0, defaultTextDownloadLimitBytes);
      const startMarker = /\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^*]*\*\*\*/i.exec(
        text,
      );
      const endMarker = /\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^*]*\*\*\*/i.exec(
        text,
      );
      const body = text.slice(
        startMarker ? startMarker.index + startMarker[0].length : 0,
        endMarker ? endMarker.index : text.length,
      );
      return body
        .split(/\r?\n\r?\n+/)
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter((p) => p.length >= 20)
        .slice(0, 60);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }
}
