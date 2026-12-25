import { useState } from 'react';
import {
  ShieldCheck,
  HardDrive,
  CameraOff,
  WifiOff,
  Activity,
  CalendarClock,
  ChartNoAxesCombined,
  Droplets,
  Eye,
  Headphones,
  Monitor,
  Palette,
  ScanFace,
  House,
  UserRound,
  MessageSquare,
  Check,
  ArrowRight,
  FlaskConical,
  BookOpen,
} from 'lucide-react';
import { Snapshot } from '../shared/types';
import './final.css';

const features = [
  [
    'Home',
    House,
    'Daily dashboard',
    'See today’s activity, set your priorities and focus goals, and start a guided breathing break.',
  ],
  [
    'Study session',
    CalendarClock,
    'Study planner',
    'Choose Quick Review, Balanced Study or Practice Exam. Save up to eight profiles, repeat a plan, and preview every break.',
  ],
  [
    'Study session',
    Monitor,
    'Study timer & step-away pause',
    'Track your block in the background. With camera permission, pause when you leave and resume on return. Review time away during scheduled rests.',
  ],
  [
    'Camera',
    Eye,
    'Blink tracking',
    'Calibrate your eyes, view a rolling one-minute count and set your own reminder level.',
  ],
  [
    'Camera',
    ScanFace,
    'Posture & distance',
    'Compare head tilt, neck position, lean and shoulder alignment with your own baseline. Use the floating coach, switch pose models or set a distance reminder.',
  ],
  [
    'Eye Rest',
    Eye,
    'Eye exercises',
    'Choose a timed look-away break, soft blinks, gentle gaze movements or closed-eye rest.',
  ],
  [
    'Move & reset',
    Activity,
    'Guided movement',
    'Follow animated stretches or try camera-counted shoulder shrugs, arm raises, side tilts and head turns.',
  ],
  [
    'Stories',
    Headphones,
    'Offline stories',
    'Listen in English, Hindi or Kannada from the library or during a supported study break.',
  ],
  [
    'Hydration',
    Droplets,
    'Water reminders',
    'Set your goal, log drinks and review daily progress.',
  ],
  [
    'Desk setup',
    Monitor,
    'Desk checklist',
    'Review your seating, screen position and workspace. Keep your checklist on this device.',
  ],
  [
    'Your progress',
    ChartNoAxesCombined,
    'Reports & trends',
    'Review study time, breaks, blinks, posture, exercises and hydration. Export PDF and CSV reports.',
  ],
  [
    'Settings',
    Palette,
    'Reminders & accessibility',
    'Preview reminder sounds, choose offline voice guidance and adjust colours, text size, contrast and motion. Snooze, dismiss or mute reminders for the day.',
  ],
  [
    'Settings',
    FlaskConical,
    'Mentor demo & tutorial',
    'Explore 12 days of sample activity separately from your history, preview alerts or replay the study guide.',
  ],
  ['Profile', UserRound, 'Personal profile', 'Edit your profile and photo or delete local data.'],
  [
    'Privacy',
    ShieldCheck,
    'Privacy & purpose',
    'Review storage, camera permissions, offline processing and the team behind ScreenWell.',
  ],
] as const;

type Destination = (typeof features)[number][0];

function FeatureGrid({ navigate }: { navigate?: (page: Destination) => void }) {
  return (
    <div className="feature-catalog">
      {features.map(([page, Icon, title, detail]) => (
        <section className="card" key={title}>
          <Icon size={22} aria-hidden="true" />
          <h2>{title}</h2>
          <p>{detail}</p>
          {navigate && (
            <button className="text-button" onClick={() => navigate(page)}>
              Open {page === 'Privacy' ? 'Privacy & purpose' : page}
              <ArrowRight size={15} />
            </button>
          )}
        </section>
      ))}
    </div>
  );
}
export function Features({ navigate }: { navigate: (page: Destination) => void }) {
  return (
    <>
      <div className="page-title">
        <p className="eyebrow">SCREENWELL</p>
        <h1>Features</h1>
        <p>Find a tool and open it directly. Camera checks are optional.</p>
      </div>
      <FeatureGrid navigate={navigate} />
    </>
  );
}

function ProjectCredits() {
  return (
    <section className="card project-credits">
      <p className="eyebrow">APPLIED DESIGN THINKING LAB · CS238DL</p>
      <h2>Made by the ScreenWell team</h2>
      <p>Arjun A · Balaji T · Adithya R Kulkarni · Chethan Swaroop Gowda G · Anjaneya K V</p>
      <p>Faculty mentor · Dr. Narasimha Swamy S</p>
      <div>
        <span>SDG 3 · Good Health and Well-being</span>
        <span>Survey dataset · About 360 entries</span>
      </div>
    </section>
  );
}
export default function Privacy({ data }: { data: Snapshot }) {
  const [tab, setTab] = useState<'privacy' | 'purpose' | 'demo'>('privacy'),
    [feedback, setFeedback] = useState(''),
    [status, setStatus] = useState('');
  return (
    <>
      <div className="page-title">
        <p className="eyebrow">BUILT AROUND PEOPLE. KEPT ON THIS DEVICE.</p>
        <h1>Your privacy. Our purpose.</h1>
        <p>A little clarity about what ScreenWell does, and why.</p>
      </div>
      <div className="exercise-tabs" role="group" aria-label="Privacy and purpose sections">
        {(
          [
            ['privacy', 'Your privacy', ShieldCheck],
            ['purpose', 'All features', BookOpen],
            ['demo', 'Mentor demo', FlaskConical],
          ] as const
        ).map(([id, title, Icon]) => (
          <button
            key={id}
            className={tab === id ? 'selected' : ''}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            <Icon size={14} />
            {title}
          </button>
        ))}
      </div>
      {tab !== 'demo' && <ProjectCredits />}
      {tab === 'privacy' ? (
        <>
          <section className="privacy-hero">
            <ShieldCheck size={45} />
            <h2>Just you. Just this device.</h2>
            <p>
              ScreenWell has no account, analytics, telemetry, cloud API, or online content. Your
              wellness space stays on your computer.
            </p>
            <span className="offline-pill">
              <WifiOff size={15} />
              Runtime internet access is blocked
            </span>
          </section>
          <div className="privacy-facts">
            <section className="card">
              <WifiOff size={25} />
              <strong>No outbound loads allowed</strong>
              <p>A session request filter and Content Security Policy block remote resources.</p>
              <small>{data.privacy.blockedRequests} request attempts blocked this session</small>
            </section>
            <section className="card">
              <CameraOff size={25} />
              <strong>0 frames saved</strong>
              <p>
                Camera images and landmarks stay in memory, then are discarded. There is no frame or
                video recording path.
              </p>
              <small>
                Camera is currently{' '}
                {data.privacy.cameraOn ? 'ON · use the top-bar switch to stop' : 'OFF'}
              </small>
            </section>
            <section className="card">
              <HardDrive size={25} />
              <strong>Local storage you control</strong>
              <p>
                Your profile, settings, daily priorities and focus goals, event counts, numerical
                camera summaries, time out of camera view during guided study, calibration, and
                feedback.
              </p>
              <small>
                No encryption claim. Protected by your operating-system account permissions.
              </small>
            </section>
          </div>
          <section className="card space-top">
            <h2>Where your data lives</h2>
            <code className="data-path">
              {data.demo
                ? 'Demo uses an in-memory database. Your real database is untouched.'
                : data.privacy.dataPath}
            </code>
            <p className="muted small-print">
              Export reports from Your progress. Delete your profile, history, calibration, and
              feedback from Profile → Delete all my data. Exported files remain wherever you saved
              them. Closing ScreenWell stops the camera.
            </p>
            <div className="privacy-checks">
              <span>
                <Check size={16} />
                {data.privacy.modelReady
                  ? 'Face and posture models are bundled locally'
                  : 'Camera models are missing; timers still work'}
              </span>
              <span>
                <Check size={16} />
                Fonts, illustrations, animations and reminder tones are bundled
              </span>
              <span>
                <Check size={16} />
                Camera starts off at every launch
              </span>
            </div>
          </section>
        </>
      ) : tab === 'purpose' ? (
        <FeatureGrid />
      ) : (
        <section className="card demo-card">
          <FlaskConical size={35} />
          <h2>Tell the story in three minutes.</h2>
          <p>
            Demo mode shows clearly labelled sample activity and shortened reminder timing. It uses
            a separate in-memory database. Your real profile and history return when you leave.
          </p>
          <button className="primary" onClick={() => void window.screenwell.demo(!data.demo)}>
            {data.demo ? 'Leave demo mode' : 'Enter labelled demo mode'}
            <ArrowRight size={17} />
          </button>
          {data.demo && (
            <div className="demo-actions">
              <button
                className="secondary"
                onClick={() => void window.screenwell.demoReminder('break')}
              >
                Preview a break reminder
              </button>
              <button
                className="secondary"
                onClick={() => void window.screenwell.demoReminder('water')}
              >
                Preview a water reminder
              </button>
            </div>
          )}
          <ol>
            <li>Show the dashboard and explain the research.</li>
            <li>Preview a reminder. Use Snooze to delay it.</li>
            <li>Log water, open a short exercise, and show the progress charts.</li>
            <li>Show privacy and export a sample report. Camera use is optional.</li>
          </ol>
        </section>
      )}
      <section className="card feedback-card space-top">
        <MessageSquare size={25} />
        <div>
          <h2>What would make this feel better?</h2>
          <p className="muted">
            A note for your next Prototype and Test cycle. Saved locally. Never sent anywhere.
          </p>
          <label htmlFor="feedback">
            Your feedback
            <textarea
              id="feedback"
              maxLength={2000}
              rows={3}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="What helped? What got in the way?"
            />
          </label>
          <button
            className="secondary"
            disabled={!feedback.trim()}
            onClick={() =>
              void window.screenwell
                .feedback(feedback)
                .then(() => {
                  setFeedback('');
                  setStatus('Feedback saved on this computer.');
                })
                .catch(() => setStatus('Couldn’t save your note. Try again.'))
            }
          >
            Save local feedback
            <Check size={15} />
          </button>
          <span className="inline-status" role="status">
            {status}
          </span>
        </div>
      </section>
      <p className="exercise-safety">
        ScreenWell offers general habit support. It is not a medical device and does not diagnose or
        treat any condition.
      </p>
    </>
  );
}
