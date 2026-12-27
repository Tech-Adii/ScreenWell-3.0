import { writeFile } from 'node:fs/promises';

// The default water drop is bundled as chime.wav. Render the optional tones.
const rate = 44100;
for (const [file, notes, attack, decay, harmonic] of [
  ['wood', [329.63, 440], 0.012, 9, 3.01],
  ['clear', [523.25, 783.99], 0.022, 4.1, 2.72],
  ['meadow', [392, 493.88, 587.33], 0.04, 4, 2],
  ['harp', [293.66, 440, 659.25], 0.014, 5.2, 2.01],
  ['cloud', [349.23, 523.25], 0.065, 3.75, 2],
  ['pearl', [659.25, 523.25], 0.025, 6.2, 2.5],
  ['bamboo', [440, 392, 329.63], 0.016, 8, 3],
  ['dusk', [392, 293.66], 0.06, 3.9, 2],
  ['morning', [440, 554.37, 659.25], 0.03, 5, 2],
]) {
  const count = Math.floor(rate * 1.35);
  const wav = Buffer.alloc(44 + count * 2);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    const sample = notes.reduce((sum, frequency, index) => {
      const t = i / rate - index * 0.18;
      if (t < 0) return sum;
      const phase = 2 * Math.PI * frequency * t;
      const gain = Math.sin((Math.min(t / attack, 1) * Math.PI) / 2) ** 2 * Math.exp(-decay * t);
      return sum + gain * (Math.sin(phase) + 0.14 * Math.sin(harmonic * phase) * Math.exp(-5 * t));
    }, 0);
    const fade = Math.min(1, (count - i - 1) / (rate * 0.12));
    wav.writeInt16LE(Math.round(sample * fade * 9600), 44 + i * 2);
  }
  await writeFile('assets/public/' + file + '.wav', wav);
}
