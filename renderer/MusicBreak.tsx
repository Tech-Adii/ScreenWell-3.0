import { useState, useEffect, useRef } from 'react';
import { FolderOpen, RefreshCw, Shuffle, Music2 } from 'lucide-react';
import { formatCountdown } from '../shared/wellness';
export default function MusicBreak({ remainingMs }: { remainingMs?: number }) {
  const [songs, setSongs] = useState<string[]>([]);
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [playing, setPlaying] = useState('');
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState('');
  const player = useRef<HTMLAudioElement>(null);
  async function refresh(open = false) {
    try {
      const tracks = await window.screenwell.songs(open);
      setSongs(tracks);
      setFirst((prev) => (tracks.includes(prev) ? prev : (tracks[0] ?? '')));
      setSecond('');
      setError('');
    } catch {
      setError('Could not access ScreenWell Songs. Check your Music folder permissions.');
    }
  }
  useEffect(() => {
    const audio = player.current;
    void refresh();
    return () => {
      audio?.pause();
      audio?.removeAttribute('src');
      audio?.load();
    };
  }, []);
  const play = (name: string) => {
    const audio = player.current;
    if (!audio) return;
    setError('');
    setPlaying(name);
    audio.src = 'screenwell://app/songs/' + encodeURIComponent(name);
    audio.volume = 0.6;
    void audio.play().catch((e) => {
      if (e.name !== 'AbortError') {
        setPlaying('');
        setError('Could not play this song. Try another audio file.');
      }
    });
  };
  return (
    <section className="card music-library">
      <div className="record-cover">
        <div className={'disc ' + (playing && !paused ? 'spinning' : '')}>
          <Music2 size={28} />
        </div>
        <div>
          <p className="eyebrow">
            {playing ? (paused ? 'PAUSED' : 'NOW PLAYING') : 'SCREENWELL SONGS'} ·{' '}
            {remainingMs !== undefined
              ? formatCountdown(remainingMs) + ' left'
              : songs.length === 1
                ? '1 track'
                : songs.length + ' tracks'}
          </p>
          <h1>{playing ? playing.replace(/\.[^.]+$/, '') : 'Music for your break'}</h1>
          <p>
            {playing
              ? playing === first && second
                ? 'Up next · ' + second
                : 'Last track'
              : 'Pick one or two songs from your own collection.'}
          </p>
          <audio
            hidden={!playing}
            controls
            ref={player}
            onPause={() => setPaused(true)}
            onPlaying={() => setPaused(false)}
            onEnded={() => {
              if (playing === first && second) play(second);
              else setPlaying('');
            }}
          />
        </div>
      </div>
      <div>
        <button className="secondary" disabled={!!playing} onClick={() => void refresh(true)}>
          <FolderOpen size={17} /> Open songs folder
        </button>{' '}
        <button className="secondary" disabled={!!playing} onClick={() => void refresh()}>
          <RefreshCw size={16} /> Refresh songs
        </button>
        {songs.length > 1 && (
          <button
            className="secondary"
            disabled={!!playing}
            onClick={() => {
              const i = Math.floor(Math.random() * songs.length);
              setFirst(songs[i]);
              setSecond(
                songs[(i + 1 + Math.floor(Math.random() * (songs.length - 1))) % songs.length],
              );
            }}
          >
            <Shuffle size={16} /> Shuffle pair
          </button>
        )}
      </div>
      {songs.length > 0 ? (
        <>
          <label>
            First song
            <select
              disabled={!!playing}
              value={first}
              onChange={(e) => {
                setFirst(e.target.value);
                setSecond('');
              }}
            >
              {songs.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Second song (optional)
            <select disabled={!!playing} value={second} onChange={(e) => setSecond(e.target.value)}>
              <option value="">One song only</option>
              {songs
                .filter((x) => x !== first)
                .map((s) => (
                  <option key={s}>{s}</option>
                ))}
            </select>
          </label>
          {playing ? (
            <button
              className="secondary"
              onClick={() => {
                player.current?.pause();
                setPlaying('');
              }}
            >
              Stop music
            </button>
          ) : (
            <button className="primary" onClick={() => play(first)}>
              Play {second ? 'both songs' : 'song'}
            </button>
          )}
        </>
      ) : (
        <p>Open the folder, copy your music into it, then select Refresh songs.</p>
      )}
      <small>Music → ScreenWell Songs · MP3, WAV, FLAC, OGG, Opus and M4A</small>
      <p className="muted">Playback stops when you leave this page or your break ends.</p>
      {error && <strong role="alert">{error}</strong>}
    </section>
  );
}
