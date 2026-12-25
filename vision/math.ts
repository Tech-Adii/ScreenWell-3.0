import { Baseline, DistanceBaseline, FaceMeasurement, VisionMode } from '../shared/types';
import { visionConfig as cfg } from './config';
export interface Point {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
  presence?: number;
}
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export function eyeAspectRatio(eye: Point[]): number | null {
  if (eye.length !== 6 || eye.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    return null;
  const width = distance(eye[0], eye[3]);
  return width > 1e-6 ? (distance(eye[1], eye[5]) + distance(eye[2], eye[4])) / (2 * width) : null;
}
export function angle(a: Point, b: Point, c: Point): number | null {
  const u = { x: a.x - b.x, y: a.y - b.y },
    v = { x: c.x - b.x, y: c.y - b.y };
  const denominator = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y);
  return denominator < 1e-8
    ? null
    : (Math.acos(Math.min(1, Math.max(-1, (u.x * v.x + u.y * v.y) / denominator))) * 180) / Math.PI;
}
export const leftEye = [33, 160, 158, 133, 153, 144];
export const rightEye = [362, 385, 387, 263, 373, 380];
export function faceEar(face: Point[], aspect = 4 / 3, height = 480): number | null {
  if (face.length < 388) return null;
  const scaled = (indices: number[]) =>
    indices.map((i) => ({ x: face[i].x * aspect, y: face[i].y }));
  const a = scaled(leftEye),
    b = scaled(rightEye);
  const widths = [distance(a[0], a[3]), distance(b[0], b[3])];
  if (Math.min(...widths) * height < 12 || Math.max(...widths) > 1.7 * Math.min(...widths))
    return null;
  const left = eyeAspectRatio(a),
    right = eyeAspectRatio(b);
  if (left === null || right === null || Math.max(left, right) > 0.8) return null;
  // Require both lids to close. One open eye must not average into a blink.
  return Math.max(left, right);
}
export function faceSize(face: Point[]): number {
  if (!face.length) return 0;
  const xs = face.map((p) => p.x),
    ys = face.map((p) => p.y);
  return Math.sqrt((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)));
}
export function largestFace(faces: Point[][]): Point[] | null {
  return faces.length ? faces.reduce((a, b) => (faceSize(a) > faceSize(b) ? a : b)) : null;
}
export function measurePosture(
  face: Point[],
  pose: Point[],
  world: Point[] = [],
  head: FaceMeasurement | null = null,
  aspect = 4 / 3,
): Baseline | null {
  if (
    face.length < 388 ||
    pose.length < 13 ||
    [0, 7, 8, 11, 12].some((i) => ![pose[i].x, pose[i].y, pose[i].z].every(Number.isFinite)) ||
    [11, 12].some(
      (i) => pose[i].x < 0.015 || pose[i].x > 0.985 || pose[i].y < 0.015 || pose[i].y > 0.985,
    ) ||
    [0, 11, 12].some(
      (i) => !(Math.min(pose[i].visibility ?? 0, pose[i].presence ?? 1) >= cfg.minVisibility),
    ) ||
    [7, 8].some((i) => !(Math.min(pose[i].visibility ?? 0, pose[i].presence ?? 1) >= 0.5))
  )
    return null;
  const [nose, earL, earR, l, r] = [pose[0], pose[7], pose[8], pose[11], pose[12]];
  const width = Math.hypot((l.x - r.x) * aspect, l.y - r.y);
  if (width < 0.06 || Math.abs(l.x - r.x) * aspect < 0.8 * width) return null;
  const eyeL = face[33],
    eyeR = face[263];
  // Project the eye midpoint onto the shoulder line's normal. Normalizing
  // by shoulder width cancels a whole-body move toward the camera.
  const dx = (r.x - l.x) * aspect;
  const dy = r.y - l.y;
  const eyeHeight =
    (((l.y + r.y - eyeL.y - eyeR.y) * dx - (l.x + r.x - eyeL.x - eyeR.x) * aspect * dy) *
      Math.sign(dx)) /
    (2 * width * width);
  if (!Number.isFinite(eyeHeight)) return null;
  const validWorld =
    world.length >= 13 &&
    [7, 8, 11, 12].every((i) => [world[i].x, world[i].y, world[i].z].every(Number.isFinite));
  const worldWidth = validWorld
    ? Math.hypot(
        world[11].x - world[12].x,
        world[11].y - world[12].y,
        (world[11].z ?? 0) - (world[12].z ?? 0),
      )
    : 0;
  const depth =
    validWorld && worldWidth > 0.1 && worldWidth < 0.9
      ? (world[7].z! + world[8].z! - (world[11].z! + world[12].z!)) / 2 / worldWidth
      : null;
  const imageDepth = ((earL.z! + earR.z! - l.z! - r.z!) * aspect) / (2 * width);
  const shoulderX = validWorld ? world[12].x - world[11].x : 0;
  const shoulderZ = validWorld ? world[12].z! - world[11].z! : 0;
  const yaw = Math.atan2(shoulderZ * Math.sign(shoulderX), Math.abs(shoulderX));
  const headSide =
    depth !== null ? (world[7].x + world[8].x - world[11].x - world[12].x) / (2 * worldWidth) : 0;
  return {
    faceSize: faceSize(face),
    headOffset: depth ?? ((nose.z ?? 0) - ((earL.z ?? 0) + (earR.z ?? 0)) / 2) / width,
    shoulderY: (l.y + r.y) / 2,
    tilt:
      head?.roll ??
      (Math.atan2(eyeR.y - eyeL.y, Math.abs(eyeR.x - eyeL.x) * aspect) * 180) / Math.PI,
    lean: (((earL.x + earR.x) / 2 - (l.x + r.x) / 2) * aspect) / width,
    neckLength: (l.y + r.y - earL.y - earR.y) / 2 / width,
    eyeHeight,
    headScale: head ? head.faceHeight / width : undefined,
    shoulderSlope: (Math.atan2(r.y - l.y, Math.abs(r.x - l.x) * aspect) * 180) / Math.PI,
    headPitch: head?.pitch,
    worldSpace: depth !== null,
    correctedDepth: depth === null ? undefined : depth * Math.cos(yaw) - headSide * Math.sin(yaw),
    shoulderYaw: depth === null ? undefined : (yaw * 180) / Math.PI,
    imageDepth,
  };
}
export function scorePosture(
  current: Baseline | null,
  baseline: Baseline | null,
  active: ReadonlySet<string> = new Set(),
): { score: number | null; issues: string[] } {
  if (!current || !baseline || baseline.faceSize <= 0) return { score: null, issues: [] };
  const delta = (value?: number, reference?: number) =>
    value === undefined || reference === undefined ? 0 : value - reference;
  const yawChange = Math.abs(delta(current.shoulderYaw, baseline.shoulderYaw));
  if (yawChange > 28) return { score: null, issues: [] };

  const neck =
    current.neckLength !== undefined && baseline.neckLength !== undefined
      ? (baseline.neckLength - current.neckLength) / Math.max(0.08, baseline.neckLength * 0.22)
      : baseline.version
        ? 0
        : (current.shoulderY - baseline.shoulderY) / cfg.shoulderDrop;
  const pitch = Math.abs(delta(current.headPitch, baseline.headPitch)) / 22;
  const lowered =
    baseline.eyeHeight && baseline.eyeHeight > 0.1
      ? -delta(current.eyeHeight, baseline.eyeHeight) / Math.max(0.085, baseline.eyeHeight * 0.19)
      : 0;
  // A change in visible head size alone may indicate a turn or a zoom.
  // Only use it when a second neck or head cue agrees.
  const nearer =
    baseline.headScale && current.headScale && yawChange <= 12
      ? (current.headScale / baseline.headScale - 1) / 0.14
      : 0;
  const worldDepth = current.worldSpace && baseline.worldSpace;
  const forward = worldDepth
    ? (current.correctedDepth !== undefined && baseline.correctedDepth !== undefined
        ? baseline.correctedDepth - current.correctedDepth
        : baseline.headOffset - current.headOffset) / cfg.forwardHeadDelta
    : baseline.version
      ? // In image space, depth alone is too noisy to establish forward movement.
        Math.min(-delta(current.imageDepth, baseline.imageDepth) / 0.23, Math.max(neck, pitch))
      : (baseline.headOffset - current.headOffset) / cfg.forwardHeadDelta;
  const issues: string[] = [];
  const penalty = (name: string, severity: number) => {
    const threshold = active.has(name) ? 0.8 : 1;
    if (severity < threshold) return 0;
    issues.push(name);
    return Math.min(35, 21 + Math.round(Math.max(0, severity - 1) * 10));
  };
  // Correlated signals describe the same posture change. Record every signal
  // that crosses its own threshold for display, but score the group from the
  // largest deviation plus a small corroboration bonus from the others, so
  // several near-threshold signs of one slouch still register.
  const group = (entries: [string, number][]) => {
    let dominant = entries[0];
    for (const [name, severity] of entries) {
      penalty(name, severity);
      if (severity > dominant[1]) dominant = [name, severity];
    }
    const support = entries.reduce(
      (sum, [name, severity]) => sum + (name === dominant[0] ? 0 : Math.max(0, severity)),
      0,
    );
    const combined = Math.max(0, dominant[1]) + 0.25 * support,
      threshold = active.has(dominant[0]) ? 0.8 : 1;
    if (combined < threshold) return 0;
    if (!issues.includes(dominant[0])) issues.push(dominant[0]);
    return Math.min(35, 21 + Math.round(Math.max(0, combined - 1) * 10));
  };
  const side = group([
    ['head tilt', Math.abs(current.tilt - baseline.tilt) / cfg.tiltDelta],
    ['leaning', Math.abs(current.lean - baseline.lean) / cfg.leanDelta],
    ['uneven shoulders', Math.abs(delta(current.shoulderSlope, baseline.shoulderSlope)) / 12],
  ]);
  const forwardGroup = group([
    [
      baseline.version ? 'slouching' : 'shoulder drop',
      Math.max(neck, Math.min(lowered, 0.5 + Math.max(0, neck, pitch))),
    ],
    [
      'forward head',
      Math.max(forward, Math.min(nearer, 0.5 + Math.max(0, lowered, pitch, forward))),
    ],
    ['head angle', pitch],
  ]);
  const close = baseline.version
    ? 0
    : penalty(
        'sitting close',
        (current.faceSize / baseline.faceSize - 1) / (cfg.faceSizeRatio - 1),
      );
  return { score: Math.max(0, 100 - side - forwardGroup - close), issues };
}
/**
 * Face-only posture estimate from the head angles of a distance-style
 * calibration. Used when pose landmarks (shoulders) are unavailable, so
 * posture awareness stays active with just a visible face. Returns a null
 * score when the head is turned too far for the angles to be meaningful.
 */
export function scoreFacePosture(
  current: Pick<FaceMeasurement, 'yaw' | 'pitch' | 'roll'>,
  base: Pick<FaceMeasurement, 'yaw' | 'pitch' | 'roll'>,
  active: ReadonlySet<string> = new Set(),
): { score: number | null; issues: string[] } {
  const finite = (v: Pick<FaceMeasurement, 'yaw' | 'pitch' | 'roll'>) =>
    [v.yaw, v.pitch, v.roll].every(Number.isFinite);
  if (!finite(current) || !finite(base)) return { score: null, issues: [] };
  const yawDeviation = Math.abs(current.yaw - base.yaw);
  if (yawDeviation > 28) return { score: null, issues: [] };
  const issues: string[] = [];
  const penalty = (name: string, severity: number) => {
    const threshold = active.has(name) ? 0.8 : 1;
    if (severity < threshold) return 0;
    issues.push(name);
    return Math.min(35, 21 + Math.round(Math.max(0, severity - 1) * 10));
  };
  const tilt = penalty('head tilt', Math.abs(current.roll - base.roll) / cfg.tiltDelta);
  const angle = penalty(
    'head angle',
    Math.abs(current.pitch - base.pitch) / 22 + (yawDeviation / 28) * 0.25,
  );
  return { score: Math.max(0, 100 - tilt - angle), issues };
}
export function calibratedThreshold(samples: number[]): number | null {
  if (samples.length < cfg.calibrationMinSamples) return null;
  const sorted = [...samples].filter((v) => v > 0.05 && v < 0.8).sort((a, b) => a - b);
  if (sorted.length < cfg.calibrationMinSamples) return null;
  // Reject mostly closed or unstable calibration instead of learning noise.
  if (sorted[Math.floor(sorted.length * 0.75)] < 0.12 || relativeMAD(sorted) > 0.2) return null;
  return Math.max(
    0.08,
    Math.min(0.4, sorted[Math.floor(sorted.length * 0.75)] * cfg.earMultiplier),
  );
}
export function medianBaseline(samples: Baseline[]): Baseline | null {
  if (samples.length < 12) return null;
  const fields = [
    'faceSize',
    'headOffset',
    'shoulderY',
    'tilt',
    'lean',
    'neckLength',
    'eyeHeight',
    'headScale',
    'shoulderSlope',
    'headPitch',
    'correctedDepth',
    'imageDepth',
    'shoulderYaw',
  ] as const;
  return {
    ...samples[0],
    ...Object.fromEntries(
      fields.flatMap((key) => {
        const numbers = samples
          .map((s) => s[key])
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        return numbers.length ? [[key, median(numbers)]] : [];
      }),
    ),
  };
}
export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b),
    middle = Math.floor(sorted.length / 2);
  // For an even count use the mean of the two middle values instead of
  // always taking the upper one, which would bias short calibration samples.
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
export function relativeMAD(values: number[]): number {
  const center = median(values);
  return center > 1e-6 ? median(values.map((v) => Math.abs(v - center))) / center : Infinity;
}
export function rotationAngles(
  data: number[],
): { pitch: number; yaw: number; roll: number } | null {
  if (data.length !== 16 || data.some((v) => !Number.isFinite(v))) return null;
  const sx = Math.hypot(data[0], data[1], data[2]),
    sy = Math.hypot(data[4], data[5], data[6]),
    sz = Math.hypot(data[8], data[9], data[10]);
  if (Math.min(sx, sy, sz) < 1e-6) return null;
  const deg = 180 / Math.PI;
  return {
    pitch: Math.atan2(data[6] / sy, data[10] / sz) * deg,
    yaw: Math.asin(Math.min(1, Math.max(-1, -data[2] / sx))) * deg,
    roll: Math.atan2(data[1] / sx, data[0] / sx) * deg,
  };
}
export function measureFace(
  face: Point[],
  matrix: number[],
  aspect = 4 / 3,
): FaceMeasurement | null {
  if (face.length < 455 || face.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    return null;
  const angles = rotationAngles(matrix);
  if (!angles) return null;
  const d = (a: number, b: number) =>
    distance({ x: face[a].x * aspect, y: face[a].y }, { x: face[b].x * aspect, y: face[b].y });
  const eyeSpan = d(33, 263),
    faceHeight = d(10, 152),
    width = d(234, 454);
  if (
    eyeSpan < 0.035 ||
    faceHeight < 0.07 ||
    width < 0.055 ||
    [10, 152, 234, 454].some(
      (i) => face[i].x < 0.015 || face[i].x > 0.985 || face[i].y < 0.015 || face[i].y > 0.985,
    )
  )
    return null;
  return { faceSize: Math.sqrt(width * faceHeight), eyeSpan, faceHeight, ...angles };
}
export function distanceScale(
  current: FaceMeasurement | null,
  baseline: DistanceBaseline | null,
): number | null {
  if (
    !current ||
    !baseline ||
    baseline.version !== 2 ||
    Math.abs(current.yaw - baseline.yaw) > cfg.maxDistanceYawDelta ||
    Math.abs(current.pitch - baseline.pitch) > cfg.maxDistancePitchDelta
  )
    return null;
  const ratios = [
    current.faceSize / baseline.faceSize,
    current.eyeSpan / baseline.eyeSpan,
    current.faceHeight / baseline.faceHeight,
  ];
  if (
    ratios.some((r) => !Number.isFinite(r) || r <= 0) ||
    Math.max(...ratios) / Math.min(...ratios) > 1.3
  )
    return null;
  return median(ratios);
}
export function calibrateDistance(samples: FaceMeasurement[], at: number): DistanceBaseline | null {
  if (
    samples.length < cfg.baselineMinSamples ||
    samples.some(
      (s) =>
        Object.values(s).some((v) => !Number.isFinite(v)) ||
        s.faceSize <= 0 ||
        s.eyeSpan <= 0 ||
        s.faceHeight <= 0 ||
        Math.abs(s.yaw) > cfg.maxCalibratingYaw ||
        Math.abs(s.pitch) > cfg.maxCalibratingPitch,
    ) ||
    relativeMAD(samples.map((s) => s.faceSize)) > cfg.maxSizeMADRatio ||
    relativeMAD(samples.map((s) => s.eyeSpan)) > cfg.maxSizeMADRatio
  )
    return null;
  const fields = ['faceSize', 'eyeSpan', 'faceHeight', 'yaw', 'pitch', 'roll'] as const;
  return {
    ...Object.fromEntries(fields.map((key) => [key, median(samples.map((s) => s[key]))])),
    version: 2,
    calibratedAt: at,
  } as DistanceBaseline;
}
export function calibratePosture(
  samples: Baseline[],
  model: VisionMode,
  at: number,
): Baseline | null {
  const varies = (
    key: 'tilt' | 'lean' | 'shoulderSlope' | 'headPitch' | 'shoulderYaw' | 'headOffset',
    limit: number,
  ) => {
    const values = samples.map((sample) => sample[key] ?? 0);
    const middle = median(values);
    const deviations = values.map((value) => Math.abs(value - middle)).sort((a, b) => a - b);
    return deviations[Math.floor(deviations.length * 0.8)] > limit;
  };
  if (
    samples.length < cfg.baselineMinSamples ||
    samples.some((sample) => !!sample.worldSpace !== !!samples[0].worldSpace) ||
    samples.some(
      (sample) =>
        Math.abs(sample.shoulderYaw ?? 0) > 25 ||
        Object.values(sample).some((value) => typeof value === 'number' && !Number.isFinite(value)),
    ) ||
    relativeMAD(samples.map((s) => s.faceSize)) > cfg.maxSizeMADRatio ||
    relativeMAD(samples.map((s) => s.neckLength ?? 0)) > 0.08 ||
    (samples.every((s) => s.eyeHeight !== undefined) &&
      relativeMAD(samples.map((s) => s.eyeHeight!)) > 0.08) ||
    (samples.every((s) => s.headScale !== undefined) &&
      relativeMAD(samples.map((s) => s.headScale!)) > 0.07) ||
    varies('tilt', 3) ||
    varies('lean', 0.04) ||
    varies('shoulderSlope', 3) ||
    varies('shoulderYaw', 7) ||
    varies('headOffset', 0.1) ||
    varies('headPitch', 4)
  )
    return null;
  const baseline = medianBaseline(samples);
  return baseline ? { ...baseline, version: 2, model, calibratedAt: at } : null;
}
