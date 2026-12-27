import { test, expect, _electron as electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdtemp, copyFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../../data/store';
import { defaults } from '../../shared/defaults';
import { defaultStudyConfig } from '../../shared/study';
import { storyBreakSeconds, stretchBreakSeconds } from '../../shared/break-stories';
import { createStudy } from '../../engine/study';
import type { StudySession, TrackingQuality } from '../../shared/types';
import { useTestCamera } from './camera-fixture';
const require = createRequire(import.meta.url);
async function launch(seed: boolean | ((session: StudySession) => void) = false) {
  const dir = await mkdtemp(path.join(tmpdir(), 'screenwell-study-')),
    store = new Store(path.join(dir, 'screenwell.sqlite'));
  store.set('settings', { ...defaults, onboarded: true, name: 'Sam', quietEnabled: false });
  if (seed) {
    const s = createStudy(
      { ...defaultStudyConfig, studyMinutes: 60, exerciseEveryMinutes: 30 },
      'fixture',
      Date.now(),
    );
    s.remainingMs = 1000;
    s.deadline = s.lastTickAt + 1000;
    if (typeof seed === 'function') seed(s);
    store.set('study', s);
  }
  store.close();
  const app = await electron.launch({
      executablePath: require('electron') as string,
      args: ['.', '--test'],
      env: { ...process.env, SCREENWELL_DATA_DIR: dir },
    }),
    page = await app.firstWindow();
  await expect(page.getByRole('heading', { name: /Sam/ })).toBeVisible();
  await page.getByRole('button', { name: 'Study session', exact: true }).click();
  return { app, page, dir };
}
test('the multilingual library is in the sidebar and timed stories stop with the break', async () => {
  const { app, page } = await launch(true);
  try {
    await page.context().setOffline(true);
    await page.getByRole('button', { name: 'Stories', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Stories', exact: true })).toBeVisible();
    const language = page.getByRole('combobox', { name: 'Language', exact: true });
    for (const voice of ['en', 'hi', 'kn']) {
      await language.selectOption(voice);
      await expect(
        page.getByRole('combobox', { name: 'Story', exact: true }).locator('option'),
      ).toHaveCount(151);
    }
    await page.getByRole('button', { name: 'Study session', exact: true }).click();
    await page.getByRole('button', { name: 'Resume study session' }).click();
    const choices = page.getByRole('group', { name: 'Choose a break activity' });
    await expect(choices.getByRole('button', { name: 'Take a walk' })).toBeVisible();
    await expect(choices.getByRole('button', { name: 'Rest my eyes' })).toBeVisible();
    await expect(choices.getByRole('button', { name: 'Exercise' })).toBeVisible();
    await page.getByRole('spinbutton', { name: 'Break duration' }).fill('180');
    await page.getByRole('button', { name: 'Listen to a story' }).click();
    await expect(page.getByRole('heading', { name: 'Story break' })).toBeVisible();
    const snapshot = () => page.evaluate(() => window.screenwell.snapshot());
    const chosenBreak = (await snapshot()).study!;
    expect(chosenBreak.config.restSeconds).toBe(30);
    expect(chosenBreak.steps[chosenBreak.index].seconds).toBeGreaterThanOrEqual(storyBreakSeconds);
    const audio = page.locator('.break-stories audio');
    expect(await audio.evaluate((element: HTMLAudioElement) => element.paused)).toBe(true);
    await expect(page.getByRole('button', { name: 'Play a random story' })).toBeDisabled();
    await language.selectOption('hi');
    await page.getByRole('combobox', { name: 'Category' }).selectOption('krishna');
    await page.getByRole('combobox', { name: 'Story', exact: true }).selectOption('sudama-rice');
    await page.getByRole('button', { name: 'Play story', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Stop story' })).toBeVisible();
    await expect(page.getByText(/Retelling from Śrīmad Bhāgavatam 10\./)).toBeVisible();
    expect(await audio.evaluate((element: HTMLAudioElement) => element.src)).toContain(
      '/stories/hi/',
    );
    await expect
      .poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime))
      .toBeGreaterThan(0);
    const duration = await audio.evaluate((element: HTMLAudioElement) => element.duration);
    expect(duration).toBeGreaterThanOrEqual(120);
    expect(duration).toBeLessThanOrEqual(180);
    await page.getByRole('button', { name: 'Stop story' }).click();
    await expect
      .poll(() => audio.evaluate((element: HTMLAudioElement) => element.paused))
      .toBe(true);
    await language.selectOption('kn');
    await page.getByRole('combobox', { name: 'Category' }).selectOption('moral');
    await page.getByRole('combobox', { name: 'Story', exact: true }).selectOption('tale-20');
    await page.getByRole('button', { name: 'Play story', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Stop story' })).toBeVisible();
    expect(await audio.evaluate((element: HTMLAudioElement) => element.src)).toContain(
      '/stories/new/tale-20-kn.ogg',
    );
    const playingAudio = await audio.elementHandle();
    await page.evaluate(() => window.screenwell.studyAction({ type: 'skip' }));
    await expect(page.getByRole('heading', { name: 'Story break' })).toHaveCount(0);
    expect(await playingAudio!.evaluate((element) => (element as HTMLAudioElement).paused)).toBe(
      true,
    );
  } finally {
    await app.close();
  }
});
test('the scheduled stretch choice keeps the break timer running', async () => {
  const { app, page } = await launch(true);
  try {
    await page.getByRole('button', { name: 'Resume study session' }).click();
    await page.getByRole('spinbutton', { name: 'Break duration' }).fill('120');
    await page.getByRole('button', { name: 'Exercise', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Guided exercise' })).toBeVisible();
    const snapshot = () => page.evaluate(() => window.screenwell.snapshot());
    const active = (await snapshot()).study!;
    expect(active.status).toBe('running');
    expect(active.steps[active.index].kind).toBe('rest');
    expect(active.steps[active.index].seconds).toBeGreaterThanOrEqual(stretchBreakSeconds);
    await page.evaluate(() => window.screenwell.studyAction({ type: 'skip' }));
    await expect(page.getByRole('dialog', { name: 'Guided exercise' })).toHaveCount(0);
    expect((await snapshot()).study?.steps[active.index + 1].kind).toBe('study');
  } finally {
    await app.close();
  }
});
test('Windows taskbar countdown advances while the study window is minimized', async () => {
  test.skip(process.platform !== 'win32', 'Windows taskbar integration');
  const { app, page } = await launch();
  try {
    const window = await app.browserWindow(page);
    const title = () => window.evaluate((window) => window.getTitle());
    await expect.poll(() => window.evaluate((window) => window.isVisible())).toBe(true);
    await page.getByRole('button', { name: 'Start session', exact: true }).click();
    await expect.poll(title).toMatch(/^ScreenWell · Break in \d+:\d\d$/);
    await window.evaluate((window) => window.minimize());
    await expect.poll(() => window.evaluate((window) => window.isMinimized())).toBe(true);
    const before = await title();
    await expect.poll(title).not.toBe(before);
    expect(await window.evaluate((window) => window.isMinimized())).toBe(true);
    await window.evaluate((window) => window.restore());
    await page.getByRole('button', { name: 'Pause session' }).click();
    await expect.poll(title).toMatch(/^ScreenWell · Study paused \d+:\d\d left$/);
  } finally {
    await app.close();
  }
});
test('walking away freezes study until a stable return', async () => {
  const { app, page } = await launch((s) => {
    s.config.stepAway = true;
    s.config.cameraConsent = true;
    s.remainingMs = 60000;
    s.deadline = s.lastTickAt + s.remainingMs;
  });
  try {
    await page.evaluate(async () => {
      navigator.mediaDevices.getUserMedia = () => new Promise<MediaStream>(() => {});
      await window.screenwell.studyAction({ type: 'resume', cameraConsent: true });
    });
    // Resume starts the camera. A second start here would reset the simulated tracking history mid-test.
    await expect
      .poll(() => page.evaluate(async () => (await window.screenwell.snapshot()).privacy.cameraOn))
      .toBe(true);
    const feed = async (quality: TrackingQuality, frames = 1) => {
      for (let i = 0; i < frames; i++) {
        await app.evaluate(() => {
          const previous = Date.now;
          Date.now = () => previous() + 500;
        });
        await page.evaluate(
          (quality) =>
            window.screenwell.vision({
              blinksPerMinute: null,
              totalBlinks: 0,
              posture: null,
              present: quality === 'clear',
              quality,
              issues: [],
              message: '',
              ear: 0.3,
              baseline: null,
              ready: true,
              faceMeasurement: null,
              distanceRatio: null,
              distanceState: 'unknown',
              closeSeconds: 0,
              inferenceMs: 10,
            }),
          quality,
        );
      }
    };
    const snapshot = () => page.evaluate(() => window.screenwell.snapshot());
    await feed('clear', 3);
    await feed('turned', 12);
    expect((await snapshot()).study?.status).toBe('running');
    await feed('no-face', 12);
    const paused = await snapshot();
    expect(paused.study).toMatchObject({ status: 'paused', presencePaused: true, deadline: null });
    expect(paused.privacy.cameraOn).toBe(true);
    await expect(page.getByText('Paused while you’re away.')).toBeVisible();
    await feed('no-face', 5);
    await feed('clear', 1);
    expect((await snapshot()).study?.remainingMs).toBe(paused.study?.remainingMs);
    expect((await snapshot()).study?.status).toBe('paused');
    await feed('clear', 3);
    const after = (await snapshot()).study!;
    expect(after.status).toBe('running');
    expect(after.awaySeconds).toBeGreaterThanOrEqual(7);
    expect(Math.abs(after.deadline! - after.lastTickAt - paused.study!.remainingMs)).toBeLessThan(
      1200,
    );
  } finally {
    await app.close();
  }
});
test('dim tracking stays on and time out of view only counts as a rest after confirmation', async () => {
  const { app, page, dir } = await launch((session) => {
    session.index = 1;
    session.config.blinks = true;
    session.calibration.blinkThreshold = 0.2;
    session.remainingMs = 30000;
    session.deadline = session.lastTickAt + session.remainingMs;
  });
  try {
    await page.evaluate(async () => {
      navigator.mediaDevices.getUserMedia = () => new Promise<MediaStream>(() => {});
      await window.screenwell.studyAction({ type: 'resume', cameraConsent: true });
    });
    // Resume starts the camera. A second start here would reset the simulated tracking history mid-test.
    await expect
      .poll(() => page.evaluate(async () => (await window.screenwell.snapshot()).privacy.cameraOn))
      .toBe(true);
    const feed = async (quality: TrackingQuality, frames = 1) => {
      for (let i = 0; i < frames; i++) {
        await app.evaluate(() => {
          const previous = Date.now;
          Date.now = () => previous() + 500;
        });
        await page.evaluate(
          (quality) =>
            window.screenwell.vision({
              blinksPerMinute: null,
              totalBlinks: 0,
              posture: null,
              present: quality === 'clear',
              quality,
              issues: [],
              message: '',
              ear: 0.3,
              baseline: null,
              ready: true,
              faceMeasurement: null,
              distanceRatio: null,
              distanceState: 'unknown',
              closeSeconds: 0,
              inferenceMs: 10,
            }),
          quality,
        );
      }
    };
    const snapshot = () => page.evaluate(() => window.screenwell.snapshot());
    await feed('clear');
    await feed('lighting', 12);
    await expect(page.getByText('Camera check paused', { exact: true })).toBeVisible();
    await expect(page.getByText(/the camera keeps running/i)).toBeVisible();
    expect((await snapshot()).privacy.cameraOn).toBe(true);
    expect((await snapshot()).events.some((event) => event.type === 'study-away')).toBe(false);
    await feed('clear');
    expect((await snapshot()).monitor?.trackingPaused).toBe(true);
    await feed('clear', 2);
    expect((await snapshot()).monitor?.trackingPaused).toBe(false);

    await feed('turned');
    await feed('no-face', 12);
    await expect(page.getByText('Step-away detected', { exact: true })).toBeVisible();
    await feed('clear', 3);
    const unconfirmed = await snapshot();
    expect(unconfirmed.study?.index).toBe(1);
    expect(unconfirmed.study?.awaySeconds).toBeGreaterThanOrEqual(5);
    expect(unconfirmed.events.filter((event) => event.type === 'study-away')).toHaveLength(1);
    expect(unconfirmed.events.some((event) => event.type === 'break-complete')).toBe(false);

    await page.getByRole('button', { name: 'Count as a break' }).click();
    await expect.poll(async () => (await snapshot()).study?.index).toBe(2);
    expect(
      (await snapshot()).events.filter((event) => event.type === 'break-complete'),
    ).toHaveLength(1);
    await expect(page.getByRole('button', { name: 'Count as a break' })).toHaveCount(0);
  } finally {
    await app.close();
  }
  const store = new Store(path.join(dir, 'screenwell.sqlite'));
  try {
    expect(store.events().some((event) => event.type === 'study-away')).toBe(true);
    expect(store.events().filter((event) => event.detail === 'Confirmed away rest')).toHaveLength(
      1,
    );
  } finally {
    store.close();
  }
});
test('study wizard, previewed schedule, camera-free pause/resume, saved recovery and end', async () => {
  let { app, page } = await launch();
  const dataDir = (await page.evaluate(() => window.screenwell.snapshot())).privacy.dataPath;
  try {
    await page
      .getByRole('group', { name: 'Planned study duration' })
      .getByRole('button', { name: '1 hour', exact: true })
      .click();
    await expect(page.getByRole('checkbox', { name: 'Detect when I step away' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Offer exercise at breaks' })).toBeChecked();
    const eyeRest = page.getByRole('spinbutton', { name: 'Session break duration' });
    await eyeRest.fill(String(storyBreakSeconds));
    await expect(page.locator('.session-review-facts')).toContainText('69 min including resets');
    await eyeRest.fill('30');
    await expect(page.locator('.session-review-facts')).toContainText('3 breaks');
    await expect(page.locator('.session-review-facts')).toContainText('Exercise available');
    await expect(page.locator('.session-review-facts')).toContainText(
      '61 min 30 sec including resets',
    );
    await page.screenshot({
      path: 'test-results/study-plan-light.png',
      fullPage: true,
      animations: 'disabled',
    });
    await page.getByRole('button', { name: 'Start session', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause session' })).toBeVisible();
    expect((await page.evaluate(() => window.screenwell.snapshot())).privacy.cameraOn).toBe(false);
    await expect(page.getByText('A camera-free session.')).toBeVisible();
    await page.getByRole('button', { name: 'Pause session' }).click();
    const before = (await page.evaluate(() => window.screenwell.snapshot())).study!;
    await page.waitForTimeout(1100);
    expect((await page.evaluate(() => window.screenwell.snapshot())).study?.remainingMs).toBe(
      before.remainingMs,
    );
    await page.getByRole('button', { name: 'Resume study session' }).click();
    await page.getByRole('button', { name: 'Switch theme' }).click();
    await page.screenshot({
      path: 'test-results/study-active-dark.png',
      fullPage: true,
      animations: 'disabled',
    });
    await app.close();
    app = await electron.launch({
      executablePath: require('electron') as string,
      args: ['.', '--test'],
      env: { ...process.env, SCREENWELL_DATA_DIR: path.dirname(dataDir) },
    });
    page = await app.firstWindow();
    await page.getByRole('button', { name: 'Open study session', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Resume study session' })).toBeVisible();
    expect((await page.evaluate(() => window.screenwell.snapshot())).privacy.cameraOn).toBe(false);
    await page.getByRole('button', { name: 'Resume study session' }).click();
    await page.getByRole('button', { name: 'End session', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your session is saved, Sam.' })).toBeVisible();
    await page.getByRole('button', { name: 'Plan another session' }).click();
    await expect(page.getByRole('heading', { name: /Let’s plan/ })).toBeVisible();
  } finally {
    await app.close();
  }
});
test('study profiles survive restart and require new permission for saved camera checks', async () => {
  const original = await launch();
  const { dir } = original;
  let { app, page } = original;
  const profile = 'Weekend practice';
  try {
    await expect(page.getByRole('checkbox', { name: 'Detect when I step away' })).toBeVisible();
    await page.getByRole('button', { name: /Quick Review/ }).click();
    await expect(page.getByLabel('Custom study minutes')).toHaveValue('30');
    await expect(page.getByRole('combobox', { name: 'Session study block length' })).toHaveValue(
      '15',
    );
    await expect(page.locator('.session-review-facts')).toContainText(
      '30 min 40 sec including resets',
    );
    await page.getByRole('button', { name: /Practice Exam/ }).click();
    await expect(page.locator('.session-review-facts')).toContainText(
      '91 min 30 sec including resets',
    );
    await page.getByRole('checkbox', { name: 'Check my screen distance' }).check();
    const consent = page.getByRole('checkbox', { name: /Allow the camera for these checks/ });
    await consent.check();
    await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Name & save plan' }).click();
    await page.getByRole('textbox', { name: 'Plan name' }).fill(` ${profile} `);
    await page.getByRole('button', { name: 'Save plan', exact: true }).click();
    await expect(page.getByRole('button', { name: profile, exact: true })).toBeVisible();
    const saved = (await page.evaluate(() => window.screenwell.snapshot())).studyPresets[0];
    expect(saved.config).toMatchObject({ studyMinutes: 90, blockMinutes: 30, distance: true });
    expect(saved.config).not.toHaveProperty('cameraConsent');
    await page.getByRole('button', { name: profile, exact: true }).click();
    await expect(consent).not.toBeChecked();

    await app.close();
    app = await electron.launch({
      executablePath: require('electron') as string,
      args: ['.', '--test'],
      env: { ...process.env, SCREENWELL_DATA_DIR: dir },
    });
    page = await app.firstWindow();
    await page.getByRole('button', { name: 'Plan a study session', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'Detect when I step away' })).toBeVisible();
    await page.getByRole('button', { name: profile, exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'Check my screen distance' })).toBeChecked();
    await expect(
      page.getByRole('checkbox', { name: /Allow the camera for these checks/ }),
    ).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeDisabled();
    expect((await page.evaluate(() => window.screenwell.snapshot())).privacy.cameraOn).toBe(false);
    await page.getByRole('button', { name: 'Name & save plan' }).click();
    await page.getByRole('textbox', { name: 'Plan name' }).fill(profile.toUpperCase());
    await expect(page.getByRole('button', { name: 'Save plan', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.screenshot({ path: 'test-results/study-profiles.png', animations: 'disabled' });
    await page.getByRole('button', { name: `Remove ${profile}` }).click();
    await page.getByRole('button', { name: 'Confirm removal' }).click();
    await expect(page.getByRole('button', { name: profile, exact: true })).toHaveCount(0);
    expect((await page.evaluate(() => window.screenwell.snapshot())).studyPresets).toEqual([]);
    await page.getByRole('checkbox', { name: 'Check my screen distance' }).uncheck();
    await page.getByRole('button', { name: 'Start session', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause session' })).toBeVisible();
    const started = await page.evaluate(() => window.screenwell.snapshot());
    expect(started.study?.config).toMatchObject({
      studyMinutes: 90,
      blockMinutes: 30,
      cameraConsent: false,
    });
    expect(started.privacy.cameraOn).toBe(false);
  } finally {
    await app.close();
  }
});
test('main process rejects unchecked calibration and excludes unselected statistics and alerts', async () => {
  const { app, page } = await launch();
  try {
    // Keep acquisition pending: this exercises IPC authorization with numeric fixtures, never a physical camera.
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = () => new Promise<MediaStream>(() => {});
    });
    const packet = {
      blinksPerMinute: 18,
      totalBlinks: 5,
      posture: 40,
      present: true,
      message: 'Numeric integration fixture',
      issues: ['head tilt'],
      ear: 0.3,
      baseline: null,
      ready: true,
      quality: 'clear' as const,
      faceMeasurement: null,
      distanceRatio: 1.4,
      distanceState: 'close' as const,
      closeSeconds: 30,
      inferenceMs: 10,
    };
    for (const posture of [true, false]) {
      await page.evaluate(
        async ({ posture, config }) => {
          await window.screenwell.startStudy({
            ...config,
            posture,
            blinks: !posture,
            cameraConsent: true,
          });
        },
        { posture, config: defaultStudyConfig },
      );
      await expect
        .poll(
          async () => (await page.evaluate(() => window.screenwell.snapshot())).privacy.cameraOn,
        )
        .toBe(true);
      const before = (await page.evaluate(() => window.screenwell.snapshot())).events.length;
      await page.evaluate(async (posture) => {
        const baseline = {
          version: 2 as const,
          model: 'full' as const,
          calibratedAt: Date.now(),
          faceSize: 0.3,
          headOffset: 0,
          shoulderY: 0.5,
          tilt: 0,
          lean: 0,
        };
        await window.screenwell.calibration(posture ? { baseline } : { blinkThreshold: 0.2 });
        let rejected = false;
        try {
          await window.screenwell.calibration(posture ? { blinkThreshold: 0.2 } : { baseline });
        } catch {
          rejected = true;
        }
        if (!rejected) throw new Error('Unchecked calibration was accepted');
        await window.screenwell.studyAction({ type: 'begin' });
      }, posture);
      for (let index = 0; index <= 25; index++) {
        await app.evaluate(() => {
          const original = Date.now;
          Date.now = () => original() + 1000;
        });
        await page.evaluate((packet) => window.screenwell.vision(packet), packet);
        if (index < 24)
          expect(
            (await page.evaluate(() => window.screenwell.snapshot())).engine.pending,
          ).toBeNull();
      }
      const snapshot = await page.evaluate(() => window.screenwell.snapshot()),
        events = snapshot.events.slice(before);
      expect(snapshot.settings.cameraConsent).toBe(false);
      expect(snapshot.settings.baseline).toBeNull();
      expect(snapshot.settings.blinkThreshold).toBeNull();
      expect(snapshot.study?.blinks).toBe(posture ? 0 : 5);
      expect(events.some((e) => e.type === (posture ? 'blink-rate' : 'posture-score'))).toBe(false);
      expect(snapshot.study?.postureSamples === 0).toBe(!posture);
      expect(snapshot.engine.pending?.reason ?? null).toBe(posture ? 'posture' : null);
      await page.evaluate(() => window.screenwell.studyAction({ type: 'end' }));
    }
  } finally {
    await app.close();
  }
});
test('blink-only camera session initializes the local face worker with pose checks disabled', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'screenwell-study-blink-')),
    store = new Store(path.join(dir, 'screenwell.sqlite'));
  store.set('settings', { ...defaults, onboarded: true, name: 'Sam', quietEnabled: false });
  store.close();
  const app = await electron.launch({
    executablePath: require('electron') as string,
    args: ['.', '--test'],
    env: { ...process.env, SCREENWELL_DATA_DIR: dir },
  });
  try {
    const page = await app.firstWindow();
    await expect(page.getByRole('heading', { name: /Sam/ })).toBeVisible();
    await page.getByRole('button', { name: 'Study session', exact: true }).click();
    await page.context().setOffline(true);
    await useTestCamera(page, true);
    await page.evaluate(() => {
      const Original = window.Worker,
        seen: { selection: unknown; frame: unknown } = { selection: null, frame: null };
      window.Worker = class extends Original {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener('message', (event) => {
            if (event.data.kind === 'result') seen.frame = event.data;
          });
        }
        postMessage(message: unknown, transfer: Transferable[] | StructuredSerializeOptions = []) {
          if (
            message &&
            typeof message === 'object' &&
            'kind' in message &&
            message.kind === 'init' &&
            'selection' in message
          )
            seen.selection = message.selection;
          if (Array.isArray(transfer)) super.postMessage(message, transfer);
          else super.postMessage(message, transfer);
        }
      };
      Object.defineProperty(window, '__studyWorker', { get: () => seen });
    });
    await expect(page.getByRole('checkbox', { name: 'Detect when I step away' })).toBeVisible();
    await page.getByRole('checkbox', { name: 'Count my blinks' }).check();
    await page.locator('.session-camera-consent input').check();
    await page.getByRole('button', { name: 'Start session', exact: true }).click();
    await expect(page.locator('.session-camera-badge')).toHaveText('Camera ON', { timeout: 45000 });
    const seen = await page.evaluate(() => Reflect.get(window, '__studyWorker'));
    expect(seen.selection).toEqual({ blinks: true, posture: false, distance: false });
    await expect
      .poll(async () => !!(await page.evaluate(() => Reflect.get(window, '__studyWorker'))).frame, {
        timeout: 15000,
      })
      .toBe(true);
    const frame = (await page.evaluate(() => Reflect.get(window, '__studyWorker'))).frame;
    expect(frame.pose).toEqual([]);
    expect(frame.score).toBeNull();
    expect(frame.baseline).toBeNull();
    expect(frame.quality).toBe('lighting');
    await expect(page.getByText('Camera check paused', { exact: true })).toBeVisible();
    await expect(page.locator('.session-camera-badge')).toHaveText('Camera ON');
    await page.getByRole('button', { name: 'Begin without camera checks', exact: true }).click();
    await expect(page.locator('.session-camera-badge')).toHaveText('Camera OFF');
  } finally {
    await app.close();
  }
});
test('camera permission failure remains usable and unchecked calibrations are rejected for either optional check', async () => {
  const { app, page } = await launch();
  try {
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException('Test permission denied', 'NotAllowedError');
      };
    });
    for (const [blinks, posture] of [
      [true, false],
      [false, true],
      [true, true],
    ]) {
      await expect(page.getByRole('heading', { name: 'Customize session' })).toBeVisible();
      if (blinks) await page.getByRole('checkbox', { name: 'Count my blinks' }).click();
      if (posture) await page.getByRole('checkbox', { name: 'Check my posture' }).click();
      await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeDisabled();
      await page.locator('.session-camera-consent input').check();
      await page.getByRole('button', { name: 'Start session', exact: true }).click();
      await expect(
        page.getByRole('button', { name: 'Begin study time', exact: true }),
      ).toBeDisabled();
      await expect(page.locator('.session-tracking-message')).toContainText(
        /permission|access|allowed|camera/i,
      );
      const snapshot = await page.evaluate(() => window.screenwell.snapshot());
      expect(snapshot.settings.cameraConsent).toBe(false);
      expect(snapshot.study?.config).toMatchObject({ blinks, posture });
      const rejected = await page.evaluate(async () => {
        try {
          await window.screenwell.calibration({
            distanceBaseline: {
              version: 2,
              calibratedAt: 100,
              faceSize: 0.3,
              eyeSpan: 0.2,
              faceHeight: 0.4,
              yaw: 0,
              pitch: 0,
              roll: 0,
            },
          });
          return false;
        } catch {
          return true;
        }
      });
      expect(rejected).toBe(true);
      await page.getByRole('button', { name: 'Begin without camera checks', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Pause session' })).toBeVisible();
      const s = await page.evaluate(() => window.screenwell.snapshot());
      expect(s.privacy.cameraOn).toBe(false);
      expect(s.study?.config.blinks).toBe(false);
      expect(s.study?.config.posture).toBe(false);
      await page.getByRole('button', { name: 'End session', exact: true }).click();
      await page.getByRole('button', { name: 'Plan another session' }).click();
    }
  } finally {
    await app.close();
  }
});
test('authoritative rest, animated water, logging and recovery run without a camera', async () => {
  const { app, page } = await launch(true);
  try {
    await expect(page.getByRole('button', { name: 'Resume study session' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume study session' }).click();
    await expect(page.locator('.session-live-hero h2')).toHaveText('Your study block is up.');
    await expect(page.locator('.session-reminder-art.art-rest')).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss reminder' }).click();
    const shift = async (ms: number) => {
      await app.evaluate((_, ms) => {
        const original = Date.now;
        Date.now = () => original() + ms;
      }, ms);
      await page.waitForTimeout(1100);
    };
    await shift(31000);
    await expect(page.locator('.session-reminder-art.art-water')).toBeVisible();
    await page.getByRole('button', { name: /Log a glass/ }).click();
    const snapshot = await page.evaluate(() => window.screenwell.snapshot());
    expect(snapshot.events.filter((e) => e.type === 'water')).toHaveLength(1);
    expect(snapshot.study?.steps[snapshot.study.index].kind).toBe('study');
    expect((await page.evaluate(() => window.screenwell.snapshot())).privacy.cameraOn).toBe(false);
    await page.getByRole('button', { name: 'Pause session', exact: true }).click();
    await app.evaluate(() => {
      const original = Date.now;
      Date.now = () => original() + 120000;
    });
    await page.waitForTimeout(1100);
    expect((await page.evaluate(() => window.screenwell.snapshot())).study?.status).toBe('paused');
  } finally {
    await app.close();
  }
});
test('animated session popup fits the desktop, remains dismissible and does not steal focus', async () => {
  const { app, page } = await launch(true);
  try {
    const popupReady = app.waitForEvent('window');
    await page.evaluate(() =>
      window.screenwell.studyAction({ type: 'resume', cameraConsent: false }),
    );
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide());
    const popup = await popupReady;
    await expect(popup.locator('.art-rest')).toBeVisible();
    await expect(popup.locator('html')).toHaveAttribute('data-active', 'true');
    expect(
      await popup
        .locator('.rest-eye-art>span')
        .evaluate((el) => getComputedStyle(el).animationPlayState),
    ).toBe('running');
    expect(
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.id ?? null),
    ).toBeNull();
    await expect(
      popup.getByRole('button', { name: 'Turn off for today', exact: true }),
    ).toBeVisible();
    const bounds = await popup
      .getByRole('button', { name: 'Turn off for today', exact: true })
      .boundingBox();
    expect(bounds!.y + bounds!.height).toBeLessThan((await popup.evaluate(() => innerHeight)) + 1);
    await popup.screenshot({ path: 'test-results/study-native-rest.png', animations: 'disabled' });
    const popupId = await app.evaluate(
      ({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('#reminder'))!.id,
    );
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)!.hide(), popupId);
    await expect(popup.locator('html')).toHaveAttribute('data-active', 'false');
    await app.evaluate(
      ({ BrowserWindow }, id) => BrowserWindow.fromId(id)!.showInactive(),
      popupId,
    );
    await expect(popup.locator('html')).toHaveAttribute('data-active', 'true');
    await popup.emulateMedia({ reducedMotion: 'reduce' });
    await expect
      .poll(() =>
        popup.locator('.rest-eye-art>span').evaluate((el) => getComputedStyle(el).animationName),
      )
      .toBe('none');
    await popup.getByRole('button', { name: 'Dismiss reminder' }).click();
    expect((await page.evaluate(() => window.screenwell.snapshot())).engine.pending).toBeNull();
    expect((await page.evaluate(() => window.screenwell.snapshot())).study?.steps[1].kind).toBe(
      'rest',
    );
  } finally {
    await app.close();
  }
});

test('Windows setup remembers hydration, navigation and tones without starting a timer', async () => {
  const { app, page, dir } = await launch();
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  try {
    await expect
      .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle()))
      .toBe('ScreenWell');
    await btn('Collapse sidebar').click();
    await expect(page.locator('.sidebar')).toHaveCSS('width', '76px');
    await btn('Features').click();
    await expect(page.locator('.feature-catalog')).toBeVisible();
    await btn('Back').click();
    await expect(page.locator('.session-planner')).toBeVisible();
    await btn('Expand sidebar').click();
    await btn('Settings').click();
    const tones = page.getByRole('combobox', { name: 'Reminder tone' });
    await expect(tones.locator('option')).toHaveCount(10);
    await tones.selectOption('morning');
    await btn('Preview chime').click();
    await expect(page.getByText('Playing the reminder chime.')).toBeVisible();
    await btn('Save preferences').click();
    await btn('Study session').click();
    await expect(page.getByLabel('Daily goal (glasses)')).toHaveCount(0);
    await btn('Hydration').click();
    await page.getByLabel('Daily goal (glasses)').fill('9');
    await page.getByLabel('Volume unit').selectOption('L');
    await page.getByLabel('Glass size').fill('0.3');
    await page.getByLabel('Session goal (glasses)').fill('3');
    await page.getByRole('checkbox', { name: 'Water reminders for new sessions' }).uncheck();
    await btn('Save water rhythm').click();
    await expect(page.getByText('Your water rhythm is saved.')).toBeVisible();
    await btn('Study session').click();
    await btn('Custom').click();
    await page.getByLabel('Custom study hours').selectOption('2');
    await page.getByLabel('Custom study minutes').selectOption('30');
    await expect(page.getByText('150 min total')).toBeVisible();
    await page.screenshot({ path: 'tmp/v350/planner.png', fullPage: true });
    await btn('Start session').click();
    await expect(btn('Pause session')).toBeVisible();
    await page.evaluate(() => window.screenwell.studyAction({ type: 'end' }));
  } finally {
    await app.close();
  }
  const restarted = await electron.launch({
    executablePath: require('electron') as string,
    args: ['.', '--test'],
    env: { ...process.env, SCREENWELL_DATA_DIR: dir },
  });
  try {
    const win = await restarted.firstWindow();
    await win.getByRole('button', { name: 'Study session', exact: true }).click();
    const s = await win.evaluate(() => window.screenwell.snapshot());
    expect(s.settings).toMatchObject({
      waterGoal: 9,
      glassMl: 300,
      studyWater: false,
      chime: 'morning',
    });
    await win.getByRole('button', { name: 'Plan another session' }).click();
    expect(s.settings).toMatchObject({ waterUnit: 'L', sessionGlasses: 3 });
    expect(s.study?.config.studyMinutes).toBe(150);
    await expect(win.getByRole('checkbox', { name: 'Remind me to drink water' })).toHaveCount(0);
  } finally {
    await restarted.close();
  }
});
test('Windows break plays two local tracks and stops when the break ends', async () => {
  const { app, page, dir } = await launch((s) => {
    s.config.exerciseEveryMinutes = 0;
    s.config.water = false;
  });
  try {
    const library = path.join(dir, 'ScreenWell Songs');
    await mkdir(library, { recursive: true });
    await copyFile('assets/public/wood.wav', path.join(library, 'A #1.wav'));
    await copyFile('assets/public/clear.wav', path.join(library, 'B two.wav'));
    await page.getByRole('button', { name: 'Resume study session' }).click();
    const menu = page.getByRole('group', { name: 'Choose a break activity' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Exercise' })).toHaveCount(0);
    await page.getByRole('spinbutton', { name: 'Break duration' }).fill('60');
    await menu.getByRole('button', { name: 'Play music' }).click();
    await page.getByLabel('Second song').selectOption('B two.wav');
    const audio = page.locator('.music-library audio');
    await page.getByRole('button', { name: 'Play both songs' }).click();
    await expect
      .poll(() =>
        audio.evaluate((el: HTMLAudioElement) => !el.paused && el.src.includes('A%20%231')),
      )
      .toBe(true);
    await expect
      .poll(() =>
        audio.evaluate((el: HTMLAudioElement) => !el.paused && el.src.includes('B%20two')),
      )
      .toBe(true);
    expect((await page.evaluate(() => window.screenwell.snapshot())).study?.steps[1].seconds).toBe(
      60,
    );
    await page.evaluate(() => window.screenwell.studyAction({ type: 'skip' }));
    await expect(audio).toHaveCount(0);
  } finally {
    await app.close();
  }
});
test('Windows walking break ends with a chime even without water reminders', async () => {
  const { app, page } = await launch((s) => {
    s.config.water = false;
  });
  try {
    await page.evaluate(() => {
      const events: string[] = [];
      window.screenwell.onReminderChime((t) => events.push(t));
      Object.assign(window, { chimes: events });
    });
    await page.getByRole('button', { name: 'Resume study session' }).click();
    await page.getByRole('button', { name: 'Take a walk' }).click();
    await app.evaluate(() => {
      const before = Date.now;
      Date.now = () => before() + 31000;
    });
    await expect
      .poll(() => page.evaluate(() => Reflect.get(window, 'chimes')))
      .toEqual(['soft', 'soft']);
    const s = await page.evaluate(() => window.screenwell.snapshot());
    expect(s.study?.index).toBe(2);
    expect(s.engine.pending).toBeNull();
  } finally {
    await app.close();
  }
});
test('Windows offline Panchatantra story plays with recorded narration', async () => {
  const { app, page } = await launch();
  try {
    await page.getByRole('button', { name: 'Stories', exact: true }).click();
    await page.getByRole('combobox', { name: 'Category' }).selectOption('panchatantra');
    await expect(
      page.getByRole('combobox', { name: 'Story', exact: true }).locator('option'),
    ).toHaveCount(21);
    await page.getByRole('button', { name: 'Play a random story' }).click();
    await expect
      .poll(() =>
        page
          .locator('.break-stories audio')
          .evaluate(
            (a: HTMLAudioElement) => !a.paused && a.currentTime > 0 && a.src.includes('tale-'),
          ),
      )
      .toBe(true);
  } finally {
    await app.close();
  }
});
