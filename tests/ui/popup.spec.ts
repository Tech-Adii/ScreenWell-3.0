import { test, expect, _electron as electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../../data/store';
import { defaults } from '../../shared/defaults';
const require = createRequire(import.meta.url);
test('a background reminder plays one chime and stays dismissible without taking focus', async () => {
  const data = await mkdtemp(path.join(tmpdir(), 'screenwell-popup-'));
  const store = new Store(path.join(data, 'screenwell.sqlite'));
  store.set('settings', {
    ...defaults,
    name: 'Popup test',
    onboarded: true,
    quietEnabled: false,
    theme: 'dark',
    palette: 'custom',
    primaryColor: '#ff8a66',
    companionColor: '#5bded0',
  });
  store.close();
  const app = await electron.launch({
    executablePath: require('electron') as string,
    args: ['.', '--test'],
    env: { ...process.env, SCREENWELL_DATA_DIR: data },
  });
  try {
    const page = await app.firstWindow();
    await page.getByRole('heading', { name: /Popup test/ }).waitFor();
    const audible = await app.evaluateHandle(({ BrowserWindow }) => {
      const events = { starts: 0, stops: 0 };
      const contents = BrowserWindow.getAllWindows()[0].webContents;
      contents.on('media-started-playing', () => {
        events.starts++;
      });
      contents.on('media-paused', () => {
        events.stops++;
      });
      return events;
    });
    await page.context().setOffline(true);

    const mainId = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.hide();
      return win.id;
    });
    const popupPromise = app.waitForEvent('window');
    await app.evaluate(({ app }) => app.emit('test-notification', 'break'));
    const popup = await popupPromise;
    await expect(popup.getByRole('button', { name: 'Do it now', exact: true })).toBeVisible();
    await expect.poll(() => audible.evaluate((events) => events.starts)).toBe(1);
    await expect.poll(() => audible.evaluate((events) => events.stops)).toBe(1);
    const pendingId = await popup.evaluate(
      async () => (await window.screenwell.snapshot()).engine.pending?.id,
    );
    expect(pendingId).toBeTruthy();
    await popup.evaluate(() => window.screenwell.reminder('skip', 'previous-reminder'));
    expect(
      await popup.evaluate(async () => (await window.screenwell.snapshot()).engine.pending?.id),
    ).toBe(pendingId);
    await expect(popup.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(popup.locator('html')).toHaveAttribute('data-palette', 'custom');
    expect(
      await popup.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--accent'),
      ),
    ).toBe('#ff8a66');
    expect(
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.id ?? null),
    ).toBeNull();
    await popup.getByRole('button', { name: 'Turn off for today', exact: true }).click();
    const state = await page.evaluate(() => window.screenwell.snapshot());
    expect(state.engine.pending).toBeNull();
    expect(state.engine.disabledToday.break).toBeTruthy();
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.show(), mainId);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Preview chime' }).click();
    await expect.poll(() => audible.evaluate((events) => events.starts)).toBe(2);
  } finally {
    await app.close();
  }
});
