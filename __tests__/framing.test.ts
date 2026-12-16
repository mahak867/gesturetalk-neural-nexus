import { describe, expect, it } from 'vitest';
import { fitCamera, followFit, project, requiredZ } from '../app/lib/glove3d/framing';

// A hand-sized cloud off in a corner (like the glove before framing): a tall box with depth.
const box = (cx: number, cy: number, w: number, h: number, d: number) => {
  const p: number[] = [];
  for (const x of [cx - w / 2, cx + w / 2]) for (const y of [cy - h / 2, cy + h / 2]) for (const z of [-d / 2, d / 2]) p.push(x, y, z);
  return p;
};
const extent = (pts: number[], cam: ReturnType<typeof fitCamera>, fov: number, aspect: number) => {
  const s = project(pts, cam, fov, aspect);
  const us = s.map((q) => q.u), vs = s.map((q) => q.v);
  return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
};

describe('fitCamera', () => {
  for (const aspect of [0.6, 1, 1.6, 3]) {
    it(`keeps every point in frame, centred, with the margin (aspect ${aspect})`, () => {
      const pts = box(0.07, -0.05, 0.09, 0.19, 0.06);
      const cam = fitCamera(pts, 26, aspect, 0.1);
      const e = extent(pts, cam, 26, aspect);
      for (const v of [e.u0, e.u1, e.v0, e.v1]) expect(Math.abs(v)).toBeLessThanOrEqual(0.9 + 1e-6);
      // Centred: equal free space on both sides.
      expect(Math.abs(e.u0 + e.u1)).toBeLessThan(0.02);
      expect(Math.abs(e.v0 + e.v1)).toBeLessThan(0.02);
      // Tight on the limiting axis: not zoomed out for no reason.
      expect(Math.max(e.u1, e.v1)).toBeGreaterThan(0.88);
    });
  }
  it('moves the camera over an off-centre hand instead of leaving it in the corner', () => {
    const cam = fitCamera(box(0.12, -0.09, 0.08, 0.12, 0.04), 26, 1.6);
    expect(cam.x).toBeCloseTo(0.12, 2);
    expect(cam.y).toBeCloseTo(-0.09, 2);
  });
  it('a bigger hand or a narrower card moves the camera back', () => {
    const small = fitCamera(box(0, 0, 0.08, 0.1, 0.04), 26, 1.6);
    expect(fitCamera(box(0, 0, 0.16, 0.2, 0.04), 26, 1.6).z).toBeGreaterThan(small.z);
    expect(fitCamera(box(0, 0, 0.08, 0.1, 0.04), 26, 0.7).z).toBeGreaterThan(small.z);
  });
  it('handles no points', () => {
    expect(fitCamera([], 26, 1)).toEqual({ x: 0, y: 0, z: 1 });
  });
});

describe('requiredZ', () => {
  it('matches the fit at the fitted centre and grows when the centre is off', () => {
    const pts = box(0.03, 0.02, 0.1, 0.15, 0.05);
    const cam = fitCamera(pts, 26, 1.4);
    expect(requiredZ(pts, cam.x, cam.y, 26, 1.4)).toBeCloseTo(cam.z, 6);
    expect(requiredZ(pts, cam.x, cam.y + 0.03, 26, 1.4)).toBeGreaterThan(cam.z);
  });
});

describe('followFit', () => {
  const near = { x: 0, y: 0, z: 0.4 };
  const far = { x: 0.02, y: 0.01, z: 0.6 };
  it('zooms out at once so nothing is cut off', () => {
    expect(followFit(near, far, 1 / 60)).toEqual(far);
  });
  it('zooms in gently, part of the way each frame', () => {
    const next = followFit(far, near, 1 / 60);
    expect(next.z).toBeLessThan(far.z);
    expect(next.z).toBeGreaterThan(near.z);
    let c = far;
    for (let i = 0; i < 600; i++) c = followFit(c, near, 1 / 60);
    expect(c.z).toBeCloseTo(near.z, 3);
  });
  it('snaps for stills, on resize and on the first frame', () => {
    expect(followFit(far, near, 1 / 60, true)).toEqual(near);
    expect(followFit({ x: 0, y: 0, z: Number.NaN }, near, 0)).toEqual(near);
  });
});
