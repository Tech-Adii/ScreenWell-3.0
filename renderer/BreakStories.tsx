import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Headphones, Play, Shuffle, Square } from 'lucide-react';
import { storyFits } from '../shared/break-stories';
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

type Story = ReturnType<typeof storiesFor>[number];
const noStories: Story[] = [];

export default function BreakStories({ remainingMs }: { remainingMs?: number }) {
  const timed = remainingMs !== undefined;
  const headingId = useId();
  const player = useRef<HTMLAudioElement>(null);
  const cancelSpeech = useRef<(() => void) | undefined>(undefined);
  const [language, setLanguage] = useState<StoryLanguage | ''>(timed ? '' : 'en');
  const [category, setCategory] = useState<StoryCategory>('any');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState('');
  const [voiceURI, setVoiceURI] = useState('');
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(0.9);
  const voices = useOfflineVoices(language || 'en');
  const alternateVoice = voices.find((voice) => voice.voiceURI === voiceURI);
  const stories = useMemo(
    () => (language ? storiesFor(language, category) : noStories),
    [language, category],
  );
  const matching = stories.filter((story) =>
    story.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const selected = stories.find((story) => story.id === selectedId);
  const fits = (story: Story) =>
    remainingMs === undefined || storyFits(story.seconds / rate, remainingMs);
  const playable = matching.filter(fits);

  useEffect(() => {
    const audio = player.current;
    return () => {
      audio?.pause();
      cancelSpeech.current?.();
    };
  }, []);

  const play = async (story: Story) => {
    const audio = player.current;
    if (!audio || !fits(story)) return;
    const src = new URL(`./stories/${story.file}`, window.location.href).href;
    setSelectedId(story.id);
    setStatus('');
    setPlaying(true);
    stopSpeech();
    if (alternateVoice && language) {
      const sections = story.paragraphs.flatMap(
        (paragraph) => paragraph.match(/[^.!?।]+[.!?।]?/g) ?? [paragraph],
      );
      cancelSpeech.current = speakOffline([story.title, ...sections], setStatus, {
        voiceURI: alternateVoice.voiceURI,
        language,
        rate: rate * 0.94,
        volume,
        onFinish: () => setPlaying(false),
      });
      return;
    }
    cancelSpeech.current = undefined;
    if (audio.src === src) audio.currentTime = 0;
    else audio.src = src;
    audio.volume = volume;
    audio.playbackRate = rate;
    try {
      await audio.play();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setPlaying(false);
      setStatus('Audio could not play. Try again or read the transcript.');
    }
  };

  const playRandom = () => {
    const alternatives = playable.filter((story) => story.id !== selectedId);
    const pool = alternatives.length > 0 ? alternatives : playable;
    const next = pool[Math.floor(Math.random() * pool.length)];
    if (next) void play(next);
  };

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
              : '150 stories · Every story has audio and text in English, Hindi and Kannada.'}
          </p>
        </div>
      </div>
      <div className="break-story-controls">
        <label>
          Language
          <select
            value={language}
            disabled={playing}
            onChange={(event) => {
              setCategory('any');
              setQuery('');
              setLanguage(event.target.value as StoryLanguage | '');
              setVoiceURI('');
              setSelectedId('');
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
              setSelectedId('');
              setStatus('');
            }}
          >
            {Object.entries(storyCategories)

              .map(([code, name]) => (
                <option value={code} key={code}>
                  {name} · {language ? storiesFor(language, code as StoryCategory).length : ''}
                </option>
              ))}
          </select>
        </label>
        <button className="primary" onClick={playRandom} disabled={playing || !playable.length}>
          <Shuffle size={16} aria-hidden="true" /> Play a random story
        </button>
      </div>
      <div className="break-story-controls">
        <label>
          Search titles
          <input
            type="search"
            placeholder="Find a story"
            disabled={playing || !language}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedId('');
              setStatus('');
            }}
          />
        </label>
        <label>
          Browse stories
          <select
            aria-label="Story"
            lang={language || 'en'}
            value={selectedId}
            disabled={playing || !stories.length}
            onChange={(event) => {
              setSelectedId(event.target.value);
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
              <option value={story.id} key={story.id} disabled={!fits(story)}>
                {story.title} · {formatCountdown(story.seconds * 1000)}
              </option>
            ))}
          </select>
        </label>
        <button
          className="secondary"
          disabled={!playing && (!selected || !fits(selected))}
          onClick={() => {
            if (playing) {
              cancelSpeech.current?.();
              cancelSpeech.current = undefined;
              player.current?.pause();
              setStatus('Narration stopped.');
            } else if (selected) void play(selected);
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
      {selected && (
        <div className="break-story-selection">
          <h2 lang={language || 'en'}>{selected.title}</h2>
          {selected.source && <p className="muted">Retelling from {selected.source}</p>}
        </div>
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
              <option value={0.9}>Relaxed</option>
              <option value={1}>Natural</option>
              <option value={1.1}>Brisk</option>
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
        onPlaying={() => {
          setPlaying(true);
          setStatus('Playing. You can look away now.');
        }}
        onPause={() => {
          setPlaying(false);
          setStatus('');
        }}
        onEnded={() => {
          setPlaying(false);
          setStatus(timed ? 'Story finished. Enjoy the rest of your break.' : 'Story finished.');
        }}
        onError={() => {
          setPlaying(false);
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
            {(category === 'any' && !query
              ? [
                  matching[0],
                  matching[15],
                  matching[20],
                  matching[25],
                  matching[30],
                  matching[55],
                ].filter(Boolean)
              : matching.slice(0, 6)
            ).map((story) => (
              <button type="button" key={story.id} onClick={() => void play(story)}>
                <span>
                  <Play size={17} />
                </span>
                <div>
                  <strong>{story.title}</strong>
                  <small>
                    {
                      storyCategories[
                        story.category === 'krishnaEpic'
                          ? 'epic'
                          : (story.category as StoryCategory)
                      ]
                    }{' '}
                    · {formatCountdown(story.seconds * 1000)}
                  </small>
                </div>
              </button>
            ))}
          </div>
          {matching.length === 0 && <p>Try another title or clear your search.</p>}
        </section>
      )}
      {selected && (
        <details className="break-story-transcript" key={selected.id}>
          <summary>Read the transcript</summary>
          <div lang={language || 'en'}>
            {selected.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
