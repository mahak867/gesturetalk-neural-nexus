import { assessFatigue, shouldOffer, trimSamples, type FatigueSample } from '../app/lib/fatigue';

const MIN = 60_000;
const now = 10_000_000;

/** n samples spread over [fromMin, toMin) minutes before now. */
function gaze(n: number, fromMin: number, toMin: number, error: number, ms: number): FatigueSample[] {
  return Array.from({ length: n }, (_, i) => ({ kind: 'gaze' as const, at: now - (fromMin - ((fromMin - toMin) * i) / n) * MIN, error, ms }));
}
function signs(n: number, fromMin: number, toMin: number, ratio: number, missEvery = 0): FatigueSample[] {
  return Array.from({ length: n }, (_, i) => ({ kind: 'sign' as const, at: now - (fromMin - ((fromMin - toMin) * i) / n) * MIN, ratio, accepted: !(missEvery && i % missEvery === 0) }));
}

describe('within-day fatigue', () => {
  it('needs enough samples on both sides', () => {
    const r = assessFatigue([...gaze(3, 40, 20, 0.02, 1100), ...gaze(10, 14, 0, 0.08, 1100)], now);
    expect(r.gazeError).toBeNull();
    expect(r.suggestion).toBeNull();
  });
  it('steady use suggests nothing', () => {
    const r = assessFatigue([...gaze(10, 40, 16, 0.03, 1200), ...gaze(10, 14, 0, 0.032, 1250), ...signs(8, 40, 16, 0.4), ...signs(8, 14, 0, 0.42)], now);
    expect(r.suggestion).toBeNull();
    expect(r.reasons).toEqual([]);
  });
  it('rising gaze error suggests bigger tiles', () => {
    const r = assessFatigue([...gaze(10, 40, 16, 0.03, 1200), ...gaze(10, 14, 0, 0.06, 1250)], now);
    expect(r.gazeError?.worse).toBe(true);
    expect(r.suggestion).toBe('bigger tiles');
    expect(r.reasons[0]).toContain('less accurate');
  });
  it('slower choosing alone suggests a longer dwell', () => {
    const r = assessFatigue([...gaze(10, 40, 16, 0.03, 1200), ...gaze(10, 14, 0, 0.03, 2000)], now);
    expect(r.suggestion).toBe('longer dwell');
  });
  it('more refused or less close signs suggest yes/no halves, as do two gaze signals together', () => {
    expect(assessFatigue([...signs(8, 40, 16, 0.4), ...signs(8, 14, 0, 0.7)], now).suggestion).toBe('yes/no halves');
    expect(assessFatigue([...signs(8, 40, 16, 0.4), ...signs(8, 14, 0, 0.4, 2)], now).signMisses?.worse).toBe(true);
    expect(assessFatigue([...gaze(10, 40, 16, 0.03, 1200), ...gaze(10, 14, 0, 0.07, 2200)], now).suggestion).toBe('yes/no halves');
  });
  it('ignores samples outside the window and movements nowhere near a sign', () => {
    const r = assessFatigue([...gaze(10, 120, 60, 0.01, 500), ...gaze(10, 40, 16, 0.03, 1200), ...gaze(10, 14, 0, 0.03, 1200)], now);
    expect(r.suggestion).toBeNull();
    const s = assessFatigue([...signs(8, 40, 16, 0.4), ...signs(8, 14, 0, 0.4), ...signs(8, 14, 0, 3, 1)], now);
    expect(s.signMisses?.nRecent).toBe(8);
    expect(s.suggestion).toBeNull();
  });
  it('respects a carer answer for 30 minutes and trims old samples', () => {
    expect(shouldOffer('bigger tiles', {}, now)).toBe(true);
    expect(shouldOffer('bigger tiles', { 'bigger tiles': now - 10 * MIN }, now)).toBe(false);
    expect(shouldOffer('bigger tiles', { 'bigger tiles': now - 31 * MIN }, now)).toBe(true);
    expect(shouldOffer(null, {}, now)).toBe(false);
    expect(trimSamples(gaze(10, 90, 0, 0.03, 1000), now).every((x) => x.at >= now - 60 * MIN)).toBe(true);
  });
});

describe('binary halves', () => {
  it('splits choices into two halves, the first taking the extra one', async () => {
    const { halves } = await import('../app/components/LookHalves');
    expect(halves([1, 2, 3, 4, 5])).toEqual([[1, 2, 3], [4, 5]]);
    expect(halves([1])).toEqual([[1], []]);
    // 25 Look tiles reach one choice in at most 5 picks.
    let pool = Array.from({ length: 25 }, (_, i) => i), picks = 0;
    while (pool.length > 1) { pool = halves(pool)[0]; picks++; }
    expect(picks).toBe(5);
  });
  it('the setting is off unless saved as true', async () => {
    const { normalizeSettings } = await import('../app/lib/settings');
    expect(normalizeSettings({}).lookHalves).toBe(false);
    expect(normalizeSettings({ lookHalves: true }).lookHalves).toBe(true);
    expect(normalizeSettings({ lookHalves: 'yes' }).lookHalves).toBe(false);
  });
});
