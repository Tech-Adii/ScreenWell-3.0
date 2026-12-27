import { test, expect, _electron as electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../../data/store';
import { defaults } from '../../shared/defaults';
const require = createRequire(import.meta.url);
test('desk checklist, command navigation, breathing, isolation and keyboard access', async () => {
  const data = await mkdtemp(path.join(tmpdir(), 'screenwell-workspace-')),
    store = new Store(path.join(data, 'screenwell.sqlite'));
  store.set('settings', {
    ...defaults,
    name: 'Nova',
    onboarded: true,
    quietEnabled: false,
    theme: 'dark',
    palette: 'cobalt',
  });
  store.close();
  const app = await electron.launch({
    executablePath: require('electron') as string,
    args: ['.', '--test'],
    env: { ...process.env, SCREENWELL_DATA_DIR: data },
  });
  try {
    const page = await app.firstWindow();
    await expect(page.getByRole('heading', { name: /Nova/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Home', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByRole('heading', { name: 'Today at a glance' })).toBeVisible();
    await page.getByRole('button', { name: 'Plan a study session', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Desk setup', exact: true }).click();
    await page.getByRole('textbox', { name: 'New desk item' }).fill('Fill my water bottle');
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    const item = page.getByRole('checkbox', { name: 'Fill my water bottle' });
    await item.click();
    await expect(item).toBeChecked();
    await page.reload();
    await expect(page.getByRole('button', { name: /Desk checklist/ })).toContainText(
      '1 of 1 ready',
    );
    await page.getByRole('button', { name: /Desk checklist/ }).click();
    await expect(item).toBeChecked();
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: 'Command menu' });
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
    const search = page.getByRole('combobox', { name: 'Search commands' });
    await expect(search).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Close command menu' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(search).toBeFocused();
    await search.fill('hydration');
    await expect(page.getByRole('option', { name: /Hydration/ })).toBeVisible();
    await page.screenshot({ path: 'test-results/lumen-command-menu.png', animations: 'disabled' });
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Stay in your flow' })).toBeVisible();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
    await page.getByRole('button', { name: 'Open command menu' }).click();
    await search.fill('zzznomatch');
    await expect(page.getByText('No matches yet.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Open command menu' })).toBeFocused();
    await page.getByRole('button', { name: 'Open command menu' }).click();
    await search.fill('breathing');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Breathing reset', exact: true })).toBeVisible();
    await page.screenshot({ path: 'test-results/lumen-breathing.png', animations: 'disabled' });
    await page.getByRole('button', { name: 'Begin breathing', exact: true }).click();
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Continue breathing', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Close breathing reset' }).click();
    expect(
      (await page.evaluate(() => window.screenwell.snapshot())).events.filter(
        (event) => event.type === 'breathing-complete',
      ),
    ).toHaveLength(0);
    await page.getByRole('button', { name: 'Desk setup', exact: true }).click();
    await expect(item).toBeChecked();
    await page.getByRole('button', { name: 'Switch theme' }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: 'test-results/lumen-dashboard-light.png',
      animations: 'disabled',
      fullPage: true,
    });
    await page.clock.install();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: 'Open command menu' }).click();
    await search.fill('breathing');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Begin breathing', exact: true }).click();
    await expect
      .poll(() => page.locator('.breath-disc').evaluate((node) => getComputedStyle(node).transform))
      .toBe('none');
    await page.clock.fastForward(61000);
    await expect(
      page.getByRole('heading', { name: 'A little more room.', exact: true }),
    ).toBeVisible();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.screenwell.snapshot())).events.filter(
            (event) => event.type === 'breathing-complete',
          ).length,
      )
      .toBe(1);
    await page.getByRole('button', { name: 'Back to your day' }).click();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1060, 800));
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: 'test-results/lumen-dashboard-compact.png',
      animations: 'disabled',
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Remove Fill my water bottle' }).click();
    await expect(page.getByRole('checkbox', { name: 'Fill my water bottle' })).toHaveCount(0);
  } finally {
    await app.close();
  }
});
