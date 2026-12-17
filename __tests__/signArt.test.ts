import { describe, expect, it } from 'vitest';
import { artElements, signArt } from '../app/lib/signArt';
import { BUILTINS } from '../app/lib/builtinSigns';

describe('sign pictures', () => {
  it('draws every built-in shape with finite coordinates inside the box', () => {
    for (const b of BUILTINS) {
      const els = artElements(b.pose);
      expect(els.length).toBeGreaterThan(5);
      for (const e of els) {
        for (const v of Object.values(e.attrs)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
        const pts = typeof e.attrs.points === 'string' ? e.attrs.points.split(' ').flatMap((p) => p.split(',').map(Number)) : [];
        for (const n of pts) expect(n >= 0 && n <= 100).toBe(true);
      }
    }
  });

  it('gives each built-in sign its own picture', () => {
    const seen = new Set(BUILTINS.map((b) => JSON.stringify(signArt(b.pose))));
    expect(seen.size).toBe(BUILTINS.length);
  });

  it('draws thumb down as thumb up turned over', () => {
    expect(signArt('thumbDown').rotate).toBe(180);
    expect(signArt('thumbDown').parts).toEqual(signArt('thumbUp').parts);
  });
});
