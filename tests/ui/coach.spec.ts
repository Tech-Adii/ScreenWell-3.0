import { test, expect, _electron as electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../../data/store';
import { defaults } from '../../shared/defaults';
const require = createRequire(import.meta.url);
test('posture coach widget shows live guidance and can hide or reopen the main window', async () => {
  const data = await mkdtemp(path.join(tmpdir(), 'screenwell-coach-'));
  const store = new Store(path.join(data, 'screenwell.sqlite'));
  store.set('settings', {
    ...defaults,
    name: 'Coach test',
    onboarded: true,
    quietEnabled: false,
  });
  store.close();
  const app = await electron.launch({
    executablePath: require('electron') as string,
    args: ['.', '--test'],
    env: { ...process.env, SCREENWELL_DATA_DIR: data },
  });
  try {
    const page = await app.firstWindow();
    await page.getByRole('heading', { name: /Coach test/ }).waitFor();
    await page.context().setOffline(true);
    const mainId = await app.evaluate(
      ({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('#'))?.id,
    );
    const coachPromise = app.waitForEvent('window', { timeout: 20000 });
    await page.evaluate(async () => {
      const s = await window.screenwell.snapshot();
      await window.screenwell.settings({ ...s.settings, coachWidget: true });
    });
    const coach = await coachPromise;
    await expect(coach.getByText('Posture Coach', { exact: true })).toBeVisible();
    await expect(coach.getByText(/Camera is off/)).toBeVisible();
    await expect(coach.getByRole('status')).toBeVisible();
    await coach.getByRole('button', { name: 'Open ScreenWell' }).click();
    await expect
      .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.id ?? null))
      .toBe(mainId);
    await coach.getByRole('button', { name: 'Hide posture coach widget' }).click();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.screenwell.snapshot())).settings.coachWidget,
      )
      .toBe(false);
  } finally {
    await app.close();
  }
});
