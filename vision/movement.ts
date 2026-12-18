import type { Point } from './math';
import type { FaceMeasurement, TrackingQuality } from '../shared/types';

export const movements = {
  shrug: {
    name: 'Shoulder shrugs',
    target: 3,
    cue: 'Gently lift both shoulders toward your ears.',
    rest: 'Relax both shoulders.',
  },
  raise: {
    name: 'Side arm raises',
    target: 3,
    cue: 'Lift both upper arms out to the sides, within comfort.',
    rest: 'Lower both arms to your sides.',
  },
  tilt: {
    name: 'Side tilts',
    target: 2,
    cue: 'Gently tilt your head toward one shoulder.',
    rest: 'Return your head to centre.',
  },
  turn: {
    name: 'Head turns',
    target: 2,
    cue: 'Slowly turn your head a little to one side.',
    rest: 'Face forward again.',
  },
} as const;
export type Movement = keyof typeof movements;
export type MotionFrame = {
  time: number;
  quality: TrackingQuality;
  multiple: boolean;
  aspect: number;
  face: Pick<FaceMeasurement, 'roll' | 'pitch' | 'yaw' | 'faceHeight'> | null;
  nose?: Point;
  eyes?: [Point, Point];
  // Matched pose only, in MediaPipe order (11, 12, 13, 14).
  joints: Point[];
  torsoYaw?: number;
};
type Sample = {
  roll: number;
  pitch: number;
  yaw: number;
  height: number;
  width: number;
  x: number;
  noseY: number;
  leftY: number;
  rightY: number;
  slope: number;
  leftArm: number;
  rightArm: number;
  torsoYaw: number;
};
export type Reading = {
  phase: 'setup' | 'ready' | 'hold' | 'return' | 'complete';
  cue: string;
  count: number;
  progress: number;
};
const degrees = 180 / Math.PI;
const visible = (p: Point | undefined) =>
  p &&
  p.x > 0.015 &&
  p.x < 0.985 &&
  p.y > 0.015 &&
  p.y < 0.985 &&
  Math.min(p.visibility ?? 0, p.presence ?? 1) >= 0.7;
function measure(f: MotionFrame, move: Movement): Sample | string {
  if (f.multiple) return 'Keep just one person in view.';
  if (f.quality === 'lighting') return 'Try soft light in front of you.';
  if (f.quality === 'turned') return 'Turn back toward the camera. A small movement is enough.';
  if (f.quality !== 'clear' || !f.face || !f.nose)
    return 'Keep your face in view and return to centre.';
  const { roll, pitch, yaw, faceHeight: height } = f.face;
  const [a, b, c, d] = f.joints;
  if (!visible(a) || !visible(b)) return 'Fit both shoulders and your face in the frame.';
  const width = (a.x - b.x) * f.aspect;
  if (width < 0.19 || height < 0.105 || height / width < 0.25 || height / width > 1.15)
    return 'Face the camera squarely with your upper body in view.';
  const arm = (s: Point, e: Point, side: number) =>
    Math.atan2((e.x - s.x) * side * f.aspect, e.y - s.y) * degrees;
  if (move === 'raise') {
    if (!visible(c) || !visible(d)) return 'Move back until both elbows stay in view.';
    const lengths = [
      Math.hypot((a.x - c.x) * f.aspect, a.y - c.y),
      Math.hypot((b.x - d.x) * f.aspect, b.y - d.y),
    ];
    if (lengths.some((l) => l < 0.32 * width || l > 1.4 * width))
      return 'Keep your elbows visible and move out to the sides.';
  }
  const sample: Sample = {
    roll,
    pitch,
    yaw,
    height,
    width,
    x: (a.x + b.x) * 0.5 * f.aspect,
    noseY: f.nose.y,
    leftY: a.y,
    rightY: b.y,
    slope: Math.atan2(a.y - b.y, width) * degrees,
    leftArm: move === 'raise' ? arm(a, c, 1) : 0,
    rightArm: move === 'raise' ? arm(b, d, -1) : 0,
    torsoYaw: f.torsoYaw ?? 0,
  };
  return Object.values(sample).every(Number.isFinite) ? sample : 'Waiting for clear landmarks.';
}

function median(samples: Sample[]): Sample {
  const out = { ...samples[0] };
  for (const key of Object.keys(out) as (keyof Sample)[]) {
    const values = samples.map((s) => s[key]).sort((a, b) => a - b);
    out[key] = values[Math.floor(values.length / 2)];
  }
  return out;
}

// Thresholds are motion heuristics for a frontal camera, not medical range-of-motion targets.
// Distances are fractions of the person's initial shoulder width. No video is retained.
export class MovementTracker {
  private baseline?: Sample;
  private history: Sample[] = [];
  private phase: Reading['phase'] = 'setup';
  private count = 0;
  private lastTime = -Infinity;
  private since = 0;
  private frames = 0;
  private direction = 0;
  private lastSide = 0;
  private returning = false;
  constructor(private move: Movement) {}
  private view(cue: string, progress = 0): Reading {
    return {
      cue,
      phase: this.phase,
      count: this.count,
      progress: Math.min(1, Math.max(0, progress)),
    };
  }
  reset(cue = 'Stay still with your shoulders relaxed.') {
    this.phase = 'setup';
    this.baseline = undefined;
    this.history = [];
    this.frames = 0;
    this.direction = 0;
    this.returning = false;
    return this.view(cue);
  }
  private begin(phase: Reading['phase'], time: number) {
    this.phase = phase;
    this.since = time;
    this.frames = 1;
  }
  update(frame: MotionFrame): Reading {
    const time = frame.time,
      move = this.move,
      plan = movements[move];
    if (this.count >= plan.target) return this.view('Set complete.', 1);
    if (!Number.isFinite(time) || time <= this.lastTime || time - this.lastTime > 550) this.reset();
    this.lastTime = time;
    const s = measure(frame, move);
    if (typeof s === 'string') return this.reset(s);
    if (!this.baseline) {
      if (
        Math.abs(s.roll) > 7 ||
        Math.abs(s.yaw) > 9 ||
        Math.abs(s.pitch) > 22 ||
        Math.abs(s.slope) > 8 ||
        Math.abs(s.torsoYaw) > 16
      )
        return this.reset('Face forward with your head level and shoulders relaxed.');
      if (Math.max(Math.abs(s.leftArm), Math.abs(s.rightArm)) > 25)
        return this.reset('Start with both arms down.');
      const first = this.history[0];
      if (
        first &&
        (Math.abs(s.yaw - first.yaw) > 4 ||
          Math.abs(s.roll - first.roll) > 3 ||
          Math.abs(s.pitch - first.pitch) > 5 ||
          Math.abs(s.x - first.x) > 0.055 * first.width ||
          Math.abs(s.width / first.width - 1) > 0.08 ||
          Math.abs(s.noseY - first.noseY) > 0.045 * s.width ||
          Math.abs(s.leftY - first.leftY) > 0.05 * s.width ||
          Math.abs(s.rightY - first.rightY) > 0.05 * s.width)
      )
        return this.reset('Hold still for a moment to set your starting position.');
      if (!first) this.since = time;
      this.history.push(s);
      if (time - this.since < 1500 || this.history.length < 7)
        return this.view('Hold still with your shoulders relaxed.', (time - this.since) / 1500);
      this.baseline = median(this.history);
      this.history = [];
      this.begin('ready', time);
      return this.view(this.lastSide ? 'Now try the other side.' : plan.cue);
    }

    const base = this.baseline;
    if (
      Math.abs(s.width / base.width - 1) > 0.18 ||
      Math.abs(s.height / base.height - 1) > 0.16 ||
      Math.abs(s.x - base.x) > 0.13 * base.width ||
      Math.abs(s.torsoYaw - base.torsoYaw) > 12
    )
      return this.reset('Keep your body facing forward at the same distance.');
    if (
      Math.abs(s.slope - base.slope) > 6 ||
      Math.abs(s.pitch - base.pitch) > 12 ||
      (move !== 'turn' && Math.abs(s.yaw - base.yaw) > 10) ||
      (move !== 'tilt' && Math.abs(s.roll - base.roll) > 8)
    )
      return this.reset('Keep your shoulders level and avoid twisting or nodding.');
    this.history.push(s);
    if (this.history.length > 3) this.history.shift();
    const v = median(this.history);
    const left = (base.leftY - v.leftY) / base.width,
      right = (base.rightY - v.rightY) / base.width;
    const nose = (base.noseY - v.noseY) / base.width;
    let amount: number,
      neutral: boolean,
      side = 0;
    if (move === 'shrug') {
      // Require both absolute elevation and a reduced shoulder-to-face gap.
      if (Math.abs(nose) > 0.075)
        return this.reset('Keep your head steady as your shoulders move.');
      amount = Math.min(Math.min(left, right) / 0.066, (Math.min(left, right) - nose) / 0.055);
      neutral = Math.max(Math.abs(left), Math.abs(right), Math.abs(nose)) < 0.035;
    } else if (move === 'raise') {
      if (Math.abs(v.leftArm - v.rightArm) > 27)
        return this.reset('Move both upper arms together.');
      if (Math.abs(left - right) > 0.075)
        return this.reset('Keep your shoulders even as you raise your arms.');
      amount = Math.min(v.leftArm, v.rightArm) / 45;
      neutral = Math.max(Math.abs(v.leftArm), Math.abs(v.rightArm)) < 25;
    } else {
      if (Math.max(Math.abs(left), Math.abs(right)) > 0.068)
        return this.reset('Relax both shoulders and keep them still.');
      const delta = move === 'tilt' ? v.roll - base.roll : v.yaw - base.yaw;
      side = Math.sign(delta);
      amount = Math.abs(delta) / (move === 'tilt' ? 10 : 13);
      neutral = Math.abs(delta) < 5;
      if (!neutral && side === this.lastSide)
        return this.reset('Return to centre, then try the opposite side.');
    }
    const holdMs = move === 'tilt' ? 1400 : 550;
    if (this.phase === 'ready') {
      if (amount < 1)
        return this.view(this.lastSide ? 'Repeat on the opposite side.' : plan.cue, amount);
      this.direction = side;
      this.begin('hold', time);
      return this.view('Hold gently if comfortable.');
    }
    if (!neutral && this.direction !== side)
      return this.reset('Pause at the centre before changing sides.');
    if (this.phase === 'hold') {
      if (amount < 0.82) {
        this.begin('ready', time);
        return this.view('Try a steady hold, only within your comfort range.');
      }
      this.frames++;
      if (time - this.since < holdMs || this.frames < 4)
        return this.view('Hold gently if comfortable.', (time - this.since) / holdMs);
      this.begin('return', time);
      return this.view(plan.rest);
    }
    if (!neutral) {
      this.returning = false;
      return this.view(plan.rest, 1 - amount);
    }
    if (!this.returning) {
      this.begin('return', time);
      this.returning = true;
    } else this.frames++;
    if (time - this.since < 400 || this.frames < 3)
      return this.view('Stay centred for a moment.', (time - this.since) / 400);
    this.count++;
    this.lastSide = this.direction;
    this.returning = false;
    if (this.count === plan.target) {
      this.phase = 'complete';
      return this.view('Set complete.', 1);
    }
    this.begin('ready', time);
    return this.view(this.lastSide ? 'Now try the other side.' : plan.cue);
  }
}
