import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { StoryStore } from '../data/story-store';
import {
  defaultAudioDownloadLimitBytes,
  defaultTextDownloadLimitBytes,
  safeJsonParse,
  type StoryCacheEntry,
  type StoryCacheStats,
  type StoryCandidate,
} from '../shared/story-discovery';

const mimeByExt: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
};

const allowedAudioExts = new Set(Object.keys(mimeByExt));

export function sha256Hex(buffer: Uint8Array): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export function sanitizeCacheFilename(id: string, ext: string): string {
  const safeExt = allowedAudioExts.has(ext.toLowerCase()) ? ext.toLowerCase() : '.mp3';
  const digest = createHash('sha256').update(id).digest('hex').slice(0, 16);
  const slug = id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${slug || 'story'}-${digest}${safeExt}`;
}

export function hasValidAudioHeader(buffer: Uint8Array, ext: string): boolean {
  if (buffer.length < 16) return false;
  const b0 = buffer[0];
  const b1 = buffer[1];
  const b2 = buffer[2];
  const b3 = buffer[3];
  const ascii = String.fromCharCode(b0, b1, b2, b3);
  switch (ext.toLowerCase()) {
    case '.ogg':
    case '.opus':
      return ascii === 'OggS';
    case '.wav':
      return ascii === 'RIFF';
    case '.flac':
      return ascii === 'fLaC';
    case '.mp3':
      return ascii.startsWith('ID3') || (b0 === 0xff && (b1 & 0xe0) === 0xe0);
    case '.m4a':
      return (
        buffer.length >= 12 &&
        String.fromCharCode(buffer[4], buffer[5], buffer[6], buffer[7]) === 'ftyp'
      );
    default:
      return false;
  }
}

export class StoryCacheManager {
  private readonly dir: string;
  private readonly store: StoryStore;
  private corruptedCleaned = 0;

  constructor(cacheDir: string, store: StoryStore) {
    this.dir = path.resolve(cacheDir);
    this.store = store;
  }

  get cacheDir(): string {
    return this.dir;
  }

  private resolveSafePath(fileName: string): string | null {
    if (!fileName || fileName.includes('/') || fileName.includes('\\') || fileName.includes('..'))
      return null;
    const resolved = path.resolve(this.dir, fileName);
    if (!resolved.startsWith(this.dir + path.sep)) return null;
    return resolved;
  }

  async ensureDir(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
  }

  async storeAudio(
    candidate: StoryCandidate,
    data: Uint8Array,
    ext: string,
    pinned: boolean,
    limitBytes: number,
  ): Promise<StoryCacheEntry> {
    if (data.byteLength > defaultAudioDownloadLimitBytes) {
      throw new Error('Story audio exceeds the 25 MB safety limit.');
    }
    const safeExt = allowedAudioExts.has(ext.toLowerCase()) ? ext.toLowerCase() : '.mp3';
    if (!hasValidAudioHeader(data, safeExt)) {
      throw new Error('Downloaded audio failed format integrity verification.');
    }
    await this.ensureDir();
    const fileName = sanitizeCacheFilename(candidate.id, safeExt);
    const fullPath = this.resolveSafePath(fileName);
    if (!fullPath) throw new Error('Invalid cache path.');

    await writeFile(fullPath, data);
    const hash = sha256Hex(data);
    const now = Date.now();
    const entry: StoryCacheEntry = {
      id: candidate.id,
      title: candidate.title,
      description: candidate.description,
      category: candidate.category,
      language: candidate.language,
      durationSeconds: candidate.durationSeconds,
      source: candidate.source,
      sourceId:
        candidate.sourceId === 'bundled' || candidate.sourceId === 'youtube'
          ? 'cache'
          : candidate.sourceId,
      playbackKind: 'local-audio',
      license: candidate.license,
      localFile: fileName,
      remoteUrl: candidate.remoteUrl ?? null,
      textJson: candidate.paragraphs ? JSON.stringify(candidate.paragraphs) : null,
      tagsJson: JSON.stringify(candidate.tags ?? []),
      sizeBytes: data.byteLength,
      contentHash: hash,
      pinned,
      createdAt: now,
      lastAccessedAt: now,
    };
    this.store.upsertCacheEntry(entry);
    await this.evictIfNeeded(limitBytes);
    return entry;
  }

  async storeText(
    candidate: StoryCandidate,
    paragraphs: string[],
    pinned: boolean,
    limitBytes: number,
  ): Promise<StoryCacheEntry> {
    const cleanParagraphs = paragraphs.map((p) => p.trim()).filter(Boolean);
    const payload = JSON.stringify(cleanParagraphs);
    const bytes = Buffer.byteLength(payload, 'utf8');
    if (bytes > defaultTextDownloadLimitBytes) {
      throw new Error('Story text exceeds the 512 KB cache limit.');
    }
    const hash = sha256Hex(Buffer.from(payload, 'utf8'));
    const now = Date.now();
    const entry: StoryCacheEntry = {
      id: candidate.id,
      title: candidate.title,
      description: candidate.description,
      category: candidate.category,
      language: candidate.language,
      durationSeconds:
        candidate.durationSeconds > 0
          ? candidate.durationSeconds
          : Math.max(30, Math.round(cleanParagraphs.join(' ').split(/\s+/).length / 2.3)),
      source: candidate.source,
      sourceId:
        candidate.sourceId === 'bundled' || candidate.sourceId === 'youtube'
          ? 'cache'
          : candidate.sourceId,
      playbackKind: 'tts-text',
      license: candidate.license,
      localFile: null,
      remoteUrl: candidate.remoteUrl ?? candidate.textUrl ?? null,
      textJson: payload,
      tagsJson: JSON.stringify(candidate.tags ?? []),
      sizeBytes: bytes,
      contentHash: hash,
      pinned,
      createdAt: now,
      lastAccessedAt: now,
    };
    this.store.upsertCacheEntry(entry);
    await this.evictIfNeeded(limitBytes);
    return entry;
  }

  async verifyEntry(entry: StoryCacheEntry): Promise<boolean> {
    if (entry.playbackKind === 'tts-text') {
      if (!entry.textJson) return false;
      const parsed = safeJsonParse<unknown>(entry.textJson, null);
      if (!Array.isArray(parsed) || parsed.length === 0) return false;
      if (entry.contentHash && sha256Hex(Buffer.from(entry.textJson, 'utf8')) !== entry.contentHash)
        return false;
      return true;
    }
    if (!entry.localFile) return false;
    const fullPath = this.resolveSafePath(entry.localFile);
    if (!fullPath || !existsSync(fullPath)) return false;
    try {
      const info = await stat(fullPath);
      if (info.size < 16) return false;
      const data = await readFile(fullPath);
      const ext = path.extname(entry.localFile);
      if (!hasValidAudioHeader(data, ext)) return false;
      if (entry.contentHash && sha256Hex(data) !== entry.contentHash) return false;
      return true;
    } catch {
      return false;
    }
  }

  async removeExpired(now = Date.now()): Promise<void> {
    const cutoff = now - 30 * 86400000;
    for (const entry of this.store.listCacheEntries()) {
      if (!entry.pinned && entry.createdAt <= cutoff) await this.remove(entry.id);
    }
  }

  async listValidCandidates(): Promise<StoryCandidate[]> {
    await this.removeExpired();
    const entries = this.store.listCacheEntries();
    const valid: StoryCandidate[] = [];
    for (const entry of entries) {
      const ok = await this.verifyEntry(entry);
      if (!ok) {
        await this.remove(entry.id);
        this.corruptedCleaned++;
        continue;
      }
      valid.push(this.entryToCandidate(entry));
    }
    return valid;
  }

  entryToCandidate(entry: StoryCacheEntry): StoryCandidate {
    return {
      id: entry.id,
      title: entry.title,
      description: entry.description,
      category: entry.category,
      language: entry.language,
      durationSeconds: entry.durationSeconds,
      source: entry.source,
      sourceId: entry.sourceId,
      sourceType: 'cache',
      playbackKind: entry.playbackKind,
      license: entry.license,
      verified: true,
      cached: true,
      pinned: entry.pinned,
      score: 0,
      matchReasons: [],
      tags: safeJsonParse<string[]>(entry.tagsJson, []),
      localFile: entry.localFile
        ? `screenwell://app/story-cache/${encodeURIComponent(entry.localFile)}`
        : undefined,
      remoteUrl: entry.remoteUrl ?? undefined,
      paragraphs: safeJsonParse<string[] | undefined>(entry.textJson, undefined),
      sizeBytes: entry.sizeBytes,
      contentHash: entry.contentHash ?? undefined,
      lastAccessedAt: entry.lastAccessedAt,
    };
  }

  async evictIfNeeded(limitBytes: number): Promise<number> {
    const entries = this.store.listCacheEntries();
    let evictableBytes = entries
      .filter((entry) => !entry.pinned)
      .reduce((sum, entry) => sum + entry.sizeBytes, 0);
    if (evictableBytes <= limitBytes) return 0;

    let evicted = 0;
    const candidates = this.store.listEvictableLru();
    for (const entry of candidates) {
      if (evictableBytes <= limitBytes) break;
      await this.remove(entry.id);
      evictableBytes -= entry.sizeBytes;
      evicted++;
    }
    return evicted;
  }

  async remove(id: string): Promise<boolean> {
    const entry = this.store.getCacheEntry(id);
    if (!entry) return false;
    if (entry.localFile) {
      const fullPath = this.resolveSafePath(entry.localFile);
      if (fullPath) {
        await unlink(fullPath).catch(() => undefined);
      }
    }
    return this.store.deleteCacheEntry(id);
  }

  async clear(includePinned = false): Promise<number> {
    const entries = this.store.listCacheEntries();
    let removed = 0;
    for (const entry of entries) {
      if (entry.pinned && !includePinned) continue;
      if (await this.remove(entry.id)) removed++;
    }
    return removed;
  }

  stats(limitBytes: number): StoryCacheStats {
    const entries = this.store.listCacheEntries();
    let pinnedItems = 0;
    let evictableItems = 0;
    let pinnedBytes = 0;
    let evictableBytes = 0;
    for (const entry of entries) {
      if (entry.pinned) {
        pinnedItems++;
        pinnedBytes += entry.sizeBytes;
      } else {
        evictableItems++;
        evictableBytes += entry.sizeBytes;
      }
    }
    return {
      totalItems: entries.length,
      pinnedItems,
      evictableItems,
      totalBytes: pinnedBytes + evictableBytes,
      pinnedBytes,
      evictableBytes,
      limitBytes,
      corruptedCleaned: this.corruptedCleaned,
    };
  }

  async serveRequest(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url);
      const rawName = decodeURIComponent(url.pathname.slice('/story-cache/'.length));
      const fullPath = this.resolveSafePath(rawName);
      if (!fullPath || !existsSync(fullPath)) return new Response('Not found', { status: 404 });
      const ext = path.extname(rawName).toLowerCase();
      const contentType = mimeByExt[ext];
      if (!contentType) return new Response('Forbidden', { status: 403 });

      const { size } = await stat(fullPath);
      const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '');
      const last = Math.max(0, size - 1);
      const start = match?.[1]
        ? Number(match[1])
        : match?.[2]
          ? Math.max(0, size - Number(match[2]))
          : 0;
      const end = match?.[1] && match[2] ? Math.min(last, Number(match[2])) : last;
      if (!Number.isSafeInteger(start) || start > end || start >= size) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      }
      const headers = new Headers({
        'Content-Type': contentType,
        'Content-Length': String(end - start + 1),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
      });
      if (match) headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
      return new Response(
        Readable.toWeb(createReadStream(fullPath, { start, end })) as ReadableStream<Uint8Array>,
        { status: match ? 206 : 200, headers },
      );
    } catch {
      return new Response('Not found', { status: 404 });
    }
  }
}
