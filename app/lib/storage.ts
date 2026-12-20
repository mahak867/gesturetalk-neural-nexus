// Everything is stored on this device only. Storage can be unavailable
// (private mode, blocked site data), so every access is guarded.

export function load<T>(key: string, fallback: T, validate?: (v: unknown) => v is T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (raw == null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (validate && !validate(parsed)) return fallback;
    return parsed as T;
  } catch {
    return fallback;
  }
}

// Set after "Clear all patient data", so nothing still in memory is written back before the reload.
let writesBlocked = false;
export function blockWrites(): void {
  writesBlocked = true;
}

export function save(key: string, value: unknown): void {
  if (writesBlocked) return;
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked — the app keeps working in memory */
  }
}

export function remove(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    /* ignore */
  }
}
