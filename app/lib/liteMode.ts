// Lite mode for low-end Android phones, which many wards and families use.
//
// When it is on:
//  - the camera asks for a smaller picture (320x240) and 15 frames a second, and the
//    hand / face reader skips frames that arrive faster than that;
//  - the face camera is used for eye pointing ("Look to choose") and the nurse's short
//    face checks only, not for reading face signs all the time on the Talk screen;
//  - the hand view shows the 2D sensor bars, never the 3D glove.
// The app suggests it on phones with 4 or fewer CPU cores or 3 GB or less memory (as the
// browser reports them); a carer has to approve it. No speed figures are claimed here:
// the gain has not been measured on real phones. Pure functions.

export interface CameraProfile {
  /** Ideal picture size asked of the camera. */
  width: number;
  height: number;
  /** Ideal and maximum frames a second asked of the camera; undefined = camera default. */
  frameRate?: number;
  /** The reader skips frames closer together than this (ms). 0 = read every frame. */
  minFrameIntervalMs: number;
}

export const NORMAL_CAMERA: CameraProfile = { width: 640, height: 480, minFrameIntervalMs: 0 };
export const LITE_CAMERA: CameraProfile = { width: 320, height: 240, frameRate: 15, minFrameIntervalMs: Math.floor(1000 / 15) };

export type FacePurpose = 'eye-pointing' | 'nurse-check' | 'face-signs';

export interface LiteEffects {
  camera: CameraProfile;
  /** Whether the 3D glove view may be shown. */
  glove3d: boolean;
  /** Whether face signs (face camera on the Talk screen) may be started. */
  faceSigns: boolean;
}

export function liteEffects(lite: boolean): LiteEffects {
  return lite ? { camera: LITE_CAMERA, glove3d: false, faceSigns: false } : { camera: NORMAL_CAMERA, glove3d: true, faceSigns: true };
}

/** May the face landmarker start for this purpose? In Lite mode only for eye pointing and nurse checks. */
export function faceCameraAllowed(lite: boolean, purpose: FacePurpose): boolean {
  return purpose !== 'face-signs' || liteEffects(lite).faceSigns;
}

/** getUserMedia video constraints for the profile (front camera). */
export function cameraConstraints(p: CameraProfile): MediaTrackConstraints {
  return {
    facingMode: 'user',
    width: { ideal: p.width },
    height: { ideal: p.height },
    ...(p.frameRate ? { frameRate: { ideal: p.frameRate, max: p.frameRate } } : {}),
  };
}

/** True when a frame at `now` should be read, given the last frame that was read. */
export function frameDue(lastReadAt: number | null, now: number, p: CameraProfile): boolean {
  return lastReadAt == null || p.minFrameIntervalMs <= 0 || now - lastReadAt >= p.minFrameIntervalMs;
}

export interface DeviceHints {
  /** navigator.hardwareConcurrency: logical CPU cores. */
  cores?: number;
  /** navigator.deviceMemory: GB, rounded by the browser (Chrome on Android); missing elsewhere. */
  memoryGb?: number;
}

export const LOW_END_CORES = 4;
export const LOW_END_MEMORY_GB = 3;

const known = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Low-end phone: 4 or fewer cores, or 3 GB or less memory. Unknown values do not count. */
export function isLowEnd(h: DeviceHints): boolean {
  return (known(h.cores) && h.cores <= LOW_END_CORES) || (known(h.memoryGb) && h.memoryGb <= LOW_END_MEMORY_GB);
}

/** Offer Lite mode only on a low-end phone, while it is off and the carer has not answered before. */
export function suggestLite(h: DeviceHints, s: { liteMode: boolean; liteAsked: boolean }): boolean {
  return !s.liteMode && !s.liteAsked && isLowEnd(h);
}

export function readDeviceHints(nav: unknown = globalThis.navigator): DeviceHints {
  const n = (nav ?? {}) as { hardwareConcurrency?: unknown; deviceMemory?: unknown };
  return {
    ...(known(n.hardwareConcurrency) ? { cores: n.hardwareConcurrency } : {}),
    ...(known(n.deviceMemory) ? { memoryGb: n.deviceMemory } : {}),
  };
}
