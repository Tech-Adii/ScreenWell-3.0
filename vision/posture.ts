import { Baseline, DistanceBaseline, DistanceState, FaceMeasurement } from '../shared/types';
import { distanceScale, median, scoreFacePosture, scorePosture } from './math';
import { visionConfig as cfg } from './config';
// A brief non-clear frame (a turned-away moment, lighting flicker) should not
// wipe the smoothing history and restart the alert dwell; hold the last
// reading for this long, then drop it.
const briefInterruptionMs = 800;
// Check the raw frame before smoothing so a quick turn can't inherit the
// previous position or fall back to a misleading face-only score.
export function turnedFromBaseline(
  raw: Baseline | null,
  base: Baseline | null,
  face: FaceMeasurement | null,
  reference: DistanceBaseline | null,
) {
  return (
    (raw?.shoulderYaw !== undefined &&
      base?.shoulderYaw !== undefined &&
      Math.abs(raw.shoulderYaw - base.shoulderYaw) > 28) ||
    !!(face && reference && Math.abs(face.yaw - reference.yaw) > 28)
  );
}
// Blinks intentionally bypass this filter: smoothing their short closures loses events.
class ScalarFilter {
  private history: number[] = [];
  private value: number | null = null;
  private at = 0;
  update(value: number, now: number) {
    if (now - this.at > cfg.maxTrackingGapMs || now < this.at) this.reset();
    this.history.push(value);
    if (this.history.length > cfg.historyFrames) this.history.shift();
    const robust = median(this.history);
    const alpha = 1 - Math.exp(-Math.max(1, now - this.at) / cfg.smoothingMs);
    this.value = this.value === null ? robust : this.value + alpha * (robust - this.value);
    this.at = now;
    return this.value;
  }
  reset() {
    this.history = [];
    this.value = null;
    this.at = 0;
  }
}
export class PostureFilter {
  private filters = new Map<string, ScalarFilter>();
  private active = new Set<string>();
  private at = 0;
  private worldSpace: boolean | undefined;
  private held: { score: number; issues: string[] } | null = null;
  reset() {
    this.filters.clear();
    this.active.clear();
    this.at = 0;
    this.worldSpace = undefined;
    this.held = null;
  }
  update(raw: Baseline | null, base: Baseline | null, now: number) {
    if (!raw || !base) {
      if (this.held && now >= this.at && now - this.at <= briefInterruptionMs) return this.held;
      this.reset();
      return { score: null, issues: [] as string[] };
    }
    if (now - this.at > cfg.maxTrackingGapMs || now < this.at) this.reset();
    // Never smooth world-space depth together with image-space fallback coordinates.
    if (this.worldSpace !== undefined && this.worldSpace !== !!raw.worldSpace) this.reset();
    this.worldSpace = !!raw.worldSpace;
    this.at = now;
    const current = { ...raw };
    for (const key of [
      'headOffset',
      'neckLength',
      'eyeHeight',
      'headScale',
      'shoulderSlope',
      'tilt',
      'lean',
      'headPitch',
      'correctedDepth',
      'imageDepth',
      'shoulderYaw',
    ] as const) {
      if (raw[key] === undefined) {
        this.filters.delete(key);
        continue;
      }
      let filter = this.filters.get(key);
      if (!filter) {
        filter = new ScalarFilter();
        this.filters.set(key, filter);
      }
      current[key] = filter.update(raw[key]!, now);
    }
    const result = scorePosture(current, base, this.active);
    this.active = new Set(result.issues);
    this.held = result.score === null ? null : { score: result.score, issues: result.issues };
    return result;
  }
}
export class FacePostureFilter {
  private yaw = new ScalarFilter();
  private pitch = new ScalarFilter();
  private roll = new ScalarFilter();
  private active = new Set<string>();
  private at = 0;
  private held: { score: number; issues: string[] } | null = null;
  reset() {
    this.yaw.reset();
    this.pitch.reset();
    this.roll.reset();
    this.active.clear();
    this.at = 0;
    this.held = null;
  }
  update(measured: FaceMeasurement | null, base: DistanceBaseline | null, now: number) {
    if (!measured || !base || base.version !== 2) {
      if (this.held && now >= this.at && now - this.at <= briefInterruptionMs) return this.held;
      this.reset();
      return { score: null, issues: [] as string[] };
    }
    if (now - this.at > cfg.maxTrackingGapMs || now < this.at) this.reset();
    this.at = now;
    const result = scoreFacePosture(
      {
        yaw: this.yaw.update(measured.yaw, now),
        pitch: this.pitch.update(measured.pitch, now),
        roll: this.roll.update(measured.roll, now),
      },
      base,
      this.active,
    );
    this.active = new Set(result.issues);
    this.held = result.score === null ? null : { score: result.score, issues: result.issues };
    return result;
  }
}
export class ProximityFilter {
  private filter = new ScalarFilter();
  private close = false;
  private last: number | null = null;
  reset() {
    this.filter.reset();
    this.close = false;
    this.last = null;
  }
  update(
    face: FaceMeasurement | null,
    base: DistanceBaseline | null,
    threshold: number,
    now: number,
  ): { ratio: number | null; state: DistanceState } {
    if (this.last !== null && (now - this.last > cfg.maxTrackingGapMs || now < this.last))
      this.reset();
    this.last = now;
    const raw = distanceScale(face, base);
    if (raw === null) {
      this.reset();
      return { ratio: null, state: 'unknown' };
    }
    const ratio = this.filter.update(raw, now);
    if (this.close) {
      if (ratio < threshold - cfg.distanceHysteresis) this.close = false;
    } else if (ratio >= threshold) this.close = true;
    return { ratio, state: this.close ? 'close' : 'comfortable' };
  }
}
export class Dwell {
  private since: number | null = null;
  private last: number | null = null;
  reset() {
    this.since = null;
    this.last = null;
  }
  observe(condition: boolean, now: number): number {
    if (!condition) {
      this.reset();
      return 0;
    }
    if (this.last !== null && (now - this.last > cfg.maxTrackingGapMs || now < this.last))
      this.reset();
    this.since ??= now;
    this.last = now;
    return now - this.since;
  }
}
