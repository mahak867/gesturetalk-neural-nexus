'use client';

import { useEffect, useState } from 'react';

let pending: Promise<boolean> | null = null;

function check(): Promise<boolean> {
  pending ??= fetch('/api/suggest', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : { available: false }))
    .then((j: { available?: unknown }) => j.available === true)
    .catch(() => false);
  return pending;
}

/**
 * Whether the optional local-AI suggestions can work on this server.
 * null while checking. Asked once per page load.
 */
export function useAiAvailable(): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    check().then((a) => live && setAvailable(a));
    return () => {
      live = false;
    };
  }, []);
  return available;
}
