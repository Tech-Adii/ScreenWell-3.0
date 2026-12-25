import { describe, expect, it } from 'vitest';
import {
  angle,
  calibratedThreshold,
  distance,
  eyeAspectRatio,
  faceEar,
  leftEye,
  rightEye,
  largestFace,
  measurePosture,
  median,
  scoreFacePosture,
  scorePosture,
} from '../../vision/math';
import { BlinkTracker, SustainedAlert } from '../../vision/blink';
import { Baseline } from '../../shared/types';
describe('vision geometry', () => {
  it('computes EAR for a known eye and rejects degenerate data', () => {
    expect(
      eyeAspectRatio([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 3, y: 1 },
        { x: 4, y: 0 },
        { x: 3, y: -1 },
        { x: 1, y: -1 },
      ]),
    ).toBe(0.5);
    expect(eyeAspectRatio(Array(6).fill({ x: 0, y: 0 }))).toBeNull();
    expect(eyeAspectRatio([])).toBeNull();
  });
  it('averages the two middle values for an even-count median', () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([])).toBe(0);
  });
  it('scores face-only posture from angle deviations and withholds it when turned away', () => {
    const base = { yaw: 0, pitch: 10, roll: 0 };
    expect(scoreFacePosture(base, base).score).toBe(100);
    const tilted = scoreFacePosture({ ...base, roll: 15 }, base);
    expect(tilted.issues).toContain('head tilt');
    expect(tilted.score).toBeLessThan(80);
    expect(scoreFacePosture({ ...base, pitch: 45 }, base).issues).toContain('head angle');
    expect(scoreFacePosture({ ...base, yaw: 40 }, base).score).toBeNull();
  });
  it('computes distances and angles', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(angle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 })).toBe(90);
    expect(angle({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 })).toBeNull();
  });
  it('selects the largest face and declines absent/low-confidence poses', () => {
    const a = [
        { x: 0, y: 0 },
        { x: 0.1, y: 0.1 },
      ],
      b = [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ];
    expect(largestFace([a, b])).toBe(b);
    expect(largestFace([])).toBeNull();
    expect(measurePosture([], [])).toBeNull();
  });
  it('calibrates against a robust open-eye percentile', () => {
    expect(calibratedThreshold(Array(60).fill(0.3))).toBeCloseTo(0.204);
    expect(calibratedThreshold([0.3])).toBeNull();
  });
  it('scores relative to a personal baseline', () => {
    const b: Baseline = { faceSize: 0.25, headOffset: 0, shoulderY: 0.5, tilt: 0, lean: 0 };
    expect(scorePosture(b, b).score).toBe(100);
    const s = scorePosture({ ...b, faceSize: 0.4, tilt: 15, shoulderY: 0.7 }, b);
    expect(s.issues).toContain('sitting close');
    expect(s.issues).toContain('shoulder drop');
    expect(s.score).toBeLessThan(70);
    expect(scorePosture(b, null).score).toBeNull();
  });
});
describe('blink and sustained reminders', () => {
  it('captures short bilateral closures across 20 different camera timing offsets', () => {
    for (let start = 300; start < 500; start += 10) {
      const b = new BlinkTracker();
      for (let frame = 0; frame <= 20; frame++) {
        const time = frame * 50 + (frame % 2 ? 2 : -2);
        b.update(time >= start && time < start + 80 ? 0.1 : 0.3, time, 0.2);
      }
      expect(b.total).toBe(1);
    }
  });
  it('counts a completed blink, not each closed frame', () => {
    const b = new BlinkTracker();
    b.update(0.3, 0, 0.2);
    b.update(0.1, 100, 0.2);
    b.update(0.1, 225, 0.2);
    expect(b.update(0.3, 350, 0.2).total).toBe(1);
    expect(b.update(0.3, 500, 0.2).total).toBe(1);
  });
  it('does not count long closure or missing-face gaps as blinks', () => {
    const b = new BlinkTracker();
    b.update(0.1, 0, 0.2);
    b.update(0.1, 1000, 0.2);
    expect(b.update(0.1, 2000, 0.2).longClosure).toBe(true);
    expect(b.update(0.3, 2100, 0.2).total).toBe(0);
    b.update(0.1, 3000, 0.2);
    b.update(null, 3100, 0.2);
    expect(b.update(0.3, 3200, 0.2).total).toBe(0);
  });
  it('waits a full observed minute and resets rate when the user leaves', () => {
    const b = new BlinkTracker();
    expect(b.update(0.3, 0, 0.2).rate).toBeNull();
    for (let t = 100; t < 60000; t += 100) b.update(0.3, t, 0.2);
    expect(b.update(0.3, 60000, 0.2).rate).toBe(0);
    expect(b.update(null, 61000, 0.2).rate).toBeNull();
    expect(b.update(0.3, 62000, 0.2).rate).toBeNull();
  });
  it('does not infer zero blinks from a one-frame-per-second feed', () => {
    const b = new BlinkTracker();
    for (let t = 0; t < 60000; t += 1000) b.update(0.3, t, 0.2);
    expect(b.update(0.3, 60000, 0.2).rate).toBeNull();
    for (let t = 60100; t < 120000; t += 100) b.update(0.3, t, 0.2);
    expect(b.update(0.3, 120000, 0.2).rate).toBe(0);
  });
  it('tracks a rolling minute at 20 fps and removes the oldest completed blink exactly on time', () => {
    const b = new BlinkTracker();
    for (let t = 0; t < 60000; t += 50)
      expect(b.update(t % 5000 === 50 ? 0.1 : 0.3, t, 0.2).rate).toBeNull();
    expect(b.update(0.3, 60000, 0.2)).toMatchObject({ rate: 12, total: 12 });
    expect(b.update(0.3, 60100, 0.2)).toMatchObject({ rate: 11, total: 12 });
    expect(b.update(null, 60200, 0.2)).toMatchObject({ rate: null, total: 12 });
  });
  it('rejects a wink, tiny eyes, dropped closure frames and double-counted lid jitter', () => {
    const face = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
    const eye = (indices: number[], ratio: number) => {
      const h = ratio * 0.05;
      [
        [0, 0],
        [0.03, h],
        [0.07, h],
        [0.1, 0],
        [0.07, -h],
        [0.03, -h],
      ].forEach(([x, y], i) => {
        face[indices[i]] = { x: x + 0.3, y: y + 0.4 };
      });
    };
    eye(leftEye, 0.3);
    eye(rightEye, 0.04);
    expect(faceEar(face, 1)).toBeCloseTo(0.3);
    expect(faceEar(face, 1, 80)).toBeNull();
    eye(leftEye, 0.06);
    expect(faceEar(face, 1)).toBeCloseTo(0.06);
    const b = new BlinkTracker();
    b.update(0.3, 0, 0.2);
    b.update(0.1, 50, 0.2);
    expect(b.update(0.3, 450, 0.2).total).toBe(0);
    b.update(0.1, 500, 0.2);
    expect(b.update(0.3, 550, 0.2).total).toBe(1);
    b.update(0.1, 600, 0.2);
    expect(b.update(0.3, 650, 0.2).total).toBe(1);
    expect(calibratedThreshold(Array(50).fill(0.07))).toBeNull();
  });
  it('requires sustained evidence and applies cooldown', () => {
    const a = new SustainedAlert();
    expect(a.update(true, true, 0, 12000, 300000)).toBe(false);
    expect(a.update(true, true, 12000, 12000, 300000)).toBe(true);
    expect(a.update(true, true, 24000, 12000, 300000)).toBe(false);
    expect(a.update(true, false, 300000, 12000, 300000)).toBe(false);
    expect(a.update(true, true, 320000, 12000, 300000)).toBe(false);
    expect(a.update(true, true, 332000, 12000, 300000)).toBe(true);
  });
  it('does not invent observations across dropped frames or clock reversal', () => {
    const b = new BlinkTracker();
    b.update(0.3, 0, 0.2);
    b.update(0.1, 100, 0.2);
    expect(b.update(0.3, 60000, 0.2)).toMatchObject({ total: 0, rate: null });
    b.update(0.1, 60100, 0.2);
    expect(b.update(0.3, 59000, 0.2).total).toBe(0);
  });
  it('requires open eyes before a blink and a definite reopening', () => {
    const b = new BlinkTracker();
    b.update(0.1, 0, 0.2);
    expect(b.update(0.3, 100, 0.2).total).toBe(0);
    b.update(0.19, 200, 0.2);
    expect(b.update(0.205, 300, 0.2).total).toBe(0);
    b.update(0.19, 400, 0.2);
    expect(b.update(0.3, 500, 0.2).total).toBe(1);
  });
});
