import { buildHandoff, clock, handoffText, HANDOFF_NOTE, painLevel } from '../app/lib/handoff';
import { logAttempt, type SignLog } from '../app/lib/drift';
import type { WardEntry } from '../app/lib/wardLog';

const H = 3600_000;
const now = new Date(2026, 11, 20, 8, 0).getTime();
const bed = { unit: 'Neuro ICU', bed: '14', name: 'Ravi', age: '67', notes: 'Stroke, left side weak', nurse: 'Priya' };

describe('shift handoff (SBAR)', () => {
  it('reads pain levels from spoken reports', () => {
    expect(painLevel('I have bad pain in my back (7/10)')).toBe(7);
    expect(painLevel('मुझे दर्द है (4/10)')).toBe(4);
    expect(painLevel('Water please')).toBeNull();
    expect(painLevel('(11/10)')).toBeNull();
  });

  it('keeps only the chosen period and sorts out HELP, pain and messages', () => {
    const history = [
      { text: 'Water please', at: now - 1 * H },
      { text: 'Water please', at: now - 2 * H },
      { text: 'Help! I need someone now', at: now - 3 * H, urgent: true },
      { text: 'I have bad pain in my back (7/10)', at: now - 4 * H, urgent: true },
      { text: 'I have a little pain in my back (2/10)', at: now - 6 * H },
      { text: 'Old message', at: now - 20 * H },
    ];
    const h8 = buildHandoff({ hours: 8, now, history, ward: [], bed });
    expect(h8.counts).toMatchObject({ said: 5, help: 1, pain: 2 });
    expect(h8.situation[0]).toContain('bed 14');
    expect(h8.situation.join(' ')).toContain(`HELP called at ${clock(now - 3 * H)}`);
    expect(h8.situation.join(' ')).toContain('Worst pain reported: 7/10');
    expect(h8.assessment.join(' ')).toContain('Pain reports rising: 2 -> 7');
    expect(h8.background.join(' ')).toContain('"Water please" x2');
    expect(h8.recommendation.join(' ')).toContain('Reassess pain');
    expect(buildHandoff({ hours: 24, now, history, ward: [] }).counts.said).toBe(6);
  });

  it('includes bedside checks, pain cues and fatigue from the ward log', () => {
    const ward: WardEntry[] = [
      { kind: 'attention', at: now - 2 * H, errors: 4, unclear: 1, positive: true },
      { kind: 'pain-cue', at: now - 1 * H, level: 6, confirmed: 'yes' },
      { kind: 'pain-cue', at: now - 30 * H, level: 9, confirmed: 'yes' },
      { kind: 'fatigue', at: now - 0.5 * H, suggestion: 'bigger tiles', accepted: true },
    ];
    const h = buildHandoff({ hours: 12, now, history: [], ward });
    const a = h.assessment.join(' ');
    expect(a).toContain('inattention screen positive');
    expect(a).toContain('not a delirium diagnosis');
    expect(a).toContain('highest cue 6/10');
    expect(a).toContain('bigger tiles');
    const r = h.recommendation.join(' ');
    expect(r).toContain('CAM-ICU');
    expect(r).toContain('Ask about pain directly');
    expect(r).toContain('Keep the easier settings');
    expect(r).toContain("within the patient's reach");
  });

  it('flags signs getting harder over days, by name', () => {
    let log: SignLog = {};
    const day = 86_400_000;
    [0.2, 0.2, 0.25, 0.6, 0.7, 0.8].forEach((r, d) => {
      for (let i = 0; i < 4; i++) log = logAttempt(log, 's1', r, true, now - (6 - d) * day + i * 1000);
    });
    const h = buildHandoff({ hours: 12, now, history: [], ward: [], signLog: log, signNames: { s1: 'water' } });
    expect(h.counts.harderSigns).toBe(1);
    expect(h.assessment.join(' ')).toContain('getting harder to make (over days): water');
    expect(h.recommendation.join(' ')).toContain('re-record water');
  });

  it('says when nothing was recorded, and the text has all four headings and the note', () => {
    const h = buildHandoff({ hours: 8, now, history: [], ward: [] });
    expect(h.assessment[0]).toContain('No bedside checks');
    const t = handoffText(h);
    for (const w of ['S - Situation / स्थिति / நிலைமை', 'B - Background', 'A - Assessment', 'R - Recommendation']) expect(t).toContain(w);
    expect(t.trim().endsWith(HANDOFF_NOTE)).toBe(true);
    expect(handoffText(h, { localHeadings: false })).not.toMatch(/[^\x00-\x7f]/);
  });
});
