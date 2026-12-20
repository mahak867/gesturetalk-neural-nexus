// Input watchdog: tells the carer when GestureTalk can no longer read the patient.
//
// Two kinds of problem are kept apart:
//  - the input itself is broken or blocked (camera stopped or frozen, permission taken
//    away, glove disconnected, tab hidden, battery low). These always warn.
//  - the input works but sees no hand or face. A resting patient often has the hand out
//    of view, so this warns only when the carer has turned it on.
//
// It assists the carer; it does not replace the ward's nurse-call system.
// Pure functions: the hook (useWatchdog) gathers the signals and passes them in.

/** Minutes before a problem is shown. 0 = watchdog off. */
export type WatchdogMinutes = 0 | 2 | 5 | 10;
export const WATCHDOG_MINUTES: WatchdogMinutes[] = [0, 2, 5, 10];
export const DEFAULT_WATCHDOG_MINUTES: WatchdogMinutes = 5;
export const isWatchdogMinutes = (v: unknown): v is WatchdogMinutes => WATCHDOG_MINUTES.includes(v as WatchdogMinutes);

/** A definite fault (permission gone, camera track ended, glove gave up reconnecting) shows after this grace. */
export const FAULT_GRACE_MS = 10_000;
/** Camera frames that have not changed for this long count as frozen. */
export const FROZEN_MS = 5_000;
/** The optional soft sound starts this long after the banner appears, then repeats every SOUND_EVERY_MS. */
export const SOUND_AFTER_MS = 120_000;
export const SOUND_EVERY_MS = 60_000;
/** Device battery at or below this share, and not charging, is a problem. Same for the glove (percent / 100). */
export const LOW_BATTERY = 0.15;

export type InputKind = 'hand-camera' | 'face-camera' | 'glove' | 'demo';

export type Reason =
  | 'permission' // camera permission denied or revoked
  | 'device-lost' // camera track ended, or glove disconnected for good
  | 'reconnecting' // glove trying to reconnect
  | 'frozen' // camera frames stopped arriving / glove frames stopped
  | 'hidden' // tab hidden or app in the background: no frames are processed
  | 'battery' // this device or the glove is low and not charging
  | 'no-subject'; // input works but no hand or face seen (optional)

/** Order of importance when several problems are present. */
export const REASON_ORDER: Reason[] = ['permission', 'device-lost', 'reconnecting', 'frozen', 'hidden', 'battery', 'no-subject'];

export interface Signals {
  /** The patient is in a live input mode (hand camera, glove, eye pointing). */
  live: boolean;
  kind: InputKind | null;
  /** Last time the input delivered a new frame (camera video frame, glove frame). */
  lastFrameAt: number | null;
  /** Last time a hand or face was seen (camera), or a frame arrived (glove). */
  lastSeenAt: number | null;
  permissionDenied: boolean;
  deviceLost: boolean;
  reconnecting: boolean;
  /** When the page became hidden, or null while visible. */
  hiddenSince: number | null;
  /** Device battery from the Battery API, when available. */
  battery: { level: number; charging: boolean } | null;
  /** Glove battery percent, when a glove reports it. */
  gloveBattery: number | null;
}

export interface WatchdogOptions {
  minutes: WatchdogMinutes;
  /** Also warn when no hand or face has been seen for the delay. */
  warnNoSubject: boolean;
  sound: boolean;
}

/** First time each currently active reason was seen. */
export type WatchState = Partial<Record<Reason, number>>;

export interface WatchAlert {
  reason: Reason;
  /** 'device' always warns; 'no-subject' is the optional resting case. */
  kind: 'device' | 'no-subject';
  since: number;
  /** How long the problem has lasted, ms. */
  forMs: number;
  /** Every reason past its threshold, most important first. */
  all: Reason[];
}

export interface WatchResult {
  state: WatchState;
  alert: WatchAlert | null;
  /** True when the soft sound should play now. */
  sound: boolean;
}

/** Which reasons are present right now, with the time each started when the signal knows it. */
export function activeReasons(s: Signals, now: number): Partial<Record<Reason, number | null>> {
  const out: Partial<Record<Reason, number | null>> = {};
  if (!s.live) return out;
  if (s.permissionDenied) out.permission = null;
  if (s.deviceLost) out['device-lost'] = null;
  if (s.reconnecting && !s.deviceLost) out.reconnecting = null;
  if (s.hiddenSince != null) out.hidden = s.hiddenSince;
  // Frozen only while visible: a hidden page is the reason frames stopped.
  if (s.hiddenSince == null && !s.deviceLost && !s.permissionDenied && s.kind !== 'demo' && s.lastFrameAt != null && now - s.lastFrameAt >= FROZEN_MS) {
    out.frozen = s.lastFrameAt;
  }
  const low = (s.battery && !s.battery.charging && s.battery.level <= LOW_BATTERY) || (s.kind === 'glove' && s.gloveBattery != null && s.gloveBattery <= LOW_BATTERY * 100);
  if (low) out.battery = null;
  const inputOk = !out.permission && !out['device-lost'] && !out.reconnecting && !out.frozen && !out.hidden;
  if (inputOk && (s.kind === 'hand-camera' || s.kind === 'face-camera') && s.lastSeenAt != null) out['no-subject'] = s.lastSeenAt;
  return out;
}

/** How long a reason must last before it is shown. */
export function thresholdMs(reason: Reason, minutes: WatchdogMinutes): number {
  if (reason === 'permission' || reason === 'device-lost' || reason === 'battery') return FAULT_GRACE_MS;
  return minutes * 60_000;
}

/**
 * One watchdog step. Keeps when each problem began, and returns the problem to show
 * (if any has lasted past its threshold) and whether the soft sound is due.
 * `lastSoundAt` is when the sound last played, so it repeats at most every SOUND_EVERY_MS.
 */
export function stepWatchdog(prev: WatchState, s: Signals, now: number, opts: WatchdogOptions, lastSoundAt: number | null = null): WatchResult {
  if (!opts.minutes || !s.live) return { state: {}, alert: null, sound: false };
  const active = activeReasons(s, now);
  const state: WatchState = {};
  (Object.keys(active) as Reason[]).forEach((r) => {
    const known = active[r];
    state[r] = known ?? prev[r] ?? now;
  });
  // A hand or face seen only a moment ago is not "no subject" yet; it needs the full delay.
  const due = REASON_ORDER.filter((r) => {
    const since = state[r];
    if (since == null) return false;
    if (r === 'no-subject' && !opts.warnNoSubject) return false;
    return now - since >= thresholdMs(r, opts.minutes);
  });
  if (!due.length) return { state, alert: null, sound: false };
  const reason = due[0];
  const since = state[reason]!;
  const forMs = now - since;
  const alert: WatchAlert = { reason, kind: reason === 'no-subject' ? 'no-subject' : 'device', since, forMs, all: due };
  const shownFor = forMs - thresholdMs(reason, opts.minutes);
  const sound = opts.sound && shownFor >= SOUND_AFTER_MS && (lastSoundAt == null || now - lastSoundAt >= SOUND_EVERY_MS);
  return { state, alert, sound };
}

type Words = { en: string; hi: string; ta: string };

/** Carer-facing reason, in EN / HI / TA (HI and TA need a native speaker's check). */
export const REASON_TEXT: Record<Reason, Words> = {
  permission: {
    en: 'Camera permission was turned off. Allow the camera for this site.',
    hi: 'कैमरे की अनुमति बंद हो गई है। इस साइट के लिए कैमरा चालू करें।',
    ta: 'கேமரா அனுமதி நிறுத்தப்பட்டது. இந்தத் தளத்திற்கு கேமராவை அனுமதிக்கவும்.',
  },
  'device-lost': {
    en: 'The camera or glove has disconnected. Check it is on, charged and close by.',
    hi: 'कैमरा या दस्ताना अलग हो गया है। देखें कि वह चालू, चार्ज और पास में है।',
    ta: 'கேமரா அல்லது கையுறை துண்டிக்கப்பட்டது. அது இயங்குகிறதா, சார்ஜ் உள்ளதா, அருகில் உள்ளதா எனப் பாருங்கள்.',
  },
  reconnecting: {
    en: 'The glove keeps trying to reconnect.',
    hi: 'दस्ताना बार-बार दोबारा जुड़ने की कोशिश कर रहा है।',
    ta: 'கையுறை மீண்டும் இணைக்க முயன்றுகொண்டே இருக்கிறது.',
  },
  frozen: {
    en: 'The camera picture has frozen.',
    hi: 'कैमरे की तस्वीर रुक गई है।',
    ta: 'கேமரா படம் உறைந்துவிட்டது.',
  },
  hidden: {
    en: 'GestureTalk was in the background, so it was not reading the patient.',
    hi: 'GestureTalk पीछे चल रहा था, इसलिए मरीज़ को नहीं पढ़ रहा था।',
    ta: 'GestureTalk பின்னணியில் இருந்ததால் நோயாளியைப் படிக்கவில்லை.',
  },
  battery: {
    en: 'Battery is low. Plug in the charger.',
    hi: 'बैटरी कम है। चार्जर लगाएँ।',
    ta: 'பேட்டரி குறைவாக உள்ளது. சார்ஜரை இணைக்கவும்.',
  },
  'no-subject': {
    en: "No hand or face seen. If the patient is awake, check the camera can see them.",
    hi: 'कोई हाथ या चेहरा नहीं दिखा। अगर मरीज़ जागे हैं, तो देखें कि कैमरा उन्हें देख सकता है।',
    ta: 'கையோ முகமோ தெரியவில்லை. நோயாளி விழித்திருந்தால், கேமரா அவர்களைப் பார்க்கிறதா எனப் பாருங்கள்.',
  },
};

export const WATCHDOG_TITLE: Words = {
  en: 'GestureTalk cannot see the patient',
  hi: 'GestureTalk मरीज़ को नहीं देख पा रहा',
  ta: 'GestureTalk நோயாளியைப் பார்க்க முடியவில்லை',
};

export const NO_SUBJECT_TITLE: Words = {
  en: 'No hand or face seen for a while',
  hi: 'काफ़ी देर से कोई हाथ या चेहरा नहीं दिखा',
  ta: 'சிறிது நேரமாக கையோ முகமோ தெரியவில்லை',
};

/** "for 6 min" style duration, in the chosen language. */
export function forText(ms: number, lang: keyof Words): string {
  const min = Math.floor(ms / 60_000);
  const sec = Math.floor((ms % 60_000) / 1000);
  if (lang === 'hi') return min ? `${min} मिनट से` : `${sec} सेकंड से`;
  if (lang === 'ta') return min ? `${min} நிமிடமாக` : `${sec} விநாடியாக`;
  return min ? `for ${min} min` : `for ${sec} s`;
}
