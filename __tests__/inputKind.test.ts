import { describe, expect, it } from 'vitest';
import { inputKind, inputMismatch, isProfile, newProfile } from '../app/lib/profiles';
import { demoProfile } from '../app/lib/tour';

describe('which input a person was taught with', () => {
  it('names the input in use', () => {
    expect(inputKind('demo', null)).toBe('glove');
    expect(inputKind('ble', null)).toBe('glove');
    expect(inputKind('camera', 'hand')).toBe('hand');
    expect(inputKind('camera', 'face')).toBe('face');
    expect(inputKind('none', null)).toBeNull();
  });
  it('flags glove-taught signs when the hand camera is on', () => {
    const p = { ...newProfile('A'), calibrated: true, input: 'glove' as const };
    expect(inputMismatch(p, 'hand')).toBe(true);
    expect(inputMismatch(p, 'glove')).toBe(false);
    expect(inputMismatch({ ...p, calibrated: false }, 'hand')).toBe(false);
    expect(inputMismatch({ ...p, input: undefined }, 'hand')).toBe(false);
    expect(inputMismatch(p, null)).toBe(false);
  });
  it('the tour patient is taught with the glove', () => {
    expect(demoProfile().input).toBe('glove');
    expect(isProfile(demoProfile())).toBe(true);
  });
  it('keeps older backups valid and rejects a bad input', () => {
    expect(isProfile(newProfile('A'))).toBe(true);
    expect(isProfile({ ...newProfile('A'), input: 'hand' })).toBe(true);
    expect(isProfile({ ...newProfile('A'), input: 'tentacle' })).toBe(false);
  });
});
