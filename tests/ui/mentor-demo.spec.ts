import { test, expect, _electron as electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../../data/store';
import { defaults } from '../../shared/defaults';

const require = createRequire(import.meta.url);
test('Settings opens an isolated mentor demo and restores the personal profile on exit', async () => {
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
    await expect(button('Start mentor demo')).toBeInViewport();
    await button('Start mentor demo').click();
    await expect(page.getByRole('heading', { name: 'Your progress, at your pace' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Report period' })).toHaveValue('12');
    const sample = await snapshot();
    expect(sample.demo).toBe(true);
    expect(sample.privacy.cameraOn).toBe(false);
    expect(sample.settings).toMatchObject({
      name: 'Alex',
      cameraConsent: false,
      ageGroup: '',
      profilePhoto: null,
    });
    expect(new Set(sample.events.map((e) => e.day)).size).toBe(12);
    expect(sample.events.every((e) => e.at <= Date.now() && e.detail.startsWith('DEMO:'))).toBe(
      true,
    );
    await expect(page.getByText('Camera-counted exercises')).toBeVisible();
    await button('Demo controls').click();
    await button('Preview break').click();
    await expect(page.getByRole('region', { name: 'Take a breather' })).toBeVisible();
    await button('Skip this one').click();
    await button('Show exercises').click();
    await expect(button('Choose exercise')).toBeVisible();
    await page.evaluate(() => window.screenwell.water());
    await button('Leave demo mode').click();
    await expect(button('Demo controls')).toHaveCount(0);
    const restored = await snapshot();
    expect(restored.demo).toBe(false);
    expect(restored.settings).toEqual(original.settings);
    expect(restored.events).toEqual(original.events);
    await button('Settings').click();
    await button('Start mentor demo').click();
    await button('Demo controls').click();
    await button('Preview water reminder').click();
    await expect.poll(async () => (await snapshot()).engine.pending?.type).toBe('water');
    await button('Skip this one').click();
    await button('Edit profile').click();
    await expect(button('Save profile')).toBeVisible();
    await expect(button('Delete all my data')).toHaveCount(0);
    await button('Demo controls').click();
    await button('End presentation').click();
    await expect(button('Start mentor demo')).toBeVisible();
    expect((await snapshot()).events).toEqual(original.events);
  } finally {
    await app.close();
  }
});
