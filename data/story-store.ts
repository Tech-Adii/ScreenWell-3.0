import type { DatabaseSync } from 'node:sqlite';
import {
  defaultStoryDiscoveryConfig,
  safeJsonParse,
  storyDiscoveryConfigSchema,
  type StoryCacheEntry,
  type StoryDiscoveryConfig,
  type StoryHistoryEntry,
  type StoryPlaybackKind,
} from '../shared/story-discovery';

interface CacheRow {
  id: string;
  title: string;
  description: string;
  category: string;
  language: string;
  duration_seconds: number;
  source: string;
  source_id: StoryCacheEntry['sourceId'];
  playback_kind: StoryCacheEntry['playbackKind'];
  license: string;
  local_file: string | null;
  remote_url: string | null;
  text_json: string | null;
  tags_json: string;
  size_bytes: number;
  content_hash: string | null;
  pinned: number;
  created_at: number;
  last_accessed_at: number;
}

interface HistoryRow {
  story_id: string;
  title: string;
  language: string;
  category: string;
  source: string;
  position_seconds: number;
  duration_seconds: number;
  completed: number;
  play_count: number;
  last_played_at: number;
  playback_kind: StoryPlaybackKind;
}

function mapCacheRow(row: CacheRow): StoryCacheEntry {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    language: row.language,
    durationSeconds: row.duration_seconds,
    source: row.source,
    sourceId: row.source_id,
    playbackKind: row.playback_kind,
    license: row.license,
    localFile: row.local_file,
    remoteUrl: row.remote_url,
    textJson: row.text_json,
    tagsJson: row.tags_json,
    sizeBytes: row.size_bytes,
    contentHash: row.content_hash,
    pinned: row.pinned === 1,
    createdAt: row.created_at,
    lastAccessedAt: row.last_accessed_at,
  };
}

function mapHistoryRow(row: HistoryRow): StoryHistoryEntry {
  return {
    storyId: row.story_id,
    title: row.title,
    language: row.language,
    category: row.category,
    source: row.source,
    positionSeconds: row.position_seconds,
    durationSeconds: row.duration_seconds,
    completed: row.completed === 1,
    playCount: row.play_count,
    lastPlayedAt: row.last_played_at,
    playbackKind: row.playback_kind,
  };
}

export class StoryStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.init();
  }

  init() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS story_cache (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'any',
        language TEXT NOT NULL DEFAULT 'en',
        duration_seconds REAL NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT '',
        source_id TEXT NOT NULL DEFAULT 'cache',
        playback_kind TEXT NOT NULL DEFAULT 'local-audio',
        license TEXT NOT NULL DEFAULT '',
        local_file TEXT,
        remote_url TEXT,
        text_json TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        content_hash TEXT,
        pinned INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        last_accessed_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS story_cache_lru ON story_cache(pinned, last_accessed_at);
      CREATE INDEX IF NOT EXISTS story_cache_lang ON story_cache(language, category);
      CREATE TABLE IF NOT EXISTS story_history (
        story_id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        language TEXT NOT NULL DEFAULT 'en',
        category TEXT NOT NULL DEFAULT 'any',
        source TEXT NOT NULL DEFAULT '',
        position_seconds REAL NOT NULL DEFAULT 0,
        duration_seconds REAL NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        play_count INTEGER NOT NULL DEFAULT 1,
        last_played_at INTEGER NOT NULL,
        playback_kind TEXT NOT NULL DEFAULT 'local-audio'
      );
      CREATE INDEX IF NOT EXISTS story_history_recent ON story_history(last_played_at DESC);
    `);
  }

  getConfig(): StoryDiscoveryConfig {
    const row = this.db
      .prepare('SELECT value FROM state WHERE key = ?')
      .get('story-discovery-config') as { value: string } | undefined;
    const saved = safeJsonParse<Partial<StoryDiscoveryConfig>>(row?.value, {});
    const merged = { ...defaultStoryDiscoveryConfig, ...saved };
    const parsed = storyDiscoveryConfigSchema.safeParse(merged);
    return parsed.success ? parsed.data : { ...defaultStoryDiscoveryConfig };
  }

  setConfig(partial: Partial<StoryDiscoveryConfig>): StoryDiscoveryConfig {
    const next = storyDiscoveryConfigSchema.parse({ ...this.getConfig(), ...partial });
    this.db
      .prepare('INSERT OR REPLACE INTO state(key, value) VALUES(?, ?)')
      .run('story-discovery-config', JSON.stringify(next));
    return next;
  }

  upsertCacheEntry(entry: StoryCacheEntry) {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO story_cache(
          id, title, description, category, language, duration_seconds,
          source, source_id, playback_kind, license, local_file, remote_url,
          text_json, tags_json, size_bytes, content_hash, pinned, created_at, last_accessed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.title,
        entry.description,
        entry.category,
        entry.language,
        entry.durationSeconds,
        entry.source,
        entry.sourceId,
        entry.playbackKind,
        entry.license,
        entry.localFile,
        entry.remoteUrl,
        entry.textJson,
        entry.tagsJson,
        Math.max(0, Math.round(entry.sizeBytes)),
        entry.contentHash,
        entry.pinned ? 1 : 0,
        entry.createdAt,
        entry.lastAccessedAt,
      );
  }

  getCacheEntry(id: string): StoryCacheEntry | null {
    const row = this.db.prepare('SELECT * FROM story_cache WHERE id = ?').get(id) as
      CacheRow | undefined;
    return row ? mapCacheRow(row) : null;
  }

  listCacheEntries(): StoryCacheEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM story_cache ORDER BY pinned DESC, last_accessed_at DESC')
      .all() as unknown as CacheRow[];
    return rows.map(mapCacheRow);
  }

  listEvictableLru(): StoryCacheEntry[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM story_cache WHERE pinned = 0 ORDER BY last_accessed_at ASC, created_at ASC',
      )
      .all() as unknown as CacheRow[];
    return rows.map(mapCacheRow);
  }

  touchCacheEntry(id: string, now = Date.now()) {
    this.db.prepare('UPDATE story_cache SET last_accessed_at = ? WHERE id = ?').run(now, id);
  }

  setPinned(id: string, pinned: boolean, now = Date.now()): boolean {
    const res = this.db
      .prepare('UPDATE story_cache SET pinned = ?, last_accessed_at = ? WHERE id = ?')
      .run(pinned ? 1 : 0, now, id);
    return Number(res.changes) > 0;
  }

  deleteCacheEntry(id: string): boolean {
    const res = this.db.prepare('DELETE FROM story_cache WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  saveHistory(
    entry: Omit<StoryHistoryEntry, 'playCount' | 'lastPlayedAt'>,
    now = Date.now(),
  ): StoryHistoryEntry[] {
    const existing = this.db
      .prepare('SELECT play_count, position_seconds FROM story_history WHERE story_id = ?')
      .get(entry.storyId) as { play_count: number; position_seconds: number } | undefined;
    const increment =
      !existing || (entry.positionSeconds <= 2 && existing.position_seconds > 5) ? 1 : 0;
    const playCount = (existing?.play_count ?? 0) + increment;
    const safePos = entry.completed ? 0 : Math.max(0, entry.positionSeconds);
    this.db
      .prepare(
        `INSERT OR REPLACE INTO story_history(
          story_id, title, language, category, source, position_seconds,
          duration_seconds, completed, play_count, last_played_at, playback_kind
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.storyId,
        entry.title,
        entry.language,
        entry.category,
        entry.source,
        safePos,
        Math.max(0, entry.durationSeconds),
        entry.completed ? 1 : 0,
        Math.max(1, playCount),
        now,
        entry.playbackKind,
      );
    return this.getHistory(30);
  }

  getHistory(limit = 30): StoryHistoryEntry[] {
    const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
    const rows = this.db
      .prepare('SELECT * FROM story_history ORDER BY last_played_at DESC LIMIT ?')
      .all(safeLimit) as unknown as HistoryRow[];
    return rows.map(mapHistoryRow);
  }

  clearHistory() {
    this.db.exec('DELETE FROM story_history;');
  }

  getLlmSecretBlob(): string | null {
    const row = this.db.prepare('SELECT value FROM state WHERE key = ?').get('story-llm-secret') as
      { value: string } | undefined;
    return row?.value ?? null;
  }

  setLlmSecretBlob(serialized: string | null) {
    if (serialized === null) {
      this.db.prepare('DELETE FROM state WHERE key = ?').run('story-llm-secret');
      return;
    }
    this.db
      .prepare('INSERT OR REPLACE INTO state(key, value) VALUES(?, ?)')
      .run('story-llm-secret', serialized);
  }

  clearAll() {
    this.db.exec(
      "DELETE FROM story_cache; DELETE FROM story_history; DELETE FROM state WHERE key = 'story-llm-secret';",
    );
  }
}
