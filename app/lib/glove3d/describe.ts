// Plain-language description of the hand, for the 3D view's accessible name.

import { FINGERS } from '../sensors';
import type { DirectionSource } from './mapping';

const BENT = 0.6;
const STRAIGHT = 0.3;

function list(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Hand shape in words: "fist", "pointing", or which fingers are straight and bent. */
export function describeShape(bends: readonly number[]): string {
  const bent = bends.map((b) => b >= BENT);
  const straight = bends.map((b) => b <= STRAIGHT);
  const [, i, m, r, p] = bent;
  if (bent.slice(1).every(Boolean) && (bent[0] || bends[0] > STRAIGHT)) return 'fist';
  if (straight.every(Boolean)) return 'open hand';
  if (straight[0] && i && m && r && p) return 'thumb out, fingers curled';
  if (straight[1] && m && r && p) return 'pointing with the index finger';
  if (straight[1] && straight[2] && r && p) return 'index and middle fingers up';
  const s = FINGERS.filter((_, k) => straight[k]);
  const b = FINGERS.filter((_, k) => bent[k]);
  const parts: string[] = [];
  if (s.length) parts.push(`${list(s)} straight`);
  if (b.length) parts.push(`${list(b)} bent`);
  return parts.length ? parts.join('; ') : 'fingers half bent';
}

/** Palm direction in words for a glove reading (IMU "up" in glove axes), or '' if unknown. */
export function describeOrientation(dir: readonly number[] | null, source: DirectionSource): string {
  if (!dir || source !== 'glove') return '';
  const [x, y, z] = dir;
  if (z > 0.75) return 'palm down';
  if (z < -0.75) return 'palm up';
  if (y > 0.75) return 'thumb pointing up';
  if (y < -0.75) return 'thumb pointing down';
  if (x > 0.75) return 'fingers pointing up';
  if (x < -0.75) return 'fingers pointing down';
  return 'wrist turned';
}

/** Full accessible name for the 3D glove. */
export function describeHand(bends: readonly number[] | null, dir: readonly number[] | null, source: DirectionSource): string {
  if (!bends) return '3D glove: waiting for the glove';
  const o = describeOrientation(dir, source);
  return `3D glove: ${describeShape(bends)}${o ? `, ${o}` : ''}`;
}
