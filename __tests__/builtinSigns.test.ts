import { describe, expect, it } from 'vitest';
import { handPose, shapePose, type ShapeId } from '../app/lib/handShapes';
import { activeBuiltins, BuiltinDetector, BUILTINS, builtinAsSign, classifyPose } from '../app/lib/builtinSigns';
import type { Point } from '../app/lib/camera';

const SHAPES: ShapeId[] = ['open', 'fist', 'thumbUp', 'thumbDown', 'point', 'two', 'three', 'pinky', 'callMe', 'ok', 'bunched'];

/** Moves, turns and sizes a drawn hand the way a real camera would see it. */
function place(pts: Point[], { deg = 0, scale = 1, dx = 0, dy = 0, jitter = 0, seed = 1 } = {}): Point[] {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const a = (deg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
  return pts.map((p) => {
    const x = p.x - 0.5, y = p.y - 0.5;
    return { x: 0.5 + dx + scale * (x * c - y * sn) + jitter * rnd(), y: 0.5 + dy + scale * (x * sn + y * c) + jitter * rnd(), z: 0 };
  });
}

describe('classifyPose', () => {
  it('reads every built-in shape upright', () => {
    for (const id of SHAPES) expect(classifyPose(shapePose(id), 1), id).toBe(id);
  });

  it('copes with a tilted, nearer or further, shaky hand', () => {
    for (const id of SHAPES)
      for (const deg of [-25, 0, 25])
        for (const scale of [0.5, 1.2]) {
          const pts = place(shapePose(id), { deg, scale, dx: 0.05, jitter: 0.004 * scale, seed: deg + 99 });
          expect(classifyPose(pts, 1), `${id} ${deg}° x${scale}`).toBe(id);
        }
  });

  it('accounts for a wide picture', () => {
    // MediaPipe gives x as a share of the width; on a 4:3 picture the drawn hand is squashed.
    const squashed = shapePose('two').map((p) => ({ ...p, x: p.x * 0.75 }));
    expect(classifyPose(squashed, 4 / 3)).toBe('two');
  });

  it('gives nothing for a relaxed, half-bent hand', () => {
    expect(classifyPose(handPose([0.5, 0.5, 0.5, 0.5, 0.5]), 1)).toBeNull();
  });

  it('gives nothing for too few points', () => {
    expect(classifyPose(shapePose('open').slice(0, 10), 1)).toBeNull();
  });
});

describe('BuiltinDetector', () => {
  const feed = (det: BuiltinDetector, lm: Point[] | null, from: number, ms: number) => {
    const got: string[] = [];
    for (let t = from; t < from + ms; t += 33) {
      const b = det.push(lm, t, 1);
      if (b) got.push(b.id);
    }
    return got;
  };

  it('gives a sign once when the shape is held, and again only after the hand relaxes', () => {
    const det = new BuiltinDetector(() => BUILTINS);
    const up = shapePose('thumbUp');
    expect(feed(det, up, 0, 400)).toEqual([]);
    expect(feed(det, up, 400, 2000)).toEqual(['yes']);
    // Switching straight to another shape does not count yet.
    expect(feed(det, shapePose('three'), 2400, 1500)).toEqual([]);
    // Relax, then sign again.
    expect(feed(det, handPose([0.5, 0.5, 0.5, 0.5, 0.5]), 3900, 500)).toEqual([]);
    expect(feed(det, shapePose('three'), 4400, 1200)).toEqual(['water']);
  });

  it('needs Help held longer than the others', () => {
    const det = new BuiltinDetector(() => BUILTINS);
    expect(feed(det, shapePose('open'), 0, 1000)).toEqual([]);
    expect(feed(det, shapePose('open'), 1000, 800)).toEqual(['help']);
  });

  it('starts afresh when the hand leaves the picture', () => {
    const det = new BuiltinDetector(() => BUILTINS);
    expect(feed(det, shapePose('fist'), 0, 1200)).toEqual(['pain']);
    // No readings for a moment (hand out of view), then the same shape again.
    expect(feed(det, shapePose('fist'), 1700, 1200)).toEqual(['pain']);
  });

  it('shows progress while a shape is held', () => {
    const det = new BuiltinDetector(() => BUILTINS);
    feed(det, shapePose('pinky'), 0, 400);
    expect(det.live.sign?.id).toBe('toilet');
    expect(det.live.progress).toBeGreaterThan(0.2);
    expect(det.live.progress).toBeLessThan(1);
  });

  it('ignores a shape whose built-in sign was replaced', () => {
    const det = new BuiltinDetector(() => BUILTINS.filter((b) => b.id !== 'yes'));
    expect(feed(det, shapePose('thumbUp'), 0, 2000)).toEqual([]);
  });
});

describe('library', () => {
  it('has one sign per shape and the core hospital needs', () => {
    expect(new Set(BUILTINS.map((b) => b.pose)).size).toBe(BUILTINS.length);
    for (const w of ['Yes', 'No', 'water', 'toilet', 'I am in pain', 'please call the nurse']) expect(BUILTINS.some((b) => b.output === w)).toBe(true);
  });

  it('lets a taught sign with the same words replace a built-in, in any language', () => {
    const taught = [{ output: 'Water', samples: [[[0]]] as never }, { output: 'हाँ', samples: [[[0]]] as never }, { output: 'toilet', samples: [] }];
    const ids = activeBuiltins(taught, 'hi').map((b) => b.id);
    expect(ids).not.toContain('water');
    expect(ids).not.toContain('yes');
    expect(ids).toContain('toilet'); // taught without examples yet
  });

  it('speaks in the person\'s language', () => {
    expect(builtinAsSign(BUILTINS[0], 'ta').output).toBe('ஆம்');
    expect(builtinAsSign(BUILTINS[0], 'en').id).toBe('builtin:yes');
  });
});
