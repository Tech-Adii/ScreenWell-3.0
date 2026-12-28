import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Globe,
  Headphones,
  LoaderCircle,
  Play,
  RotateCcw,
  Search,
  Shuffle,
  Sparkles,
  Square,
  WifiOff,
  X,
} from 'lucide-react';
import { storyFits } from '../shared/break-stories';
import {
  defaultStoryDiscoveryConfig,
  formatDurationCompact,
  type StoryCacheEntry,
  type StoryCacheStats,
  type StoryCandidate,
  type StoryCredentialsInput,
  type StoryDiscoveryConfig,
  type StoryDurationFilter,
  type StoryHistoryEntry,
  type StorySearchResponse,
  type StorySecretsStatus,
  type StoryTelemetrySummary,
} from '../shared/story-discovery';
import { formatCountdown } from '../shared/wellness';
import {
  storyLanguages,
  storyCategories,
  storiesFor,
  type StoryCategory,
  type StoryLanguage,
} from './storyLibrary';
import { speakOffline, stopSpeech } from './speech';
import { useOfflineVoices } from './useOfflineVoices';
import { StoryPlayerBar, type SleepTimerOption } from './StoryPlayerBar';
import { StoryDiscoveryPanel } from './StoryDiscoveryPanel';

type LocalStory = ReturnType<typeof storiesFor>[number];
const noStories: LocalStory[] = [];

function localStoryToCandidate(story: LocalStory, language: StoryLanguage): StoryCandidate {
  return {
    id: story.id,
    title: story.title,
    description: story.source
      ? `Retelling from ${story.source}`
      : (story.paragraphs[0] ?? '').slice(0, 160),
    category: story.category,
    language,
    durationSeconds: story.seconds,
    source: story.source || 'ScreenWell Library',
    sourceId: 'bundled',
    sourceType: 'bundled',
    playbackKind: 'local-audio',
    license: 'ScreenWell Bundled',
    verified: true,
    cached: true,
    pinned: true,
    score: 1,
    matchReasons: ['Local catalog'],
    tags: [story.category],
    localFile: `./stories/${story.file}`,
    paragraphs: story.paragraphs,
  };
}

function durationMatchesFilter(seconds: number, filter: StoryDurationFilter): boolean {
  switch (filter) {
    case 'under-60':
      return seconds <= 60;
    case '60-120':
      return seconds >= 60 && seconds <= 120;
    case '120-300':
      return seconds >= 120 && seconds <= 300;
    case 'over-300':
      return seconds > 300;
    default:
      return true;
  }
}

export default function BreakStories({ remainingMs }: { remainingMs?: number }) {
  const timed = remainingMs !== undefined;
  const headingId = useId();
  const player = useRef<HTMLAudioElement>(null);
  const cancelSpeech = useRef<(() => void) | undefined>(undefined);
  const activeRequestId = useRef<string | null>(null);
  const lastHistorySaveAt = useRef(0);
  const pendingResumeTime = useRef<number | null>(null);
  const activeCandidateRef = useRef<StoryCandidate | null>(null);

  const discoveryApi =
    typeof window !== 'undefined' ? window.screenwell?.storyDiscovery : undefined;

  const [config, setConfig] = useState<StoryDiscoveryConfig>(defaultStoryDiscoveryConfig);
  const [language, setLanguage] = useState<StoryLanguage | ''>(timed ? '' : 'en');
  const [category, setCategory] = useState<StoryCategory>('any');
  const [durationFilter, setDurationFilter] = useState<StoryDurationFilter>('any');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [activeCandidate, setActiveCandidate] = useState<StoryCandidate | null>(null);
  const [activeTranscript, setActiveTranscript] = useState<string[]>([]);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [usingTts, setUsingTts] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [status, setStatus] = useState('');
  const [voiceURI, setVoiceURI] = useState('');
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(0.9);
  const [sleepOption, setSleepOption] = useState<SleepTimerOption>('off');
  const [sleepDeadline, setSleepDeadline] = useState<number | null>(null);
  const [sleepRemaining, setSleepRemaining] = useState<number | null>(null);

  const [searching, setSearching] = useState(false);
  const [searchMode, setSearchMode] = useState<'local' | 'online' | 'ai'>('local');
  const [discoveryResult, setDiscoveryResult] = useState<StorySearchResponse | null>(null);
  const [history, setHistory] = useState<StoryHistoryEntry[]>([]);
  const [cacheStats, setCacheStats] = useState<StoryCacheStats | null>(null);
  const [cachedItems, setCachedItems] = useState<StoryCacheEntry[]>([]);
  const [telemetry, setTelemetry] = useState<StoryTelemetrySummary | null>(null);
  const [secretsStatus, setSecretsStatus] = useState<StorySecretsStatus | null>(null);
  const [pinBusy, setPinBusy] = useState(false);

  const voices = useOfflineVoices(language || 'en');
  const alternateVoice = voices.find((voice) => voice.voiceURI === voiceURI);
  const stories = useMemo(
    () => (language ? storiesFor(language, category) : noStories),
    [language, category],
  );
  const matching = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return stories.filter(
      (story) =>
        (!q || story.title.toLocaleLowerCase().includes(q)) &&
        durationMatchesFilter(story.seconds, durationFilter),
    );
  }, [stories, query, durationFilter]);

  const selectedLocal = stories.find((story) => story.id === selectedId);
  const selected =
    activeCandidate?.id === selectedId
      ? activeCandidate
      : selectedLocal && language
        ? localStoryToCandidate(selectedLocal, language)
        : null;

  const fits = (seconds: number) =>
    remainingMs === undefined || storyFits(seconds / rate, remainingMs);
  const playable = matching.filter((story) => fits(story.seconds));

  const enhanced = Boolean(discoveryApi) && config.featureEnabled;

  useEffect(() => {
    activeCandidateRef.current = activeCandidate;
  }, [activeCandidate]);

  const refreshMetadata = useCallback(async () => {
    if (!discoveryApi) return;
    try {
      const [cfg, hist, stats, items, tel, sec] = await Promise.all([
        discoveryApi.getConfig(),
        discoveryApi.history(20),
        discoveryApi.cacheStats(),
        discoveryApi.listCached(),
        discoveryApi.telemetry(),
        discoveryApi.getSecretsStatus(),
      ]);
      setConfig(cfg);
      setHistory(hist);
      setCacheStats(stats);
      setCachedItems(items);
      setTelemetry(tel);
      setSecretsStatus(sec);
    } catch {
      // Keep local library fully operational even if optional metadata fails.
    }
  }, [discoveryApi]);

  useEffect(() => {
    void refreshMetadata();
  }, [refreshMetadata]);

  const savePosition = useCallback(
    (candidate: StoryCandidate | null, pos: number, dur: number, completed = false) => {
      if (!discoveryApi || !candidate || !config.featureEnabled) return;
      void discoveryApi
        .saveHistory({
          storyId: candidate.id,
          title: candidate.title,
          language: candidate.language || 'en',
          category: candidate.category || 'any',
          source: candidate.source || 'ScreenWell Library',
          positionSeconds: pos,
          durationSeconds: dur || candidate.durationSeconds,
          completed,
          playbackKind: candidate.playbackKind,
        })
        .then(setHistory)
        .catch(() => undefined);
    },
    [discoveryApi, config.featureEnabled],
  );

  // Stop playback and cancel timers on unmount.
  useEffect(() => {
    const audio = player.current;
    return () => {
      if (activeCandidateRef.current && audio && audio.currentTime > 1) {
        savePosition(
          activeCandidateRef.current,
          audio.currentTime,
          audio.duration || activeCandidateRef.current.durationSeconds,
          false,
        );
      }
      if (activeRequestId.current && discoveryApi) {
        void discoveryApi.cancelSearch(activeRequestId.current).catch(() => undefined);
      }
      audio?.pause();
      cancelSpeech.current?.();
      stopSpeech();
    };
  }, [discoveryApi, savePosition]);

  // Apply volume/rate live while playing.
  useEffect(() => {
    const audio = player.current;
    if (!audio) return;
    audio.volume = volume;
    audio.playbackRate = rate;
  }, [volume, rate]);

  // Sleep timer countdown.
  useEffect(() => {
    if (!sleepDeadline || !playing || paused) {
      if (!sleepDeadline) setSleepRemaining(null);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((sleepDeadline - Date.now()) / 1000));
      setSleepRemaining(left);
      if (left <= 0) {
        player.current?.pause();
        cancelSpeech.current?.();
        cancelSpeech.current = undefined;
        setPlaying(false);
        setPaused(false);
        setSleepDeadline(null);
        setSleepOption('off');
        setSleepRemaining(null);
        setStatus('Sleep timer ended. Playback stopped.');
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [sleepDeadline, playing, paused]);

  const handleSleepChange = (option: SleepTimerOption) => {
    setSleepOption(option);
    if (option === 'off' || option === 'end') {
      setSleepDeadline(null);
      setSleepRemaining(null);
      return;
    }
    setSleepDeadline(Date.now() + Number(option) * 1000);
  };

  const stopPlayback = () => {
    const audio = player.current;
    if (activeCandidate && audio && audio.currentTime > 1) {
      savePosition(
        activeCandidate,
        audio.currentTime,
        audio.duration || activeCandidate.durationSeconds,
      );
    }
    cancelSpeech.current?.();
    cancelSpeech.current = undefined;
    stopSpeech();
    audio?.pause();
    setPlaying(false);
    setPaused(false);
    setUsingTts(false);
    setSleepDeadline(null);
    setSleepRemaining(null);
    setStatus('Narration stopped.');
  };

  const playCandidate = async (candidate: StoryCandidate, resumeAt = 0) => {
    const audio = player.current;
    if (!audio) return;
    if (candidate.playbackKind === 'youtube-external' && candidate.youtubeVideoId) {
      if (discoveryApi) {
        setSelectedId(candidate.id);
        setActiveCandidate(candidate);
        setStatus('Opening official YouTube audio story in your browser…');
        savePosition(candidate, 0, candidate.durationSeconds, false);
        try {
          await discoveryApi.openYoutube(candidate.youtubeVideoId);
        } catch {
          setStatus('Could not open YouTube link.');
        }
      }
      return;
    }
    if (candidate.sourceId === 'bundled' && !fits(candidate.durationSeconds)) return;

    setSelectedId(candidate.id);
    setActiveCandidate(candidate);
    setStatus('');
    setPaused(false);
    stopSpeech();
    cancelSpeech.current = undefined;

    let paragraphs = candidate.paragraphs ?? [];
    if (paragraphs.length === 0 && candidate.playbackKind === 'tts-text' && discoveryApi) {
      setStatus('Loading permitted story text…');
      try {
        paragraphs = await discoveryApi.fetchTranscript(candidate);
      } catch {
        setStatus('Could not load story text. Check your connection or try a cached story.');
        return;
      }
    }
    setActiveTranscript(paragraphs);

    const shouldUseTts =
      Boolean(alternateVoice) ||
      candidate.playbackKind === 'tts-text' ||
      (!candidate.localFile && !candidate.remoteUrl);

    if (shouldUseTts) {
      if (paragraphs.length === 0) {
        setPlaying(false);
        setStatus('No playable audio or text is available for this story.');
        return;
      }
      setUsingTts(true);
      setPlaying(true);
      setCurrentTime(0);
      setAudioDuration(candidate.durationSeconds);
      const sections = paragraphs.flatMap(
        (paragraph) => paragraph.match(/[^.!?।]+[.!?।]?/g) ?? [paragraph],
      );
      savePosition(candidate, 0, candidate.durationSeconds, false);
      cancelSpeech.current = speakOffline([candidate.title, ...sections], setStatus, {
        voiceURI: alternateVoice?.voiceURI,
        language: candidate.language || language || 'en',
        rate: rate * 0.94,
        volume,
        onFinish: (completed) => {
          setPlaying(false);
          setPaused(false);
          if (completed) {
            savePosition(candidate, candidate.durationSeconds, candidate.durationSeconds, true);
          }
        },
      });
      return;
    }

    setUsingTts(false);
    const src = candidate.localFile
      ? candidate.localFile.startsWith('screenwell://')
        ? candidate.localFile
        : new URL(candidate.localFile, window.location.href).href
      : candidate.remoteUrl
        ? `screenwell://app/story-stream?url=${encodeURIComponent(candidate.remoteUrl)}`
        : '';

    if (!src) {
      setPlaying(false);
      setStatus('Story has no valid playback source.');
      return;
    }

    setPlaying(true);
    pendingResumeTime.current = resumeAt > 1 ? resumeAt : null;
    if (audio.src === src) {
      audio.currentTime = resumeAt > 1 ? resumeAt : 0;
    } else {
      audio.src = src;
    }
    audio.volume = volume;
    audio.playbackRate = rate;
    setCurrentTime(resumeAt > 1 ? resumeAt : 0);
    setAudioDuration(candidate.durationSeconds);

    try {
      await audio.play();
      if (pendingResumeTime.current && Number.isFinite(audio.duration)) {
        audio.currentTime = Math.min(pendingResumeTime.current, Math.max(0, audio.duration - 1));
        pendingResumeTime.current = null;
      }
      savePosition(
        candidate,
        audio.currentTime,
        audio.duration || candidate.durationSeconds,
        false,
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setPlaying(false);
      setStatus(
        candidate.cached
          ? 'Audio could not play. Try again or read the transcript.'
          : 'Online stream unavailable. Try another story or use offline cache.',
      );
    }
  };

  const play = async (story: LocalStory) => {
    if (!language) return;
    await playCandidate(localStoryToCandidate(story, language));
  };

  const playRandom = () => {
    const alternatives = playable.filter((story) => story.id !== selectedId);
    const pool = alternatives.length > 0 ? alternatives : playable;
    const next = pool[Math.floor(Math.random() * pool.length)];
    if (next) void play(next);
  };

  const runHybridDiscovery = async (
    opts: {
      forceOnline?: boolean;
      forceLlm?: boolean;
      mode?: 'local' | 'online' | 'ai';
      page?: number;
    } = {},
  ) => {
    if (!discoveryApi || !language) return;
    const mode = opts.mode ?? searchMode;
    const forceOnline = opts.forceOnline ?? mode === 'online';
    const forceLlm = opts.forceLlm ?? mode === 'ai';
    if ((forceOnline || forceLlm) && !config.onlineSearchEnabled) {
      setStatus('Enable online search in Engine & API keys first.');
      return;
    }
    if (activeRequestId.current) {
      void discoveryApi.cancelSearch(activeRequestId.current).catch(() => undefined);
    }
    const reqId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    activeRequestId.current = reqId;
    setSearching(true);
    setStatus('');
    try {
      const response = await discoveryApi.search({
        requestId: reqId,
        query,
        language,
        category,
        durationFilter,
        offlineOnly: mode === 'local',
        forceOnline,
        forceLlm,
        page: opts.page ?? 1,
        pageSize: 12,
      });
      if (activeRequestId.current !== reqId) return;
      setDiscoveryResult((prev) =>
        opts.page && opts.page > 1 && prev
          ? { ...response, results: [...prev.results, ...response.results] }
          : response,
      );
      if (response.notice) setStatus(response.notice);
      void discoveryApi
        .telemetry()
        .then(setTelemetry)
        .catch(() => undefined);
    } catch (error) {
      if (activeRequestId.current !== reqId) return;
      setStatus(
        error instanceof Error
          ? `Discovery paused: ${error.message}`
          : 'Could not search right now. Local stories remain ready offline.',
      );
    } finally {
      if (activeRequestId.current === reqId) {
        activeRequestId.current = null;
        setSearching(false);
      }
    }
  };

  const cancelDiscovery = () => {
    if (activeRequestId.current && discoveryApi) {
      void discoveryApi.cancelSearch(activeRequestId.current).catch(() => undefined);
      activeRequestId.current = null;
      setSearching(false);
      setStatus('Search cancelled.');
    }
  };

  const selectMode = (mode: 'local' | 'online' | 'ai') => {
    cancelDiscovery();
    if (activeCandidate && !activeCandidate.cached) {
      stopPlayback();
      player.current?.removeAttribute('src');
      player.current?.load();
      setActiveCandidate(null);
      setSelectedId('');
    }
    setDiscoveryResult(null);
    setStatus('');
    setSearchMode(mode);
  };

  const handlePin = async () => {
    if (!discoveryApi || !activeCandidate || pinBusy) return;
    setPinBusy(true);
    setStatus('Saving story for offline playback…');
    try {
      const pinned = await discoveryApi.pinStory(activeCandidate);
      setActiveCandidate(pinned);
      setStatus('Story saved offline and protected from cache eviction.');
      await refreshMetadata();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not download story offline.');
    } finally {
      setPinBusy(false);
    }
  };

  const handleSaveConfig = async (partial: Partial<StoryDiscoveryConfig>) => {
    if (!discoveryApi) return;
    try {
      const updated = await discoveryApi.setConfig(partial);
      selectMode('local');
      setConfig(updated);
      setDiscoveryResult(null);
      setStatus(
        partial.featureEnabled === false
          ? 'Switched to classic offline story library.'
          : 'Story discovery preferences updated.',
      );
      await refreshMetadata();
    } catch {
      setStatus('Could not save discovery settings.');
    }
  };

  const handleResumeHistory = (entry: StoryHistoryEntry) => {
    const localMatch = storiesFor(entry.language as StoryLanguage, 'any').find(
      (s) => s.id === entry.storyId,
    );
    if (localMatch) {
      setLanguage(entry.language as StoryLanguage);
      void playCandidate(
        localStoryToCandidate(localMatch, entry.language as StoryLanguage),
        entry.completed ? 0 : entry.positionSeconds,
      );
      return;
    }
    const cachedMatch = cachedItems.find((c) => c.id === entry.storyId);
    if (cachedMatch) {
      void playCandidate(
        {
          id: cachedMatch.id,
          title: cachedMatch.title,
          description: cachedMatch.description,
          category: cachedMatch.category,
          language: cachedMatch.language,
          durationSeconds: cachedMatch.durationSeconds,
          source: cachedMatch.source,
          sourceId: cachedMatch.sourceId,
          sourceType: 'cache',
          playbackKind: cachedMatch.playbackKind,
          license: cachedMatch.license,
          verified: true,
          cached: true,
          pinned: cachedMatch.pinned,
          score: 1,
          matchReasons: ['Cached offline'],
          tags: [],
          localFile: cachedMatch.localFile
            ? `screenwell://app/story-cache/${encodeURIComponent(cachedMatch.localFile)}`
            : undefined,
          paragraphs: cachedMatch.textJson
            ? (JSON.parse(cachedMatch.textJson) as string[])
            : undefined,
        },
        entry.completed ? 0 : entry.positionSeconds,
      );
      return;
    }
    setStatus('This story is no longer in local cache. Search again to stream it.');
  };

  const displayedShelf: StoryCandidate[] = useMemo(() => {
    if (enhanced && discoveryResult && query.trim()) return discoveryResult.results;
    if (!language) return [];
    const base =
      category === 'any' && !query && durationFilter === 'any'
        ? [
            matching[0],
            matching[15],
            matching[20],
            matching[25],
            matching[30],
            matching[55],
          ].filter(Boolean)
        : matching.slice(0, 6);
    return base.map((story) => localStoryToCandidate(story, language));
  }, [enhanced, discoveryResult, query, language, category, durationFilter, matching]);

  const pathBadge = discoveryResult?.metrics.pathUsed;

  return (
    <section className="card break-stories" aria-labelledby={headingId}>
      <div className="break-story-heading">
        <span className="stat-icon green" aria-hidden="true">
          <Headphones size={21} />
        </span>
        <div>
          <h1 id={headingId}>{timed ? 'Story break' : 'Stories'}</h1>
          <p className="muted">
            {timed
              ? 'Choose a language and a category, then look away as you listen.'
              : enhanced
                ? '150 offline stories with optional online search and audio streaming.'
                : '150 stories · Every story has audio and text in English, Hindi and Kannada.'}
          </p>
        </div>
      </div>

      {enhanced && !timed && (
        <div className="story-discovery-bar" aria-label="Discovery pipeline status">
          <div className="story-path-badges">
            {discoveryResult ? (
              <>
                <span
                  className={`story-badge ${
                    pathBadge === 'local-cache'
                      ? 'cache'
                      : pathBadge === 'direct-api'
                        ? 'api'
                        : pathBadge === 'llm-fallback'
                          ? 'llm'
                          : 'offline'
                  }`}
                >
                  {pathBadge === 'local-cache'
                    ? 'Local Cache'
                    : pathBadge === 'direct-api'
                      ? 'Direct API'
                      : pathBadge === 'llm-fallback'
                        ? 'LLM-Assisted'
                        : 'Offline Fallback'}
                </span>
                <span className="muted">
                  {discoveryResult.metrics.latencyMs} ms · {discoveryResult.metrics.networkRequests}{' '}
                  API · {discoveryResult.metrics.llmInvocations} LLM
                </span>
              </>
            ) : (
              <span className="story-badge cache">
                <WifiOff size={12} aria-hidden="true" /> Local cache first
              </span>
            )}
            {config.onlineSearchEnabled && (
              <span className="story-badge api">
                <Globe size={12} aria-hidden="true" /> Online audio ready
              </span>
            )}
            {config.onlineSearchEnabled && config.llmFallbackEnabled && (
              <span className="story-badge llm">
                <Sparkles size={12} aria-hidden="true" />{' '}
                {secretsStatus?.llmConfigured
                  ? `LLM ready (${secretsStatus.llmProvider})`
                  : 'Smart AI ready'}
              </span>
            )}
          </div>
          <div className="story-search-modes" role="group" aria-label="Search mode">
            <button
              type="button"
              className={searchMode === 'local' ? 'primary' : 'secondary'}
              aria-pressed={searchMode === 'local'}
              onClick={() => selectMode('local')}
            >
              <WifiOff size={13} aria-hidden="true" /> Local
            </button>
            <button
              type="button"
              className={searchMode === 'online' ? 'primary' : 'secondary'}
              aria-pressed={searchMode === 'online'}
              onClick={() => selectMode('online')}
            >
              <Globe size={13} aria-hidden="true" /> Online audio
            </button>
            <button
              type="button"
              className={searchMode === 'ai' ? 'primary' : 'secondary'}
              aria-pressed={searchMode === 'ai'}
              onClick={() => selectMode('ai')}
            >
              <Sparkles size={13} aria-hidden="true" /> AI Smart Search
            </button>
          </div>
          {searchMode !== 'local' && !config.onlineSearchEnabled && (
            <p role="status">
              To send searches to online providers, enable online search under Engine &amp; API
              keys.
            </p>
          )}
          {searchMode === 'ai' && config.onlineSearchEnabled && (
            <p>
              {config.llmFallbackEnabled && secretsStatus?.llmConfigured
                ? 'Your query and matching story details can go to your configured AI provider.'
                : 'Local keyword matching with online sources. Cloud AI is off or unconfigured.'}
            </p>
          )}
          {!config.featureEnabled && (
            <button
              type="button"
              className="secondary"
              onClick={() => void handleSaveConfig({ featureEnabled: true })}
            >
              Enable smart discovery
            </button>
          )}
        </div>
      )}

      {!enhanced && discoveryApi && !timed && (
        <div className="story-results-meta">
          <span>Classic offline mode is active.</span>
          <button
            type="button"
            className="text-button"
            onClick={() => void handleSaveConfig({ featureEnabled: true })}
          >
            <RotateCcw size={14} aria-hidden="true" /> Enable hybrid story discovery
          </button>
        </div>
      )}

      <div className="break-story-controls">
        <label>
          Language
          <select
            value={language}
            disabled={playing}
            onChange={(event) => {
              setCategory('any');
              setQuery('');
              setDiscoveryResult(null);
              setLanguage(event.target.value as StoryLanguage | '');
              setVoiceURI('');
              setSelectedId('');
              setActiveCandidate(null);
              setStatus('');
            }}
          >
            <option value="" disabled>
              Choose a language
            </option>
            {Object.entries(storyLanguages).map(([code, name]) => (
              <option value={code} lang={code} key={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Category
          <select
            value={category}
            disabled={playing || !language}
            onChange={(event) => {
              setCategory(event.target.value as StoryCategory);
              setQuery('');
              setDiscoveryResult(null);
              setSelectedId('');
              setActiveCandidate(null);
              setStatus('');
            }}
          >
            {Object.entries(storyCategories).map(([code, name]) => (
              <option value={code} key={code}>
                {name} · {language ? storiesFor(language, code as StoryCategory).length : ''}
              </option>
            ))}
          </select>
        </label>
        {enhanced && !timed && (
          <label>
            Duration
            <select
              aria-label="Duration"
              value={durationFilter}
              disabled={playing || !language}
              onChange={(event) => {
                setDurationFilter(event.target.value as StoryDurationFilter);
                setDiscoveryResult(null);
              }}
            >
              <option value="any">Any length</option>
              <option value="under-60">Under 1 min</option>
              <option value="60-120">1–2 min</option>
              <option value="120-300">2–5 min</option>
              <option value="over-300">5+ min</option>
            </select>
          </label>
        )}
        <button className="primary" onClick={playRandom} disabled={playing || !playable.length}>
          <Shuffle size={16} aria-hidden="true" /> Play a random story
        </button>
      </div>

      {enhanced && !timed && (
        <div className="story-pipeline-flow" aria-label="Story discovery pipeline steps">
          <div className={`story-pipeline-step ${query.trim() ? 'done' : ''}`}>
            <strong>1. Understand (LLM)</strong>
            <small>
              {discoveryResult?.extractedParams
                ? `${discoveryResult.extractedParams.keywords.slice(0, 3).join(', ')}${
                    discoveryResult.extractedParams.maxDurationSeconds
                      ? ` · ≤${Math.round(discoveryResult.extractedParams.maxDurationSeconds / 60)}m`
                      : ''
                  }`
                : config.onlineSearchEnabled &&
                    config.llmFallbackEnabled &&
                    secretsStatus?.llmConfigured
                  ? `${secretsStatus.llmProvider} ready`
                  : 'Smart local parser ready'}
            </small>
          </div>
          <div
            className={`story-pipeline-step ${
              searching
                ? 'active'
                : (discoveryResult?.metrics.networkRequests ?? 0) > 0
                  ? 'done'
                  : ''
            }`}
          >
            <strong>2. Web Search API</strong>
            <small>
              {searching
                ? 'Searching authorized sources…'
                : discoveryResult
                  ? `${discoveryResult.metrics.networkRequests} call(s) · ${discoveryResult.total} match(es)`
                  : 'Podcasts · LibriVox · Archive · Gutenberg'}
            </small>
          </div>
          <div
            className={`story-pipeline-step ${
              activeCandidate ? 'done' : (discoveryResult?.results.length ?? 0) > 0 ? 'active' : ''
            }`}
          >
            <strong>3. Audio / Text Story</strong>
            <small>
              {activeCandidate
                ? usingTts
                  ? 'Text → Offline TTS'
                  : 'Streaming audio story'
                : 'Stream audio or read via TTS'}
            </small>
          </div>
          <div
            className={`story-pipeline-step ${playing ? 'active' : activeCandidate ? 'done' : ''}`}
          >
            <strong>4. Story Player</strong>
            <small>
              {playing
                ? `Playing · ${formatDurationCompact(currentTime)}`
                : paused
                  ? 'Paused'
                  : 'Skip, seek, speed & sleep timer'}
            </small>
          </div>
        </div>
      )}

      <div className="break-story-controls">
        <label>
          Search titles
          <input
            type="search"
            placeholder={
              enhanced ? 'e.g. Play a 10-minute bedtime story about space.' : 'Find a story'
            }
            disabled={playing || !language}
            value={query}
            onChange={(event) => {
              cancelDiscovery();
              setQuery(event.target.value);
              setDiscoveryResult(null);
              setSelectedId('');
              setStatus('');
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && enhanced && !timed && query.trim()) {
                event.preventDefault();
                void runHybridDiscovery();
              }
            }}
          />
        </label>
        {enhanced && !timed && (
          <>
            {searching ? (
              <button type="button" className="secondary" onClick={cancelDiscovery}>
                <X size={15} aria-hidden="true" /> Cancel
              </button>
            ) : (
              <button
                type="button"
                className="secondary"
                disabled={
                  playing ||
                  !language ||
                  !query.trim() ||
                  (searchMode !== 'local' && !config.onlineSearchEnabled)
                }
                onClick={() => void runHybridDiscovery()}
              >
                <Search size={15} aria-hidden="true" /> Discover
              </button>
            )}
          </>
        )}
        <label>
          Browse stories
          <select
            aria-label="Story"
            lang={language || 'en'}
            value={selectedLocal ? selectedId : ''}
            disabled={playing || !stories.length}
            onChange={(event) => {
              const id = event.target.value;
              setSelectedId(id);
              const found = stories.find((s) => s.id === id);
              if (found && language) {
                setActiveCandidate(localStoryToCandidate(found, language));
                setActiveTranscript(found.paragraphs);
              }
              setStatus('');
            }}
          >
            <option value="" disabled>
              {matching.length
                ? 'Choose from ' + matching.length + (matching.length === 1 ? ' story' : ' stories')
                : language
                  ? 'No matches'
                  : 'Choose a language first'}
            </option>
            {matching.map((story) => (
              <option value={story.id} key={story.id} disabled={!fits(story.seconds)}>
                {story.title} · {formatCountdown(story.seconds * 1000)}
              </option>
            ))}
          </select>
        </label>
        <button
          className="secondary"
          disabled={
            !playing &&
            (!selected || (selected.sourceId === 'bundled' && !fits(selected.durationSeconds)))
          }
          onClick={() => {
            if (playing) stopPlayback();
            else if (selected) void playCandidate(selected);
          }}
        >
          {playing ? (
            <Square size={15} aria-hidden="true" />
          ) : (
            <Play size={16} aria-hidden="true" />
          )}
          {playing ? 'Stop story' : 'Play story'}
        </button>
      </div>

      {searching && (
        <p className="story-results-meta" role="status">
          <LoaderCircle size={15} aria-hidden="true" /> Searching local cache and authorized
          sources…
        </p>
      )}

      {selected && !enhanced && (
        <div className="break-story-selection">
          <h2 lang={language || 'en'}>{selected.title}</h2>
          {selected.source && selected.source !== 'ScreenWell Library' && (
            <p className="muted">Retelling from {selected.source}</p>
          )}
        </div>
      )}

      {selected && enhanced && !playing && (
        <div className="break-story-selection">
          <h2 lang={selected.language || 'en'}>{selected.title}</h2>
          {selected.source && selected.source !== 'ScreenWell Library' && (
            <p className="muted">Retelling from {selected.source}</p>
          )}
        </div>
      )}

      {enhanced && activeCandidate && (playing || paused) && (
        <StoryPlayerBar
          story={activeCandidate}
          playing={playing}
          paused={paused}
          currentTime={currentTime}
          duration={audioDuration}
          rate={rate}
          volume={volume}
          sleepOption={sleepOption}
          sleepRemainingSeconds={sleepRemaining}
          pinBusy={pinBusy}
          usingTts={usingTts}
          onTogglePause={() => {
            if (usingTts) {
              stopPlayback();
              return;
            }
            const audio = player.current;
            if (!audio) return;
            if (audio.paused) {
              void audio.play().catch(() => undefined);
            } else {
              audio.pause();
            }
          }}
          onStop={stopPlayback}
          onSeek={(secs) => {
            const audio = player.current;
            if (!audio) return;
            audio.currentTime = secs;
            setCurrentTime(secs);
          }}
          onRateChange={setRate}
          onVolumeChange={setVolume}
          onSleepChange={handleSleepChange}
          onPin={() => void handlePin()}
        />
      )}

      <details className="break-story-transcript">
        <summary>Narration settings</summary>
        <div className="break-story-controls">
          <label>
            Narrator
            <select
              value={voiceURI}
              disabled={playing}
              onChange={(e) => setVoiceURI(e.target.value)}
            >
              <option value="">ScreenWell recording</option>
              {voices.map((voice) => (
                <option key={voice.voiceURI} value={voice.voiceURI}>
                  {voice.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Speed
            <select
              value={rate}
              disabled={playing}
              onChange={(e) => setRate(Number(e.target.value))}
            >
              <option value={0.75}>Slow</option>
              <option value={0.9}>Relaxed</option>
              <option value={1}>Natural</option>
              <option value={1.1}>Brisk</option>
              <option value={1.25}>Fast</option>
            </select>
          </label>
          <label>
            Volume
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={volume}
              disabled={playing}
              onChange={(e) => setVolume(Number(e.target.value))}
            />
          </label>
        </div>
      </details>

      <audio
        ref={player}
        preload="none"
        onLoadedMetadata={(event) => {
          const el = event.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) setAudioDuration(el.duration);
          if (pendingResumeTime.current && el.duration > 1) {
            el.currentTime = Math.min(pendingResumeTime.current, Math.max(0, el.duration - 1));
            pendingResumeTime.current = null;
          }
        }}
        onTimeUpdate={(event) => {
          const el = event.currentTarget;
          setCurrentTime(el.currentTime);
          if (activeCandidateRef.current && Date.now() - lastHistorySaveAt.current > 5000) {
            lastHistorySaveAt.current = Date.now();
            savePosition(
              activeCandidateRef.current,
              el.currentTime,
              el.duration || activeCandidateRef.current.durationSeconds,
              false,
            );
          }
        }}
        onPlaying={() => {
          setPlaying(true);
          setPaused(false);
          setStatus('Playing. You can look away now.');
        }}
        onPause={(event) => {
          const el = event.currentTarget;
          // Distinguish user pause vs full stop in enhanced player bar.
          if (enhanced && el.currentTime > 0 && !el.ended && el.src) {
            setPaused(true);
            setPlaying(false);
            setStatus('Paused.');
            savePosition(
              activeCandidateRef.current,
              el.currentTime,
              el.duration || activeCandidateRef.current?.durationSeconds || 0,
              false,
            );
          } else {
            setPlaying(false);
            setPaused(false);
            setStatus('');
          }
        }}
        onEnded={() => {
          setPlaying(false);
          setPaused(false);
          setSleepDeadline(null);
          setSleepRemaining(null);
          if (activeCandidateRef.current) {
            savePosition(
              activeCandidateRef.current,
              activeCandidateRef.current.durationSeconds,
              activeCandidateRef.current.durationSeconds,
              true,
            );
          }
          setStatus(timed ? 'Story finished. Enjoy the rest of your break.' : 'Story finished.');
        }}
        onError={() => {
          setPlaying(false);
          setPaused(false);
          setStatus('Audio could not play. Try again or read the transcript.');
        }}
      />

      <div className="break-story-footer muted">
        <p className="break-story-status" role="status">
          {status ||
            (language && matching.length > 0 && !playable.length
              ? 'No stories here fit the time left. Choose a longer break or try another category.'
              : 'Narration and transcripts are available offline.')}
        </p>
        {timed && (
          <span role="timer" aria-label="Break time remaining">
            {formatCountdown(remainingMs)} left
          </span>
        )}
      </div>

      {!timed && !playing && (
        <section className="story-shelf">
          <h2>{query ? 'Search results' : 'Explore the collection'}</h2>
          <div>
            {displayedShelf.map((story) => (
              <button type="button" key={story.id} onClick={() => void playCandidate(story)}>
                <span>
                  <Play size={17} />
                </span>
                <div>
                  <strong lang={story.language}>{story.title}</strong>
                  <small>
                    {storyCategories[
                      story.category === 'krishnaEpic'
                        ? 'epic'
                        : ((story.category in storyCategories
                            ? story.category
                            : 'moral') as StoryCategory)
                    ] ?? story.source}{' '}
                    · {formatDurationCompact(story.durationSeconds)}
                  </small>
                  {enhanced && (
                    <span className="story-card-badges">
                      <span
                        className={`story-card-pill ${
                          story.playbackKind === 'youtube-external'
                            ? 'youtube'
                            : story.pinned || story.cached
                              ? 'pinned'
                              : ''
                        }`}
                      >
                        {story.sourceId === 'bundled'
                          ? 'Offline Audio'
                          : story.sourceId === 'podcasts'
                            ? 'Podcast Audio'
                            : story.sourceId === 'youtube'
                              ? 'YouTube · External'
                              : story.sourceId === 'librivox'
                                ? 'LibriVox Audio'
                                : story.sourceId === 'archive'
                                  ? 'Archive Audio'
                                  : story.pinned
                                    ? 'Downloaded'
                                    : story.cached
                                      ? 'Cached'
                                      : story.playbackKind === 'tts-text'
                                        ? 'TTS Text'
                                        : 'Audio Stream'}
                      </span>
                      {story.matchReasons[0] && story.sourceId !== 'bundled' && (
                        <span className="story-card-pill">{story.matchReasons[0]}</span>
                      )}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
          {displayedShelf.length === 0 && <p>Try another title or clear your search.</p>}
          {enhanced && discoveryResult?.hasMore && (
            <button
              type="button"
              className="secondary"
              disabled={searching}
              onClick={() => void runHybridDiscovery({ page: discoveryResult.page + 1 })}
            >
              Show more results
            </button>
          )}
        </section>
      )}

      {selected && (activeTranscript.length > 0 || (selected.paragraphs?.length ?? 0) > 0) && (
        <details className="break-story-transcript" key={selected.id}>
          <summary>Read the transcript</summary>
          <div lang={selected.language || language || 'en'}>
            {(activeTranscript.length > 0 ? activeTranscript : (selected.paragraphs ?? [])).map(
              (paragraph) => (
                <p key={paragraph.slice(0, 48)}>{paragraph}</p>
              ),
            )}
          </div>
        </details>
      )}

      {enhanced && !timed && discoveryApi && (
        <StoryDiscoveryPanel
          config={config}
          cacheStats={cacheStats}
          cachedItems={cachedItems}
          history={history}
          telemetry={telemetry}
          secretsStatus={secretsStatus}
          onSaveConfig={handleSaveConfig}
          onSaveCredentials={async (input: StoryCredentialsInput) => {
            const nextSecrets = await discoveryApi.saveCredentials(input);
            setSecretsStatus(nextSecrets);
            await refreshMetadata();
          }}
          onClearCredentials={async () => {
            const nextSecrets = await discoveryApi.clearCredentials();
            setSecretsStatus(nextSecrets);
            await refreshMetadata();
          }}
          onTestLlm={() => discoveryApi.testLlm()}
          onResumeHistory={handleResumeHistory}
          onClearHistory={async () => {
            await discoveryApi.clearHistory();
            setHistory([]);
            setStatus('Listening history cleared.');
          }}
          onRemoveCache={async (id) => {
            await discoveryApi.removeCached(id);
            await refreshMetadata();
            setStatus('Removed item from cache.');
          }}
          onUnpinCache={async (id) => {
            await discoveryApi.unpinStory(id);
            await refreshMetadata();
            setStatus('Story unpinned; it may be evicted when cache fills.');
          }}
          onClearCache={async () => {
            await discoveryApi.clearCache(false);
            await refreshMetadata();
            setStatus('Cleared evictable cache. Downloaded stories were kept.');
          }}
        />
      )}
    </section>
  );
}
