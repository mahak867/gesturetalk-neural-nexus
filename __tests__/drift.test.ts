import { dailySeries, dayKey, daysBetween, forgetSign, isSignLog, logAttempt, pruneLog, signTrend, type DayStat, type SignLog } from '../app/lib/drift';

const DAY = 86_400_000;
const t0 = new Date(2026, 0, 10, 12).getTime(); // noon, local time

/** n attempts a day for `ratios.length` days, each day at the given closeness. */
function history(ratios: number[], n = 5, missesFrom = Infinity): SignLog {
  let log: SignLog = {};
  ratios.forEach((r, d) => {
    for (let i = 0; i < n; i++) log = logAttempt(log, 'yes', r, !(r >= missesFrom), t0 + d * DAY + i * 60_000);
  });
  return log;
}

describe('ability-drift log', () => {
  it('keys attempts by local day and counts them', () => {
    expect(dayKey(t0)).toBe('2026-01-10');
    expect(daysBetween('2026-01-10', '2026-02-01')).toBe(22);
    let log = logAttempt({}, 'yes', 0.3, true, t0);
    log = logAttempt(log, 'yes', 0.5, true, t0 + 1000);
    log = logAttempt(log, 'yes', 1.4, false, t0 + 2000);
    expect(log.yes).toEqual([{ day: '2026-01-10', n: 3, ratioSum: 2.2, misses: 1 }]);
  });
  it('ignores movements nowhere near the sign and bad numbers', () => {
    expect(logAttempt({}, 'yes', 3, false, t0)).toEqual({});
    expect(logAttempt({}, 'yes', NaN, true, t0)).toEqual({});
    expect(logAttempt({}, 'yes', 5, true, t0).yes[0].ratioSum).toBe(2);
  });
  it('keeps only the last 60 days and drops deleted signs', () => {
    const log = history(Array(70).fill(0.3), 1);
    expect(log.yes.length).toBe(60);
    expect(pruneLog({ ...log, gone: [] }, ['yes'])).toEqual({ yes: log.yes });
  });
  it('validates stored logs', () => {
    expect(isSignLog(history([0.3, 0.4]))).toBe(true);
    expect(isSignLog({ yes: [{ day: 'x', n: 1, ratioSum: 1, misses: 0 }] })).toBe(false);
    expect(isSignLog([])).toBe(false);
  });
});

describe('ability-drift trend', () => {
  it('waits for enough days and attempts', () => {
    expect(signTrend(history([0.3, 0.3, 0.3]).yes).status).toBe('not-enough');
    expect(signTrend(history([0.3, 0.3, 0.3, 0.3], 2).yes).status).toBe('not-enough');
  });
  it('is steady when the sign is made the same way', () => {
    const t = signTrend(history([0.32, 0.3, 0.35, 0.31, 0.33, 0.3, 0.34]).yes);
    expect(t.status).toBe('steady');
    expect(Math.abs(t.perWeek)).toBeLessThan(0.1);
  });
  it('flags a sign drifting away from how it was taught', () => {
    const t = signTrend(history([0.3, 0.32, 0.35, 0.4, 0.5, 0.6, 0.65]).yes);
    expect(t.status).toBe('harder');
    expect(t.recent).toBeGreaterThan(t.baseline);
    expect(t.perWeek).toBeGreaterThan(0);
  });
  it('flags a sign that is often refused even without a trend', () => {
    const days: DayStat[] = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'].map((day) => ({ day, n: 5, ratioSum: 3.5, misses: 3 }));
    expect(signTrend(days).status).toBe('harder');
  });
  it('notices when a sign gets easier (e.g. after practice)', () => {
    expect(signTrend(history([0.7, 0.68, 0.7, 0.66, 0.4, 0.35, 0.3]).yes).status).toBe('easier');
  });
  it('makes a sparkline series with gaps for days without attempts', () => {
    const log = history([0.2, 0.4]);
    const s = dailySeries(log.yes, '2026-01-13', 5);
    expect(s).toHaveLength(5);
    expect(s[0]).toBeNull();
    expect(s[1]).toBeCloseTo(0.2);
    expect(s[2]).toBeCloseTo(0.4);
    expect(s[4]).toBeNull();
  });
});

describe('forgetSign', () => {
  it('starts one sign’s trend afresh and leaves the others', () => {
    const log = { a: [{ day: '2026-12-01', n: 2, ratioSum: 1.6, misses: 1 }], b: [{ day: '2026-12-01', n: 1, ratioSum: 0.2, misses: 0 }] };
    expect(forgetSign(log, 'a')).toEqual({ b: log.b });
    expect(forgetSign(log, 'zzz')).toBe(log);
  });
});
