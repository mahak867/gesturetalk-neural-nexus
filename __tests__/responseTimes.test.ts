import { describe, expect, it, beforeEach } from 'vitest';
import { median, openRequests, requestKind, requestsFromLog, responseLine, responseStats, shiftReports, shiftStart } from '../app/lib/responseTimes';
import { buildHandoff } from '../app/lib/handoff';
import { acknowledgeRequests, addWardEntry, loadWardLog, type WardEntry } from '../app/lib/wardLog';

const S = 1000;
const MIN = 60 * S;
const at = (h: number, m = 0, day = 20) => new Date(2026, 11, day, h, m).getTime();
const req = (t: number, need: 'pain' | 'need', waitS?: number, message = need === 'pain' ? 'I have pain (5/10)' : 'I want water'): WardEntry => ({
  kind: 'request', at: t, need, message, ...(waitS != null ? { acknowledgedAt: t + waitS * S } : {}),
});
const alarm = (t: number, waitS?: number, message = 'Help! I need someone now'): WardEntry => ({
  kind: 'alarm', at: t, message, ...(waitS != null ? { acknowledgedAt: t + waitS * S } : {}),
});

describe('requestKind', () => {
  it('spots pain reports and needs in any language, and ignores answers and chat', () => {
    expect(requestKind('I have bad pain in my back (7/10)')).toBe('pain');
    expect(requestKind('I want water')).toBe('need');
    expect(requestKind('मुझे पानी चाहिए')).toBe('need');
    expect(requestKind('எனக்குத் தண்ணீர் வேண்டும்')).toBe('need');
    expect(requestKind('Please call my family')).toBe('need');
    expect(requestKind('Yes')).toBeNull();
    expect(requestKind('Thank you')).toBeNull();
  });
});

describe('median', () => {
  it('handles odd, even and empty lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe('responseStats', () => {
  it('counts requests, median and longest wait, and unanswered', () => {
    const reqs = requestsFromLog([
      alarm(at(9), 30),
      req(at(10), 'need', 90),
      req(at(11), 'pain', 240),
      req(at(12), 'need'),
      alarm(at(12, 30), 60, 'I have very bad pain (8/10)'),
      { kind: 'fatigue', at: at(13), suggestion: 'longer dwell', accepted: true },
    ]);
    const s = responseStats(reqs);
    expect(s.requests).toBe(5);
    expect(s.byKind).toEqual({ help: 1, pain: 2, need: 2 });
    expect(s.acknowledged).toBe(4);
    expect(s.unanswered).toBe(1);
    expect(s.medianWaitMs).toBe(75 * S);
    expect(s.longestWaitMs).toBe(240 * S);
  });

  it('counts an answer stamped before the request as answered but leaves its wait out', () => {
    const s = responseStats([{ at: at(9), kind: 'need', message: 'x', acknowledgedAt: at(9) - MIN }]);
    expect(s).toMatchObject({ acknowledged: 1, unanswered: 0, medianWaitMs: null, longestWaitMs: null });
  });

  it('has no waits when nothing was answered', () => {
    const s = responseStats(requestsFromLog([req(at(9), 'need')]));
    expect(s).toMatchObject({ requests: 1, unanswered: 1, medianWaitMs: null, longestWaitMs: null });
  });
});

describe('shift split', () => {
  it('uses 06-14, 14-22 and 22-06 local blocks', () => {
    expect(shiftStart(at(6))).toBe(at(6));
    expect(shiftStart(at(13, 59))).toBe(at(6));
    expect(shiftStart(at(14))).toBe(at(14));
    expect(shiftStart(at(23))).toBe(at(22));
    expect(shiftStart(at(2))).toBe(at(22, 0, 19));
    expect(shiftStart(at(9), 8)).toBe(at(8));
  });

  it('reports the last three shifts newest first, empty ones included', () => {
    const reqs = requestsFromLog([req(at(23, 0, 19), 'need', 60), req(at(3), 'pain', 300), req(at(9), 'need', 30), req(at(10), 'need')]);
    const r = shiftReports(reqs, at(11));
    expect(r.map((s) => [s.from, s.to])).toEqual([[at(6), at(14)], [at(22, 0, 19), at(6)], [at(14, 0, 19), at(22, 0, 19)]]);
    expect(r[0]).toMatchObject({ requests: 2, unanswered: 1, medianWaitMs: 30 * S, longestWaitMs: 30 * S });
    expect(r[1]).toMatchObject({ requests: 2, unanswered: 0, medianWaitMs: 180 * S, longestWaitMs: 300 * S });
    expect(r[2]).toMatchObject({ requests: 0, unanswered: 0, medianWaitMs: null });
  });
});

describe('handoff line', () => {
  it('reads as one sentence and is skipped when there were no requests', () => {
    const s = responseStats(requestsFromLog([alarm(at(9), 100), req(at(10), 'need', 40), req(at(11), 'need')]));
    expect(responseLine(s)).toBe("Patient requests: 3 (HELP 1, needs 2); median wait to a carer's answer 1 min 10 s, longest 1 min 40 s; 1 not acknowledged on this device.");
    expect(responseLine(responseStats([]))).toBeNull();
  });

  it('appears in the SBAR handoff', () => {
    const h = buildHandoff({ hours: 8, now: at(12), history: [], ward: [req(at(10), 'need', 40)] });
    expect(h.situation.some((l) => l.startsWith('Patient requests: 1 (needs 1)'))).toBe(true);
  });
});

describe('open requests in the ward log', () => {
  beforeEach(() => localStorage.clear());
  it('lists unanswered pain and needs only, and clears them on Seen to', () => {
    addWardEntry(alarm(at(9)));
    addWardEntry(req(at(10), 'need'));
    addWardEntry(req(at(11), 'pain'));
    expect(openRequests(loadWardLog()).map((r) => r.at)).toEqual([at(10), at(11)]);
    acknowledgeRequests([at(10)], at(10, 5));
    expect(openRequests(loadWardLog()).map((r) => r.at)).toEqual([at(11)]);
    const done = loadWardLog().find((e) => e.at === at(10));
    expect(done).toMatchObject({ kind: 'request', acknowledgedAt: at(10, 5) });
  });
});
