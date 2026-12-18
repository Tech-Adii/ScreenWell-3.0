import { test, expect, _electron as electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../../data/store';
import { defaults } from '../../shared/defaults';
import { useTestCamera } from './camera-fixture';
const require = createRequire(import.meta.url);

test('rep counter needs consent, rejects blank video, logs one full set and stops its camera', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'screenwell-motion-'));
  const store = new Store(path.join(dir, 'screenwell.sqlite'));
  store.set('settings', { ...defaults, name: 'Motion test', onboarded: true, quietEnabled: false });
  store.close();
  const exe = process.env.SCREENWELL_TEST_EXE;
  const app = await electron.launch({
    executablePath: exe ?? (require('electron') as string),
    args: exe ? ['--test'] : ['.', '--test'],
    env: { ...process.env, SCREENWELL_DATA_DIR: dir },
  });
  try {
    const page = await app.firstWindow();
    await page.getByRole('heading', { name: /Motion test/ }).waitFor();
    await page.context().setOffline(true);
    await useTestCamera(page);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const snapshot = () => page.evaluate(() => window.screenwell.snapshot());
    await button('Move & reset').click();
    await button('Choose exercise').click();
    await button('Enable camera controls').click();
    expect((await snapshot()).privacy.cameraOn).toBe(false);
    await page.screenshot({ path: 'test-results/rep-counter.png', animations: 'disabled' });
    await button('Start camera & count').click();
    await expect(page.getByText('Keep your face in view and return to centre.')).toBeVisible({
      timeout: 25000,
    });
    await expect(page.getByText('0 / 3')).toBeVisible();
    await button('Hide preview').click();
    await expect(page.getByText('Preview hidden')).toBeVisible();
    await button('Close rep counter').click();
    await expect.poll(async () => (await snapshot()).privacy.cameraOn).toBe(false);
    expect((await snapshot()).events.some((e) => e.type === 'exercise-reps')).toBe(false);

    // Use the real camera pipeline with scripted landmarks at the worker boundary.
    await page.evaluate(() => {
      const RealWorker = window.Worker;
      window.Worker = class extends RealWorker {
        constructor(url: string | URL, opts?: WorkerOptions) {
          super(url, opts);
          let start = 0;
          this.addEventListener('message', ({ data }) => {
            const frame = data.motion;
            if (!frame) return;
            if (!start) start = frame.time;
            const elapsed = frame.time - start;
            const lift = elapsed > 2300 && (elapsed - 2300) % 3000 < 1500 ? 0.055 : 0;
            Object.assign(frame, {
              quality: 'clear',
              face: { yaw: 0, pitch: 0, roll: 0, faceHeight: 0.25 },
              nose: { x: 0.5, y: 0.36 },
              joints: [
                { x: 0.68, y: 0.61 - lift, visibility: 1 },
                { x: 0.32, y: 0.61 - lift, visibility: 1 },
              ],
              torsoYaw: 0,
            });
          });
        }
      };
    });
    await button('Choose exercise').click();
    await button('Start camera & count').click();
    await expect(page.getByText('1 / 3')).toBeVisible({ timeout: 18000 });
    await page.screenshot({ path: 'test-results/rep-live.png', animations: 'disabled' });
    await expect(page.getByText('Saved to Your progress.')).toBeVisible({ timeout: 17000 });
    await expect.poll(async () => (await snapshot()).privacy.cameraOn).toBe(false);
    const events = (await snapshot()).events;
    expect(events.filter((e) => e.type === 'exercise-reps')).toMatchObject([
      { value: 3, detail: 'Shoulder shrugs' },
    ]);
    expect(events.some((e) => e.type === 'posture-score' || e.type === 'blink-rate')).toBe(false);
    await button('Done').click();
    await button('Your progress').click();
    await expect(page.getByText(/Shoulder shrugs · 3 reps/)).toBeVisible();
    // An independently started camera belongs to the user after the dialog closes.
    await page.evaluate(async () => {
      const { settings } = await window.screenwell.snapshot();
      await window.screenwell.settings({ ...settings, blinkThreshold: 0.2 });
    });
    await button('Camera').click();
    await button('Start camera').click();
    await expect.poll(async () => (await snapshot()).privacy.cameraOn).toBe(true);
    await button('Move & reset').click();
    await button('Choose exercise').click();
    await button('Use current camera').click({ timeout: 25000 });
    await expect(page.getByText('Hold still with your shoulders relaxed.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await snapshot()).privacy.cameraOn).toBe(true);
    await button('Turn off').click();
    await expect.poll(async () => (await snapshot()).privacy.cameraOn).toBe(false);
  } finally {
    await app.close();
  }
});
