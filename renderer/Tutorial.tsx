import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen } from 'lucide-react';
import { ProfilePhoto } from './ProfilePhoto';
import { Brand } from './components';
import './tutorial.css';

const setupSteps = [
  [
    'Choose your study time',
    'Try a duration below, or use Your timing to enter your own. Breaks are added to that study time.',
  ],
  [
    'See when to take a break',
    'Pick your break length. When the reminder appears, rest your eyes, take a walk, play music, listen to a story or try a stretch.',
  ],
  [
    'Make the plan yours',
    'Choose your reminders, step-away detection, blink, posture and screen-distance checks on this page. The camera stays off unless you select checks and give permission.',
  ],
  [
    'Start when you’re ready',
    'Select Start session below. You can minimize ScreenWell while you study, then return here to pause or end the timer. Your progress shows your activity.',
  ],
];
const sessionSteps = [
  [
    'Read your session timer',
    'Your session card shows the current step and how much time remains. You can minimize ScreenWell and keep studying.',
  ],
  [
    'Use your session controls',
    'Use the buttons below to manage this session. You can pause a running timer, resume a paused one, or end early.',
  ],
  [
    'Review your reminders and checks',
    'See which reminders and camera checks you chose. At a reminder, you can open the eye exercises, follow a stretch, or log water.',
  ],
  [
    'See what comes next',
    'Your plan lists the next study blocks and breaks. Open Your progress later to review your activity.',
  ],
];

export function TutorialTip({
  step,
  active,
  move,
}: {
  step: number;
  active: boolean;
  move: (step: number | null) => void;
}) {
  const tip = useRef<HTMLElement>(null);
  useEffect(() => {
    tip.current?.focus({ preventScroll: true });
    tip.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [step]);
  const steps = active ? sessionSteps : setupSteps;
  const [title, body] = steps[step];
  const last = step === steps.length - 1;
  const close = () => {
    const target = tip.current?.nextElementSibling;
    const control = target?.matches('button:enabled')
      ? target
      : target?.querySelector('button:enabled, summary');
    if (control instanceof HTMLElement) control.focus();
    move(null);
  };
  return (
    <aside
      className="tutorial-tip"
      ref={tip}
      tabIndex={-1}
      aria-label={`Tutorial step ${step + 1} of ${steps.length}: ${title}`}
      aria-describedby="tour-instruction"
    >
      <div className="tutorial-meta">
        <BookOpen size={15} /> Quick guide · {step + 1} of {steps.length}
      </div>
      <h3>{title}</h3>
      <p id="tour-instruction">{body}</p>
      <div className="tutorial-actions">
        {step > 0 && (
          <button className="secondary" onClick={() => move(step - 1)}>
            Back
          </button>
        )}
        <button className="primary" onClick={() => (last ? close() : move(step + 1))}>
          {last ? 'Finish tutorial' : 'Next'} <ArrowRight size={15} />
        </button>
        {!last && (
          <button className="text-button" onClick={close}>
            Skip tutorial
          </button>
        )}
      </div>
    </aside>
  );
}

export function Welcome({
  finish,
}: {
  finish: (name: string, guide: boolean, photo: string | null) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <main className="tour-welcome">
      <Brand />
      <div className="tour-layout">
        <section>
          <h1>Welcome to ScreenWell</h1>
          <p>
            Plan your study time and get a reminder when it’s time to look away, stretch or drink
            water. The quick guide walks you through your first session.
          </p>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (busy) return;
              setBusy(true);
              try {
                const button = (event.nativeEvent as SubmitEvent).submitter;
                await finish(
                  name.trim() || 'Student',
                  button?.getAttribute('value') !== 'skip',
                  photo,
                );
              } catch {
                setError('Couldn’t save your setup. Please try again.');
                setBusy(false);
              }
            }}
          >
            <label>
              Your name <small>(optional)</small>
              <input
                maxLength={50}
                autoComplete="given-name"
                placeholder="What should we call you?"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <ProfilePhoto name={name} photo={photo} onChange={setPhoto} compact />
            <div className="tutorial-actions">
              <button type="submit" className="primary" disabled={busy}>
                Show me how <ArrowRight size={17} />
              </button>
              <button type="submit" className="text-button" value="skip" disabled={busy}>
                Skip tutorial
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
          </form>
        </section>
      </div>
    </main>
  );
}
