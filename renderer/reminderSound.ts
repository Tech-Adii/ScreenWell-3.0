import type { Settings } from '../shared/types';
let chime: HTMLAudioElement | undefined;

export function playReminderSound(tone: Settings['chime'] = 'soft'): Promise<void> {
  const url = 'screenwell://app/' + (tone === 'soft' ? 'chime' : tone) + '.wav';
  if (chime?.src !== url) {
    chime?.pause();
    chime = new Audio(url);
    chime.volume = tone === 'soft' ? 0.56 : 0.48;
  }
  chime.currentTime = 0;
  return chime.play();
}
