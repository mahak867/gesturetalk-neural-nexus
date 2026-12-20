import { describe, expect, it } from 'vitest';
import {
  cameraConstraints, faceCameraAllowed, frameDue, isLowEnd, liteEffects, LITE_CAMERA, NORMAL_CAMERA, readDeviceHints, suggestLite,
} from '../app/lib/liteMode';
import { DEFAULT_SETTINGS, normalizeSettings } from '../app/lib/settings';

describe('Lite mode settings mapping', () => {
  it('normal mode keeps the 640x480 camera, face signs and the 3D glove', () => {
    expect(liteEffects(false)).toEqual({ camera: NORMAL_CAMERA, glove3d: true, faceSigns: true });
    expect(cameraConstraints(NORMAL_CAMERA)).toEqual({ facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } });
  });

  it('lite mode asks for 320x240 at 15 fps, drops face signs and the 3D glove', () => {
    const e = liteEffects(true);
    expect(e).toEqual({ camera: LITE_CAMERA, glove3d: false, faceSigns: false });
    expect(cameraConstraints(e.camera)).toEqual({ facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 15 } });
  });

  it('runs the face camera in lite mode only for eye pointing and nurse checks', () => {
    expect(faceCameraAllowed(true, 'eye-pointing')).toBe(true);
    expect(faceCameraAllowed(true, 'nurse-check')).toBe(true);
    expect(faceCameraAllowed(true, 'face-signs')).toBe(false);
    expect(faceCameraAllowed(false, 'face-signs')).toBe(true);
  });

  it('skips frames that come faster than 15 a second in lite mode only', () => {
    expect(frameDue(null, 0, LITE_CAMERA)).toBe(true);
    expect(frameDue(1000, 1033, LITE_CAMERA)).toBe(false);
    expect(frameDue(1000, 1066, LITE_CAMERA)).toBe(true);
    expect(frameDue(1000, 1001, NORMAL_CAMERA)).toBe(true);
  });

  it('is off by default and survives storage', () => {
    expect(DEFAULT_SETTINGS.liteMode).toBe(false);
    expect(normalizeSettings({ liteMode: true, liteAsked: true })).toMatchObject({ liteMode: true, liteAsked: true });
    expect(normalizeSettings({ liteMode: 'yes' })).toMatchObject({ liteMode: false, liteAsked: false });
  });
});

describe('Lite mode suggestion', () => {
  const fresh = { liteMode: false, liteAsked: false };
  it('suggests on 4 or fewer cores or 3 GB or less memory', () => {
    expect(isLowEnd({ cores: 4, memoryGb: 8 })).toBe(true);
    expect(isLowEnd({ cores: 8, memoryGb: 3 })).toBe(true);
    expect(isLowEnd({ cores: 8, memoryGb: 2 })).toBe(true);
    expect(isLowEnd({ cores: 6, memoryGb: 4 })).toBe(false);
    expect(isLowEnd({ cores: 8 })).toBe(false);
    expect(isLowEnd({})).toBe(false);
  });

  it('asks only once, and not when it is already on', () => {
    expect(suggestLite({ cores: 4 }, fresh)).toBe(true);
    expect(suggestLite({ cores: 4 }, { liteMode: false, liteAsked: true })).toBe(false);
    expect(suggestLite({ cores: 4 }, { liteMode: true, liteAsked: false })).toBe(false);
    expect(suggestLite({ cores: 8, memoryGb: 8 }, fresh)).toBe(false);
  });

  it('reads the browser hints and ignores missing or bad values', () => {
    expect(readDeviceHints({ hardwareConcurrency: 4, deviceMemory: 2 })).toEqual({ cores: 4, memoryGb: 2 });
    expect(readDeviceHints({ hardwareConcurrency: 8 })).toEqual({ cores: 8 });
    expect(readDeviceHints({ hardwareConcurrency: 0, deviceMemory: 'x' })).toEqual({});
    expect(readDeviceHints(undefined)).toBeTypeOf('object');
  });
});
