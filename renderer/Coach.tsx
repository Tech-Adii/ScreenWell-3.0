import { useEffect, useState } from 'react';
import { ArrowUpRight, ScanFace, X } from 'lucide-react';
import { Snapshot } from '../shared/types';
import { relativeDistance } from '../shared/monitor';
import './coach.css';

const radius = 58,
  circumference = 2 * Math.PI * radius;

export function CoachApp() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  useEffect(() => {
    let alive = true;
    void window.screenwell
      .snapshot()
      .then((s) => {
        if (alive) setSnapshot(s);
      })
      .catch(() => {});
    const offChange = window.screenwell.onChange(setSnapshot);
    const offMonitor = window.screenwell.onMonitor((monitor) =>
      setSnapshot((previous) => (previous ? { ...previous, monitor } : previous)),
    );
    return () => {
      alive = false;
      offChange();
      offMonitor();
    };
  }, []);
  const monitor = snapshot?.monitor;
  const score = monitor?.posture ?? null;
  const ringColor =
    score === null ? 'var(--line)' : score >= 80 ? 'var(--green)' : score >= 60 ? '#d9a441' : '#dd7a5c';
  const cue = !monitor
    ? 'Waiting for ScreenWell…'
    : !monitor.cameraOn
      ? 'Camera is off. Turn it on in ScreenWell for live posture coaching.'
      : !monitor.fresh
        ? (monitor.trackingMessage ?? 'Waiting for fresh camera frames.')
        : monitor.distanceState === 'close'
          ? `Move back a little · ${relativeDistance(monitor.distanceRatio)}`
          : score === null
            ? monitor.position
            : score < 80
              ? monitor.position || 'Gently reset your posture.'
              : 'Comfortable posture — keep it up.';
  const hide = async () => {
    if (!snapshot) return;
    setSnapshot(
      await window.screenwell.settings({ ...snapshot.settings, coachWidget: false }),
    );
  };
  return (
    <main className="coach-widget">
      <section className="coach-card" aria-label="Posture coach">
        <header className="coach-header">
          <span className="coach-title">
            <ScanFace size={16} /> Posture Coach
            <i className={`coach-live ${monitor?.fresh ? '' : 'off'}`} aria-hidden="true" />
          </span>
          <button
            className="icon-button coach-hide"
            aria-label="Hide posture coach widget"
            onClick={() => void hide()}
          >
            <X size={16} />
          </button>
        </header>
        <div className="coach-ring-wrap">
          <svg className="coach-ring" viewBox="0 0 140 140" width={140} height={140} aria-hidden="true">
            <circle cx={70} cy={70} r={radius} fill="none" stroke="var(--soft)" strokeWidth={11} />
            <circle
              cx={70}
              cy={70}
              r={radius}
              fill="none"
              stroke={ringColor}
              strokeWidth={11}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - (score ?? 0) / 100)}
            />
          </svg>
          <div className="coach-score" role="status">
            <strong>{score ?? '—'}</strong>
            <small>/ 100</small>
          </div>
        </div>
        <p className="coach-cue">{cue}</p>
        <div className="coach-meta">
          {monitor?.distanceRatio ? (
            <span className="coach-chip">{relativeDistance(monitor.distanceRatio)}</span>
          ) : null}
          {monitor?.rate !== null && monitor?.rate !== undefined ? (
            <span className="coach-chip">{monitor.rate} blinks/min</span>
          ) : null}
          {monitor?.confidence !== null && monitor?.confidence !== undefined ? (
            <span className="coach-chip">{monitor.confidence}% signal</span>
          ) : null}
        </div>
        <div className="coach-actions">
          <button className="primary coach-open" onClick={() => void window.screenwell.openMain()}>
            Open ScreenWell <ArrowUpRight size={15} />
          </button>
        </div>
      </section>
    </main>
  );
}
