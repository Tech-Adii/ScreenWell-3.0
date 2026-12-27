import { test, expect, _electron as electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../../data/store';
import { defaults } from '../../shared/defaults';

const require = createRequire(import.meta.url);
test('Settings and privacy expose only personal activity and no sample mode', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'screenwell-mentor-'));
  const store = new Store(path.join(dir, 'screenwell.sqlite'));
  store.set('settings', {
    ...defaults,
    onboarded: true,
    name: 'Personal test',
    cameraConsent: true,
    ageGroup: '18-24',
    sound: false,
  });
  store.log('water', 1, 'Manual log');
  store.close();
  const exe = process.env.SCREENWELL_TEST_EXE;
  const app = await electron.launch({
    executablePath: exe ?? (require('electron') as string),
    args: exe ? ['--test'] : ['.', '--test'],
    env: { ...process.env, SCREENWELL_DATA_DIR: dir },
  });
  try {
    const page = await app.firstWindow();
    await page.getByRole('heading', { name: /Personal test/ }).waitFor();
    await page.context().setOffline(true);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const snapshot = () => page.evaluate(() => window.screenwell.snapshot());
    const original = await snapshot();
    await button('Settings').click();
    await expect(button('Open study tutorial')).toBeVisible();
    await expect(page.getByText(/mentor demo/i)).toHaveCount(0);
    await button('Privacy & purpose').click();
    await expect(page.getByText(/mentor demo/i)).toHaveCount(0);
    await button('Your progress').click();
    await expect(page.getByRole('combobox', { name: 'Report period' })).toHaveValue('7');
    expect(
      await page.evaluate(() => 'demo' in window.screenwell || 'demoReminder' in window.screenwell),
    ).toBe(false);
    expect((await snapshot()).events).toEqual(original.events);
  } finally {
    await app.close();
  }
});
