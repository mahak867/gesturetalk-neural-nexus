// One level of curved (PN-triangle) subdivision for an indexed, skinned triangle mesh.
//
// The rigged hand is low-poly (~1.4k vertices), so its outline shows facets. Each triangle is
// split into four; the new edge points sit on the cubic curve implied by the end normals
// (Vlachos et al., "Curved PN Triangles", 2001), so silhouettes round out instead of only
// gaining more flat facets. Normals, UVs and skin weights are interpolated. Edges are keyed by
// position, so vertices duplicated along UV seams get identical new points and no cracks.

export interface MeshArrays {
  position: Float32Array; // xyz
  normal: Float32Array; // xyz
  uv: Float32Array; // uv
  skinIndex: Uint16Array | Uint8Array | Uint32Array; // 4 per vertex
  skinWeight: Float32Array; // 4 per vertex
  index: Uint16Array | Uint32Array;
}

export interface SubdividedArrays extends Omit<MeshArrays, 'skinIndex' | 'index'> {
  skinIndex: Uint16Array;
  index: Uint32Array;
}

/** Point halfway along the PN-triangle edge curve from (p0, n0) to (p1, n1). */
export function curvedMidpoint(p0: number[], n0: number[], p1: number[], n1: number[]): number[] {
  const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const w01 = d[0] * n0[0] + d[1] * n0[1] + d[2] * n0[2];
  const w10 = -(d[0] * n1[0] + d[1] * n1[1] + d[2] * n1[2]);
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const b210 = (2 * p0[k] + p1[k] - w01 * n0[k]) / 3;
    const b120 = (2 * p1[k] + p0[k] - w10 * n1[k]) / 3;
    out[k] = (p0[k] + 3 * b210 + 3 * b120 + p1[k]) / 8;
  }
  return out;
}

export function subdivide(m: MeshArrays): SubdividedArrays {
  const pos: number[] = Array.from(m.position);
  const nor: number[] = Array.from(m.normal);
  const uv: number[] = Array.from(m.uv);
  const si: number[] = Array.from(m.skinIndex);
  const sw: number[] = Array.from(m.skinWeight);
  const get = (a: ArrayLike<number>, i: number, n: number) => Array.from({ length: n }, (_, k) => a[i * n + k]);
  const pkey = (i: number) => `${m.position[i * 3].toFixed(6)},${m.position[i * 3 + 1].toFixed(6)},${m.position[i * 3 + 2].toFixed(6)}`;
  const mids = new Map<string, number>();

  const mid = (a: number, b: number): number => {
    const ka = pkey(a), kb = pkey(b);
    // Same geometric edge + same UVs → same vertex; seams (different UVs) get their own vertex
    // at the same position.
    const ua = get(m.uv, a, 2), ub = get(m.uv, b, 2);
    const key = ka < kb ? `${ka}|${kb}|${ua}|${ub}` : `${kb}|${ka}|${ub}|${ua}`;
    const hit = mids.get(key);
    if (hit !== undefined) return hit;
    // Order the curve evaluation by position so both sides of a seam compute the same point.
    const [x, y] = ka < kb ? [a, b] : [b, a];
    const p = curvedMidpoint(get(m.position, x, 3), get(m.normal, x, 3), get(m.position, y, 3), get(m.normal, y, 3));
    const na = get(m.normal, a, 3), nb = get(m.normal, b, 3);
    const n = [na[0] + nb[0], na[1] + nb[1], na[2] + nb[2]];
    const nl = Math.hypot(...n) || 1;
    // Skin: average the two vertices' influences and keep the strongest four.
    const w = new Map<number, number>();
    for (const v of [a, b]) for (let k = 0; k < 4; k++) {
      const j = m.skinIndex[v * 4 + k], wt = m.skinWeight[v * 4 + k] / 2;
      if (wt > 0) w.set(j, (w.get(j) ?? 0) + wt);
    }
    const top = [...w.entries()].sort((p1, p2) => p2[1] - p1[1]).slice(0, 4);
    const total = top.reduce((s, [, x2]) => s + x2, 0) || 1;
    const id = pos.length / 3;
    pos.push(...p);
    nor.push(n[0] / nl, n[1] / nl, n[2] / nl);
    uv.push((ua[0] + ub[0]) / 2, (ua[1] + ub[1]) / 2);
    for (let k = 0; k < 4; k++) {
      si.push(top[k]?.[0] ?? 0);
      sw.push((top[k]?.[1] ?? 0) / total);
    }
    mids.set(key, id);
    return id;
  };

  const index: number[] = [];
  for (let t = 0; t < m.index.length; t += 3) {
    const a = m.index[t], b = m.index[t + 1], c = m.index[t + 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    index.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return {
    position: new Float32Array(pos),
    normal: new Float32Array(nor),
    uv: new Float32Array(uv),
    skinIndex: new Uint16Array(si),
    skinWeight: new Float32Array(sw),
    index: new Uint32Array(index),
  };
}
