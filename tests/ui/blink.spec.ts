import { test, expect, _electron as electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../../data/store';
import { defaults } from '../../shared/defaults';
import { useTestCamera } from './camera-fixture';

const require = createRequire(import.meta.url);
async function launch() {
  const dir = await mkdtemp(path.join(tmpdir(), 'screenwell-blink-'));
  const store = new Store(path.join(dir, 'screenwell.sqlite'));
  store.set('settings', {
    ...defaults,
    onboarded: true,
    name: 'Blink test',
    cameraConsent: true,
    sound: false,
    quietEnabled: false,
    blinkThreshold: 0.2,
  });
  store.close();
  const exe = process.env.SCREENWELL_TEST_EXE;
  return electron.launch({
    executablePath: exe ?? (require('electron') as string),
    args: exe ? ['--test'] : ['.', '--test'],
    env: { ...process.env, SCREENWELL_DATA_DIR: dir },
  });
}

test('blink preferences, estimated count, recovery and cooldown', async () => {
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole('heading', { name: /Blink test/ }).waitFor();
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const snapshot = () => page.evaluate(() => window.screenwell.snapshot());
    await button('Settings').click();
    const level = page.getByRole('combobox', { name: /Remind me below/ });
    await expect(level).toHaveCount(0);
    await button('Study session').click();
    const track = page.getByRole('checkbox', { name: 'Count my blinks' });
    await track.check();
    await expect(level).toHaveValue('10');
    await level.selectOption('13');
    const toggle = page.getByRole('checkbox', { name: 'Low blink reminders' });
    await toggle.uncheck();
    await expect(level).toBeDisabled();
    await track.uncheck();
    await button('Start session').click();
    await expect.poll(async () => (await snapshot()).settings.lowBlinkEnabled).toBe(false);
    await page.evaluate(() => window.screenwell.studyAction({ type: 'end' }));
    await page.evaluate(() => window.screenwell.camera(true));
    const feed = (rate: number | null) =>
      page.evaluate(async (rate) => {
        await window.screenwell.vision({
          blinksPerMinute: rate,
          totalBlinks: 21,
          posture: null,
          present: true,
          message: 'Synthetic blink readings',
          issues: [],
          ear: 0.3,
          baseline: null,
          ready: true,
          quality: 'clear',
          faceMeasurement: null,
          distanceRatio: null,
          distanceState: 'unknown',
          closeSeconds: 0,
          inferenceMs: 10,
        });
      }, rate);
    await feed(0);
    expect((await snapshot()).engine.pending).toBeNull();
    await page.evaluate(async () => {
      const s = await window.screenwell.snapshot();
      await window.screenwell.settings({ ...s.settings, lowBlinkEnabled: true });
    });
    expect((await snapshot()).settings.lowBlinkRate).toBe(13);
    await button('Camera').click();
    await expect(level).toHaveCount(0);
    await feed(null);
    await feed(13);
    expect((await snapshot()).engine.pending).toBeNull();
    await feed(12);
    const reminder = page.getByRole('region', { name: 'A moment to blink' });
    await expect(reminder).toContainText('12 blinks in the last minute, below your setting of 13');
    await feed(13);
    await expect(reminder).toBeHidden();
    await feed(0);
    expect((await snapshot()).engine.pending).toBeNull();
    await page.evaluate(() => window.screenwell.camera(false));
  } finally {
    await app.close();
  }
});

test('a simulated minute with six fast blinks reaches the desktop reminder', async () => {
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole('heading', { name: /Blink test/ }).waitFor();
    await useTestCamera(page);
    await page.evaluate(() => {
      // Use the production video stream and replace only the worker's readings.
      // Each incoming result advances one second of simulated camera time.
      const RealWorker = window.Worker;
      window.Worker = class extends RealWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          let time = 0;
          this.addEventListener('message', ({ data }) => {
            if (data.kind !== 'result' && data.kind !== 'eyes') return;
            for (let i = 0; i < 19; i++) {
              this.onmessage?.(
                new MessageEvent('message', {
                  data: { kind: 'eyes', timestamp: time, ear: time % 10000 === 500 ? 0.09 : 0.3 },
                }),
              );
              time += 50;
            }
            Object.assign(data, { timestamp: time, ear: 0.3, quality: 'clear', present: true });
            time += 50;
          });
        }
      };
    });
    await page.getByRole('button', { name: 'Camera', exact: true }).click();
    await page.getByRole('button', { name: 'Start camera', exact: true }).click();
    await expect(page.getByRole('region', { name: 'A moment to blink' })).toContainText(
      '6 blinks in the last minute, below your setting of 10',
      { timeout: 35000 },
    );
  } finally {
    await app.close();
  }
});
