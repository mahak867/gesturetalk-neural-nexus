import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import {
  approach, bendsFromFeatures, directionFromFeatures, FingerSprings, gloveUpToModel, jointAngles, MODEL_BACK, MODEL_FINGER,
  MODEL_THUMB, springStep, thumbOpposition, wristOrientation,
} from '../app/lib/glove3d/mapping';
import { describeHand, describeOrientation, describeShape } from '../app/lib/glove3d/describe';
import { heightToNormal, knitHeight, knitHeightField } from '../app/lib/glove3d/knit';
import { FrameMonitor, percentile } from '../app/lib/glove3d/perf';
import { initialView, isSoftwareRenderer } from '../app/lib/glove3d/support';
import { basePose } from '../app/lib/glove3d/scene';
import { curvedMidpoint, subdivide } from '../app/lib/glove3d/subdivide';
import { DEFAULT_CALIBRATION, features, type Frame } from '../app/lib/sensors';
import { SHAPES, SIM_CALIBRATION } from '../app/lib/simulator';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const near = (a: Vector3, b: Vector3, eps = 1e-6) => a.distanceTo(b) < eps;

describe('3D glove: finger bends from live features', () => {
  it('clamps calibrated overshoot to 0..1 and treats no data as a relaxed hand', () => {
    expect(bendsFromFeatures([-0.4, 0.5, 1.4, 1, 0, 0, 0, 1, 0])).toEqual([0, 0.5, 1, 1, 0]);
    expect(bendsFromFeatures(null)).toEqual([0, 0, 0, 0, 0]);
    expect(bendsFromFeatures([NaN, 0.2])).toEqual([0, 0.2, 0, 0, 0]);
  });

  it('reads a sensor frame through the normal calibration path', () => {
    const f: Frame = { flex: [1200, 2200, 1700, 2600, 1000], accel: [0, 0, 1], gyro: [0, 0, 0], button: false, seq: 0 };
    const b = bendsFromFeatures(features(f, DEFAULT_CALIBRATION));
    expect(b).toEqual([0, 1, 0.5, 1, 0]);
  });

  it('normalises the direction and rejects a missing or zero vector', () => {
    const d = directionFromFeatures([0, 0, 0, 0, 0, 0, 3, 4, 0])!;
    expect(d[1]).toBeCloseTo(0.6);
    expect(d[2]).toBeCloseTo(0.8);
    expect(directionFromFeatures([0, 0, 0, 0, 0, 0, 0, 0, 0])).toBeNull();
    expect(directionFromFeatures([0, 0, 0])).toBeNull();
  });
});

describe('3D glove: joint curl', () => {
  it('curls every joint further as the bend grows, never backwards', () => {
    for (let f = 0; f < 5; f++) {
      let prev = jointAngles(f, 0);
      for (let b = 0.1; b <= 1.0001; b += 0.1) {
        const a = jointAngles(f, b);
        a.forEach((x, j) => expect(x).toBeGreaterThanOrEqual(prev[j]));
        prev = a;
      }
    }
  });

  it('keeps a slight natural curl at rest and a full grip at bend 1, within anatomical limits', () => {
    const deg = (r: number) => (r * 180) / Math.PI;
    const rest = jointAngles(1, 0), grip = jointAngles(1, 1);
    expect(sum(rest.map(deg))).toBeGreaterThan(5);
    expect(sum(rest.map(deg))).toBeLessThan(25);
    expect(deg(grip[1])).toBeLessThanOrEqual(90); // MCP
    expect(deg(grip[2])).toBeLessThanOrEqual(110); // PIP
    expect(deg(grip[3])).toBeLessThanOrEqual(80); // DIP
    expect(sum(grip.map(deg))).toBeGreaterThan(220);
    expect(jointAngles(0, 1)).toHaveLength(3); // thumb: CMC, MCP, IP
    expect(thumbOpposition(1)).toBeGreaterThan(thumbOpposition(0));
  });

  it('clamps bends outside 0..1', () => {
    expect(jointAngles(2, 7)).toEqual(jointAngles(2, 1));
    expect(jointAngles(2, -3)).toEqual(jointAngles(2, 0));
  });
});

describe('3D glove: critically damped spring', () => {
  it('reaches the target without overshoot', () => {
    let x = 0, v = 0, max = 0;
    for (let i = 0; i < 120; i++) {
      [x, v] = springStep(x, v, 1, 1 / 60);
      max = Math.max(max, x);
    }
    expect(max).toBeLessThanOrEqual(1 + 1e-9);
    expect(x).toBeGreaterThan(0.999);
  });

  it('settles in about a quarter of a second, like the 2D bars', () => {
    let x = 0, v = 0, t = 0;
    while (x < 0.9 && t < 2) {
      [x, v] = springStep(x, v, 1, 1 / 60);
      t += 1 / 60;
    }
    expect(t).toBeGreaterThan(0.1);
    expect(t).toBeLessThan(0.4);
  });

  it('is stable for long frames and ignores a zero or negative dt', () => {
    const [x] = springStep(0, 0, 1, 5);
    expect(x).toBeCloseTo(1, 6);
    expect(springStep(0.3, 2, 1, 0)).toEqual([0.3, 2]);
    expect(springStep(0.3, 2, 1, -1)).toEqual([0.3, 2]);
  });

  it('smooths sensor tremor: output jitter is a fraction of input jitter', () => {
    const s = new FingerSprings(1);
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.1;
    const outs: number[] = [];
    for (let i = 0; i < 300; i++) {
      s.step([0.5 + rnd()], 1 / 50);
      if (i > 100) outs.push(s.x[0]);
    }
    const spread = Math.max(...outs) - Math.min(...outs);
    expect(spread).toBeLessThan(0.05); // input spread is up to 0.1
  });

  it('snaps when asked (reduced motion) and reports how far it moved', () => {
    const s = new FingerSprings(5);
    expect(s.step([1, 1, 1, 1, 1], 1 / 60, true)).toBe(1);
    expect(s.x).toEqual([1, 1, 1, 1, 1]);
    expect(s.step([1, 1, 1, 1, 1], 1 / 60)).toBe(0);
  });

  it('approach() covers more distance for longer frames and is 0 for no time', () => {
    expect(approach(0, 0.1)).toBe(0);
    expect(approach(1 / 30, 0.1)).toBeGreaterThan(approach(1 / 60, 0.1));
    expect(approach(0.1, 0)).toBe(1);
  });
});

describe('3D glove: wrist orientation', () => {
  const base = basePose();
  const viewUp = MODEL_BACK.clone().applyQuaternion(base);
  const show = (q: Quaternion, v: Vector3) => v.clone().applyQuaternion(q);

  it('maps glove IMU axes onto the hand: X fingers, Y thumb, Z back of hand', () => {
    expect(near(gloveUpToModel([1, 0, 0]), MODEL_FINGER)).toBe(true);
    expect(near(gloveUpToModel([0, 1, 0]), MODEL_THUMB)).toBe(true);
    expect(near(gloveUpToModel([0, 0, 1]), MODEL_BACK)).toBe(true);
  });

  it('shows the resting pose for a flat palm-down hand and for no reading', () => {
    expect(wristOrientation([0, 0, 1], 'glove', base).angleTo(base)).toBeLessThan(1e-6);
    expect(wristOrientation(null, 'glove', base).angleTo(base)).toBeLessThan(1e-6);
  });

  it('turns the thumb up for thumb-up and down for thumb-down', () => {
    const up = wristOrientation([0, 1, 0], 'glove', base);
    const down = wristOrientation([0, -1, 0], 'glove', base);
    expect(near(show(up, MODEL_THUMB), viewUp, 1e-5)).toBe(true);
    expect(near(show(down, MODEL_THUMB), viewUp.clone().negate(), 1e-5)).toBe(true);
    expect(show(up, MODEL_THUMB).y).toBeGreaterThan(0.4); // reads as "up" on screen
    expect(show(down, MODEL_THUMB).y).toBeLessThan(-0.4);
  });

  it('turns the palm toward the viewer for palm-up', () => {
    const q = wristOrientation([0, 0, -1], 'glove', base);
    expect(show(q, MODEL_BACK).dot(viewUp)).toBeCloseTo(-1, 5);
  });

  it('every demo-glove shape gets an orientation whose "up" matches its gravity reading', () => {
    for (const s of SHAPES) {
      const q = wristOrientation(s.gravity, 'glove', base);
      const handUp = show(q, gloveUpToModel(s.gravity));
      expect(handUp.dot(viewUp)).toBeCloseTo(1, 5);
    }
  });

  it('camera mode turns the palm the way the camera saw it', () => {
    // MediaPipe palm normal pointing away from the camera (+z): back of the hand toward the viewer.
    const q = wristOrientation([0, 0, 1], 'camera', base);
    expect(show(q, MODEL_BACK).z).toBeGreaterThan(0.99);
    // Palm toward the camera: palm (−back) toward the viewer.
    const p = wristOrientation([0, 0, -1], 'camera', base);
    expect(show(p, MODEL_BACK).z).toBeLessThan(-0.99);
  });

  it('the resting pose shows the back of the hand, fingers up the screen', () => {
    expect(viewUp.z).toBeGreaterThan(0.6);
    expect(show(base, MODEL_FINGER).y).toBeGreaterThan(0.6);
  });
});

describe('3D glove: accessible description', () => {
  it('names common shapes', () => {
    expect(describeShape([0.9, 1, 1, 1, 1])).toBe('fist');
    expect(describeShape([0, 0, 0, 0, 0])).toBe('open hand');
    expect(describeShape([0, 1, 1, 1, 1])).toBe('thumb out, fingers curled');
    expect(describeShape([0.8, 0, 1, 1, 1])).toBe('pointing with the index finger');
    expect(describeShape([0.8, 0, 0, 1, 1])).toBe('index and middle fingers up');
  });

  it('lists straight and bent fingers otherwise', () => {
    expect(describeShape([0, 0, 1, 1, 0])).toBe('thumb, index and pinky straight; middle and ring bent');
    expect(describeShape([0.45, 0.45, 0.45, 0.45, 0.45])).toBe('fingers half bent');
  });

  it('adds the palm direction for the glove only', () => {
    expect(describeOrientation([0, 0, 1], 'glove')).toBe('palm down');
    expect(describeOrientation([0, 1, 0], 'glove')).toBe('thumb pointing up');
    expect(describeOrientation([0, -1, 0], 'glove')).toBe('thumb pointing down');
    expect(describeOrientation([0, 0, 1], 'camera')).toBe('');
    expect(describeHand([0, 1, 1, 1, 1], [0, 1, 0], 'glove')).toBe('3D glove: thumb out, fingers curled, thumb pointing up');
    expect(describeHand(null, null, 'glove')).toBe('3D glove: waiting for the glove');
  });

  it('describes the demo glove shapes read through its calibration', () => {
    const fist = SHAPES.find((s) => s.id === 'fist')!;
    const flex = fist.bend.map((b, i) => SIM_CALIBRATION.relaxed[i] + (SIM_CALIBRATION.bent[i] - SIM_CALIBRATION.relaxed[i]) * b);
    const x = features({ flex: flex as Frame['flex'], accel: fist.gravity, gyro: [0, 0, 0], button: false, seq: 0 }, SIM_CALIBRATION);
    expect(describeHand(bendsFromFeatures(x), directionFromFeatures(x), 'glove')).toBe('3D glove: fist, palm down');
  });
});

describe('3D glove: knit texture', () => {
  it('tiles seamlessly', () => {
    for (const v of [0.13, 0.5, 0.91]) expect(knitHeight(0, v)).toBeCloseTo(knitHeight(1, v), 6);
    for (const u of [0.07, 0.5, 0.77]) expect(knitHeight(u, 0)).toBeCloseTo(knitHeight(u, 1), 6);
  });

  it('has raised yarn and recessed gaps', () => {
    const { data } = knitHeightField({ size: 64 });
    expect(Math.max(...data)).toBeGreaterThan(0.7);
    expect(Math.min(...data)).toBeLessThan(0.2);
  });

  it('turns a flat height field into a flat normal map and a slope into a tilted one', () => {
    const flat = heightToNormal(new Float32Array(16).fill(0.5), 4);
    expect([...flat.slice(0, 4)]).toEqual([128, 128, 255, 255]);
    const ramp = new Float32Array(64);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) ramp[y * 8 + x] = Math.sin((x / 8) * Math.PI * 2);
    const n = heightToNormal(ramp, 8, 1);
    expect(n[0]).toBeLessThan(128); // rising to the right at x = 0 → normal leans left
    expect(n[4 * 4]).toBeGreaterThan(128); // falling at x = 4 → leans right
  });
});

describe('3D glove: when to show 3D', () => {
  const gpu = { webgl2: true, software: false, renderer: 'ANGLE (Intel UHD 620)' };
  it('starts in 3D on a real GPU, 2D without WebGL2, on a software renderer or with reduced motion', () => {
    expect(initialView(gpu, false, null)).toBe('3d');
    expect(initialView({ ...gpu, webgl2: false }, false, '3d')).toBe('2d');
    expect(initialView({ ...gpu, software: true }, false, null)).toBe('2d');
    expect(initialView(gpu, true, null)).toBe('2d');
  });

  it('respects a saved choice when 3D is possible', () => {
    expect(initialView(gpu, true, '3d')).toBe('3d');
    expect(initialView(gpu, false, '2d')).toBe('2d');
  });

  it('recognises CPU rasterisers', () => {
    expect(isSoftwareRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)')).toBe(true);
    expect(isSoftwareRenderer('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(true);
    expect(isSoftwareRenderer('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)')).toBe(false);
  });

  it('frame monitor: ok at 60 fps, poor at 15 fps, ignores warm-up and pauses', () => {
    const run = (ms: number) => {
      const m = new FrameMonitor({ warmupMs: 500, windowMs: 1000 });
      let t = 0, v = m.frame(0);
      for (let i = 0; i < 400 && v === 'measuring'; i++) v = m.frame((t += ms));
      return v;
    };
    expect(run(16.7)).toBe('ok');
    expect(run(66)).toBe('poor');
    const m = new FrameMonitor({ warmupMs: 0, windowMs: 1000 });
    m.frame(0);
    m.frame(5000); // tab was hidden: not a slow frame
    expect(m.stats().frames).toBe(0);
    expect(percentile([5, 1, 3], 0.5)).toBe(3);
  });
});

describe('3D glove: mesh smoothing', () => {
  // One quad (two triangles) bent like a roof, with normals of a rounded surface.
  const r = Math.SQRT1_2;
  const mesh = {
    position: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
    normal: new Float32Array([-r, 0, r, r, 0, r, r, 0, r, -r, 0, r]),
    uv: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    skinIndex: new Uint16Array([0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]),
    skinWeight: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    index: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };

  it('splits each triangle into four and shares edge points between triangles', () => {
    const s = subdivide(mesh);
    expect(s.index.length).toBe(24);
    expect(s.position.length / 3).toBe(4 + 5); // 5 unique edges
  });

  it('bulges edge points out along the normals (a rounded outline, not a flat split)', () => {
    const m = curvedMidpoint([0, 0, 0], [-r, 0, r], [1, 0, 0], [r, 0, r]);
    expect(m[0]).toBeCloseTo(0.5);
    expect(m[2]).toBeGreaterThan(0.05);
    // Flat surface: stays flat.
    expect(curvedMidpoint([0, 0, 0], [0, 0, 1], [1, 0, 0], [0, 0, 1])).toEqual([0.5, 0, 0]);
  });

  it('blends skin weights between bones and keeps them normalised', () => {
    const s = subdivide(mesh);
    for (let v = 0; v < s.position.length / 3; v++) {
      const w = s.skinWeight.slice(v * 4, v * 4 + 4).reduce((a, b) => a + b, 0);
      expect(w).toBeCloseTo(1, 6);
    }
    // Edge 0–1 joins bone 0 and bone 1: half each.
    const v = 4; // first new vertex is the 0–1 midpoint
    expect([...s.skinWeight.slice(v * 4, v * 4 + 2)].map((x) => +x.toFixed(3)).sort()).toEqual([0.5, 0.5]);
  });
});
