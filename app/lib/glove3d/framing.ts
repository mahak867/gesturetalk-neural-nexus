// Fits the camera to the glove so the whole hand, wrist and cuff included, sits centred in
// the frame with a small margin, whatever the pose, wrist turn or card shape.
//
// Pure math (no WebGL), unit-tested. The camera looks straight down −Z with no rotation, so
// framing only chooses where the camera sits: x and y to centre the hand, z for the zoom.

export interface CameraFit {
  x: number;
  y: number;
  /** Camera z (the hand is around z = 0, the camera looks toward −z). */
  z: number;
}

/**
 * Camera position that shows every point within the frame, centred, with `margin` (a fraction
 * of the half-frame, e.g. 0.1 = 10 %) left free on the tighter side.
 * `points` is a flat [x, y, z, x, y, z, …] list in world units.
 */
export function fitCamera(points: ArrayLike<number>, fovYDeg: number, aspect: number, margin = 0.1): CameraFit {
  const n = Math.floor(points.length / 3);
  if (n === 0 || !(aspect > 0)) return { x: 0, y: 0, z: 1 };
  let x = 0, y = 0;
  {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      x0 = Math.min(x0, points[i * 3]); x1 = Math.max(x1, points[i * 3]);
      y0 = Math.min(y0, points[i * 3 + 1]); y1 = Math.max(y1, points[i * 3 + 1]);
    }
    x = (x0 + x1) / 2;
    y = (y0 + y1) / 2;
  }
  // Distance that keeps every point inside, then re-centre on the projected extent
  // (perspective makes near points look bigger, so the box middle is not quite the image middle).
  let z: number;
  for (let pass = 0; pass < 4; pass++) {
    z = requiredZ(points, x, y, fovYDeg, aspect, margin);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const d = z - points[i * 3 + 2];
      const u = (points[i * 3] - x) / d, v = (points[i * 3 + 1] - y) / d;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    // Shift by the off-centre amount, measured at the depth of the hand's middle.
    let zMid = 0;
    for (let i = 0; i < n; i++) zMid += points[i * 3 + 2];
    zMid /= n;
    x += ((u0 + u1) / 2) * (z - zMid);
    y += ((v0 + v1) / 2) * (z - zMid);
  }
  return { x, y, z: requiredZ(points, x, y, fovYDeg, aspect, margin) };
}

/** The nearest camera z, with the camera centred at (x, y), that keeps every point in frame. */
export function requiredZ(points: ArrayLike<number>, x: number, y: number, fovYDeg: number, aspect: number, margin = 0.1): number {
  const tanY = Math.tan((fovYDeg * Math.PI) / 360) * (1 - margin);
  const tanX = tanY * aspect;
  let z = -Infinity;
  for (let i = 0; i + 2 < points.length; i += 3) {
    z = Math.max(z, points[i + 2] + Math.abs(points[i] - x) / tanX, points[i + 2] + Math.abs(points[i + 1] - y) / tanY);
  }
  return z;
}

/**
 * Where each point lands on screen, −1..1 on both axes (for checks and tests).
 */
export function project(points: ArrayLike<number>, cam: CameraFit, fovYDeg: number, aspect: number): { u: number; v: number }[] {
  const tanY = Math.tan((fovYDeg * Math.PI) / 360);
  const out: { u: number; v: number }[] = [];
  for (let i = 0; i + 2 < points.length; i += 3) {
    const d = cam.z - points[i + 2];
    out.push({ u: (points[i] - cam.x) / (d * tanY * aspect), v: (points[i + 1] - cam.y) / (d * tanY) });
  }
  return out;
}

/**
 * Follow a new fit smoothly: zoom out at once (so nothing is ever cut off), zoom in and
 * re-centre gently (so the view does not pump as the fingers open and close).
 * `dt` in seconds. Returns the camera to show this frame.
 */
export function followFit(shown: CameraFit, goal: CameraFit, dt: number, snap = false): CameraFit {
  if (snap || !Number.isFinite(shown.z) || goal.z >= shown.z) return { ...goal };
  const k = (tau: number) => 1 - Math.exp(-Math.max(0, dt) / tau);
  const c = k(0.35);
  return { x: shown.x + (goal.x - shown.x) * c, y: shown.y + (goal.y - shown.y) * c, z: shown.z + (goal.z - shown.z) * k(0.9) };
}
