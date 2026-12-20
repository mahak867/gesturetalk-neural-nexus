import {
  CONSENT_KEY,
  NOTICE,
  NOTICE_VERSION,
  RELATIONSHIPS,
  RELATIONSHIP_WORDS,
  consentCurrent,
  describeConsent,
  exportAllData,
  exportFileName,
  isConsent,
  makeConsent,
  MAX_NAME,
  withdrawConsent,
  type Relationship,
} from '../app/lib/consent';
import { CLEARED_ITEMS, appKeys } from '../app/lib/privacy';
import { load, save } from '../app/lib/storage';

const AT = Date.UTC(2026, 11, 20, 4, 30);

describe('consent record', () => {
  it('records the patient’s own yes with time, notice version and language', () => {
    const c = makeConsent({ by: 'patient', lang: 'ta' }, AT);
    expect(c).toEqual({ by: 'patient', at: AT, notice: NOTICE_VERSION, lang: 'ta' });
    expect(consentCurrent(c)).toBe(true);
  });

  it('records a nominee with relationship and an optional, tidied name', () => {
    const c = makeConsent({ by: 'nominee', relationship: 'spouse', name: '  Ravi   Kumar ', lang: 'hi' }, AT);
    expect(c).toMatchObject({ by: 'nominee', relationship: 'spouse', name: 'Ravi Kumar', at: AT, notice: NOTICE_VERSION, lang: 'hi' });
    const noName = makeConsent({ by: 'nominee', relationship: 'guardian', name: '   ', lang: 'en' }, AT);
    expect('name' in noName).toBe(false);
    expect(makeConsent({ by: 'nominee', relationship: 'other', name: 'x'.repeat(200), lang: 'en' }, AT).name).toHaveLength(MAX_NAME);
  });

  it('refuses a nominee without a relationship', () => {
    expect(() => makeConsent({ by: 'nominee', relationship: '' as Relationship, lang: 'en' }, AT)).toThrow();
  });

  it('validates stored records and asks again when the notice changes', () => {
    expect(isConsent(null)).toBe(false);
    expect(isConsent({ by: 'patient', at: 'x', notice: '1', lang: 'en' })).toBe(false);
    expect(isConsent({ by: 'nominee', at: AT, notice: '1', lang: 'en' })).toBe(false);
    expect(isConsent({ by: 'nominee', relationship: 'parent', at: AT, notice: '1', lang: 'fr' })).toBe(false);
    expect(isConsent({ by: 'nominee', relationship: 'parent', at: AT, notice: '1', lang: 'en' })).toBe(true);
    expect(consentCurrent({ by: 'patient', at: AT, notice: '0', lang: 'en' })).toBe(false);
  });

  it('describes who agreed for Settings', () => {
    expect(describeConsent(makeConsent({ by: 'patient', lang: 'en' }, AT))).toMatch(/^The patient, .*2026.*notice v1$/);
    expect(describeConsent(makeConsent({ by: 'nominee', relationship: 'child', name: 'Meena', lang: 'en' }, AT))).toMatch(/^Son or daughter \(Meena\), on the patient’s behalf/);
  });

  it('has the notice and every relationship in English, Hindi and Tamil', () => {
    for (const w of [NOTICE.title, NOTICE.voluntary, ...NOTICE.points, ...RELATIONSHIPS.map((r) => RELATIONSHIP_WORDS[r])]) {
      expect(w.en.trim()).not.toBe('');
      expect(w.hi).toMatch(/[\u0900-\u097F]/);
      expect(w.ta).toMatch(/[\u0B80-\u0BFF]/);
    }
    // The notice covers what is kept, where, why, the optional extras, the user's choices and whom to ask.
    expect(NOTICE.points).toHaveLength(6);
  });
});

describe('export and withdraw', () => {
  beforeEach(() => localStorage.clear());

  it('exports every GestureTalk key, parsed, and nothing from other apps', () => {
    localStorage.setItem('gt.history', JSON.stringify([{ text: 'water', at: 1 }]));
    localStorage.setItem(CONSENT_KEY, JSON.stringify(makeConsent({ by: 'patient', lang: 'en' }, AT)));
    localStorage.setItem('gt.raw', 'not json');
    localStorage.setItem('other.app', 'secret');
    const out = exportAllData(localStorage, AT);
    expect(out.app).toBe('GestureTalk');
    expect(out.exportedAt).toBe('2026-12-20T04:30:00.000Z');
    expect(Object.keys(out.data)).toEqual([CONSENT_KEY, 'gt.history', 'gt.raw']);
    expect(out.data['gt.history']).toEqual([{ text: 'water', at: 1 }]);
    expect(out.data['gt.raw']).toBe('not json');
    expect(JSON.stringify(out)).not.toContain('secret');
    expect(exportFileName(AT)).toBe('gesturetalk-patient-data-2026-12-20.json');
  });

  it('exports an empty object when storage is unavailable', () => {
    expect(exportAllData(undefined, AT).data).toEqual({});
  });

  it('withdrawing erases everything, the consent record too, so consent is asked again', () => {
    localStorage.setItem(CONSENT_KEY, JSON.stringify(makeConsent({ by: 'patient', lang: 'en' }, AT)));
    localStorage.setItem('gt.profiles', '[]');
    localStorage.setItem('other.app', 'keep');
    const removed = withdrawConsent(localStorage);
    expect(removed).toContain(CONSENT_KEY);
    expect(appKeys(localStorage)).toEqual([]);
    expect(localStorage.getItem('other.app')).toBe('keep');
    expect(consentCurrent(load(CONSENT_KEY, null))).toBe(false);
    save(CONSENT_KEY, makeConsent({ by: 'patient', lang: 'en' }, AT));
    expect(localStorage.getItem(CONSENT_KEY)).toBeNull(); // writes blocked until reload
  });

  it('lists the consent record among what "Clear all" deletes', () => {
    expect(CLEARED_ITEMS.map((x) => x.key)).toContain(CONSENT_KEY);
  });
});
