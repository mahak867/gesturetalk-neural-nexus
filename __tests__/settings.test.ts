import { DEFAULT_SETTINGS, isNight, normalizeSettings, SAMPLE_WARD } from '../app/lib/settings';
import { load, save } from '../app/lib/storage';

describe('settings', () => {
  it('falls back to defaults for garbage', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings('x')).toEqual(DEFAULT_SETTINGS);
  });
  it('clamps numbers and rejects unknown enums', () => {
    const s = normalizeSettings({ scale: 9, dwellMs: -5, lang: 'fr', activation: 'nope', rate: NaN });
    expect(s.scale).toBe(1.6);
    expect(s.dwellMs).toBe(300);
    expect(s.lang).toBe('en');
    expect(s.activation).toBe('release');
    expect(s.rate).toBe(DEFAULT_SETTINGS.rate);
    expect(normalizeSettings({ lang: 'ta' }).lang).toBe('ta');
  });
  it('round-trips through storage and survives corrupt JSON', () => {
    save('k', { a: 1 });
    expect(load('k', null)).toEqual({ a: 1 });
    localStorage.setItem('bad', '{not json');
    expect(load('bad', 'fallback')).toBe('fallback');
    expect(load('k', 'v', (x): x is string => typeof x === 'string')).toBe('v');
  });
});

describe('look-to-choose settings', () => {
  it('defaults to off, dwell, 1 s, 9 dots', () => {
    const s = normalizeSettings({});
    expect([s.gaze, s.gazeSelect, s.gazeDwellMs, s.gazePoints]).toEqual([false, 'dwell', 1000, 9]);
  });
  it('clamps dwell to 0.6–1.5 s and rejects unknown values', () => {
    expect(normalizeSettings({ gazeDwellMs: 100 }).gazeDwellMs).toBe(600);
    expect(normalizeSettings({ gazeDwellMs: 9000 }).gazeDwellMs).toBe(1500);
    expect(normalizeSettings({ gazeSelect: 'wink', gazePoints: 7 }).gazeSelect).toBe('dwell');
    expect(normalizeSettings({ gazePoints: 5 }).gazePoints).toBe(5);
    expect(normalizeSettings({ gazeSelect: 'both', gaze: true })).toMatchObject({ gazeSelect: 'both', gaze: true });
  });
});

describe('ward look and patient bar', () => {
  it('starts with the labelled sample bed and automatic night', () => {
    const s = normalizeSettings({});
    expect(s.wardSample).toBe(true);
    expect(s.ward).toEqual(SAMPLE_WARD);
    expect(s.theme).toBe('auto');
  });
  it('keeps edited bed details and trims overlong ones', () => {
    const s = normalizeSettings({ wardSample: false, ward: { bed: '3', name: 'x'.repeat(99), nurse: 7 } });
    expect(s.wardSample).toBe(false);
    expect(s.ward.bed).toBe('3');
    expect(s.ward.name).toHaveLength(60);
    expect(s.ward.nurse).toBe(SAMPLE_WARD.nurse);
    expect(normalizeSettings({ theme: 'disco' }).theme).toBe('auto');
  });
  it('turns night on automatically from 21:00 to 06:00', () => {
    expect(isNight('auto', new Date(2026, 11, 17, 2, 14))).toBe(true);
    expect(isNight('auto', new Date(2026, 11, 17, 14, 32))).toBe(false);
    expect(isNight('night', new Date(2026, 11, 17, 14, 32))).toBe(true);
    expect(isNight('day', new Date(2026, 11, 17, 2, 14))).toBe(false);
  });

  it('keeps the input watchdog on at 5 min by default and only accepts its listed delays', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ watchdogMin: 5, watchdogNoSubject: false, watchdogSound: true });
    expect(normalizeSettings({ watchdogMin: 2 }).watchdogMin).toBe(2);
    expect(normalizeSettings({ watchdogMin: 0 }).watchdogMin).toBe(0);
    expect(normalizeSettings({ watchdogMin: 3 }).watchdogMin).toBe(5);
    expect(normalizeSettings({ watchdogNoSubject: 'yes', watchdogSound: false })).toMatchObject({ watchdogNoSubject: false, watchdogSound: false });
  });
});
