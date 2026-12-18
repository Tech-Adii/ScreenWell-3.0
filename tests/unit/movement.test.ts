import { describe, it, expect } from 'vitest';
import { MovementTracker, movements, type Movement, type MotionFrame } from '../../vision/movement';

function exercise(move: Movement, fps = 8, width = 0.44, aspect = 4 / 3) {
  let i = 0;
  const tracker = new MovementTracker(move);
  let last = tracker.reset();
  function run(seconds: number, amount = 0, modify?: (frame: MotionFrame) => void) {
    for (let j = 0; j < Math.ceil(seconds * fps); j++) {
      ++i;
      const tilt = move === 'tilt' ? amount * 15 : 0;
      const turn = move === 'turn' ? amount * 18 : 0;
      const lift = move === 'shrug' ? amount * 0.1 : 0;
      const arm = move === 'raise' ? (amount * Math.PI) / 3 : 0;
      const jitter = Math.sin(i * 1.31) * 0.008;
      const point = (x: number, y: number) => ({
        x: 0.5 + (x * width) / aspect,
        y: 0.53 + y * width,
        visibility: 0.94,
        presence: 0.98,
      });
      const frame: MotionFrame = {
        time: (i * 1000) / fps,
        quality: 'clear',
        multiple: false,
        aspect,
        face: {
          roll: tilt + jitter * 100,
          yaw: turn - jitter * 110,
          pitch: 3 + jitter * 90,
          faceHeight: width * (0.55 + jitter),
        },
        nose: point(turn * 0.005, -0.48 + jitter),
        torsoYaw: 2 + jitter * 100,
        joints: [
          point(0.5, jitter - lift),
          point(-0.5, -jitter - lift),
          point(0.5 + 0.66 * Math.sin(arm), 0.66 * Math.cos(arm)),
          point(-0.5 - 0.66 * Math.sin(arm), 0.66 * Math.cos(arm)),
        ],
      };
      modify?.(frame);
      last = tracker.update(frame);
    }
    return last;
  }
  return {
    run,
    tracker,
    skip: () => {
      i += fps;
    },
  };
}
const moves = Object.keys(movements) as Movement[];
for (const move of moves) {
  describe(move, () => {
    it('handles gradual motion at different speeds, camera distances and sampling rates', () => {
      for (const fps of [5, 6, 8]) {
        for (const width of [0.3, 0.42, 0.54]) {
          for (const duration of [0.6, 1.2, 2.4]) {
            const { run } = exercise(move, fps, width, 4 / 3);
            const frames = Math.ceil(duration * fps);
            const target = movements[move].target;
            run(2);
            for (let n = 0; n < target; n++) {
              const direction = target === 2 && n === 1 ? -1 : 1;
              for (let j = 1; j <= frames; j++)
                run(1 / fps, (direction * (1 - Math.cos((Math.PI * j) / frames))) / 2);
              run(2, direction);
              for (let j = frames - 1; j >= 0; j--)
                run(1 / fps, (direction * (1 - Math.cos((Math.PI * j) / frames))) / 2);
              expect(run(1).count, [move, fps, width, duration].join(' / ')).toBe(n + 1);
            }
          }
        }
      }
    });
    it('does not complete a rep on a frozen frame or a sudden camera zoom', () => {
      for (const interrupt of [
        (f: MotionFrame) => {
          f.time = 2200;
        },
        (f: MotionFrame) => {
          if (f.face) f.face.faceHeight *= 1.5;
        },
      ]) {
        const { run } = exercise(move);
        run(2);
        run(2.5, 1, interrupt);
        expect(run(2).count).toBe(0);
      }
    });
    for (const [fps, width, aspect] of [
      [5, 0.34, 4 / 3],
      [6, 0.5, 16 / 9],
      [8, 0.44, 4 / 3],
    ]) {
      it('counts full cycles once through jitter at ' + fps + ' fps', () => {
        const { run } = exercise(move, fps, width, aspect);
        expect(run(2).phase).toBe('ready');
        const target = movements[move].target;
        for (let i = 0; i < target; i++) {
          const raised = run(2.4, target === 2 && i === 1 ? -1 : 1);
          expect(raised.phase).toBe('return');
          expect(raised.count).toBe(i);
          expect(run(1.2).count).toBe(i + 1);
        }
        expect(run(4).phase).toBe('complete');
        expect(run(1).count).toBe(target);
      });
    }
    it('rejects small, momentary and unfinished movements', () => {
      const { run } = exercise(move);
      run(2);
      run(2, 0.3);
      run(1);
      run(0.22, 1);
      run(2);
      expect(run(4, 1).count).toBe(0);
      expect(run(0.15).count).toBe(0);
    });
    it('drops the unfinished rep on interruption or tracking loss', () => {
      for (const invalidate of [
        (f: MotionFrame) => {
          f.quality = 'lighting';
        },
        (f: MotionFrame) => {
          f.multiple = true;
        },
        (f: MotionFrame) => {
          f.joints[0].visibility = 0.3;
        },
        (f: MotionFrame) => {
          f.joints[1].x = -0.2;
        },
        (f: MotionFrame) => {
          f.face = null;
        },
        (f: MotionFrame) => {
          f.torsoYaw = 30;
        },
        (f: MotionFrame) => {
          f.joints[0].y = NaN;
        },
      ]) {
        const { run } = exercise(move);
        run(2);
        run(2.2, 1);
        expect(run(0.1, 1, invalidate).phase).toBe('setup');
        expect(run(2).count).toBe(0);
      }
      const { run, skip } = exercise(move);
      run(2);
      run(2.2, 1);
      skip();
      expect(run(2).count).toBe(0);
    });
  });
}
it('does not count a nod, a single shoulder or whole-body movement as a shrug', () => {
  for (const fake of [
    (f: MotionFrame) => {
      f.nose!.y += 0.045;
    },
    (f: MotionFrame) => {
      f.joints[0].y -= 0.045;
    },
    (f: MotionFrame) => {
      f.joints[0].y -= 0.045;
      f.joints[1].y -= 0.045;
      f.nose!.y -= 0.045;
    },
  ]) {
    const { run } = exercise('shrug');
    run(2);
    run(1.4, 0, fake);
    expect(run(1.2).count).toBe(0);
  }
});
it('does not count a one-arm raise or a hidden elbow', () => {
  for (const fake of [
    (f: MotionFrame) => {
      f.joints[3].x = f.joints[1].x;
      f.joints[3].y = 0.82;
    },
    (f: MotionFrame) => {
      f.joints[2].presence = 0.4;
    },
  ]) {
    const { run } = exercise('raise');
    run(2);
    run(1.5, 1, fake);
    expect(run(1).count).toBe(0);
  }
});
it.each(['turn', 'tilt'] as const)(
  'requires alternating sides for %s, even after recalibration',
  (move) => {
    const { run, tracker } = exercise(move);
    run(2);
    run(2.5, 1);
    expect(run(1).count).toBe(1);
    tracker.reset();
    run(2);
    run(2.5, 1);
    expect(run(2).count).toBe(1);
    run(2.5, -1);
    expect(run(1).phase).toBe('complete');
  },
);
