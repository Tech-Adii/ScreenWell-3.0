import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Camera,
  Check,
  Eye,
  EyeOff,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  movements,
  MovementTracker,
  type MotionFrame,
  type Movement,
  type Reading,
} from '../vision/movement';
import { hasStudy } from '../shared/study';
import type { Snapshot } from '../shared/types';
import { dayKey } from '../shared/defaults';
import type { VisionController } from './useVision';
import { useDialog } from './useDialog';
import { speakOffline } from './speech';
import './movement.css';

type Props = {
  data: Snapshot;
  vision: VisionController;
  save: (settings: Snapshot['settings']) => Promise<void>;
};
const keys = Object.keys(movements) as Movement[];
const labels = {
  setup: 'Set your starting position',
  ready: 'Move gently',
  hold: 'Hold steady',
  return: 'Return to start',
  complete: 'Set complete',
};

export default function MovementPractice(props: Props) {
  const [open, setOpen] = useState(false);
  const study = hasStudy(props.data.study);
  const reps = props.data.events
    .filter((e) => e.type === 'exercise-reps' && e.day === dayKey())
    .reduce((n, e) => n + e.value, 0);
  return (
    <>
      <section className="motion-banner">
        <span className="motion-symbol">
          <ScanLine size={26} />
        </span>
        <div>
          <h2>Camera rep counter</h2>
          <p>
            {study
              ? 'Available outside study sessions. Timed routines are still available below.'
              : 'Check your movement with live cues for four upper-body exercises.'}
          </p>
          {reps > 0 && <strong>{reps} reps in completed sets today</strong>}
        </div>
        <button className="primary" disabled={study} onClick={() => setOpen(true)}>
          Choose exercise <ArrowRight size={16} />
        </button>
      </section>
      {open &&
        !study &&
        createPortal(<PracticeDialog {...props} close={() => setOpen(false)} />, document.body)}
    </>
  );
}

function PracticeDialog({ data, vision: v, save, close }: Props & { close: () => void }) {
  const dialog = useDialog();
  const [move, setMove] = useState<Movement>('shrug');
  const plan = movements[move];
  const [active, setActive] = useState(false);
  const [preview, setPreview] = useState(data.settings.showPreview);
  const [reading, setReading] = useState<Reading>();
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const tracker = useRef<MovementTracker | null>(null);
  const owned = useRef(false);
  const frameAt = useRef(0);
  const [frame, setFrame] = useState<MotionFrame>();
  const done = reading?.phase === 'complete';
  const spoken = done
    ? 'Set complete.'
    : active && reading?.phase === 'return'
      ? plan.rest
      : active && reading?.phase === 'ready'
        ? reading.count && plan.target === 2
          ? 'Other side.'
          : plan.cue
        : '';
  useEffect(() => {
    if (data.settings.voice && spoken)
      return speakOffline(spoken, undefined, { voiceURI: data.settings.voiceURI });
  }, [spoken, data.settings.voice, data.settings.voiceURI]);
  const busy = v.loading || !!v.calibration || !!v.positionCalibration;
  const { exercise, stop } = v;

  function release() {
    exercise.current = null;
    if (owned.current) stop();
    owned.current = false;
  }

  useEffect(() => {
    const hidden = () => {
      if (document.hidden) close();
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      release();
    };
  }, []);
  useEffect(() => {
    if (active && v.on && preview) v.attachPreview();
  }, [v.on, active, preview]);
  useEffect(() => {
    if (!active) return;
    if (!v.on && !v.loading) {
      setActive(false);
      release();
      setNote(v.error || 'Camera stopped. You can try again or use a timed routine.');
      return;
    }
    if (v.loading) return;
    const timer = setInterval(() => {
      if (performance.now() - frameAt.current > 900 && tracker.current) {
        setFrame(undefined);
        setReading(tracker.current.reset('Waiting for a fresh camera frame.'));
      }
    }, 450);
    return () => clearInterval(timer);
  }, [active, v.on, v.loading, v.error]);

  async function logSet(count: number) {
    setSaving(true);
    try {
      await window.screenwell.event('exercise-reps', count, plan.name);
      setNote('Saved to Your progress.');
    } catch {
      setNote('This set could not be saved. Your count is shown here.');
    } finally {
      setSaving(false);
    }
  }

  function start() {
    if (active || busy || !data.settings.cameraConsent) return;
    const counter = new MovementTracker(move);
    tracker.current = counter;
    setReading(counter.reset());
    setFrame(undefined);
    setNote('');
    setActive(true);
    frameAt.current = performance.now();
    exercise.current = (sample) => {
      if (document.hidden || performance.now() - sample.time > 550) return;
      frameAt.current = performance.now();
      setFrame(sample);
      const result = counter.update(sample);
      setReading(result);
      if (result.phase === 'complete') {
        release();
        setActive(false);
        void logSet(result.count);
      }
    };
    owned.current = !v.on;
    if (owned.current) void v.start();
  }

  const joints = frame?.joints ?? [];
  const links =
    move === 'raise'
      ? [
          [0, 1],
          [0, 2],
          [1, 3],
        ]
      : [[0, 1]];
  return (
    <div className="modal-backdrop">
      <section
        ref={dialog}
        className="routine-modal motion-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Camera rep counter"
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
      >
        <button className="dismiss-reminder" aria-label="Close rep counter" onClick={close}>
          <X size={20} />
        </button>
        <p className="eyebrow">MOVE & RESET · CAMERA REP COUNTER</p>
        <h1>{active ? plan.name : done ? 'Set complete' : 'Choose your movement'}</h1>
        {!active && !done ? (
          <div className="motion-select">
            {keys.map((id) => (
              <button key={id} aria-pressed={move === id} onClick={() => setMove(id)}>
                <span>{movements[id].name}</span>
                <small>{movements[id].target === 2 ? 'One per side' : '3 repetitions'}</small>
              </button>
            ))}
          </div>
        ) : null}
        {active && reading ? (
          <div className="motion-live">
            <div>
              <div className="motion-camera" style={{ aspectRatio: v.aspect }}>
                {preview ? (
                  <video ref={v.video} muted playsInline aria-label="Mirrored practice preview" />
                ) : (
                  <span>
                    <EyeOff size={22} />
                    Preview hidden
                  </span>
                )}
                {preview && joints.length > 0 && (
                  <svg aria-hidden="true" viewBox="0 0 640 480" preserveAspectRatio="none">
                    {(move === 'tilt' || move === 'turn') && frame?.eyes && frame.nose && (
                      <polyline
                        fill="none"
                        points={[...frame.eyes, frame.nose, frame.eyes[0]]
                          .map((p) => [p.x * 640, p.y * 480].join(','))
                          .join(' ')}
                      />
                    )}
                    {links.map(([a, b]) => (
                      <line
                        key={a + ':' + b}
                        x1={joints[a].x * 640}
                        y1={joints[a].y * 480}
                        x2={joints[b].x * 640}
                        y2={joints[b].y * 480}
                      />
                    ))}
                    {joints.slice(0, move === 'raise' ? 4 : 2).map((point, i) => (
                      <circle key={i} cx={point.x * 640} cy={point.y * 480} r="7" />
                    ))}
                  </svg>
                )}
              </div>
              <button className="text-button" onClick={() => setPreview(!preview)}>
                {preview ? <EyeOff size={15} /> : <Eye size={15} />}
                {preview ? 'Hide preview' : 'Show preview'}
              </button>
            </div>
            <div className="motion-feedback">
              <div className="motion-reps">
                <strong>
                  {reading.count} / {plan.target}
                </strong>{' '}
                reps
              </div>
              <div className="motion-dots" aria-hidden="true">
                {Array.from({ length: plan.target }, (_, i) => (
                  <i key={i} className={i < reading.count ? 'filled' : ''} />
                ))}
              </div>
              <div role="status">
                <h2>{v.loading ? 'Starting camera…' : labels[reading.phase]}</h2>
                <p>{v.loading ? 'Loading the on-device tracker.' : reading.cue}</p>
              </div>
              <progress aria-label="Current movement stage" max={1} value={reading.progress} />
              <button
                className="text-button"
                onClick={() => {
                  if (tracker.current) setReading(tracker.current.reset());
                }}
              >
                <RotateCcw size={15} />
                Reset starting position
              </button>
            </div>
          </div>
        ) : done ? (
          <div className="motion-result">
            <Check size={29} />
            <div>
              <h2>{plan.name}</h2>
              <p>
                {reading.count} of {plan.target} reps detected ·{' '}
                {v.on ? 'Your previous camera session is still active.' : 'Camera off.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="motion-guide">
            <h2>{plan.name}</h2>
            <p>
              Face the camera with your{' '}
              {move === 'raise'
                ? 'elbows and shoulders visible, arms down'
                : 'head and both shoulders visible'}
              . Stay still for a moment.
            </p>
            <p>
              {plan.cue} Hold briefly, then return to your starting position.{' '}
              {plan.target === 2 ? 'Alternate sides. ' : ''}Each full return counts once.
            </p>
          </div>
        )}
        {!done && (
          <p className="motion-private">
            <ShieldCheck size={18} />
            Video stays on this device. Only completed sets and rep counts are saved.{' '}
            {active
              ? owned.current
                ? 'Closing stops the camera.'
                : 'Your existing camera session will continue.'
              : !data.settings.cameraConsent
                ? 'Enable camera controls first. You can revoke this preference in Camera.'
                : ''}
          </p>
        )}
        {note && <p role="status">{note}</p>}
        {busy && !active && !done && (
          <p role="status">Wait for the current camera setup to finish.</p>
        )}
        <div className="inline-controls">
          {active ? (
            <button
              className="secondary"
              onClick={() => {
                release();
                setActive(false);
                setReading(undefined);
              }}
            >
              Stop set
            </button>
          ) : done ? (
            <>
              <button className="primary" onClick={close}>
                Done
              </button>
              <button
                disabled={saving}
                className="secondary"
                onClick={() => {
                  setReading(undefined);
                  setNote('');
                }}
              >
                Choose another
              </button>
            </>
          ) : !data.settings.cameraConsent ? (
            <button
              className="primary"
              onClick={() =>
                void save({ ...data.settings, cameraConsent: true }).catch(() =>
                  setNote('Unable to enable camera controls.'),
                )
              }
            >
              Enable camera controls
            </button>
          ) : (
            <button disabled={busy} className="primary" onClick={start}>
              <Camera size={16} />
              {v.on ? 'Use current camera' : 'Start camera & count'}
            </button>
          )}
          {!done && (
            <button className="text-button" onClick={close}>
              Back to routines
            </button>
          )}
        </div>
        <p className="exercise-safety">
          Camera estimates can miss a rep. Keep movements comfortable, never force a count, and stop
          if it hurts.
        </p>
      </section>
    </div>
  );
}
