// Procedural jersey-knit textures for the 3D glove, generated at startup (no image files).
//
// A knitted glove is rows of V-shaped stitches: each stitch is two yarn legs leaning in
// toward the stitch below. The height field below models each leg as a rounded yarn
// lump with a little per-stitch irregularity and fine fibre noise; a normal map and an
// ambient-occlusion/albedo map are derived from it. Everything tiles seamlessly.

export interface KnitOptions {
  /** Texture size in pixels (square, power of two). */
  size?: number;
  /** Stitch columns (wales) and rows (courses) per tile. */
  cols?: number;
  rows?: number;
  /** Deterministic seed for the irregularity. */
  seed?: number;
}

/** Small integer hash → 0..1, deterministic across platforms. */
export function hash2(x: number, y: number, seed = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Tileable value noise on a `period`-cell lattice, 0..1. */
function valueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period, y = v * period;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const w = (i: number) => ((i % period) + period) % period;
  const a = hash2(w(x0), w(y0), seed), b = hash2(w(x0 + 1), w(y0), seed);
  const c = hash2(w(x0), w(y0 + 1), seed), d = hash2(w(x0 + 1), w(y0 + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Height 0..1 of the knit surface at tile coordinates u, v in [0, 1). */
export function knitHeight(u: number, v: number, cols = 8, rows = 10, seed = 7): number {
  const cx = u * cols, cy = v * rows;
  const col = Math.floor(cx), row = Math.floor(cy);
  // The legs of a stitch spill into the neighbouring cell's area; check both columns.
  let h = 0;
  for (let dc = -1; dc <= 1; dc++) {
    const c = col + dc;
    const x = cx - c; // position within stitch c (0..1 is its own cell)
    const y = cy - row;
    const wc = ((c % cols) + cols) % cols;
    const wr = ((row % rows) + rows) % rows;
    const jitter = (hash2(wc, wr, seed) - 0.5) * 0.08;
    const plump = 0.85 + 0.3 * hash2(wc, wr, seed + 1);
    for (const side of [-1, 1]) {
      // Leg centre line: meets at the bottom centre, opens toward the top corners.
      const cxLine = 0.5 + jitter + side * (0.06 + 0.36 * y);
      const d = Math.abs(x - cxLine) / 0.27; // across the leg
      if (d >= 1) continue;
      const along = Math.sin(Math.PI * Math.min(1, Math.max(0, y))); // dips where it loops under
      h = Math.max(h, Math.sqrt(1 - d * d) * (0.35 + 0.65 * along) * plump);
    }
  }
  const fibre = valueNoise(u, v, cols * 8, seed + 3) * 0.6 + valueNoise(u, v, cols * 16, seed + 4) * 0.4;
  return Math.min(1, Math.max(0, h * 0.88 + (fibre - 0.5) * 0.12));
}

export function knitHeightField(opts: KnitOptions = {}): { size: number; data: Float32Array } {
  const size = opts.size ?? 256, cols = opts.cols ?? 8, rows = opts.rows ?? 10, seed = opts.seed ?? 7;
  const data = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) data[y * size + x] = knitHeight((x + 0.5) / size, (y + 0.5) / size, cols, rows, seed);
  return { size, data };
}

/**
 * Tangent-space normal map (RGBA8, OpenGL convention: +Y up) from a wrapping height field.
 * `strength` scales the slopes; a flat field gives (128, 128, 255).
 */
export function heightToNormal(h: Float32Array, size: number, strength = 2): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const n = Math.hypot(nx, ny, nz);
      nx /= n; ny /= n; nz /= n;
      const o = (y * size + x) * 4;
      out[o] = Math.round((nx * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

/** Albedo modulation (RGBA8 grey): yarn tops bright, gaps between stitches darker. */
export function heightToShade(h: Float32Array, size: number, low = 0.55): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const g = Math.round((low + (1 - low) * Math.pow(h[i], 0.7)) * 255);
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = g;
    out[i * 4 + 3] = 255;
  }
  return out;
}
