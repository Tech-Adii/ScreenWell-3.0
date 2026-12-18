import { Store } from './store';
import { Settings } from '../shared/types';
// Synthetic records are created only in the in-memory demo database.
export function seedDemo(store: Store, settings: Settings) {
  const now = Date.now();
  for (let ago = 11; ago >= 0; ago--) {
    const date = new Date(now);
    date.setDate(date.getDate() - ago);
    date.setHours(0, 0, 0, 0);
    const midnight = date.getTime();
    date.setHours(9, 0, 0, 0);
    const at = Math.max(midnight, Math.min(date.getTime(), now - 7 * 3600000));
    const stamp = (minutes: number) => Math.min(now, at + minutes * 60000);
    const blocks = Math.min(2 + (ago % 3), Math.floor((now - at) / 3600000));
    for (let n = 0; n < Math.min(settings.waterGoal, 4 + ((11 - ago) % 5)); n++)
      store.log('water', 1, 'DEMO: sample water log', stamp(n * 55));
    for (let n = 0; n < 2 + ((11 - ago) % 4); n++)
      store.log('break-complete', 60, 'DEMO: sample break', stamp(n * 75));
    for (let n = 0; n < 6; n++) {
      store.log('posture-score', 76 + ((n * 3 + ago) % 21), 'DEMO: sample posture', stamp(n * 45));
      store.log('blink-rate', 10 + ((n + ago) % 8), 'DEMO: sample blinks', stamp(n * 45));
    }
    for (let n = 0; n < blocks; n++) {
      store.log('study-session-started', 60, 'DEMO: study plan', stamp(n * 60));
      store.log('focus-complete', 60, 'DEMO: sample focus', stamp((n + 1) * 60));
      store.log('study-session-complete', 60, 'DEMO: completed plan', stamp((n + 1) * 60));
    }
    store.log(
      'exercise-reps',
      3,
      ago % 2 ? 'DEMO: Side arm raises' : 'DEMO: Shoulder shrugs',
      stamp(95),
    );
    if (ago % 3 === 0) store.log('exercise-reps', 2, 'DEMO: Head turns', stamp(155));
    if (ago % 2 === 0) store.log('study-away', 40 + ago * 20, 'DEMO: time out of view', stamp(35));
  }
}
