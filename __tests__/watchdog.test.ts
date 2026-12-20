import {
  activeReasons,
  FAULT_GRACE_MS,
  forText,
  FROZEN_MS,
  REASON_TEXT,
  SOUND_AFTER_MS,
  SOUND_EVERY_MS,
  stepWatchdog,
  type Signals,
  type WatchdogOptions,
  type WatchState,
} from '../app/lib/watchdog';

const MIN = 60_000;
const t0 = 1_000_000;
const opts: WatchdogOptions = { minutes: 5, warnNoSubject: false, sound: true };

/** A working hand camera: frames arriving, hand seen just now. */
const ok = (now: number, over: Partial<Signals> = {}): Signals => ({
  live: true,
  kind: 'hand-camera',
  lastFrameAt: now,
  lastSeenAt: now,
  permissionDenied: false,
  deviceLost: false,
  reconnecting: false,
  hiddenSince: null,
  battery: null,
  gloveBattery: null,
  ...over,
});

/** Run the watchdog once a second from `from` to `to`, with signals from `sig`. */
function run(sig: (now: number) => Signals, from: number, to: number, o = opts) {
  let state: WatchState = {};
  let lastSound: number | null = null;
  let r = stepWatchdog(state, sig(from), from, o, lastSound);
  const sounds: number[] = [];
  for (let now = from; now <= to; now += 1000) {
    r = stepWatchdog(state, sig(now), now, o, lastSound);
    state = r.state;
    if (r.sound) { lastSound = now; sounds.push(now); }
  }
  return { r, sounds };
}

describe('input watchdog', () => {
  it('stays quiet while the input works', () => {
    expect(run((n) => ok(n), t0, t0 + 20 * MIN).r.alert).toBeNull();
  });

  it('does nothing when off or when no live input is running', () => {
    const frozen = (n: number) => ok(n, { lastFrameAt: t0 });
    expect(run(frozen, t0, t0 + 30 * MIN, { ...opts, minutes: 0 }).r.alert).toBeNull();
    expect(run((n) => ({ ...frozen(n), live: false }), t0, t0 + 30 * MIN).r.alert).toBeNull();
  });

  it('warns about a frozen camera only after the chosen delay, with how long it has lasted', () => {
    const frozen = (n: number) => ok(n, { lastFrameAt: t0, lastSeenAt: t0 });
    expect(run(frozen, t0, t0 + 5 * MIN - 2000).r.alert).toBeNull();
    const { r } = run(frozen, t0, t0 + 6 * MIN);
    expect(r.alert).toMatchObject({ reason: 'frozen', kind: 'device', since: t0 });
    expect(r.alert!.forMs).toBe(6 * MIN);
  });

  it('a short freeze under FROZEN_MS is not a freeze at all', () => {
    expect(activeReasons(ok(t0 + FROZEN_MS - 1, { lastFrameAt: t0 }), t0 + FROZEN_MS - 1).frozen).toBeUndefined();
    expect(activeReasons(ok(t0 + FROZEN_MS, { lastFrameAt: t0 }), t0 + FROZEN_MS).frozen).toBe(t0);
  });

  it('a resting patient with the hand out of view does not warn unless the carer turned it on', () => {
    const resting = (n: number) => ok(n, { lastSeenAt: t0 });
    expect(run(resting, t0, t0 + 60 * MIN).r.alert).toBeNull();
    const { r } = run(resting, t0, t0 + 6 * MIN, { ...opts, warnNoSubject: true });
    expect(r.alert).toMatchObject({ reason: 'no-subject', kind: 'no-subject', since: t0 });
  });

  it('a glove at rest never counts as "no hand"', () => {
    const glove = (n: number) => ok(n, { kind: 'glove', lastSeenAt: n });
    expect(run(glove, t0, t0 + 30 * MIN, { ...opts, warnNoSubject: true }).r.alert).toBeNull();
  });

  it('definite faults (permission off, glove gone) show after a short grace, whatever the delay', () => {
    const denied = (n: number) => ok(n, { permissionDenied: true });
    expect(run(denied, t0, t0 + FAULT_GRACE_MS - 1000, { ...opts, minutes: 10 }).r.alert).toBeNull();
    expect(run(denied, t0, t0 + FAULT_GRACE_MS, { ...opts, minutes: 10 }).r.alert?.reason).toBe('permission');
    const gone = (n: number) => ok(n, { kind: 'glove', deviceLost: true, lastFrameAt: t0 });
    const { r } = run(gone, t0, t0 + MIN);
    expect(r.alert?.reason).toBe('device-lost');
    // A lost device is not also reported as frozen.
    expect(r.alert?.all).not.toContain('frozen');
  });

  it('a glove that keeps reconnecting warns after the delay', () => {
    const rec = (n: number) => ok(n, { kind: 'glove', reconnecting: true, lastFrameAt: t0 });
    expect(run(rec, t0, t0 + 2 * MIN - 1000, { ...opts, minutes: 2 }).r.alert).toBeNull();
    expect(run(rec, t0, t0 + 2 * MIN, { ...opts, minutes: 2 }).r.alert?.reason).toBe('reconnecting');
  });

  it('a hidden tab counts from when it was hidden, and is not also called frozen', () => {
    const hid = (n: number) => ok(n, { hiddenSince: t0, lastFrameAt: t0 });
    const { r } = run(hid, t0 + 2 * MIN, t0 + 5 * MIN);
    expect(r.alert).toMatchObject({ reason: 'hidden', since: t0 });
    expect(r.alert!.all).toEqual(['hidden']);
  });

  it('low battery (not charging) on the device or the glove', () => {
    expect(activeReasons(ok(t0, { battery: { level: 0.1, charging: false } }), t0).battery).toBeDefined();
    expect(activeReasons(ok(t0, { battery: { level: 0.1, charging: true } }), t0).battery).toBeUndefined();
    expect(activeReasons(ok(t0, { kind: 'glove', gloveBattery: 12 }), t0).battery).toBeDefined();
    expect(activeReasons(ok(t0, { kind: 'glove', gloveBattery: 40 }), t0).battery).toBeUndefined();
  });

  it('puts the most important problem first', () => {
    const both = (n: number) => ok(n, { battery: { level: 0.05, charging: false }, permissionDenied: true });
    const { r } = run(both, t0, t0 + MIN);
    expect(r.alert?.reason).toBe('permission');
    expect(r.alert?.all).toEqual(['permission', 'battery']);
  });

  it('clears as soon as the input recovers', () => {
    let state: WatchState = {};
    for (let n = t0; n <= t0 + 6 * MIN; n += 1000) state = stepWatchdog(state, ok(n, { lastFrameAt: t0 }), n, opts).state;
    const after = stepWatchdog(state, ok(t0 + 6 * MIN + 1000), t0 + 6 * MIN + 1000, opts);
    expect(after.alert).toBeNull();
    expect(after.state.frozen).toBeUndefined();
  });

  it('soft sound starts 2 min after the banner and repeats once a minute, only if turned on', () => {
    const frozen = (n: number) => ok(n, { lastFrameAt: t0 });
    const { sounds } = run(frozen, t0, t0 + 5 * MIN + SOUND_AFTER_MS + 3 * SOUND_EVERY_MS);
    expect(sounds[0]).toBe(t0 + 5 * MIN + SOUND_AFTER_MS);
    expect(sounds).toHaveLength(4);
    expect(sounds[1] - sounds[0]).toBe(SOUND_EVERY_MS);
    expect(run(frozen, t0, t0 + 20 * MIN, { ...opts, sound: false }).sounds).toHaveLength(0);
  });

  it('has carer text for every reason in English, Hindi and Tamil', () => {
    Object.values(REASON_TEXT).forEach((w) => {
      expect(w.en.length).toBeGreaterThan(5);
      expect(w.hi).toMatch(/[\u0900-\u097F]/);
      expect(w.ta).toMatch(/[\u0B80-\u0BFF]/);
    });
    expect(forText(6 * MIN + 5000, 'en')).toBe('for 6 min');
    expect(forText(40_000, 'en')).toBe('for 40 s');
  });
});
