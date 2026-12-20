// "Clear all patient data on this device". GestureTalk keeps everything in this
// browser's localStorage under keys that start with "gt.", so removing every such key
// removes all of it: people and their recorded sign samples, spoken history, the ability
// log, the ward log (bedside checks, pain cues, HELP alarm times), calibration (false-yes
// calibration turns, eye-pointing calibration), bed and patient details, and settings.
// The app's own files (cached for offline use) hold no patient data and are kept.

import { blockWrites } from './storage';

export const APP_PREFIX = 'gt.';

/** The word the carer types to confirm. */
export const CLEAR_WORD = 'DELETE';

/** What is deleted, for the confirmation screen. Known keys first; anything else with the prefix goes too. */
export const CLEARED_ITEMS: { key: string; what: string }[] = [
  { key: 'gt.profiles', what: 'People and their recorded sign samples' },
  { key: 'gt.activeProfile', what: 'Which person is chosen' },
  { key: 'gt.history', what: 'Message history (everything the patient said)' },
  { key: 'gt.learned', what: 'Learned words for suggestions' },
  { key: 'gt.signLog', what: 'Ability log (how signs change over days)' },
  { key: 'gt.wardLog.v1', what: 'Ward log: attention checks, pain cues, fatigue notes, HELP alarm times' },
  { key: 'gt.conformalTrials', what: 'Calibration turns for the false-yes limit' },
  { key: 'gt.gazeModel.v3', what: 'Eye-pointing calibration' },
  { key: 'gt.settings', what: 'Bed and patient details, and all settings' },
  { key: 'gt.consent.v1', what: 'The consent record (who agreed, when, to which notice)' },
];

type KeyStore = Pick<Storage, 'length' | 'key' | 'removeItem'>;

/** Keys of this app in the store. */
export function appKeys(store: Pick<Storage, 'length' | 'key'>): string[] {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && k.startsWith(APP_PREFIX)) keys.push(k);
  }
  return keys;
}

/** True when the typed confirmation matches (case and surrounding spaces ignored). */
export function confirmMatches(typed: string): boolean {
  return typed.trim().toUpperCase() === CLEAR_WORD;
}

/**
 * Delete every GestureTalk key and stop further writes until the page reloads.
 * Returns the keys removed. Pass the store in tests; defaults to localStorage.
 */
export function clearPatientData(store: KeyStore | undefined = globalThis.localStorage): string[] {
  blockWrites();
  if (!store) return [];
  const keys = appKeys(store);
  keys.forEach((k) => {
    try {
      store.removeItem(k);
    } catch {
      /* blocked storage: nothing stored to remove */
    }
  });
  return keys;
}
