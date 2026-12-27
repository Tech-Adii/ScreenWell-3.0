import { useMemo } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Droplets,
  Eye,
  ListChecks,
} from 'lucide-react';
import { weekSummary } from '../data/insights';
import { dayKey, greeting } from '../shared/defaults';
import { hasStudy, studyRemaining } from '../shared/study';
import { Snapshot } from '../shared/types';
import { formatCountdown } from '../shared/wellness';
import './home.css';

type HomeDestination = 'Your progress' | 'Hydration' | 'Desk setup' | 'Eye Rest';

const fullDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const minuteNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

const shortcuts = [
  { page: 'Desk setup', label: 'Desk checklist', icon: ListChecks },
  { page: 'Eye Rest', label: 'Eye exercises', icon: Eye },
  { page: 'Hydration', label: 'Log water', icon: Droplets },
] as const;

export default function Home({
  data,
  now,
  navigate,
  openStudy,
}: {
  data: Snapshot;
  now: number;
  navigate: (page: HomeDestination) => void;
  openStudy: () => void;
}) {
  const { events, settings, study, deskItems } = data;
  const todayKey = dayKey(now);
  const week = useMemo(
    () => weekSummary(events, settings, new Date(todayKey + 'T12:00:00').getTime()),
    [events, settings, todayKey],
  );
  const today = week[week.length - 1];
  const maxMinutes = Math.max(1, ...week.map((day) => day.focusMinutes));
  const totalMinutes = week.reduce((total, day) => total + day.focusMinutes, 0);
  const deskReady = deskItems.filter((item) => item.done).length;
  const active = hasStudy(study);
  const currentStep = active ? study.steps[study.index] : null;
  const stepLabel =
    currentStep?.kind === 'rest'
      ? 'Break'
      : currentStep?.kind === 'exercise'
        ? 'Movement break'
        : 'Study block';
  const sessionStatus =
    active &&
    (study.status === 'preparing'
      ? 'Camera setup'
      : study.status === 'paused'
        ? 'Session paused'
        : stepLabel);
  const action = active
    ? study.status === 'preparing'
      ? 'Open camera setup'
      : 'Open study session'
    : 'Plan a study session';

  return (
    <div className="home-dashboard">
      <section className="home-hero" aria-labelledby="home-greeting">
        <div className="home-hero-copy">
          <time dateTime={todayKey}>{fullDate.format(now)}</time>
          <h1 id="home-greeting">
            {greeting(new Date(now).getHours())}, {settings.name || 'Student'}.
          </h1>
          {active ? (
            <div className="home-session-state">
              <span>{sessionStatus}</span>
              {study.status !== 'preparing' && (
                <strong role="timer" aria-label={`${stepLabel} time remaining`}>
                  {formatCountdown(studyRemaining(study, now))}
                </strong>
              )}
            </div>
          ) : (
            <p>
              Set your study blocks and breaks. Your timer starts only when you start a session.
            </p>
          )}
          <button type="button" className="primary home-start" onClick={openStudy}>
            <BookOpen size={18} />
            {action}
            <ArrowRight size={17} />
          </button>
        </div>
        <img className="home-hero-art" src="./home-study.webp" alt="" width={1024} height={683} />
      </section>

      <section className="home-today" aria-labelledby="home-today-title">
        <h2 id="home-today-title">Today at a glance</h2>
        <dl className="home-metrics">
          <div>
            <dt>
              <span className="home-icon home-icon-study" aria-hidden="true">
                <BookOpen size={20} />
              </span>
              Study time logged
            </dt>
            <dd>
              {minuteNumber.format(today.focusMinutes)} <small>min</small>
            </dd>
          </div>
          <div>
            <dt>
              <span className="home-icon home-icon-break" aria-hidden="true">
                <Activity size={20} />
              </span>
              Breaks logged
            </dt>
            <dd>{today.breaks}</dd>
          </div>
          <div>
            <dt>
              <span className="home-icon home-icon-water" aria-hidden="true">
                <Droplets size={20} />
              </span>
              Water logged
            </dt>
            <dd>
              {today.water} <small>/ {settings.waterGoal} glasses</small>
            </dd>
          </div>
        </dl>
      </section>

      <div className="home-bottom">
        <section className="card home-week" aria-labelledby="home-week-title">
          <div className="home-card-heading">
            <h2 id="home-week-title">Last 7 days</h2>
            <button type="button" className="text-button" onClick={() => navigate('Your progress')}>
              View progress <ArrowUpRight size={15} />
            </button>
          </div>
          <p>
            <strong>{minuteNumber.format(totalMinutes)} min</strong> of study logged
          </p>
          <ul className="home-week-bars" aria-label="Study time by day">
            {week.map((day) => {
              const date = new Date(day.day + 'T12:00:00');
              const label = `${fullDate.format(date)}, ${minuteNumber.format(day.focusMinutes)} study minutes`;
              return (
                <li
                  key={day.day}
                  aria-label={label}
                  title={label}
                  className={day.day === todayKey ? 'current' : ''}
                >
                  <div aria-hidden="true" className="home-week-bar">
                    <span style={{ height: `${(day.focusMinutes / maxMinutes) * 100}%` }} />
                  </div>
                  <time dateTime={day.day} aria-hidden="true">
                    {weekday.format(date)}
                  </time>
                </li>
              );
            })}
          </ul>
        </section>
        <section className="card home-shortcuts" aria-labelledby="home-shortcuts-title">
          <div className="home-card-heading">
            <h2 id="home-shortcuts-title">Quick access</h2>
          </div>
          {shortcuts.map(({ icon: Icon, label, page }) => (
            <button type="button" key={page} onClick={() => navigate(page)}>
              <span className="home-icon" aria-hidden="true">
                <Icon size={18} />
              </span>
              <span>
                {label}
                {page === 'Desk setup' && deskItems.length > 0 && (
                  <small>
                    {deskReady} of {deskItems.length} ready
                  </small>
                )}
              </span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          ))}
        </section>
      </div>
    </div>
  );
}
