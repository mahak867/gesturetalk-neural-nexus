'use client';

import { useEffect, useState } from 'react';
import { loadWardLog, WARD_LOG_EVENT, WARD_LOG_KEY, type WardEntry } from '../lib/wardLog';

/** The bedside log, kept fresh when this tab or another tab on the device changes it. */
export function useWardLog(): WardEntry[] {
  const [log, setLog] = useState<WardEntry[]>([]);
  useEffect(() => {
    const read = () => setLog(loadWardLog());
    const onStorage = (e: StorageEvent) => { if (e.key == null || e.key === WARD_LOG_KEY) read(); };
    read();
    window.addEventListener(WARD_LOG_EVENT, read);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(WARD_LOG_EVENT, read);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return log;
}

/** Current time, ticking every `everyMs` (for "waiting 2 min" labels). */
export function useNow(everyMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [everyMs]);
  return now;
}
