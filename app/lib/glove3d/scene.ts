// The 3D sensor glove: a rigged hand (WebXR generic hand, MIT) dressed as a knitted glove
// with flex-sensor strips, fingertip pads, a ribbed cuff and the electronics pod, lit like a
// small product shot. Driven every frame from live data through the pure mapping functions.
//
// Browser only. Loaded lazily by components/Glove3D.tsx, never during server rendering.

import {
  ACESFilmicToneMapping, Bone, Box3, BufferAttribute, BufferGeometry, Color, DataTexture, DirectionalLight, Group, HemisphereLight,
  LinearMipmapLinearFilter, Matrix4, Mesh, MeshPhysicalMaterial, NoColorSpace, PCFShadowMap, PerspectiveCamera,
  PlaneGeometry, PMREMGenerator, Quaternion, RepeatWrapping, RGBAFormat, Scene, ShadowMaterial, SkinnedMesh,
  SphereGeometry, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, type Texture, type WebGLProgramParametersWithUniforms,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  approach, bendsFromFeatures, directionFromFeatures, FingerSprings, jointAngles, MODEL_BACK,
  thumbOpposition, wristOrientation, type DirectionSource,
} from './mapping';
import { heightToNormal, heightToShade, knitHeightField } from './knit';
import { FrameMonitor, type FrameVerdict } from './perf';
import { fitCamera, followFit, requiredZ, type CameraFit } from './framing';
import { subdivide } from './subdivide';

export const GLOVE_MODEL_URL = '/models/glove/hand-right.glb';

const CHAINS = [
  ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
  ...['index', 'middle', 'ring', 'pinky'].map((f) => [
    `${f}-finger-metacarpal`, `${f}-finger-phalanx-proximal`, `${f}-finger-phalanx-intermediate`,
    `${f}-finger-phalanx-distal`, `${f}-finger-tip`,
  ]),
];

/** Physical size of one knit stitch (wale), metres. A 10-gauge work glove is ~2.5 mm. */
const STITCH_M = 0.0028;
/** Vertical field of view. Narrow, like a product shot, so the hand is not distorted. */
const FOV_DEG = 26;
/** Free space kept around the hand on its tighter side, as a fraction of the half-frame. */
const FRAME_MARGIN = 0.1;
const KNIT_COLS = 8;

export interface GloveInput {
  features: readonly number[] | null;
  source: DirectionSource;
}

export interface GloveSceneOptions {
  canvas: HTMLCanvasElement;
  read: () => GloveInput;
  reducedMotion: boolean;
  modelUrl?: string;
  onVerdict?: (v: FrameVerdict) => void;
  onLost?: () => void;
}

export interface GloveSceneStats {
  renders: number;
  medianFrameMs: number;
  p95FrameMs: number;
  renderCpuMs: number;
  dpr: number;
  verdict: FrameVerdict;
  gpu: string;
  /** How far the wrist is turned from the resting pose, degrees. */
  wristDeg: number;
}

export interface GloveScene {
  resize(width: number, height: number): void;
  setPaused(paused: boolean): void;
  /** Pose the glove directly (for stills), ignoring live input until cleared with null. */
  setPose(pose: { bends: number[]; dir: [number, number, number] | null; source?: DirectionSource } | null): void;
  stats(): GloveSceneStats;
  dispose(): void;
}

// ---------------------------------------------------------------------------------------

/**
 * Resting display pose (model → view): the hand seen from 55° above, back of the hand toward
 * the viewer, fingers up and to the right like a product shot.
 */
export function basePose(yawDeg = -6, rollDeg = -22): Quaternion {
  const tilt = (35 * Math.PI) / 180;
  const up = new Vector3(0, Math.sin(tilt), Math.cos(tilt)); // where the back of the hand faces at rest ("world up")
  const fingers = new Vector3(0, Math.cos(tilt), -Math.sin(tilt));
  const back = up, along = fingers.clone().negate(); // model +X → back, model +Y → wrist end
  const m = new Matrix4().makeBasis(back, along, new Vector3().crossVectors(back, along));
  const q = new Quaternion().setFromRotationMatrix(m);
  const roll = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (rollDeg * Math.PI) / 180);
  const yaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (yawDeg * Math.PI) / 180);
  return yaw.multiply(roll).multiply(q);
}

function knitTextures(maxAniso: number) {
  const { size, data } = knitHeightField({ size: 256, cols: KNIT_COLS, rows: 10, seed: 11 });
  const shade = heightToShade(data, size, 0.5);
  // Heather melange: two yarn tones twisted together → fine light/dark flecks.
  for (let i = 0; i < size * size; i++) {
    const r = Math.sin(i * 12.9898 + (i % size) * 78.233) * 43758.5453;
    const fleck = (r - Math.floor(r) - 0.5) * 34;
    for (let c = 0; c < 3; c++) shade[i * 4 + c] = Math.max(0, Math.min(255, shade[i * 4 + c] + fleck));
  }
  const mk = (px: Uint8Array) => {
    const t = new DataTexture(px, size, size, RGBAFormat);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.anisotropy = Math.min(8, maxAniso);
    t.colorSpace = NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { normal: mk(heightToNormal(data, size, 2.4)), shade: mk(shade) };
}

/** UV units per metre of surface, averaged over the mesh (to size the stitches physically). */
function uvPerMetre(mesh: SkinnedMesh): number {
  const g = mesh.geometry;
  const pos = g.attributes.position, uv = g.attributes.uv, idx = g.index;
  if (!uv || !idx) return 2;
  let su = 0, sp = 0;
  const a = new Vector3(), b = new Vector3(), ua = new Vector2(), ub = new Vector2();
  for (let i = 0; i < idx.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const i0 = idx.getX(i + k), i1 = idx.getX(i + ((k + 1) % 3));
      a.set(pos.getX(i0), pos.getY(i0), pos.getZ(i0)); b.set(pos.getX(i1), pos.getY(i1), pos.getZ(i1));
      ua.set(uv.getX(i0), uv.getY(i0)); ub.set(uv.getX(i1), uv.getY(i1));
      sp += a.distanceTo(b);
      su += ua.distanceTo(ub);
    }
  }
  return sp > 0 ? su / sp : 2;
}

interface Landmarks {
  tips: Vector3[]; distal: Vector3[]; prox: Vector3[];
  /** "Up" out of the back of the finger (joint +Y) at the last joint and at the knuckle. */
  nail: Vector3[]; nailP: Vector3[];
}

function gloveMaterial(knit: { normal: Texture; shade: Texture }, repeat: number, lm: Landmarks, cuffY: number, wrist: Vector3, cuffR: Vector2) {
  const mat = new MeshPhysicalMaterial({
    color: new Color('#80858c'), // heather grey knit
    roughness: 0.92,
    metalness: 0,
    sheen: 1,
    sheenRoughness: 0.42,
    sheenColor: new Color('#c9ced6'),
    map: knit.shade,
    normalMap: knit.normal,
    normalScale: new Vector2(0.9, 0.9),
  });
  knit.shade.repeat.set(repeat, repeat);
  knit.normal.repeat.set(repeat, repeat);
  const uniforms = {
    uTips: { value: lm.tips }, uDistal: { value: lm.distal }, uProx: { value: lm.prox }, uNail: { value: lm.nail }, uNailP: { value: lm.nailP },
    uCuffY: { value: cuffY }, uWrist: { value: wrist }, uCuffR: { value: cuffR },
    uCuffColor: { value: new Color('#2b2f36') },
    uTrimColor: { value: new Color('#3d6fd1') },
    uPadColor: { value: new Color('#33363c') },
    uStripColor: { value: new Color('#33373e') },
  };
  mat.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBindPos;\nvarying vec3 vBindNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBindPos = position;\nvBindNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBindPos;
varying vec3 vBindNormal;
uniform vec3 uTips[5]; uniform vec3 uDistal[5]; uniform vec3 uProx[5]; uniform vec3 uNail[5]; uniform vec3 uNailP[5];
uniform float uCuffY; uniform vec3 uWrist; uniform vec2 uCuffR;
uniform vec3 uCuffColor; uniform vec3 uTrimColor; uniform vec3 uPadColor; uniform vec3 uStripColor;
float gPad; float gStrip; float gStripX; float gCuff; float gTrim; float gOpen;
// Bump from a height (metres, view-space units) via screen-space derivatives (Mikkelsen 2010).
vec3 gloveBump(vec3 pos, vec3 n, float h, float faceDir) {
  vec3 dpx = dFdx(pos), dpy = dFdy(pos);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1) * faceDir;
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - grad);
}
void gloveRegions() {
  vec3 p = vBindPos; vec3 n = normalize(vBindNormal);
  gPad = 0.0; gStrip = 0.0; gStripX = 1.0;
  for (int i = 0; i < 5; i++) {
    vec3 nail = uNail[i];
    // Fingertip sensor pad: the palm side of the last half of the distal phalanx, wrapping the tip.
    vec3 a = uDistal[i]; vec3 ab = uTips[i] - a; float L = length(ab); vec3 d = ab / L;
    float t = dot(p - a, d) / L;
    float lateral = length((p - a) - d * dot(p - a, d));
    float near = 1.0 - smoothstep(0.011, 0.014, lateral);
    float palmSide = smoothstep(0.05, -0.3, dot(n, nail));
    float pad = smoothstep(0.32, 0.44, t) * near * max(palmSide, smoothstep(1.12, 1.3, t));
    gPad = max(gPad, pad);
    // Flex sensor strip on the back of the finger, knuckle to last joint.
    vec3 nailP = uNailP[i];
    vec3 s0 = uProx[i] - d * 0.012; vec3 sd = uDistal[i] - s0; sd -= nailP * dot(sd, nailP);
    float sl = length(sd); sd /= sl;
    vec3 q = p - s0; q -= nailP * dot(q, nailP);
    float along = dot(q, sd);
    float side = length(q - sd * along);
    float inLen = smoothstep(-0.002, 0.002, along) * (1.0 - smoothstep(sl - 0.002, sl + 0.002, along));
    float back = smoothstep(0.35, 0.6, dot(n, nailP));
    float strip = inLen * back * (1.0 - smoothstep(0.0028, 0.0036, side));
    if (strip > gStrip) { gStrip = strip; gStripX = side / 0.0032; }
  }
  gCuff = smoothstep(uCuffY - 0.0008, uCuffY + 0.0008, p.y);
  // The closed end of the mesh is drawn as the glove's opening: a dark knit interior.
  gOpen = smoothstep(0.55, 0.8, n.y) * smoothstep(uCuffY + 0.012, uCuffY + 0.016, p.y);
  gTrim = smoothstep(uCuffY - 0.0035, uCuffY - 0.0025, p.y) * (1.0 - gCuff);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
gloveRegions();
{
  float ang = atan(vBindPos.z - uWrist.z, vBindPos.x - uWrist.x);
  float rib = 0.8 + 0.2 * smoothstep(-0.3, 0.6, cos(ang * 40.0));
  vec3 cuff = uCuffColor * rib;
  diffuseColor.rgb = mix(diffuseColor.rgb, cuff, gCuff);
  diffuseColor.rgb = mix(diffuseColor.rgb, uTrimColor, gTrim);
  diffuseColor.rgb = mix(diffuseColor.rgb, uPadColor, gPad);
  // The sensor sits in a sewn pocket: rounded (lighter crown), with a fine stitch line each side.
  vec3 pocket = uStripColor * (1.25 - 0.45 * gStripX * gStripX);
  pocket = mix(pocket, uStripColor * 0.55, smoothstep(0.78, 0.9, gStripX));
  diffuseColor.rgb = mix(diffuseColor.rgb, pocket, gStrip);
  // Looking into the cuff: the inner knit wall catches a little light near the rim.
  vec2 rr = (vBindPos.xz - uWrist.xz) / uCuffR;
  float rim = smoothstep(0.45, 1.0, length(rr));
  vec3 inside = uCuffColor * mix(0.22, 0.6, rim);
  diffuseColor.rgb = mix(diffuseColor.rgb, inside, gOpen);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.55, gPad);
roughnessFactor = mix(roughnessFactor, 0.38, gStrip);
roughnessFactor = mix(roughnessFactor, 0.8, gTrim);
roughnessFactor = mix(roughnessFactor, 1.0, gOpen);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
  mapN.xy *= normalScale * (1.0 - 0.9 * gStrip - 0.65 * gPad - 0.5 * gTrim) * (1.0 - gOpen) * (1.0 - 0.6 * gCuff);
  normal = normalize( tbn * mapN );
#endif
{
  // Raised details: ribbed cuff, and the rounded pocket each flex sensor is sewn into.
  float ang = atan(vBindPos.z - uWrist.z, vBindPos.x - uWrist.x);
  float h = gCuff * (1.0 - gOpen) * (0.5 + 0.5 * cos(ang * 40.0)) * 0.0005
          + gStrip * sqrt(max(0.0, 1.0 - gStripX * gStripX)) * 0.0008;
  normal = gloveBump(-vViewPosition, normal, h, faceDirection);
}`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
#ifdef USE_SHEEN
material.sheenColor *= (1.0 - 0.9 * max(gPad, gStrip)) * (1.0 - 0.45 * gCuff) * (1.0 - gOpen);
#endif
material.specularColor *= 1.0 - 0.9 * gOpen;
material.specularF90 *= 1.0 - 0.9 * gOpen;`,
      );
  };
  mat.customProgramCacheKey = () => 'gesturetalk-glove-v4';
  return mat;
}

/** The electronics pod on the back of the hand: rounded case, lid seam, steady status light. */
function makePod() {
  const g = new Group();
  const caseMat = new MeshPhysicalMaterial({ color: '#1b1d21', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.5 });
  const lidMat = new MeshPhysicalMaterial({ color: '#25282e', roughness: 0.5, clearcoat: 0.2 });
  const body = new Mesh(new RoundedBoxGeometry(0.009, 0.036, 0.028, 4, 0.0032), caseMat);
  const lid = new Mesh(new RoundedBoxGeometry(0.0022, 0.031, 0.023, 3, 0.001), lidMat);
  lid.position.x = 0.0048;
  const led = new Mesh(
    new SphereGeometry(0.0011, 12, 8),
    new MeshPhysicalMaterial({ color: '#0f3', emissive: '#22e06a', emissiveIntensity: 1.6, roughness: 0.2 }),
  );
  led.position.set(0.0058, 0.011, 0.0075);
  const button = new Mesh(
    new RoundedBoxGeometry(0.0016, 0.0055, 0.0055, 2, 0.0007),
    new MeshPhysicalMaterial({ color: '#3a3e46', roughness: 0.55 }),
  );
  button.position.set(0.0058, -0.009, -0.006);
  for (const m of [body, lid, led, button]) {
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

/** Replace the low-poly hand with one level of curved subdivision (rounder outline). */
function smoothGeometry(mesh: SkinnedMesh) {
  const g = mesh.geometry;
  const a = g.attributes;
  const plain = (x: unknown): x is BufferAttribute => x instanceof BufferAttribute;
  if (!g.index || ![a.position, a.normal, a.uv, a.skinIndex, a.skinWeight].every(plain)) return;
  const s = subdivide({
    position: a.position.array as Float32Array,
    normal: a.normal.array as Float32Array,
    uv: a.uv.array as Float32Array,
    skinIndex: a.skinIndex.array as Uint16Array,
    skinWeight: a.skinWeight.array as Float32Array,
    index: g.index.array as Uint16Array,
  });
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(s.position, 3));
  out.setAttribute('normal', new BufferAttribute(s.normal, 3));
  out.setAttribute('uv', new BufferAttribute(s.uv, 2));
  out.setAttribute('skinIndex', new BufferAttribute(s.skinIndex, 4));
  out.setAttribute('skinWeight', new BufferAttribute(s.skinWeight, 4));
  out.setIndex(new BufferAttribute(s.index, 1));
  g.dispose();
  mesh.geometry = out;
}

export async function createGloveScene(opts: GloveSceneOptions): Promise<GloveScene> {
  const { canvas, read, reducedMotion } = opts;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'default' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.setClearColor(0x000000, 0);

  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envTex = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  scene.environment = envTex;
  scene.environmentIntensity = 0.38;

  // The camera never rotates (it looks down −Z); framing below only moves it to fit the hand.
  const camera = new PerspectiveCamera(FOV_DEG, 1, 0.02, 5);
  camera.position.set(0, 0, 0.43);

  // Soft studio light: warm key from top-left (casts the shadow), cool rim from behind right.
  const key = new DirectionalLight('#fff1e0', 3.1);
  key.position.set(-0.32, 0.55, 0.55);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 9;
  key.shadow.blurSamples = 16;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.002;
  const sc = key.shadow.camera;
  sc.left = sc.bottom = -0.22; sc.right = sc.top = 0.22; sc.near = 0.1; sc.far = 2;
  const rim = new DirectionalLight('#dbe7ff', 2.2);
  rim.position.set(0.5, 0.25, -0.5);
  const hemi = new HemisphereLight('#f3f5f8', '#7d828a', 0.22);
  scene.add(key, rim, hemi);

  const gltf = await new GLTFLoader().loadAsync(opts.modelUrl ?? GLOVE_MODEL_URL);
  const model = gltf.scene;
  model.updateMatrixWorld(true);
  let mesh: SkinnedMesh | null = null;
  model.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) mesh = o as SkinnedMesh; });
  if (!mesh) throw new Error('glove model has no skinned mesh');
  const hand: SkinnedMesh = mesh;
  smoothGeometry(hand);
  const bone = (n: string) => {
    const b = model.getObjectByName(n);
    if (!(b instanceof Bone)) throw new Error(`glove model is missing joint ${n}`);
    return b;
  };
  const wrist = bone('wrist');

  // Bind-pose landmarks for the material (bones are siblings at their world poses here).
  const world = (b: Bone) => new Vector3().setFromMatrixPosition(b.matrixWorld);
  const nailOf = (b: Bone) => new Vector3().setFromMatrixColumn(b.matrixWorld, 1).normalize();
  const lm: Landmarks = { tips: [], distal: [], prox: [], nail: [], nailP: [] };
  CHAINS.forEach((c) => {
    const tip = bone(c[c.length - 1]), distal = bone(c[c.length - 2]), prox = bone(c[1]);
    lm.tips.push(world(tip)); lm.distal.push(world(distal)); lm.prox.push(world(prox)); lm.nail.push(nailOf(distal)); lm.nailP.push(nailOf(prox));
  });
  const wristPos = world(wrist);

  // Spread of each finger relative to the middle finger, so a closing hand also closes up.
  const dirOf = (c: string[]) => world(bone(c[c.length - 1])).sub(world(bone(c[1]))).normalize();
  const middleDir = dirOf(CHAINS[2]);

  // Turn the flat WebXR joint list into chains: wrist → metacarpal → … → tip.
  const chains: Bone[][] = CHAINS.map((c) => {
    let parent: Bone = wrist;
    return c.map((n) => {
      const b = bone(n);
      parent.attach(b);
      parent = b;
      return b;
    });
  });
  model.updateMatrixWorld(true);
  const rest = new Map<Bone, Quaternion>();
  [wrist, ...chains.flat()].forEach((b) => rest.set(b, b.quaternion.clone()));
  const spreadFix = chains.map((c, f) => {
    if (f === 0 || f === 2) return 0;
    const p = c[1];
    const inv = new Quaternion().setFromRotationMatrix(p.matrixWorld).invert();
    const m = middleDir.clone().applyQuaternion(inv);
    return Math.atan2(-m.x, -m.z);
  });

  const cuffY = wristPos.y - 0.004;
  const cuffR = new Vector2(0.01, 0.01);
  {
    const p = hand.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) < cuffY + 0.01) continue;
      cuffR.x = Math.max(cuffR.x, Math.abs(p.getX(i) - wristPos.x));
      cuffR.y = Math.max(cuffR.y, Math.abs(p.getZ(i) - wristPos.z));
    }
  }
  const knit = knitTextures(renderer.capabilities.getMaxAnisotropy());
  const repeat = 1 / (uvPerMetre(hand) * STITCH_M * KNIT_COLS);
  const mat = gloveMaterial(knit, repeat, lm, cuffY, wristPos, cuffR);
  hand.material = mat;
  hand.castShadow = true;
  hand.receiveShadow = true;
  hand.frustumCulled = false;

  // Pod on the back of the hand, over the middle metacarpal, sitting on the knit.
  const pod = makePod();
  const podAt = new Vector3(0, wristPos.y - 0.028, (lm.prox[1].z + lm.prox[4].z) / 2);
  const pos = hand.geometry.attributes.position;
  let backX = 0.04;
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getY(i) - podAt.y) < 0.012 && Math.abs(pos.getZ(i) - podAt.z) < 0.012) backX = Math.max(backX, pos.getX(i));
  }
  podAt.x = backX + 0.0035;
  pod.position.copy(podAt);
  model.add(pod);
  wrist.attach(pod);

  // Place the hand: rest pose from above, centred in view.
  const base = basePose();
  const holder = new Group();
  holder.quaternion.copy(base);
  const box = new Vector3();
  hand.geometry.computeBoundingBox();
  hand.geometry.boundingBox!.getCenter(box);
  holder.position.copy(box.clone().applyQuaternion(base).negate());
  holder.add(model);
  scene.add(holder);

  // Shadow catcher: an invisible surface under the hand that only shows the shadow.
  const up = MODEL_BACK.clone().applyQuaternion(base);
  const catcher = new Mesh(new PlaneGeometry(1.2, 1.2), new ShadowMaterial({ opacity: 0.17 }));
  catcher.receiveShadow = true;
  catcher.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), up);
  catcher.position.copy(up.clone().multiplyScalar(-0.075));
  scene.add(catcher);
  key.target.position.set(0, 0, 0);
  scene.add(key.target);

  // -------------------------------------------------------------------------------------
  const springs = new FingerSprings(5, 15);
  const shown = base.clone();
  const target = new Quaternion();
  const baseInv = base.clone().invert();
  const qa = new Quaternion(), qb = new Quaternion();
  const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0);
  const viewY = new Vector3(0, 1, 0), viewX = new Vector3(1, 0, 0);
  let override: Parameters<GloveScene['setPose']>[0] = null;

  // Framing: a sample of the posed glove's surface (cuff included) plus the pod's corners,
  // measured after each pose change, and the camera fitted to them. The open hand, turned
  // like the wrist is now, is always included too: the glove then stays the same size as
  // the fingers close (no zoom pumping while signing) and only zooms out for a pose that
  // needs more room, such as a thumb up with the wrist turned.
  const verts = hand.geometry.attributes.position.count;
  const stride = Math.max(1, Math.floor(verts / 600));
  const sampleIdx: number[] = [];
  for (let i = 0; i < verts; i += stride) sampleIdx.push(i);
  const fitPts = new Float32Array((sampleIdx.length * 2 + 8) * 3);
  const openInWrist: Vector3[] = [];
  const pv = new Vector3();
  const podBox = new Box3();
  let cam: CameraFit = { x: 0, y: 0, z: Number.NaN };
  let snapFit = true;
  const measure = () => {
    holder.updateMatrixWorld(true);
    let o = 0;
    for (const i of sampleIdx) {
      hand.getVertexPosition(i, pv).applyMatrix4(hand.matrixWorld);
      fitPts[o++] = pv.x; fitPts[o++] = pv.y; fitPts[o++] = pv.z;
    }
    for (const q of openInWrist) {
      pv.copy(q).applyMatrix4(wrist.matrixWorld);
      fitPts[o++] = pv.x; fitPts[o++] = pv.y; fitPts[o++] = pv.z;
    }
    podBox.setFromObject(pod);
    for (let c = 0; c < 8; c++) {
      fitPts[o++] = c & 1 ? podBox.max.x : podBox.min.x;
      fitPts[o++] = c & 2 ? podBox.max.y : podBox.min.y;
      fitPts[o++] = c & 4 ? podBox.max.z : podBox.min.z;
    }
  };
  const frame = (dt: number) => {
    measure();
    const goal = fitCamera(fitPts, FOV_DEG, camera.aspect, FRAME_MARGIN);
    cam = followFit(cam, goal, dt, snapFit || reducedMotion || !!override);
    // Never let smoothing cut the hand off: back away if the eased centre needs it.
    cam.z = Math.max(cam.z, requiredZ(fitPts, cam.x, cam.y, FOV_DEG, camera.aspect, FRAME_MARGIN));
    snapFit = false;
    camera.position.set(cam.x, cam.y, cam.z);
    camera.updateMatrixWorld();
  };

  const applyPose = (bends: number[], idleT: number) => {
    chains.forEach((c, f) => {
      const b = bends[f] + (reducedMotion ? 0 : 0.015 * Math.sin(idleT * 0.9 + f * 0.7));
      const ang = jointAngles(f, b);
      if (f === 0) {
        qa.setFromAxisAngle(Y, thumbOpposition(b));
        c[0].quaternion.copy(rest.get(c[0])!).multiply(qa).multiply(qb.setFromAxisAngle(X, -ang[0]));
        c[1].quaternion.copy(rest.get(c[1])!).multiply(qb.setFromAxisAngle(X, -ang[1]));
        c[2].quaternion.copy(rest.get(c[2])!).multiply(qb.setFromAxisAngle(X, -ang[2]));
        return;
      }
      c[0].quaternion.copy(rest.get(c[0])!).multiply(qb.setFromAxisAngle(X, -ang[0]));
      const close = spreadFix[f] * (0.35 + 0.45 * Math.min(1, Math.max(0, b)));
      c[1].quaternion.copy(rest.get(c[1])!).multiply(qa.setFromAxisAngle(Y, close)).multiply(qb.setFromAxisAngle(X, -ang[1]));
      c[2].quaternion.copy(rest.get(c[2])!).multiply(qb.setFromAxisAngle(X, -ang[2]));
      c[3].quaternion.copy(rest.get(c[3])!).multiply(qb.setFromAxisAngle(X, -ang[3]));
    });
  };

  const applyWrist = (idleT: number) => {
    qa.copy(shown);
    if (!reducedMotion) {
      qb.setFromAxisAngle(viewY, 0.035 * Math.sin(idleT * 0.55));
      qa.premultiply(qb);
      qb.setFromAxisAngle(viewX, 0.025 * Math.sin(idleT * 0.43 + 1.3));
      qa.premultiply(qb);
    }
    // local wrist = base⁻¹ · shown · rest
    wrist.quaternion.copy(baseInv).multiply(qa).multiply(rest.get(wrist)!);
  };

  // -------------------------------------------------------------------------------------
  const monitor = new FrameMonitor();
  let verdict: FrameVerdict = 'measuring';
  let renders = 0, cpu = 0, raf = 0, last = 0, lastRender = 0, paused = false, dirty = true, disposed = false;

  const render = (now: number) => {
    const t0 = performance.now();
    renderer.render(scene, camera);
    const t1 = performance.now();
    cpu = cpu ? cpu * 0.9 + (t1 - t0) * 0.1 : t1 - t0;
    renders++;
    lastRender = now;
    const v = monitor.frame(now);
    if (v !== verdict) {
      verdict = v;
      opts.onVerdict?.(v);
    }
  };

  const tick = (now: number) => {
    raf = 0;
    if (disposed || paused) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    const idleT = now / 1000;
    let bends: number[], dir: readonly number[] | null, source: DirectionSource;
    if (override) {
      bends = override.bends; dir = override.dir; source = override.source ?? 'glove';
    } else {
      const input = read();
      bends = bendsFromFeatures(input.features);
      dir = directionFromFeatures(input.features);
      source = input.source;
    }
    const moved = springs.step(bends, dt, reducedMotion || !!override);
    target.copy(wristOrientation(dir, source, base));
    const turn = shown.angleTo(target);
    if (override || reducedMotion) shown.copy(target);
    else shown.slerp(target, approach(dt, 0.09));
    const active = dirty || moved > 2e-4 || turn > 2e-3;
    // Idle breathing only needs ~30 fps; live movement gets every frame.
    if (active || (!reducedMotion && now - lastRender > 33)) {
      applyPose(springs.x, idleT);
      applyWrist(idleT);
      if (active) frame(dt);
      render(now);
      dirty = false;
    }
    raf = requestAnimationFrame(tick);
  };

  const onLost = (e: Event) => {
    e.preventDefault();
    opts.onLost?.();
  };
  canvas.addEventListener('webglcontextlost', onLost);

  // The open hand in the wrist's own frame, for framing (see measure).
  applyPose([0, 0, 0, 0, 0], 0);
  applyWrist(0);
  holder.updateMatrixWorld(true);
  {
    const toWrist = wrist.matrixWorld.clone().invert();
    for (const i of sampleIdx) openInWrist.push(hand.getVertexPosition(i, new Vector3()).applyMatrix4(hand.matrixWorld).applyMatrix4(toWrist));
  }

  // Compile shaders before the first visible frame to avoid a hitch.
  applyPose(springs.x, 0);
  applyWrist(0);
  frame(0);
  await renderer.compileAsync(scene, camera).catch(() => undefined);
  raf = requestAnimationFrame(tick);

  return {
    resize(width, height) {
      if (width < 2 || height < 2) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      snapFit = true;
      dirty = true;
    },
    setPaused(p) {
      paused = p;
      if (!p && !raf && !disposed) {
        last = 0;
        dirty = true;
        raf = requestAnimationFrame(tick);
      }
    },
    setPose(p) {
      override = p;
      snapFit = true;
      dirty = true;
    },
    stats() {
      const s = monitor.stats();
      return { renders, medianFrameMs: s.median, p95FrameMs: s.p95, renderCpuMs: cpu, dpr: renderer.getPixelRatio(), verdict, gpu, wristDeg: (shown.angleTo(base) * 180) / Math.PI };
    },
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      canvas.removeEventListener('webglcontextlost', onLost);
      scene.traverse((o) => {
        const m = o as Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        mats.forEach((x) => x.dispose());
      });
      knit.normal.dispose();
      knit.shade.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
