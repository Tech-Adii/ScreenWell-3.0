import { useState } from 'react';
import { HardDrive, History, KeyRound, Pin, Play, ShieldCheck, Trash2 } from 'lucide-react';
import {
  formatDurationCompact,
  maxCacheLimitMb,
  minCacheLimitMb,
  type StoryCacheEntry,
  type StoryCacheStats,
  type StoryCredentialsInput,
  type StoryDiscoveryConfig,
  type StoryHistoryEntry,
  type StoryLlmProvider,
  type StorySecretsStatus,
  type StoryTelemetrySummary,
} from '../shared/story-discovery';
import { Toggle } from './components';

function formatMb(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function StoryDiscoveryPanel({
  config,
  cacheStats,
  cachedItems,
  history,
  telemetry,
  secretsStatus,
  onSaveConfig,
  onSaveCredentials,
  onClearCredentials,
  onTestLlm,
  onResumeHistory,
  onClearHistory,
  onRemoveCache,
  onUnpinCache,
  onClearCache,
}: {
  config: StoryDiscoveryConfig;
  cacheStats: StoryCacheStats | null;
  cachedItems: StoryCacheEntry[];
  history: StoryHistoryEntry[];
  telemetry: StoryTelemetrySummary | null;
  secretsStatus: StorySecretsStatus | null;
  onSaveConfig: (partial: Partial<StoryDiscoveryConfig>) => Promise<void>;
  onSaveCredentials: (input: StoryCredentialsInput) => Promise<void>;
  onClearCredentials: () => Promise<void>;
  onTestLlm: () => Promise<{ ok: boolean; message: string }>;
  onResumeHistory: (entry: StoryHistoryEntry) => void;
  onClearHistory: () => Promise<void>;
  onRemoveCache: (id: string) => Promise<void>;
  onUnpinCache: (id: string) => Promise<void>;
  onClearCache: () => Promise<void>;
}) {
  const [tab, setTab] = useState<'history' | 'cache' | 'settings'>('history');
  const [llmProvider, setLlmProvider] = useState<StoryLlmProvider>(
    secretsStatus?.llmProvider ?? 'auto',
  );
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmModel, setLlmModel] = useState(secretsStatus?.llmModel ?? '');
  const [llmEndpointUrl, setLlmEndpointUrl] = useState('');
  const [youtubeApiKey, setYoutubeApiKey] = useState('');
  const [keyStatus, setKeyStatus] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);

  const limitBytes = cacheStats?.limitBytes || config.cacheLimitMb * 1024 * 1024;
  const pinnedPct = Math.min(100, ((cacheStats?.pinnedBytes ?? 0) / limitBytes) * 100);
  const evictPct = Math.min(
    100 - pinnedPct,
    ((cacheStats?.evictableBytes ?? 0) / limitBytes) * 100,
  );

  const handleSaveKeys = async () => {
    setKeyBusy(true);
    setKeyStatus('');
    try {
      await onSaveCredentials({
        llmProvider,
        llmApiKey: llmApiKey.trim() || undefined,
        llmModel: llmModel.trim() || undefined,
        llmEndpointUrl: llmEndpointUrl.trim() || undefined,
        youtubeApiKey: youtubeApiKey.trim() || undefined,
      });
      setLlmApiKey('');
      setYoutubeApiKey('');
      setKeyStatus('Settings saved. Check the storage status above.');
    } catch (error) {
      setKeyStatus(error instanceof Error ? error.message : 'Could not save keys.');
    } finally {
      setKeyBusy(false);
    }
  };

  const handleTestLlm = async () => {
    setKeyBusy(true);
    setKeyStatus('Testing LLM connection…');
    try {
      const res = await onTestLlm();
      setKeyStatus(res.message);
    } catch (error) {
      setKeyStatus(error instanceof Error ? error.message : 'Connection test failed.');
    } finally {
      setKeyBusy(false);
    }
  };

  return (
    <details className="break-story-transcript">
      <summary>
        Discovery, history & cache ({history.length} recent ·{' '}
        {cacheStats ? `${formatMb(cacheStats.totalBytes)} cached` : 'local ready'})
      </summary>
      <div className="story-discovery-panel">
        <div className="story-mode-tabs" role="tablist" aria-label="Story discovery management">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            className={tab === 'history' ? 'primary' : 'secondary'}
            onClick={() => setTab('history')}
          >
            <History size={14} aria-hidden="true" /> Listening history
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'cache'}
            className={tab === 'cache' ? 'primary' : 'secondary'}
            onClick={() => setTab('cache')}
          >
            <HardDrive size={14} aria-hidden="true" /> Cache & offline ({cachedItems.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'settings'}
            className={tab === 'settings' ? 'primary' : 'secondary'}
            onClick={() => setTab('settings')}
          >
            <ShieldCheck size={14} aria-hidden="true" /> Engine & API keys
          </button>
        </div>

        {tab === 'history' && (
          <div className="story-history-list">
            {history.length === 0 ? (
              <p className="muted">Stories you play will appear here so you can resume anytime.</p>
            ) : (
              <>
                {history.slice(0, 8).map((entry) => {
                  const pct =
                    entry.durationSeconds > 0
                      ? Math.min(100, (entry.positionSeconds / entry.durationSeconds) * 100)
                      : 0;
                  return (
                    <div className="story-list-row" key={entry.storyId}>
                      <div>
                        <strong lang={entry.language}>{entry.title}</strong>
                        <small>
                          {entry.completed
                            ? 'Completed'
                            : entry.positionSeconds > 2
                              ? `Resume at ${formatDurationCompact(entry.positionSeconds)} of ${formatDurationCompact(entry.durationSeconds)}`
                              : formatDurationCompact(entry.durationSeconds)}{' '}
                          · {entry.source || 'ScreenWell'} · {entry.playCount}×
                        </small>
                        {!entry.completed && pct > 0 && (
                          <div className="story-progress-track" aria-hidden="true">
                            <span style={{ width: `${pct}%` }} />
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => onResumeHistory(entry)}
                      >
                        <Play size={13} aria-hidden="true" />
                        {entry.completed || entry.positionSeconds <= 2 ? 'Replay' : 'Resume'}
                      </button>
                    </div>
                  );
                })}
                <div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => void onClearHistory()}
                  >
                    <Trash2 size={14} aria-hidden="true" /> Clear listening history
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'cache' && (
          <div className="story-cache-list">
            <div className="story-results-meta">
              <span>
                Used: <strong>{formatMb(cacheStats?.totalBytes ?? 0)}</strong> of{' '}
                {config.cacheLimitMb} MB ({cacheStats?.pinnedItems ?? 0} protected downloads ·{' '}
                {cacheStats?.evictableItems ?? 0} evictable)
              </span>
              {Boolean(cacheStats?.corruptedCleaned) && (
                <span>{cacheStats?.corruptedCleaned} corrupted item(s) auto-cleaned</span>
              )}
            </div>
            <div
              className="story-cache-bar"
              role="progressbar"
              aria-label="Cache storage usage"
              aria-valuenow={Math.round(pinnedPct + evictPct)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <span className="pinned" style={{ width: `${pinnedPct}%` }} />
              <span className="evictable" style={{ width: `${evictPct}%` }} />
            </div>
            <div className="break-story-controls">
              <label>
                Cache size (MB). Unpinned stories expire after 30 days.
                <select
                  aria-label="LRU cache limit"
                  value={config.cacheLimitMb}
                  onChange={(event) =>
                    void onSaveConfig({ cacheLimitMb: Number(event.target.value) })
                  }
                >
                  {[25, 50, 100, 250, 500, 1000]
                    .filter((mb) => mb >= minCacheLimitMb && mb <= maxCacheLimitMb)
                    .map((mb) => (
                      <option value={mb} key={mb}>
                        {mb} MB
                      </option>
                    ))}
                </select>
              </label>
              <button
                type="button"
                className="secondary"
                disabled={(cacheStats?.evictableItems ?? 0) === 0}
                onClick={() => void onClearCache()}
              >
                <Trash2 size={14} aria-hidden="true" /> Clear evictable cache
              </button>
            </div>
            {cachedItems.length === 0 ? (
              <p className="muted">
                All 150 ScreenWell stories are already bundled offline. Downloaded public-domain
                audio stories will appear here.
              </p>
            ) : (
              cachedItems.map((item) => (
                <div className="story-list-row" key={item.id}>
                  <div>
                    <strong lang={item.language}>{item.title}</strong>
                    <small>
                      {item.source} · {formatMb(item.sizeBytes)} ·{' '}
                      {item.pinned ? 'Protected download' : 'Auto-managed LRU'}
                    </small>
                  </div>
                  <div className="story-player-actions">
                    {item.pinned && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => void onUnpinCache(item.id)}
                      >
                        <Pin size={13} aria-hidden="true" /> Unpin
                      </button>
                    )}
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => void onRemoveCache(item.id)}
                    >
                      <Trash2 size={13} aria-hidden="true" /> Remove
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div className="story-cache-list">
            <Toggle
              label="Story discovery"
              description="Enables smart local ranking, audio-only streaming, listening history, seek bar, sleep timer, and optional AI discovery."
              checked={config.featureEnabled}
              onChange={(checked) => void onSaveConfig({ featureEnabled: checked })}
            />
            <Toggle
              label="Online search and playback"
              description="Online audio and AI Smart Search send search terms to external providers. Local searches stay on this device."
              checked={config.onlineSearchEnabled}
              onChange={(checked) => void onSaveConfig({ onlineSearchEnabled: checked })}
            />
            <Toggle
              label="YouTube audio-story discovery (requires API key)"
              description="Searches official YouTube Data API v3 for audio stories. Opens selected YouTube stories externally (never scrapes or strips streams)."
              checked={config.youtubeSearchEnabled}
              onChange={(checked) => void onSaveConfig({ youtubeSearchEnabled: checked })}
            />
            <Toggle
              label="Use cloud AI for Smart Search"
              description={
                secretsStatus?.llmConfigured
                  ? `AI searches can send your query and candidate titles to ${secretsStatus.llmProvider} (${secretsStatus.llmModel}). Provider fees may apply.`
                  : 'Add a provider key below to send queries to cloud AI. Otherwise Smart Search uses local rules with online sources.'
              }
              checked={config.llmFallbackEnabled}
              onChange={(checked) => void onSaveConfig({ llmFallbackEnabled: checked })}
            />

            <div className="story-key-form" aria-label="Optional API key configuration">
              <strong>
                <KeyRound size={14} aria-hidden="true" /> Optional AI and YouTube keys
              </strong>
              <small className="muted">
                Status: LLM {secretsStatus?.llmConfigured ? 'Configured' : 'Not set'} · YouTube{' '}
                {secretsStatus?.youtubeConfigured ? 'Configured' : 'Not set'} (storage:{' '}
                {secretsStatus?.storageMode ?? 'none'}). Memory-only keys expire when you quit.
                Enter the matching endpoint, model and key together when changing providers.
              </small>
              <div className="story-key-grid">
                <label>
                  LLM provider
                  <select
                    value={llmProvider}
                    onChange={(event) => setLlmProvider(event.target.value as StoryLlmProvider)}
                  >
                    <option value="auto">Auto-detect (Gemini / OpenAI)</option>
                    <option value="gemini">Google Gemini</option>
                    <option value="openai-compat">OpenAI / Groq / OpenRouter</option>
                  </select>
                </label>
                <label>
                  Model (optional)
                  <input
                    type="text"
                    placeholder="gemini-2.5-flash or gpt-4o-mini"
                    value={llmModel}
                    onChange={(event) => setLlmModel(event.target.value)}
                  />
                </label>
                <label>
                  LLM API key
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder={
                      secretsStatus?.llmConfigured
                        ? 'Saved (enter to replace)'
                        : 'AIza... or sk-...'
                    }
                    value={llmApiKey}
                    onChange={(event) => setLlmApiKey(event.target.value)}
                  />
                </label>
                <label>
                  Custom HTTPS endpoint (optional)
                  <input
                    type="url"
                    placeholder="https://api.groq.com/openai/v1/chat/completions"
                    value={llmEndpointUrl}
                    onChange={(event) => setLlmEndpointUrl(event.target.value)}
                  />
                </label>
                <label>
                  YouTube Data API v3 key (optional)
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder={
                      secretsStatus?.youtubeConfigured ? 'Saved (enter to replace)' : 'AIza...'
                    }
                    value={youtubeApiKey}
                    onChange={(event) => setYoutubeApiKey(event.target.value)}
                  />
                </label>
              </div>
              <div className="story-player-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={keyBusy}
                  onClick={() => void handleSaveKeys()}
                >
                  Save keys securely
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={
                    keyBusy ||
                    !config.onlineSearchEnabled ||
                    !config.llmFallbackEnabled ||
                    !secretsStatus?.llmConfigured
                  }
                  onClick={() => void handleTestLlm()}
                >
                  Test LLM
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={keyBusy}
                  onClick={() =>
                    void onClearCredentials().then(() => setKeyStatus('Saved API keys cleared.'))
                  }
                >
                  Clear saved keys
                </button>
              </div>
              {keyStatus && (
                <small role="status" className="muted">
                  {keyStatus}
                </small>
              )}
            </div>

            {telemetry && (
              <div className="story-telemetry-grid" aria-label="Local discovery metrics">
                <div className="story-stat-chip">
                  <strong>{telemetry.localCacheHits}</strong>
                  <small>Cache hits ({telemetry.avgLocalLatencyMs} ms)</small>
                </div>
                <div className="story-stat-chip">
                  <strong>{telemetry.directApiHits}</strong>
                  <small>Direct API ({telemetry.avgDirectLatencyMs} ms)</small>
                </div>
                <div className="story-stat-chip">
                  <strong>{telemetry.llmFallbacks}</strong>
                  <small>LLM fallbacks ({telemetry.avgLlmLatencyMs} ms)</small>
                </div>
                <div className="story-stat-chip">
                  <strong>{telemetry.totalNetworkRequests}</strong>
                  <small>API calls made</small>
                </div>
                <div className="story-stat-chip">
                  <strong>{telemetry.totalLlmInvocations}</strong>
                  <small>LLM calls made</small>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
