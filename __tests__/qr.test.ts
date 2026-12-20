import { byteCapacity, encodeQr, qrPath, textToQr, type QrCode } from '../app/lib/qr';

const bytes = (s: string) => new TextEncoder().encode(s);

/** Read the 15 format bits around the top-left finder and undo the 0x5412 mask. */
function formatOf(c: QrCode): { ecc: number; mask: number; bchOk: boolean } {
  const m = c.modules;
  let b = 0;
  const bits: boolean[] = [];
  for (let i = 0; i <= 5; i++) bits[i] = m[i][8];
  bits[6] = m[7][8]; bits[7] = m[8][8]; bits[8] = m[8][7];
  for (let i = 9; i < 15; i++) bits[i] = m[8][14 - i];
  bits.forEach((v, i) => { if (v) b |= 1 << i; });
  const raw = b ^ 0x5412;
  const data = raw >>> 10;
  let r = data;
  for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
  return { ecc: data >>> 3, mask: data & 7, bchOk: ((data << 10) | r) === raw };
}

function hasFinder(c: QrCode, x0: number, y0: number): boolean {
  for (let dy = 0; dy < 7; dy++) for (let dx = 0; dx < 7; dx++) {
    const d = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
    if (c.modules[y0 + dy][x0 + dx] !== (d !== 2)) return false;
  }
  return true;
}

describe('QR encoder', () => {
  it('matches the standard byte-mode capacities', () => {
    // ISO/IEC 18004 table 7 (byte mode).
    expect(byteCapacity(1, 'L')).toBe(17);
    expect(byteCapacity(1, 'M')).toBe(14);
    expect(byteCapacity(10, 'L')).toBe(271);
    expect(byteCapacity(10, 'M')).toBe(213);
    expect(byteCapacity(20, 'L')).toBe(858);
    expect(byteCapacity(20, 'M')).toBe(666);
    expect(byteCapacity(40, 'L')).toBe(2953);
    expect(byteCapacity(40, 'M')).toBe(2331);
  });
  it('picks the smallest version that fits', () => {
    expect(encodeQr(bytes('x'.repeat(14)), 'M')!.version).toBe(1);
    expect(encodeQr(bytes('x'.repeat(15)), 'M')!.version).toBe(2);
    expect(encodeQr(bytes('x'.repeat(2332)), 'M')).toBeNull();
  });
  it('draws finders, timing and valid format bits', () => {
    for (const [s, ecc] of [['HELLO', 'M'], ['x'.repeat(400), 'L'], ['bed 14 pain 7/10', 'M']] as const) {
      const c = encodeQr(bytes(s), ecc)!;
      expect(c.size).toBe(c.version * 4 + 17);
      expect(hasFinder(c, 0, 0) && hasFinder(c, c.size - 7, 0) && hasFinder(c, 0, c.size - 7)).toBe(true);
      for (let i = 8; i < c.size - 8; i++) expect(c.modules[6][i]).toBe(i % 2 === 0);
      const f = formatOf(c);
      expect(f.bchOk).toBe(true);
      expect(f.ecc).toBe(ecc === 'L' ? 1 : 0);
      expect(f.mask).toBe(c.mask);
      expect(c.modules[c.size - 8][8]).toBe(true); // dark module
    }
  });
  it('can force a mask and still writes matching format bits', () => {
    for (let mask = 0; mask < 8; mask++) expect(formatOf(encodeQr(bytes('mask test'), 'M', false, mask)!).mask).toBe(mask);
  });
  it('encodes UTF-8 with an ECI header, falls back to L, and cuts very long text', () => {
    const t = textToQr('स्थिति நிலைமை');
    expect(t!.cut).toBe(false);
    expect(t!.code.ecc).toBe('M');
    expect(textToQr('a'.repeat(2500))!.code.ecc).toBe('L');
    const long = textToQr('b'.repeat(5000))!;
    expect(long.cut).toBe(true);
    expect(long.code.version).toBe(40);
  });
  it('renders one square per dark module', () => {
    const c = encodeQr(bytes('hi'), 'M')!;
    const dark = c.modules.flat().filter(Boolean).length;
    expect(qrPath(c).match(/M/g)!.length).toBe(dark);
  });
});
