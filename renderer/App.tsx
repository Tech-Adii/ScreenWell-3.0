import { useCallback, useEffect, useState, useRef, useMemo } from 'react';
import {
  Droplets,
  ScanFace,
  Activity,
  ChartNoAxesCombined,
  Monitor,
  ShieldCheck,
  Settings as SettingsIcon,
  Moon,
  Sun,
  Search,
  House,
  Wind,
  Palette,
  ChevronRight,
  BookOpen,
  Eye,
  Headphones,
  LayoutGrid,
} from 'lucide-react';
import { Snapshot, Settings as SettingsType } from '../shared/types';

import { Brand } from './components';
import { useAppearance, useSystemDark } from './useAppearance';
import { AmbientScene } from './MotionGraphics';
import Profile from './Profile';
import Home from './Home';
import { Avatar } from './ProfilePhoto';
import { playReminderSound } from './reminderSound';
import { Welcome } from './Tutorial';
import Hydration from './Hydration';
import Camera from './Camera';
import Exercises, { RoutinePlayer } from './Exercises';
import EyeRest from './EyeRest';
import { coachRoutine, Exercise } from './exerciseLibrary';
import Progress from './Progress';
import Desk from './Desk';
import Privacy, { Features } from './Privacy';
import { messages } from '../shared/i18n/en';
import { useVision } from './useVision';
import { defaults } from '../shared/defaults';
import { GuidedBreak } from './Breaks';
import { ReminderCard } from './Reminders';
import { isFocused } from '../engine/scheduler';
import Settings from './Settings';
import Breathing from './Breathing';
import CommandMenu, { QuickCommand } from './CommandMenu';
import StudySessionPage from './StudySession';
import BreakStories from './BreakStories';
import { hasStudy, studyRemaining, studySettings, studyVisionSelection } from '../shared/study';
import { currentStudyRest, stretchBreakSeconds } from '../shared/break-stories';
import { speakOffline, stopSpeech } from './speech';
import { reminderSpeech } from '../shared/voice';
type Page =
  | 'Features'
  | 'Home'
  | 'Study session'
  | 'Hydration'
  | 'Camera'
  | 'Eye Rest'
  | 'Stories'
  | 'Move & reset'
  | 'Your progress'
  | 'Desk setup'
  | 'Privacy'
  | 'Settings'
  | 'Profile';
const navGroups = [
  {
    label: 'Workspace',
    items: [
      { name: 'Home', icon: House },
      { name: 'Features', icon: LayoutGrid },
      { name: 'Study session', icon: BookOpen },
      { name: 'Your progress', icon: ChartNoAxesCombined },
    ],
  },
  {
    label: 'Breaks & habits',
    items: [
      { name: 'Eye Rest', icon: Eye },
      { name: 'Stories', icon: Headphones },
      { name: 'Move & reset', icon: Activity },
      { name: 'Hydration', icon: Droplets },
    ],
  },
  {
    label: 'Desk & camera',
    items: [
      { name: 'Desk setup', icon: Monitor },
      { name: 'Camera', icon: ScanFace },
    ],
  },
] as const;
const nav = navGroups.flatMap<(typeof navGroups)[number]['items'][number]>((group) => [
  ...group.items,
]);
export default function App() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [route, setRoute] = useState<{
    page: Page;
    guide: boolean;
    plan?: boolean;
    breakId?: string;
  }>({
    page: 'Home',
    guide: false,
  });
  const { page } = route;
  const setPage = (page: Page) =>
    setRoute((current) => (current.page === page ? current : { page, guide: false }));
  const openTutorial = () => setRoute({ page: 'Study session', guide: true });
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [now, setNow] = useState(Date.now());
  const [guided, setGuided] = useState<{ seconds: number; eye: boolean } | null>(null);
  const [breathing, setBreathing] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [routine, setRoutine] = useState<{
    id: string;
    items: Exercise[];
    breakId?: string;
  } | null>(null);
  const bootAt = useRef(Date.now());
  const lastAccepted = useRef(0);
  const studyCameraAttempt = useRef('');
  const studyCameraOwned = useRef(false);
  useEffect(
    () =>
      window.screenwell.onReminderChime((tone) => {
        void playReminderSound(tone).catch(() => setToast('Could not play the reminder chime.'));
      }),
    [],
  );
  useEffect(
    () =>
      window.screenwell.onSpeak((text) => {
        if (text === null) stopSpeech();
        else speakOffline(text, setToast, { voiceURI: data?.settings.voiceURI });
      }),
    [data?.settings.voiceURI],
  );
  useEffect(() => {
    if (!data?.settings.voice || !data.engine.pending) return;
    let cancel: (() => void) | undefined;
    const message = reminderSpeech(data.engine.pending);
    const timer = setTimeout(
      () => {
        cancel = speakOffline(message, setToast, { voiceURI: data.settings.voiceURI });
      },
      data.settings.sound ? 740 : 0,
    );
    return () => {
      clearTimeout(timer);
      cancel?.();
    };
  }, [data?.engine.pending?.id, data?.settings.voice, data?.settings.voiceURI]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    let last = 0;
    const activity = () => {
      if (Date.now() - last > 2000) {
        last = Date.now();
        window.screenwell.activity();
      }
    };
    document.addEventListener('keydown', activity);
    window.addEventListener('pointerdown', activity);
    return () => {
      clearInterval(id);
      document.removeEventListener('keydown', activity);
      window.removeEventListener('pointerdown', activity);
    };
  }, []);
  useEffect(() => {
    if (!data) return;
    const accepted = data.events
      .filter((e) => e.type === 'reminder-accepted' && e.at >= bootAt.current)
      .at(-1);
    if (accepted && accepted.id > lastAccepted.current) {
      lastAccepted.current = accepted.id;
      if (accepted.detail === 'study-story' || accepted.detail === 'study-stretch-break') {
        const rest = currentStudyRest(data.study, Date.now());
        if (rest && accepted.detail === 'study-story') {
          setRoute({ page: 'Stories', guide: false, breakId: rest.id });
        } else if (rest) {
          const items = coachRoutine('stretch').slice(0, 4);
          setPage('Study session');
          setRoutine({
            breakId: rest.id,
            id: String(accepted.id),
            items: items.map((item) => ({ ...item, seconds: stretchBreakSeconds / items.length })),
          });
        }
      } else if (['eyes', 'study-eyes', 'stretch', 'study-stretch'].includes(accepted.detail)) {
        const eyes = accepted.detail.endsWith('eyes');
        setGuided(null);
        setPage(eyes ? 'Eye Rest' : 'Move & reset');
        setRoutine({ id: String(accepted.id), items: coachRoutine(eyes ? 'eyes' : 'stretch') });
      } else if (accepted.detail.startsWith('study-') || hasStudy(data.study))
        setPage('Study session');
      else if (accepted.detail === 'break') {
        setGuided({
          seconds: data.settings.preset === 'pomodoro' ? 300 : 60,
          eye: false,
        });
      } else if (accepted.detail === 'stretch') setPage('Move & reset');
      else if (accepted.detail === 'posture') setPage('Camera');
    }
  }, [data]);
  const activeRest = currentStudyRest(data?.study ?? null, now);
  const activeRestId = activeRest?.id;
  const storyBreakId = route.breakId;
  const stretchBreakId = routine?.breakId;
  useEffect(() => {
    if (storyBreakId && storyBreakId !== activeRestId)
      setRoute({ page: 'Study session', guide: false });
    if (stretchBreakId && stretchBreakId !== activeRestId) setRoutine(null);
  }, [activeRestId, storyBreakId, stretchBreakId]);
  const startRoutine = async (items: Exercise[]) => {
    try {
      if (data?.study?.status === 'running') {
        setData(await window.screenwell.studyAction({ type: 'pause' }));
      }
      setRoutine({ id: String(Date.now()), items });
    } catch {
      setToast('Could not pause your session. Try starting the exercise again.');
    }
  };
  useEffect(() => {
    void window.screenwell
      .snapshot()
      .then(setData)
      .catch(() =>
        setError('ScreenWell could not load your local data. Reopen the app to try again.'),
      );
    return window.screenwell.onChange(setData);
  }, []);
  useAppearance(data?.settings ?? defaults);
  const systemDark = useSystemDark();
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k' &&
        data?.settings.onboarded
      ) {
        if (document.querySelector('[role="dialog"]') && !commandOpen) return;
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [data?.settings.onboarded, commandOpen]);
  const save = useCallback(async (s: SettingsType) => {
    setData(await window.screenwell.settings(s));
    setToast('All set. Your preferences are saved.');
  }, []);
  useEffect(
    () =>
      window.screenwell.onMonitor((monitor) =>
        setData((previous) => (previous ? { ...previous, monitor } : previous)),
      ),
    [],
  );
  const effectiveSettings = useMemo(
    () => studySettings(data?.settings ?? defaults, data?.study),
    [data?.settings, data?.study],
  );
  const selection = useMemo(() => studyVisionSelection(data?.study), [data?.study]);
  const vision = useVision(effectiveSettings, selection);
  const darkTheme =
    data?.settings.theme === 'dark' || (data?.settings.theme === 'system' && systemDark);
  useEffect(() => {
    const session = data?.study;
    if (!hasStudy(session) || !effectiveSettings.cameraConsent) {
      if (studyCameraOwned.current && (vision.on || vision.loading)) vision.stop();
      if (!hasStudy(session)) studyCameraOwned.current = false;
      return;
    }
    const key = `${session.id}:${session.cameraEpoch}`;
    if (studyCameraAttempt.current !== key && !vision.on && !vision.loading) {
      studyCameraAttempt.current = key;
      studyCameraOwned.current = true;
      void vision.start();
    }
  }, [
    data?.study?.id,
    data?.study?.cameraEpoch,
    data?.study?.status,
    data?.study?.cameraAuthorized,
    effectiveSettings.cameraConsent,
    vision.on,
    vision.loading,
  ]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(id);
  }, [toast]);
  if (error)
    return (
      <div className="error-screen">
        <h1>Let’s try again.</h1>
        <p role="alert">{error}</p>
        <button onClick={() => location.reload()}>Reopen ScreenWell</button>
      </div>
    );
  if (!data)
    return (
      <div className="loading">
        <Brand />
        <p>Making a little room for you…</p>
      </div>
    );
  if (!data.settings.onboarded)
    return (
      <Welcome
        finish={async (name, guide, profilePhoto) => {
          await save({ ...data.settings, name, profilePhoto, onboarded: true });
          setRoute({ page: guide ? 'Study session' : 'Home', guide });
        }}
      />
    );
  const commands: QuickCommand[] = [
    ...nav.map((item) => ({
      id: item.name,
      title: item.name,
      detail:
        item.name === 'Camera'
          ? 'Optional local camera controls'
          : `Open ${item.name.toLowerCase()}`,
      keywords: 'navigate page',
      icon: item.icon,
      run: () => setPage(item.name),
    })),
    {
      id: 'water',
      title: 'Log a glass of water',
      detail: 'A little sip of care, added to today.',
      keywords: 'drink hydration',
      icon: Droplets,
      run: () => {
        void window.screenwell
          .water()
          .then(setData)
          .then(() => setToast('One glass, a little care. Logged.'))
          .catch(() => setToast('Couldn’t log water. Please try again.'));
      },
    },
    {
      id: 'breathing',
      title: 'Breathing reset',
      detail: 'A quiet minute with a guided breathing circle.',
      keywords: 'breathe relax calm reset wind',
      icon: Wind,
      run: () => setBreathing(true),
    },
    {
      id: 'mentor-demo',
      title: 'Mentor demo',
      detail: 'Show sample progress and preview reminders in Settings.',
      keywords: 'presentation demonstration sample activity mentor',
      icon: Palette,
      run: () => setPage('Settings'),
    },
    {
      id: 'appearance',
      title: 'Personalise your theme',
      detail: 'Colour stories, custom palettes and motion.',
      keywords: 'settings appearance dark light color colour',
      icon: Palette,
      run: () => setPage('Settings'),
    },
    {
      id: 'privacy',
      title: 'Privacy & purpose',
      detail: 'Your data, your choices, your device.',
      keywords: 'local offline data delete security',
      icon: ShieldCheck,
      run: () => setPage('Privacy'),
    },
    {
      id: 'profile',
      title: 'Edit profile',
      detail: 'Make this space feel more like you.',
      keywords: 'name preferences personal',
      icon: SettingsIcon,
      run: () => setPage('Profile'),
    },
  ];
  return (
    <div className="app-layout">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <Brand />

        <nav aria-label="Main navigation">
          {navGroups.map((group) => (
            <div key={group.label} className="nav-group" role="group" aria-label={group.label}>
              <p className="nav-label">{group.label}</p>
              {group.items.map(({ name, icon: Icon }) => (
                <button
                  key={name}
                  className={`nav-item ${page === name ? 'active' : ''}`}
                  onClick={() => setPage(name)}
                  aria-current={page === name ? 'page' : undefined}
                >
                  <Icon size={20} />
                  {messages.navigation[name]}
                  {page === name && <span className="nav-dot" />}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button
            className={`nav-item ${page === 'Privacy' ? 'active' : ''}`}
            onClick={() => setPage('Privacy')}
          >
            <ShieldCheck size={19} />
            Privacy & purpose
          </button>
          <button
            className={`nav-item ${page === 'Settings' ? 'active' : ''}`}
            onClick={() => setPage('Settings')}
          >
            <SettingsIcon size={19} />
            Settings
          </button>
          <button className="profile-button" onClick={() => setPage('Profile')}>
            <Avatar name={data.settings.name} photo={data.settings.profilePhoto} />
            <span>
              <strong>{data.settings.name}</strong>
              <small>Edit profile</small>
            </span>
            <ChevronRight size={17} />
          </button>
        </div>
      </aside>
      <div className="workspace">
        <AmbientScene />
        <header className="topbar">
          <div className="breadcrumb">
            Your space <ChevronRight size={13} />
            <strong>{page}</strong>
          </div>
          <div className="topbar-right">
            <button
              className="command-trigger"
              aria-label="Open command menu"
              onClick={() => setCommandOpen(true)}
            >
              <Search size={15} />
              <span>Search ScreenWell</span>
              <kbd>{window.screenwell.platform === 'darwin' ? '⌘ K' : 'Ctrl K'}</kbd>
            </button>
            {(vision.on || vision.loading) && (
              <span className="camera-live-header">
                Camera ON{' '}
                <button
                  onClick={() => {
                    if (hasStudy(data.study))
                      void window.screenwell.studyAction({ type: 'camera-off' }).then(setData);
                    else vision.stop();
                  }}
                >
                  Turn off
                </button>
              </span>
            )}
            <span className="offline-pill">
              <i /> Offline & private
            </span>
            <button
              className="icon-button"
              aria-label="Switch theme"
              onClick={() =>
                void save({
                  ...data.settings,
                  theme: darkTheme ? 'light' : 'dark',
                })
              }
            >
              {darkTheme ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <button className="avatar" aria-label="Edit profile" onClick={() => setPage('Profile')}>
              <Avatar name={data.settings.name} photo={data.settings.profilePhoto} />
            </button>
          </div>
        </header>
        {isFocused(data.engine, now) && (
          <div className="focus-banner">
            <span>Important task mode · all reminders are paused</span>
            <button onClick={() => void window.screenwell.focus(null)}>Resume reminders</button>
          </div>
        )}
        {data.demo && (
          <div className="demo-banner">
            <span>DEMO MODE · sample activity · your real data is untouched</span>
            {page !== 'Settings' && (
              <button onClick={() => setPage('Settings')}>Demo controls</button>
            )}
            <button onClick={() => void window.screenwell.demo(false)}>Leave demo mode</button>
          </div>
        )}
        <main id="main" tabIndex={-1} key={page === 'Privacy' ? page : page + String(data.demo)}>
          {hasStudy(data.study) && page !== 'Study session' && page !== 'Home' && (
            <div className="session-active-ribbon">
              <BookOpen size={17} />
              <span>
                Your study plan is {data.study.status === 'paused' ? 'paused' : 'active'}.
              </span>
              <button onClick={() => setPage('Study session')}>
                Open session
                <ChevronRight size={14} />
              </button>
            </div>
          )}
          {data.engine.suggestion && (
            <div className="suggestion-bar">
              <p>Want reminders less often? You’ve skipped a few. We can add 15 minutes.</p>
              <button className="secondary" onClick={() => void window.screenwell.suggest(true)}>
                Give me more space
              </button>
              <button className="text-button" onClick={() => void window.screenwell.suggest(false)}>
                Keep my rhythm
              </button>
            </div>
          )}
          {page === 'Home' ? (
            <Home
              data={data}
              now={now}
              navigate={setPage}
              openStudy={() =>
                setRoute({ page: 'Study session', guide: false, plan: !hasStudy(data.study) })
              }
            />
          ) : page === 'Study session' ? (
            <StudySessionPage
              key={String(route.guide)}
              data={data}
              now={now}
              v={vision}
              startWithTutorial={route.guide}
              openPlanner={route.plan}
            />
          ) : page === 'Profile' ? (
            <Profile
              demo={data.demo}
              settings={data.settings}
              save={save}
              remove={() => void window.screenwell.deleteData().then(setData)}
            />
          ) : page === 'Settings' ? (
            <Settings
              settings={data.settings}
              save={save}
              openTutorial={openTutorial}
              demo={data.demo}
              navigate={setPage}
            />
          ) : page === 'Features' ? (
            <Features navigate={setPage} />
          ) : page === 'Privacy' ? (
            <Privacy data={data} />
          ) : page === 'Desk setup' ? (
            <Desk
              items={data.deskItems}
              metrics={vision.metrics}
              onCamera={() => setPage('Camera')}
            />
          ) : page === 'Your progress' ? (
            <Progress data={data} />
          ) : page === 'Move & reset' ? (
            <Exercises
              data={data}
              vision={vision}
              save={save}
              start={(items) => void startRoutine(items)}
            />
          ) : page === 'Eye Rest' ? (
            <EyeRest start={(items) => void startRoutine(items)} />
          ) : page === 'Stories' ? (
            <BreakStories
              key={route.breakId ?? 'library'}
              remainingMs={
                route.breakId
                  ? activeRest
                    ? studyRemaining(activeRest.session, now)
                    : 0
                  : undefined
              }
            />
          ) : page === 'Camera' ? (
            hasStudy(data.study) ? (
              <StudySessionPage data={data} now={now} v={vision} />
            ) : (
              <Camera data={data} save={save} v={vision} />
            )
          ) : page === 'Hydration' ? (
            <Hydration data={data} save={save} />
          ) : null}
        </main>
      </div>
      {commandOpen && <CommandMenu commands={commands} close={() => setCommandOpen(false)} />}
      {breathing && <Breathing close={() => setBreathing(false)} />}
      {routine && (!routine.breakId || routine.breakId === activeRestId) && (
        <RoutinePlayer
          key={routine.id}
          items={routine.items}
          data={data}
          metrics={vision.metrics}
          close={() => setRoutine(null)}
        />
      )}
      {data.engine.pending && (
        <div className={`reminder-overlay ${data.settings.style === 'fullscreen' ? 'large' : ''}`}>
          <ReminderCard data={data} onUpdate={setData} />
        </div>
      )}
      {guided && (
        <GuidedBreak
          seconds={guided.seconds}
          eye={guided.eye}
          onClose={() => setGuided(null)}
          onComplete={async () => {
            setData(
              await window.screenwell.event(
                'break-complete',
                guided.seconds,
                guided.eye ? 'Eye rest' : 'Mindful break',
              ),
            );
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <ShieldCheck size={18} />
          {toast}
        </div>
      )}
    </div>
  );
}
