// Clear, hand-drawn style pictures of the built-in hand shapes, for the Signs page and the
// camera coach. Each picture is a list of simple parts (rounded finger strokes, the palm,
// creases and nails) in a 100 × 100 box, so it can be drawn as SVG and unit-tested.
// The view is the palm facing the viewer, thumb on the left, as the person sees a carer's
// picture card; thumb up and thumb down are a side view of a fist.

import type { ShapeId } from './handShapes';

export type Tone = 'front' | 'back';
export type ArtPart =
  | { kind: 'stroke'; pts: [number, number][]; w: number; tone: Tone; creases?: number[]; nail?: boolean }
  | { kind: 'shape'; d: string; tone: Tone }
  | { kind: 'line'; d: string };

type Finger = 'index' | 'middle' | 'ring' | 'little';
const BASE: Record<Finger, { x: number; y: number; w: number; len: number }> = {
  index: { x: 36.5, y: 50, w: 8.8, len: 29 },
  middle: { x: 45.5, y: 48.5, w: 9.2, len: 33 },
  ring: { x: 54.3, y: 49.5, w: 8.6, len: 30 },
  little: { x: 62.2, y: 52, w: 7.4, len: 23 },
};
const ORDER: Finger[] = ['little', 'ring', 'middle', 'index'];

const PALM = 'M31 54 Q31 48.5 36 48 L63 49 Q68.5 49.5 68 55 L66 79 Q65.5 85 60 87 L60 100 L38 100 L38 87 Q32.5 85 32 79 Z';
const r1 = (n: number) => Math.round(n * 10) / 10;

function up(f: Finger, angle = 0, lenScale = 1): ArtPart {
  const b = BASE[f];
  const a = (angle * Math.PI) / 180;
  const L = b.len * lenScale;
  // A slight bow towards the middle finger reads as a relaxed, natural finger.
  const mid: [number, number] = [b.x + L * 0.5 * Math.sin(a) - Math.sign(angle) * 0.6, b.y - L * 0.5 * Math.cos(a)];
  return { kind: 'stroke', pts: [[b.x, b.y + 2], [r1(mid[0]), r1(mid[1])], [r1(b.x + L * Math.sin(a)), r1(b.y - L * Math.cos(a))]], w: b.w, tone: 'front', creases: [0.42, 0.7], nail: true };
}

/** A finger folded into the palm: its first segment shows as a short rounded bump. */
function curled(f: Finger): ArtPart {
  const b = BASE[f];
  return { kind: 'stroke', pts: [[b.x, b.y - 1.5], [b.x + 0.3, b.y + 11]], w: b.w + 0.3, tone: 'back', creases: [0.42] };
}

const thumb = {
  side: { kind: 'stroke', pts: [[34, 79], [23, 66], [14.5, 53]], w: 10, tone: 'front', creases: [0.55], nail: true } as ArtPart,
  wide: { kind: 'stroke', pts: [[34, 78], [21, 68], [9, 61]], w: 10, tone: 'front', creases: [0.55], nail: true } as ArtPart,
  // Across the folded fingers, as in a fist.
  across: { kind: 'stroke', pts: [[33, 78], [41, 67], [52.5, 62]], w: 10, tone: 'front', creases: [0.5], nail: true } as ArtPart,
  // Holding the little finger down, as in "three".
  hold: { kind: 'stroke', pts: [[33, 78], [45, 66.5], [60.5, 63.5]], w: 10, tone: 'front', creases: [0.45], nail: true } as ArtPart,
};

function fist(extra: (f: Finger) => ArtPart | null, t: ArtPart): ArtPart[] {
  const parts: ArtPart[] = [{ kind: 'shape', d: PALM, tone: 'front' }];
  for (const f of ORDER) parts.push(extra(f) ?? curled(f));
  parts.push(t);
  return parts;
}

/** Side view of a fist with the thumb up (rotate for thumb down). */
function thumbsUp(): ArtPart[] {
  const parts: ArtPart[] = [
    { kind: 'shape', d: 'M38 82 L39 100 L59 100 L60 82 Z', tone: 'back' },
    { kind: 'shape', d: 'M35 52 Q35 44.5 42 44.5 L58 45 Q66 45.5 66 53 L66 78 Q66 86 58 86 L42 86 Q35 86 35 78 Z', tone: 'back' },
    { kind: 'stroke', pts: [[41, 52], [39.5, 35], [41, 20]], w: 10.5, tone: 'front', creases: [0.5], nail: true },
  ];
  // The four folded fingers, stacked, their middle segments facing the viewer.
  const rows: [number, number, number][] = [[50.5, 67.5, 9.2], [59.6, 68, 9.2], [68.7, 67.5, 9], [77.4, 65.5, 8]];
  for (const [y, x2, w] of rows) parts.push({ kind: 'stroke', pts: [[45, y], [x2, y]], w, tone: 'front', creases: [0.62] });
  return parts;
}

export function signArt(id: ShapeId): { parts: ArtPart[]; rotate?: number } {
  switch (id) {
    case 'thumbUp':
      return { parts: thumbsUp() };
    case 'thumbDown':
      return { parts: thumbsUp(), rotate: 180 };
    case 'open':
      return {
        parts: [{ kind: 'shape', d: PALM, tone: 'front' }, up('little', 22), up('ring', 9), up('middle', -2), up('index', -13), thumb.side],
      };
    case 'fist':
      return { parts: fist(() => null, thumb.across) };
    case 'point':
      return { parts: fist((f) => (f === 'index' ? up('index', -2) : null), thumb.across) };
    case 'two':
      return { parts: fist((f) => (f === 'index' ? up('index', -12) : f === 'middle' ? up('middle', 8) : null), thumb.across) };
    case 'three':
      return { parts: fist((f) => (f === 'index' ? up('index', -12) : f === 'middle' ? up('middle', 0) : f === 'ring' ? up('ring', 11) : null), thumb.hold) };
    case 'pinky':
      return { parts: fist((f) => (f === 'little' ? up('little', 6) : null), thumb.across) };
    case 'callMe':
      return { parts: fist((f) => (f === 'little' ? up('little', 34, 1.05) : null), thumb.wide) };
    case 'ok':
      return {
        parts: [
          { kind: 'shape', d: PALM, tone: 'front' },
          up('little', 20),
          up('ring', 10),
          up('middle', 1),
          // Index curls round to meet the thumb tip and close a circle.
          { kind: 'stroke', pts: [[37, 51], [35, 37], [28.5, 29.5], [19, 31.5], [13.5, 39.5], [15, 47]], w: 8.4, tone: 'front', creases: [0.3, 0.6] },
          { kind: 'stroke', pts: [[34, 79], [21.5, 66.5], [16.5, 53]], w: 9.6, tone: 'front', creases: [0.55], nail: true },
        ],
      };
    case 'bunched': {
      // All five fingertips meet above the palm, like bringing food to the mouth.
      const tip = (f: Finger, tx: number, ty: number, bow: number): ArtPart => {
        const b = BASE[f];
        return { kind: 'stroke', pts: [[b.x, b.y + 2], [r1((b.x + tx) / 2 + bow), r1((b.y + ty) / 2)], [tx, ty]], w: b.w - 0.4, tone: f === 'index' || f === 'middle' ? 'front' : 'back', creases: [0.45, 0.72], nail: f === 'index' || f === 'middle' };
      };
      return {
        parts: [
          { kind: 'shape', d: PALM, tone: 'front' },
          tip('little', 52.5, 21, 7), tip('ring', 50.5, 17.5, 5), tip('middle', 47.5, 15, 1), tip('index', 44.5, 18, -4),
          { kind: 'stroke', pts: [[34, 79], [27.5, 56], [40.5, 22]], w: 9.4, tone: 'front', creases: [0.55], nail: true },
        ],
      };
    }
  }
}

/** Points along a polyline at fractions of its length, with the local direction. */
export function along(pts: [number, number][], t: number): { x: number; y: number; dx: number; dy: number } {
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  const total = seg.reduce((a, b) => a + b, 0) || 1;
  let left = t * total;
  for (let i = 0; i < seg.length; i++) {
    if (left <= seg[i] || i === seg.length - 1) {
      const k = seg[i] ? Math.min(1, left / seg[i]) : 0;
      const [a, b] = [pts[i], pts[i + 1]];
      const dx = (b[0] - a[0]) / (seg[i] || 1), dy = (b[1] - a[1]) / (seg[i] || 1);
      return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, dx, dy };
    }
    left -= seg[i];
  }
  return { x: pts[0][0], y: pts[0][1], dx: 0, dy: -1 };
}

export interface SvgEl { tag: 'path' | 'polyline' | 'line'; attrs: Record<string, string | number> }

/**
 * Flatten a picture into SVG elements. Each part is drawn as a dark outline stroke under a
 * skin-coloured stroke, so overlapping fingers keep their own edges.
 */
export function artElements(id: ShapeId, c = { skin: '#ecc8a6', shade: '#d6a882', line: '#4a2f1f', nail: '#f7e3d2' }): SvgEl[] {
  const out: SvgEl[] = [];
  const O = 3.2;
  for (const p of signArt(id).parts) {
    const fill = p.kind !== 'line' && p.tone === 'back' ? c.shade : c.skin;
    if (p.kind === 'shape') {
      out.push({ tag: 'path', attrs: { d: p.d, fill, stroke: c.line, 'stroke-width': O / 2 + 0.2, 'stroke-linejoin': 'round' } });
    } else if (p.kind === 'line') {
      out.push({ tag: 'path', attrs: { d: p.d, fill: 'none', stroke: c.line, 'stroke-width': 1, 'stroke-linecap': 'round', opacity: 0.5 } });
    } else {
      const points = p.pts.map((q) => q.join(',')).join(' ');
      const base = { points, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
      out.push({ tag: 'polyline', attrs: { ...base, stroke: c.line, 'stroke-width': p.w + O } });
      out.push({ tag: 'polyline', attrs: { ...base, stroke: fill, 'stroke-width': p.w } });
      for (const t of p.creases ?? []) {
        const a = along(p.pts, t);
        const h = p.w * 0.26, nx = -a.dy * h, ny = a.dx * h;
        out.push({ tag: 'line', attrs: { x1: r1(a.x - nx), y1: r1(a.y - ny), x2: r1(a.x + nx), y2: r1(a.y + ny), stroke: c.line, 'stroke-width': 0.9, 'stroke-linecap': 'round', opacity: 0.45 } });
      }
      if (p.nail) {
        const a = along(p.pts, 0.86), e = along(p.pts, 0.97);
        out.push({ tag: 'line', attrs: { x1: r1(a.x), y1: r1(a.y), x2: r1(e.x), y2: r1(e.y), stroke: c.line, 'stroke-width': p.w * 0.52 + 1, 'stroke-linecap': 'round', opacity: 0.35 } });
        out.push({ tag: 'line', attrs: { x1: r1(a.x), y1: r1(a.y), x2: r1(e.x), y2: r1(e.y), stroke: c.nail, 'stroke-width': p.w * 0.52, 'stroke-linecap': 'round' } });
      }
    }
  }
  return out;
}
