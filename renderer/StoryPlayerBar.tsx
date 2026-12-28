import {
  Download,
  Pause,
  Play,
  Pin,
  RotateCcw,
  RotateCw,
  Square,
  Timer,
  Volume2,
} from 'lucide-react';
import { formatDurationCompact, type StoryCandidate } from '../shared/story-discovery';

export type SleepTimerOption = 'off' | '300' | '600' | '900' | '1800' | 'end';

export function StoryPlayerBar({
  story,
  playing,
  paused,
  currentTime,
  duration,
  rate,
  volume,
  sleepOption,
  sleepRemainingSeconds,
  pinBusy,
  usingTts,
  onTogglePause,
  onStop,
  onSeek,
  onRateChange,
  onVolumeChange,
  onSleepChange,
  onPin,
}: {
  story: StoryCandidate;
  playing: boolean;
  paused: boolean;
  currentTime: number;
  duration: number;
  rate: number;
  volume: number;
  sleepOption: SleepTimerOption;
  sleepRemainingSeconds: number | null;
  pinBusy: boolean;
  usingTts: boolean;
  onTogglePause: () => void;
  onStop: () => void;
  onSeek: (seconds: number) => void;
  onRateChange: (rate: number) => void;
  onVolumeChange: (volume: number) => void;
  onSleepChange: (option: SleepTimerOption) => void;
  onPin: () => void;
}) {
  const safeDuration = Math.max(duration || story.durationSeconds || 0, 1);
  const sourceLabel = usingTts
    ? 'Offline TTS'
    : story.playbackKind === 'youtube-external'
      ? 'YouTube External'
      : story.pinned && story.sourceId === 'bundled'
        ? 'Bundled Offline'
        : story.pinned
          ? 'Downloaded Offline'
          : story.cached
            ? 'Cached Offline'
            : story.sourceId === 'podcasts'
              ? 'Podcast Audio'
              : 'Audio Stream';

  return (
    <div className="story-player-bar" role="region" aria-label="Story playback controls">
      <div className="story-player-top">
        <div className="story-player-title">
          <strong lang={story.language || 'en'}>{story.title}</strong>
          <small>
            {story.sourceId === 'bundled' && story.source !== 'ScreenWell Library'
              ? 'Retelling from '
              : ''}
            {story.source} · {story.license}
          </small>
        </div>
        <span className={`story-badge ${story.cached ? 'cache' : 'api'}`}>{sourceLabel}</span>
        {story.sourceId !== 'bundled' && story.sourceId !== 'podcasts' && !story.pinned && (
          <button
            type="button"
            className="secondary"
            disabled={pinBusy}
            onClick={onPin}
            aria-label="Download story for offline playback"
          >
            <Download size={14} aria-hidden="true" />
            {pinBusy ? 'Saving…' : 'Save offline'}
          </button>
        )}
        {story.pinned && story.sourceId !== 'bundled' && (
          <span className="story-badge cache">
            <Pin size={12} aria-hidden="true" /> Protected
          </span>
        )}
      </div>

      {!usingTts && (
        <div className="story-seek-row">
          <span>{formatDurationCompact(currentTime)}</span>
          <input
            type="range"
            aria-label="Seek position"
            min={0}
            max={safeDuration}
            step={1}
            value={Math.min(currentTime, safeDuration)}
            onChange={(event) => onSeek(Number(event.target.value))}
          />
          <span>{formatDurationCompact(safeDuration)}</span>
        </div>
      )}

      <div className="story-player-actions">
        {!usingTts && (
          <button
            type="button"
            className="secondary"
            onClick={() => onSeek(Math.max(0, currentTime - 15))}
            aria-label="Skip back 15 seconds"
            title="Back 15s"
          >
            <RotateCcw size={14} aria-hidden="true" />
            15s
          </button>
        )}
        <button
          type="button"
          className="secondary"
          onClick={onTogglePause}
          aria-label={playing && !paused ? 'Pause story' : 'Resume story'}
        >
          {playing && !paused ? (
            <Pause size={15} aria-hidden="true" />
          ) : (
            <Play size={15} aria-hidden="true" />
          )}
          {playing && !paused ? 'Pause' : 'Resume'}
        </button>
        {!usingTts && (
          <button
            type="button"
            className="secondary"
            onClick={() => onSeek(Math.min(safeDuration, currentTime + 15))}
            aria-label="Skip forward 15 seconds"
            title="Forward 15s"
          >
            15s
            <RotateCw size={14} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="secondary" onClick={onStop} aria-label="Stop playback">
          <Square size={14} aria-hidden="true" />
          Stop
        </button>
        <label>
          Speed
          <select
            aria-label="Playback speed"
            value={rate}
            onChange={(event) => onRateChange(Number(event.target.value))}
          >
            <option value={0.75}>0.75×</option>
            <option value={0.9}>0.9×</option>
            <option value={1}>1×</option>
            <option value={1.1}>1.1×</option>
            <option value={1.25}>1.25×</option>
            <option value={1.5}>1.5×</option>
          </select>
        </label>
        <label>
          <Volume2 size={14} aria-hidden="true" />
          <input
            type="range"
            aria-label="Playback volume"
            min={0.1}
            max={1}
            step={0.05}
            value={volume}
            onChange={(event) => onVolumeChange(Number(event.target.value))}
          />
        </label>
        <label>
          <Timer size={14} aria-hidden="true" />
          <select
            aria-label="Sleep timer"
            value={sleepOption}
            onChange={(event) => onSleepChange(event.target.value as SleepTimerOption)}
          >
            <option value="off">Sleep timer off</option>
            <option value="300">5 min</option>
            <option value="600">10 min</option>
            <option value="900">15 min</option>
            <option value="1800">30 min</option>
            <option value="end">End of story</option>
          </select>
        </label>
        {sleepRemainingSeconds !== null && (
          <span className="story-badge" role="timer" aria-label="Sleep timer remaining">
            {formatDurationCompact(sleepRemainingSeconds)} left
          </span>
        )}
      </div>
    </div>
  );
}
