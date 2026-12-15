import { describe, expect, it } from 'vitest';
import {
  angularVelocity, faceToFrame, fingerBends, handToFrame, headDirection, MV_RELAXED, MV_SPAN, Upsampler, type Point,
} from '../app/lib/camera';
import { DEFAULT_CALIBRATION, features, FRAME_HZ, type Frame } from '../app/lib/sensors';
import { Segmenter } from '../app/lib/recognizer';

// A flat hand in the image plane: fingers point up (−y), laid out along x.
function hand(bend: number[]): Point[] {
  const lm: Point[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  lm[0] = { x: 0.5, y: 0.9, z: 0 };
  const baseX = [0.42, 0.46, 0.5, 0.54, 0.58];
  for (let f = 0; f < 5; f++) {
    // Each segment turns by bend*maxPerJoint toward +z (curling toward the camera).
    let p: Point = { x: baseX[f], y: 0.7, z: 0 };
    let ang = 0;
    const per = (f === 0 ? 1.6 : 2.9) / 4; // spread over the joints (wrist→base counts too)
    lm[1 + f * 4] = p;
    for (let j = 1; j < 4; j++) {
      ang += bend[f] * per * (4 / 3);
      p = { x: p.x, y: p.y - 0.05 * Math.cos(ang), z: p.z + 0.05 * Math.sin(ang) };
      lm[1 + f * 4 + j] = p;
    }
  }
  return lm;
}

describe('camera hand mapping', () => {
  it('reads an open hand as straight and a fist as bent', () => {
    const open = fingerBends(hand([0, 0, 0, 0, 0]));
    const fist = fingerBends(hand([1, 1, 1, 1, 1]));
    open.slice(1).forEach((b) => expect(b).toBeLessThan(0.2));
    fist.slice(1).forEach((b) => expect(b).toBeGreaterThan(0.6));
  });

  it('tells one bent finger from the rest', () => {
    const b = fingerBends(hand([0, 1, 0, 0, 0]));
    expect(b[1]).toBeGreaterThan(b[2] + 0.4);
  });

  it('produces frames the existing calibration and features accept', () => {
    const { frame } = handToFrame(hand([0, 1, 1, 0, 0]), null, 33, 1);
    frame.flex.forEach((mv) => {
      expect(mv).toBeGreaterThanOrEqual(MV_RELAXED);
      expect(mv).toBeLessThanOrEqual(MV_RELAXED + MV_SPAN);
    });
    const v = features(frame, DEFAULT_CALIBRATION);
    expect(v).toHaveLength(9);
    expect(Math.hypot(v[5], v[6], v[7])).toBeCloseTo(1, 5);
    expect(v[8]).toBe(0);
  });
});

describe('turning speed', () => {
  it('is zero without a previous direction and ~90 deg/s for a quarter turn in a second', () => {
    expect(angularVelocity(null, { x: 0, y: 0, z: 1 }, 20)).toEqual([0, 0, 0]);
    const g = angularVelocity({ x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 0 }, 1000);
    expect(Math.hypot(...g)).toBeCloseTo(90, 3);
  });
});

describe('camera face mapping', () => {
  it('maps a blink and a head turn into channels and motion', () => {
    const still = faceToFrame({}, 0, 0, null, 33, 0);
    expect(still.frame.flex.every((mv) => mv === MV_RELAXED)).toBe(true);
    const blink = faceToFrame({ eyeBlinkLeft: 1, eyeBlinkRight: 1 }, 0.3, 0, still.dir, 100, 1);
    expect(blink.frame.flex[0]).toBe(MV_RELAXED + MV_SPAN);
    expect(blink.frame.flex[2]).toBe(MV_RELAXED);
    expect(Math.hypot(...blink.frame.gyro)).toBeGreaterThan(100);
  });

  it('faces the camera at zero yaw and pitch', () => {
    const d = headDirection(0, 0);
    expect(d.z).toBeCloseTo(1, 6);
  });
});

describe('Upsampler', () => {
  const f = (mv: number): Frame => ({ flex: [mv, mv, mv, mv, mv], accel: [0, 0, 1], gyro: [0, 0, 0], button: false, seq: 0 });

  it('turns 30 fps into 50 Hz with interpolated values', () => {
    const u = new Upsampler();
    const out: Frame[] = [];
    for (let i = 0; i <= 30; i++) out.push(...u.push(f(1200 + i * 10), i * (1000 / 30)));
    expect(out.length).toBeGreaterThanOrEqual(FRAME_HZ);
    expect(out.length).toBeLessThanOrEqual(FRAME_HZ + 1);
    for (let i = 1; i < out.length; i++) expect(out[i].flex[0]).toBeGreaterThanOrEqual(out[i - 1].flex[0]);
  });

  it('restarts after the camera loses the hand instead of bridging the gap', () => {
    const u = new Upsampler(250);
    u.push(f(1200), 0);
    const out = u.push(f(2200), 2000);
    expect(out).toHaveLength(1);
    expect(out[0].flex[0]).toBe(2200);
  });

  it('feeds the segmenter: a held fist after a relaxed hand is seen as one sign', () => {
    const u = new Upsampler();
    const rest = features(handToFrame(hand([0, 0, 0, 0, 0]), null, 33, 0).frame, DEFAULT_CALIBRATION);
    const seg = new Segmenter(rest);
    let signs = 0;
    const feed = (bend: number[], ms: number, t0: number) => {
      for (let t = 0; t < ms; t += 1000 / 30) {
        const { frame } = handToFrame(hand(bend), null, 33, 0);
        for (const fr of u.push(frame, t0 + t)) if (seg.push(features(fr, DEFAULT_CALIBRATION))) signs++;
      }
      return t0 + ms;
    };
    let t = feed([0, 0, 0, 0, 0], 1500, 0);
    t = feed([1, 1, 1, 1, 1], 1200, t);
    feed([0, 0, 0, 0, 0], 1500, t);
    expect(signs).toBe(1);
  });
});
