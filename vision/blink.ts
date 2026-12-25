import { visionConfig as cfg } from './config';
export class BlinkTracker {
  total = 0;
  private times: number[] = [];
  private closedAt: number | null = null;
  private frames = 0;
  private observedSince: number | null = null;
  private lastAt: number | null = null;
  private coverage: { at: number; ms: number }[] = [];
  private coveredMs = 0;
  private armed = false;
  update(ear: number | null, now: number, threshold: number) {
    const gap = this.lastAt === null ? 0 : now - this.lastAt;
    const interrupted = this.lastAt !== null && (gap <= 0 || gap > cfg.maxTrackingGapMs);
    const invalid =
      ear === null ||
      !Number.isFinite(ear) ||
      ear < 0 ||
      ear > 0.8 ||
      !Number.isFinite(now) ||
      !Number.isFinite(threshold) ||
      threshold <= 0;
    this.lastAt = invalid ? null : now;
    if (interrupted || invalid) {
      this.closedAt = null;
      this.frames = 0;
      this.observedSince = null;
      this.times = [];
      this.coverage = [];
      this.coveredMs = 0;
      this.armed = false;
    }
    if (invalid) {
      return { total: this.total, rate: null, longClosure: false };
    }
    // Only well-sampled intervals contribute to minute coverage. Slow cameras
    // can miss an entire blink between frames even when a face is visible.
    if (this.observedSince !== null) {
      const ms = Math.min(gap, 150);
      this.coverage.push({ at: now, ms });
      this.coveredMs += ms;
    }
    while (this.coverage.length && this.coverage[0].at <= now - 60000)
      this.coveredMs -= this.coverage.shift()!.ms;
    if (gap > cfg.blinkSampleGapMs) this.armed = false;
    if (this.armed || ear >= threshold * 1.1) this.observedSince ??= now;
    if (ear < threshold) {
      this.closedAt ??= now;
      this.frames++;
    } else if (ear >= threshold * 1.1 && this.closedAt !== null) {
      const duration = now - this.closedAt;
      if (
        this.armed &&
        now - (this.times.at(-1) ?? -Infinity) >= cfg.blinkRefractoryMs &&
        this.frames >= cfg.minClosedFrames &&
        duration >= cfg.minBlinkMs &&
        duration <= cfg.maxBlinkMs
      ) {
        this.total++;
        this.times.push(now);
      }
      this.closedAt = null;
      this.frames = 0;
    }
    if (ear >= threshold * 1.1) this.armed = true;
    this.times = this.times.filter((t) => now - t < 60000);
    const longClosure = this.closedAt !== null && now - this.closedAt >= cfg.longClosureMs;
    if (longClosure) {
      this.observedSince = null;
      this.coverage = [];
      this.coveredMs = 0;
      this.times = [];
      this.armed = false;
    }
    const rate =
      this.observedSince !== null && now - this.observedSince >= 60000 && this.coveredMs >= 57000
        ? this.times.length
        : null;
    return {
      total: this.total,
      rate,
      longClosure,
    };
  }
}
export class SustainedAlert {
  private since: number | null = null;
  private last = -Infinity;
  update(
    condition: boolean,
    present: boolean,
    now: number,
    holdMs: number,
    cooldownMs: number,
  ): boolean {
    if (!present || !condition) {
      this.since = null;
      return false;
    }
    this.since ??= now;
    if (now - this.since >= holdMs && now - this.last >= cooldownMs) {
      this.last = now;
      this.since = now;
      return true;
    }
    return false;
  }
}
