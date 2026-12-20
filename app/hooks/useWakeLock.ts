'use client';

import { useEffect } from 'react';

type Sentinel = { released: boolean; release: () => Promise<void> };
type WakeNav = Navigator & { wakeLock?: { request: (type: 'screen') => Promise<Sentinel> } };

/**
 * Keeps the screen on while `active` (patient mode or an alarm), where the browser
 * supports the Screen Wake Lock API. The browser drops the lock when the page is hidden,
 * so it is asked for again when the page comes back.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    const nav = navigator as WakeNav;
    if (!active || !nav.wakeLock) return;
    let lock: Sentinel | null = null;
    let gone = false;
    const get = () => {
      if (gone || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      nav.wakeLock!.request('screen').then((l) => {
        if (gone) void l.release().catch(() => {});
        else lock = l;
      }).catch(() => { /* refused (battery saver, not allowed): the app still works */ });
    };
    get();
    document.addEventListener('visibilitychange', get);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', get);
      void lock?.release().catch(() => {});
    };
  }, [active]);
}
