import { describe, expect, it } from 'vitest';
import { coach, coachLine, handBox, handMotion, isGood, lumaOf, HAND_BONES, NO_SIGNS_TEXT } from '../app/lib/cameraCoach';
import { handPose, shapeForSign, shapePose } from '../app/lib/handShapes';
import type { Point } from '../app/lib/camera';

/** A hand of 21 points centred at (cx, cy) whose longest side is `size`. */
const hand = (cx: number, cy: number, size: number): Point[] => {
  const base = shapePose('open');
  const b = handBox(base);
  return base.map((p) => ({ x: cx + ((p.x - b.cx) * size) / b.size, y: cy + ((p.y - b.cy) * size) / b.size, z: 0 }));
};

describe('coach', () => {
  it('asks for a hand when none is seen', () => {
    expect(coach({ landmarks: null, brightness: 0.5, motion: 0 })).toBe('nohand');
  });
  it('says the room is too dark when nothing is seen in a dark picture', () => {
    expect(coach({ landmarks: null, brightness: 0.1, motion: 0 })).toBe('dark');
  });
  it('flags a hand that is too far, too close or at the edge', () => {
    expect(coach({ landmarks: hand(0.5, 0.5, 0.1), brightness: 0.5, motion: 0 })).toBe('far');
    expect(coach({ landmarks: hand(0.5, 0.5, 0.8), brightness: 0.5, motion: 0 })).toBe('close');
    expect(coach({ landmarks: hand(0.5, 0.5, 0.97), brightness: 0.5, motion: 0 })).toBe('edge');
    expect(coach({ landmarks: hand(0.12, 0.5, 0.3), brightness: 0.5, motion: 0 })).toBe('edge');
  });
  it('is ready for a well framed, still hand and reads movement as signing', () => {
    const lm = hand(0.5, 0.5, 0.4);
    expect(handBox(lm).size).toBeCloseTo(0.4, 5);
    expect(coach({ landmarks: lm, brightness: 0.5, motion: 0 })).toBe('ready');
    expect(coach({ landmarks: lm, brightness: 0.5, motion: 0.03 })).toBe('moving');
    expect(isGood('ready') && isGood('moving') && !isGood('far')).toBe(true);
  });
  it('warns about a dark room even with a hand in view', () => {
    expect(coach({ landmarks: hand(0.5, 0.5, 0.4), brightness: 0.1, motion: 0 })).toBe('dark');
  });
});

describe('helpers', () => {
  it('measures movement between frames', () => {
    const a = hand(0.5, 0.5, 0.4);
    const b = a.map((p) => ({ ...p, x: p.x + 0.01 }));
    expect(handMotion(a, b)).toBeCloseTo(0.01, 5);
    expect(handMotion(null, b)).toBe(0);
  });
  it('averages brightness', () => {
    expect(lumaOf([255, 255, 255, 255, 0, 0, 0, 255])).toBeCloseTo(0.5, 2);
  });
  it('builds 21-point hands that differ by shape', () => {
    const open = shapePose('open'), fist = shapePose('fist');
    expect(open).toHaveLength(21);
    expect(fist).toHaveLength(21);
    expect(handBox(open).size).toBeGreaterThan(handBox(fist).size);
    expect(handPose([0, 0, 0, 0, 0])).toEqual(open);
    expect(open.every((p) => p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1)).toBe(true);
    expect(HAND_BONES.every(([a, b]) => a < 21 && b < 21)).toBe(true);
  });
  it('suggests a shape for the starter signs', () => {
    expect(shapeForSign('Yes', 'e.g. thumb up')).toBe('thumbUp');
    expect(shapeForSign('No', 'e.g. wrist turn')).toBe('open');
    expect(shapeForSign('Help! I need someone now')).toBe('fist');
    expect(shapeForSign('Water')).toBeNull();
  });
});

describe('coachLine', () => {
  it('says no signs are taught instead of "Got it" on Talk with nothing taught', () => {
    expect(coachLine('ready', 'holding', { needsSigns: true, taught: 0 })).toBe(NO_SIGNS_TEXT);
    expect(coachLine('ready', 'active', { needsSigns: true, taught: 0 })).toBe(NO_SIGNS_TEXT);
  });
  it('keeps the reading and got-it lines once signs are taught, and while teaching', () => {
    expect(coachLine('ready', 'active', { needsSigns: true, taught: 3 })).toMatch(/Reading the sign/);
    expect(coachLine('ready', 'holding', { needsSigns: true, taught: 3 })).toMatch(/Got it/);
    expect(coachLine('ready', 'holding')).toMatch(/Got it/);
  });
  it('framing problems come first', () => {
    expect(coachLine('far', 'holding', { needsSigns: true, taught: 0 })).not.toBe(NO_SIGNS_TEXT);
  });
});
