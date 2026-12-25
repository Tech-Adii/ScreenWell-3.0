import type { Settings } from '../shared/types';
const tones = { soft: 'chime.wav', wood: 'wood.wav', clear: 'clear.wav' };
let chime: HTMLAudioElement | undefined;

export function playReminderSound(tone: Settings['chime'] = 'soft'): Promise<void> {
  const url = 'screenwell://app/' + tones[tone];
  if (chime?.src !== url) {
    chime?.pause();
    chime = new Audio(url);
    chime.volume = tone === 'soft' ? 0.62 : 1;
  }
  chime.currentTime = 0;
  return chime.play();
}
