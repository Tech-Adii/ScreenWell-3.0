import { studyRemaining } from './study';
import type { StudySession } from './types';

export const storyBreakSeconds = 180;
export const stretchBreakSeconds = 120;
export const studyBreakChoices = [
  'step-away',
  'rest-eyes',
  'stretch-break',
  'story',
  'music',
] as const;
export type StudyBreakChoice = (typeof studyBreakChoices)[number];

export const storyFits = (seconds: number, remainingMs: number) =>
  (seconds + 2) * 1000 <= remainingMs;

export function currentStudyRest(session: StudySession | null, now: number) {
  if (session?.status !== 'running' || studyRemaining(session, now) <= 0) return null;
  const step = session.steps[session.index];
  return step?.kind === 'rest' ? { session, step, id: `${session.id}-${step.id}` } : null;
}
