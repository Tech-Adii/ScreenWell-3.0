import { useRef, useState } from 'react';
import { Settings as SettingsType } from '../shared/types';
import { playReminderSound } from './reminderSound';
import { Toggle } from './components';
import { BlinkPreferences } from './BlinkPreferences';
import { AppearanceStudio, appearanceKeys } from './AppearanceStudio';
import { speakOffline, stopSpeech } from './speech';
import { useOfflineVoices } from './useOfflineVoices';
import { useEffect } from 'react';
import { Presentation } from 'lucide-react';
import './mentor-demo.css';
export default function Settings({
  demo,
  navigate,
  settings,
  save,
  openTutorial,
}: {
  demo: boolean;
  navigate: (page: 'Your progress' | 'Move & reset') => void;
  openTutorial: () => void;
  settings: SettingsType;
  save: (s: SettingsType) => Promise<void>;
}) {
  const [s, set] = useState(settings);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const voices = useOfflineVoices('en');
  const [demoError, setDemoError] = useState('');
  async function present(action: 'start' | 'exit' | 'water' | 'break') {
    setBusy(true);
    setDemoError('');
    try {
      if (action === 'start' || action === 'exit') {
        const result = await window.screenwell.demo(action === 'start');
        if (result.demo) navigate('Your progress');
      } else {
        const result = await window.screenwell.demoReminder(action);
        if (result.engine.pending?.type !== action)
          setDemoError(
            'This reminder is paused. Check demo reminder settings or leave and restart the demo.',
          );
      }
    } catch {
      setDemoError('Could not open this demo action. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  // Follow external changes (for example the header theme toggle) for fields the
  // user has not edited in this draft, instead of saving stale values over them.
  const previousSettings = useRef(settings);
  useEffect(() => {
    const previous = previousSettings.current;
    if (previous === settings) return;
    previousSettings.current = settings;
    set((draft) => {
      const merged: Record<string, unknown> = { ...draft };
      let changed = false;
      (Object.keys(settings) as (keyof SettingsType)[]).forEach((key) => {
        if (draft[key] === previous[key] && settings[key] !== previous[key]) {
          merged[key] = settings[key];
          changed = true;
        }
      });
      return changed ? (merged as unknown as SettingsType) : draft;
    });
  }, [settings]);
  useEffect(() => () => stopSpeech(), []);
  useEffect(() => {
    if (!s.voice) stopSpeech();
  }, [s.voice]);
  const update = <K extends keyof SettingsType>(k: K, v: SettingsType[K]) => set({ ...s, [k]: v });
  const persist = async (appearanceOnly = false) => {
    setBusy(true);
    try {
      const keys = appearanceOnly
        ? appearanceKeys
        : ([
            ...appearanceKeys,
            'startAtLogin',
            'sound',
            'chime',
            'voice',
            'voiceURI',
            'autoDelay',
            'idlePause',
            'lowBlinkEnabled',
            'lowBlinkRate',
          ] as const);
      const changes = Object.fromEntries(keys.map((key) => [key, s[key]]));
      await save({ ...settings, ...changes });
      setStatus(appearanceOnly ? 'Your colours and motion are ready.' : 'Preferences saved.');
    } catch {
      setStatus('Couldn’t save. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="page-title">
        <p className="eyebrow">YOUR DAY, YOUR WAY</p>
        <h1>Settings</h1>
        <p>Choose what feels comfortable.</p>
      </div>
      <section className="mentor-panel" aria-label="Mentor demo">
        <div className="mentor-overview">
          <span className="mentor-icon">
            <Presentation size={26} />
          </span>
          <div>
            <h2>Mentor demo</h2>
            <p>
              {demo
                ? 'Present the sample charts, try a guided exercise or show a reminder. Leaving discards demo changes.'
                : 'Show 12 days of sample study time, blinks, posture, water and exercises. Your personal history stays separate.'}
            </p>
            {!demo && (
              <small>Starts with the camera off and pauses any current study session.</small>
            )}
          </div>
          <button
            className={demo ? 'secondary' : 'primary'}
            disabled={busy}
            onClick={() => void present(demo ? 'exit' : 'start')}
          >
            {demo ? 'End presentation' : 'Start mentor demo'}
          </button>
        </div>
        {demo && (
          <div className="mentor-buttons">
            <button className="secondary" onClick={() => navigate('Your progress')}>
              Sample progress
            </button>
            <button className="secondary" onClick={() => navigate('Move & reset')}>
              Show exercises
            </button>
            <button className="secondary" disabled={busy} onClick={() => void present('break')}>
              Preview break
            </button>
            <button className="secondary" disabled={busy} onClick={() => void present('water')}>
              Preview water reminder
            </button>
          </div>
        )}
        {demoError && <p role="alert">{demoError}</p>}
      </section>
      <div className="tutorial-replay">
        <button className="secondary" onClick={openTutorial}>
          Open study tutorial
        </button>
      </div>
      <AppearanceStudio draft={s} onChange={set} apply={() => void persist(true)} busy={busy} />
      <div className="settings-grid space-top">
        <section className="card">
          <h2>Blink reminders</h2>
          <BlinkPreferences draft={s} onChange={set} />
        </section>
        <section className="card">
          <h2>Comfort & accessibility</h2>
          <label>
            Text size
            <select
              value={s.fontScale}
              onChange={(e) => update('fontScale', Number(e.target.value))}
            >
              <option value={1}>Comfortable</option>
              <option value={1.1}>Large</option>
              <option value={1.2}>Extra large</option>
            </select>
          </label>
          <Toggle
            label="High contrast"
            checked={s.contrast}
            onChange={(v) => update('contrast', v)}
          />
          <Toggle
            label="Reduce motion"
            description="Keep animations still."
            checked={s.reducedMotion}
            onChange={(v) => update('reducedMotion', v)}
          />
        </section>
        <section className="card">
          <h2>Around your work</h2>
          {window.screenwell.platform !== 'linux' && (
            <Toggle
              label={
                window.screenwell.platform === 'win32' ? 'Start with Windows' : 'Start at login'
              }
              description="Available in installed builds."
              checked={s.startAtLogin}
              onChange={(v) => update('startAtLogin', v)}
            />
          )}
          <Toggle
            label="Gentle reminder sound"
            description="Too-close alerts repeat every 5 seconds while you stay close. Other reminders sound once. Quiet hours mute both."
            checked={s.sound}
            onChange={(v) => update('sound', v)}
          />
          <label>
            Reminder tone
            <select
              value={s.chime}
              onChange={(e) => update('chime', e.target.value as SettingsType['chime'])}
            >
              <option value="soft">Soft water drop</option>
              <option value="wood">Wooden keys</option>
              <option value="clear">Clear bells</option>
            </select>
          </label>
          <button
            className="secondary"
            onClick={() =>
              void playReminderSound(s.chime).then(
                () => setStatus('Playing the reminder chime.'),
                () => setStatus('Couldn’t play the chime. Check your audio output.'),
              )
            }
          >
            Preview chime
          </button>
          <Toggle
            label="Offline voice guidance"
            description="Speak reminders and exercise steps using an installed offline English system voice. Save to enable."
            checked={s.voice}
            onChange={(v) => update('voice', v)}
          />
          {s.voice && (
            <label>
              Guidance voice
              <select
                value={s.voiceURI ?? ''}
                onChange={(e) => update('voiceURI', e.target.value || null)}
              >
                <option value="">Device default</option>
                {voices.map((voice) => (
                  <option key={voice.voiceURI} value={voice.voiceURI}>
                    {voice.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="voice-controls">
            <button
              className="secondary"
              disabled={!s.voice}
              onClick={() =>
                speakOffline(
                  'Please sit straight in a comfortable position. Relax your shoulders. Time for a gentle screen break.',
                  setStatus,
                  { voiceURI: s.voiceURI },
                )
              }
            >
              Test voice
            </button>
            <button className="text-button" onClick={stopSpeech}>
              Stop speaking
            </button>
          </div>
          <Toggle
            label="Wait for a pause in typing"
            description="Hold reminders briefly while you type in ScreenWell."
            checked={s.autoDelay}
            onChange={(v) => update('autoDelay', v)}
          />
          <Toggle
            label="Pause timers when I'm away"
            description="Pause study after 5 seconds out of camera view or 3 minutes without input when no clear camera view is available. Scheduled breaks continue."
            checked={s.idlePause}
            onChange={(v) => update('idlePause', v)}
          />
          <p className="muted small-print">
            ScreenWell does not monitor other apps or your keystrokes.
          </p>
        </section>
      </div>
      <p role="status">{status}</p>
      <button
        className="primary"
        disabled={
          busy ||
          !/^#[0-9a-f]{6}$/i.test(s.primaryColor) ||
          !/^#[0-9a-f]{6}$/i.test(s.companionColor)
        }
        onClick={() => void persist()}
      >
        Save preferences
      </button>
    </>
  );
}
