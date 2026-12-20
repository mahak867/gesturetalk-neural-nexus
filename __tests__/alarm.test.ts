import { ALARM_ESCALATE_MS, ALARM_REPEAT_MS, alarmLine, alarmStage, alarmStats, formatWait, repeatDue } from '../app/lib/alarm';
import { buildHandoff } from '../app/lib/handoff';
import { acknowledgeAlarms, addWardEntry, loadWardLog, WARD_LOG_KEY, type WardEntry } from '../app/lib/wardLog';

const S = 1000;
const now = new Date(2026, 11, 20, 8, 0).getTime();
const alarm = (at: number, waitS?: number): WardEntry => ({ kind: 'alarm', at, message: 'Help! I need someone now', ...(waitS != null ? { acknowledgedAt: at + waitS * S } : {}) });

describe('HELP alarm escalation', () => {
  it('turns urgent after 2 minutes unanswered', () => {
    expect(alarmStage(now, now + ALARM_ESCALATE_MS - 1)).toBe('normal');
    expect(alarmStage(now, now + ALARM_ESCALATE_MS)).toBe('escalated');
  });

  it('repeats the spoken message every 30 s', () => {
    expect(repeatDue(now, now, now + ALARM_REPEAT_MS - 1)).toBe(false);
    expect(repeatDue(now, now, now + ALARM_REPEAT_MS)).toBe(true);
    expect(repeatDue(now, now + ALARM_REPEAT_MS, now + ALARM_REPEAT_MS + 10 * S)).toBe(false);
    expect(repeatDue(now, now + ALARM_REPEAT_MS, now + 2 * ALARM_REPEAT_MS)).toBe(true);
  });

  it('formats waits', () => {
    expect(formatWait(100 * S)).toBe('1 min 40 s');
    expect(formatWait(45 * S)).toBe('45 s');
    expect(formatWait(180 * S)).toBe('3 min');
  });

  it('summarises raised, answered and the longest wait', () => {
    const s = alarmStats([alarm(now, 20), alarm(now + 60 * S, 100), alarm(now + 600 * S, 150), alarm(now + 900 * S)]);
    expect(s).toEqual({ raised: 4, acknowledged: 3, unanswered: 1, longestWaitMs: 150 * S, medianWaitMs: 100 * S, escalated: 1 });
    expect(alarmLine(s)).toBe('HELP alarm raised 4 times, longest wait 2 min 30 s before a carer answered, median 1 min 40 s, 1 not acknowledged on this device.');
    expect(alarmLine(alarmStats([]))).toBeNull();
  });

  it('shows in the handoff, with a follow-up when HELP waited over 2 minutes', () => {
    const ward = [alarm(now - 3 * 3600_000, 30), alarm(now - 2 * 3600_000, 100), alarm(now - 3600_000, 130)];
    const h = buildHandoff({ hours: 8, now, history: [], ward });
    expect(h.counts.alarms).toBe(3);
    expect(h.situation.join(' ')).toContain('HELP alarm raised 3 times, longest wait 2 min 10 s');
    expect(h.recommendation.join(' ')).toContain('waited 2 min 10 s');
    const quick = buildHandoff({ hours: 8, now, history: [], ward: [alarm(now - 3600_000, 40)] });
    expect(quick.recommendation.join(' ')).not.toContain('waited');
  });

  it('records acknowledgement in the ward log, once', () => {
    localStorage.removeItem(WARD_LOG_KEY);
    addWardEntry(alarm(now));
    addWardEntry(alarm(now + 10 * S));
    addWardEntry({ kind: 'fatigue', at: now, suggestion: 'bigger tiles', accepted: true });
    acknowledgeAlarms([now, now + 10 * S], now + 130 * S, [now]);
    const log = loadWardLog().filter((e) => e.kind === 'alarm');
    expect(log).toEqual([
      { kind: 'alarm', at: now, message: 'Help! I need someone now', acknowledgedAt: now + 130 * S, escalated: true },
      { kind: 'alarm', at: now + 10 * S, message: 'Help! I need someone now', acknowledgedAt: now + 130 * S },
    ]);
    // A second tap does not move the first acknowledgement.
    acknowledgeAlarms([now], now + 500 * S);
    expect(loadWardLog().find((e) => e.kind === 'alarm' && e.at === now)).toMatchObject({ acknowledgedAt: now + 130 * S });
    expect(loadWardLog()).toHaveLength(3);
  });
});
