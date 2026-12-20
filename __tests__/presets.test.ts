import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS, normalizeSettings, PATIENT_TYPES, type Settings } from '../app/lib/settings';
import {
  applyPreset, getPreset, isPresetUndo, PRESET_KEYS, PRESETS, presetChanges, presetEdited,
  settingLabel, settingValue, undoPreset,
} from '../app/lib/presets';
import { LANGS } from '../app/lib/vocab';

const DEVANAGARI = /[\u0900-\u097F]/;
const TAMIL = /[\u0B80-\u0BFF]/;

/** A carer's own settings, far from every preset, plus personal details that must never change. */
const custom: Settings = normalizeSettings({
  ...DEFAULT_SETTINGS,
  lang: 'ta', voiceURI: 'v1', patientName: 'Ravi', falseYes: 0.1, theme: 'night', scanning: true,
  scale: 0.9, activation: 'tap', dwellMs: 2000, debounceMs: 100, strictness: 1.5, learnFromUse: false,
  gaze: true, gazeDwellMs: 700, lookHalves: false, listen: false, watchdogMin: 10, startTab: 'boards', startBoard: 'type',
});

describe('patient-type presets', () => {
  it('has one preset for every patient type except custom', () => {
    expect(PRESETS.map((p) => p.id).sort()).toEqual(PATIENT_TYPES.filter((t) => t !== 'custom').sort());
  });

  it.each(PRESETS.map((p) => [p.id, p] as const))('%s maps to valid settings', (_, p) => {
    expect(Object.keys(p.values).sort()).toEqual([...PRESET_KEYS].sort());
    const { next } = applyPreset(DEFAULT_SETTINGS, p.id);
    // Every value is already within the settings' own limits: normalising changes nothing.
    expect(normalizeSettings(next)).toEqual(next);
    for (const k of PRESET_KEYS) expect(next[k]).toBe(p.values[k]);
    expect(next.patientType).toBe(p.id);
    // Safety: a preset never turns off the input warning.
    expect(p.values.watchdogMin).toBeGreaterThan(0);
  });

  it('changes only preset settings, never personal or safety-limit ones', () => {
    for (const p of PRESETS) {
      const { next } = applyPreset(custom, p.id);
      for (const k of Object.keys(custom) as (keyof Settings)[]) {
        if (!(PRESET_KEYS as string[]).includes(k) && k !== 'patientType') expect(next[k], `${p.id}.${k}`).toEqual(custom[k]);
      }
    }
  });

  it('applying then undoing restores the settings exactly', () => {
    for (const p of PRESETS) {
      for (const start of [DEFAULT_SETTINGS, custom]) {
        const { next, undo } = applyPreset(start, p.id);
        expect(undoPreset(next, undo)).toEqual(start);
      }
    }
  });

  it('undo after switching presets goes back to the one before', () => {
    const a = applyPreset(custom, 'stroke');
    const b = applyPreset(a.next, 'als');
    expect(undoPreset(b.next, b.undo)).toEqual(a.next);
    expect(undoPreset(b.next, b.undo).patientType).toBe('stroke');
  });

  it('undo keeps settings that the preset does not touch', () => {
    const { next, undo } = applyPreset(custom, 'post-op');
    const later = { ...next, lang: 'hi' as const, rate: 1.2 };
    const back = undoPreset(later, undo);
    expect(back.lang).toBe('hi');
    expect(back.rate).toBe(1.2);
    expect(back.scale).toBe(custom.scale);
  });

  it('previews exactly what would change', () => {
    const changes = presetChanges(DEFAULT_SETTINGS, 'post-op');
    expect(changes.map((c) => c.key)).toContain('startTab');
    expect(changes.find((c) => c.key === 'startBoard')).toEqual({ key: 'startBoard', from: 'needs', to: 'pain' });
    for (const c of changes) expect(c.from).not.toEqual(c.to);
    expect(presetChanges(applyPreset(DEFAULT_SETTINGS, 'post-op').next, 'post-op')).toEqual([]);
  });

  it('fits each patient type as asked', () => {
    const v = (id: Parameters<typeof getPreset>[0]) => getPreset(id).values;
    expect(v('als').gaze).toBe(true);
    expect(v('als').startTab).toBe('look');
    expect(v('als').gazeDwellMs).toBeGreaterThan(DEFAULT_SETTINGS.gazeDwellMs);
    expect(v('als').dwellMs).toBeGreaterThan(DEFAULT_SETTINGS.dwellMs);
    expect(v('als').learnFromUse).toBe(true);
    expect(v('post-op').startBoard).toBe('pain');
    expect(v('stroke').startTab).toBe('talk'); // big Yes / No first
    expect(v('stroke').scale).toBeGreaterThan(1);
    expect(v('child').scale).toBe(1.6);
    expect(v('child').startTab).toBe('look'); // five big picture tiles a page
    expect(v('icu-vent').watchdogMin).toBeLessThanOrEqual(DEFAULT_SETTINGS.watchdogMin);
    expect(v('home').listen).toBe(true);
  });

  it('notices a preset edited by hand, but not custom', () => {
    const { next } = applyPreset(DEFAULT_SETTINGS, 'child');
    expect(presetEdited(next)).toBe(false);
    expect(presetEdited({ ...next, scale: 1 })).toBe(true);
    expect(presetEdited({ ...DEFAULT_SETTINGS, scale: 1.5 })).toBe(false);
  });

  it('checks a stored undo snapshot', () => {
    expect(isPresetUndo(applyPreset(custom, 'home').undo)).toBe(true);
    expect(isPresetUndo({ lang: 'en' })).toBe(false);
    expect(isPresetUndo(null)).toBe(false);
    expect(isPresetUndo([1])).toBe(false);
  });

  it('keeps old stored settings working and rejects unknown values', () => {
    const s = normalizeSettings({ patientType: 'nope', startTab: 'ward', startBoard: 'x' });
    expect(s.patientType).toBe('custom');
    expect(s.startTab).toBe('talk');
    expect(s.startBoard).toBe('needs');
    expect(normalizeSettings({ patientType: 'als', startTab: 'look', startBoard: 'pain' })).toMatchObject({ patientType: 'als', startTab: 'look', startBoard: 'pain' });
  });

  it('has English, Hindi and Tamil words for every name, summary, note, setting and value', () => {
    for (const p of PRESETS) {
      for (const t of [p.name, p.summary, ...(p.note ? [p.note] : [])]) {
        expect(t.en.length).toBeGreaterThan(0);
        expect(t.hi).toMatch(DEVANAGARI);
        expect(t.ta).toMatch(TAMIL);
      }
      for (const k of PRESET_KEYS) {
        for (const l of LANGS) {
          expect(settingLabel(k, l.id)).not.toBe('');
          expect(settingValue(k, p.values[k], l.id)).not.toBe('');
        }
        expect(settingLabel(k, 'hi')).toMatch(DEVANAGARI);
        expect(settingLabel(k, 'ta')).toMatch(TAMIL);
      }
    }
    expect(settingValue('scale', 1.4, 'en')).toBe('140%');
    expect(settingValue('watchdogMin', 2, 'en')).toBe('2 min');
    expect(settingValue('gazeDwellMs', 1300, 'en')).toBe('1.3 s');
    expect(settingValue('gaze', true, 'hi')).toBe('चालू');
  });
});
