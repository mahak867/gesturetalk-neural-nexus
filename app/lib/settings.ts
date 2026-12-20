import { isLang, type Lang } from './vocab';
import { DEFAULT_FALSE_YES, isFalseYes, type FalseYes } from './conformal';
import { DEFAULT_WATCHDOG_MINUTES, isWatchdogMinutes, type WatchdogMinutes } from './watchdog';

export type Activation = 'tap' | 'release' | 'dwell';
/** How a looked-at button is chosen in "Look to choose" mode. */
export type GazeSelect = 'dwell' | 'blink' | 'both';

/** Day (warm paper) or night (dark ward) look. auto = night from 21:00 to 06:00. */
export type Theme = 'auto' | 'day' | 'night';

/** The screen the app opens on. */
export type StartTab = 'talk' | 'look' | 'boards';
export const START_TABS: StartTab[] = ['talk', 'look', 'boards'];
/** The board the Boards screen shows first (same ids as BoardView's BoardSub). */
export type StartBoard = 'needs' | 'pain' | 'feel' | 'talk' | 'type';
export const START_BOARDS: StartBoard[] = ['needs', 'pain', 'feel', 'talk', 'type'];

/** Patient-type presets (presets.ts). custom = set by hand, or no preset chosen. */
export type PatientType = 'custom' | 'icu-vent' | 'stroke' | 'als' | 'post-op' | 'child' | 'home';
export const PATIENT_TYPES: PatientType[] = ['custom', 'icu-vent', 'stroke', 'als', 'post-op', 'child', 'home'];

/** Who is in this bed: shown in the patient bar at the top of every screen. */
export interface Ward {
  unit: string;
  bed: string;
  name: string;
  age: string;
  notes: string;
  nurse: string;
}

/** Sample bed details, shown (and labelled "sample") until someone edits them. */
export const SAMPLE_WARD: Ward = {
  unit: 'Neuro ICU',
  bed: '14',
  name: 'Ravi Subramanian',
  age: '67',
  notes: 'Stroke · left side weak · speaks Tamil, English',
  nurse: 'Priya Kannan',
};

export interface Settings {
  lang: Lang;
  /** tap = on press; release = on lift (forgives slips/tremor); dwell = hold still. */
  activation: Activation;
  dwellMs: number;
  /** Ignore repeated activations within this window (tremor / accidental double hits). */
  debounceMs: number;
  /** 1 = normal, up to 1.6 = larger buttons/text for low vision or weak motor control. */
  scale: number;
  highContrast: boolean;
  speakOnTap: boolean;
  rate: number;
  voiceURI: string;
  /** One-switch scanning: Space/Enter (or a Bluetooth switch) selects the highlighted item. */
  scanning: boolean;
  scanMs: number;
  /** Optional local AI sentence suggestions (needs Ollama running on this machine). */
  aiSuggestions: boolean;
  /** Recognition strictness: 0.6 lenient (tremor, weak movement) .. 1.6 strict (fewer mistakes). */
  strictness: number;
  /** Speak the built sentence automatically after this pause (ms). 0 = only on the speak sign/button. */
  autoSpeakMs: number;
  /** Add confidently recognised, un-undone signs as new samples, so recognition follows changes over time. */
  learnFromUse: boolean;
  /**
   * False-yes limit (conformal.ts): at most this share of signs added wrongly, with a
   * guarantee, when there are enough calibration examples. 0 = off (the old reject rule).
   */
  falseYes: FalseYes;
  patientName: string;
  /** "Look to choose": point with the eyes (face camera), choose by dwell or a long blink. */
  gaze: boolean;
  gazeSelect: GazeSelect;
  /** How long to keep looking at a button to choose it. */
  gazeDwellMs: number;
  /** Shortest eyes-closed time that counts as a deliberate "choose" blink. */
  gazeBlinkMs: number;
  /** Calibration dots: 5 (quicker) or 9 (more accurate). */
  gazePoints: 5 | 9;
  /** Look to choose as two big halves at a time (easier when tired): pick a half, repeat. */
  lookHalves: boolean;
  /** "Carer asks": show the carer's question (spoken or typed) and three suggested replies. */
  listen: boolean;
  theme: Theme;
  ward: Ward;
  /** True while the patient bar still shows the sample details. */
  wardSample: boolean;
  /** Input watchdog (watchdog.ts): minutes before a broken or frozen input is shown to the carer. 0 = off. */
  watchdogMin: WatchdogMinutes;
  /** Also warn when the input works but no hand or face is seen (off: a resting patient is not an alarm). */
  watchdogNoSubject: boolean;
  /** Soft sound when the watchdog banner has been up for a while. */
  watchdogSound: boolean;
  /** The patient-type preset last applied (presets.ts), or custom. */
  patientType: PatientType;
  /** Screen shown when the app opens. */
  startTab: StartTab;
  /** Board shown first on the Boards screen. */
  startBoard: StartBoard;
}

/** Where settings are kept on this device (useApp saves them here). */
export const SETTINGS_KEY = 'gt.settings';

export const DEFAULT_SETTINGS: Settings = {
  lang: 'en',
  activation: 'release',
  dwellMs: 900,
  debounceMs: 350,
  scale: 1,
  highContrast: false,
  speakOnTap: true,
  rate: 0.9,
  voiceURI: '',
  scanning: false,
  scanMs: 1500,
  aiSuggestions: false,
  strictness: 1,
  autoSpeakMs: 0,
  learnFromUse: true,
  falseYes: DEFAULT_FALSE_YES,
  patientName: '',
  gaze: false,
  gazeSelect: 'dwell',
  gazeDwellMs: 1000,
  gazeBlinkMs: 600,
  gazePoints: 9,
  lookHalves: false,
  listen: false,
  theme: 'auto',
  ward: SAMPLE_WARD,
  wardSample: true,
  watchdogMin: DEFAULT_WATCHDOG_MINUTES,
  watchdogNoSubject: false,
  watchdogSound: true,
  patientType: 'custom',
  startTab: 'talk',
  startBoard: 'needs',
};

const clamp = (n: unknown, lo: number, hi: number, d: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;

/** Merge stored (possibly old or corrupt) settings onto defaults, clamping numbers. */
export function normalizeSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const d = DEFAULT_SETTINGS;
  return {
    lang: isLang(s.lang) ? s.lang : 'en',
    activation: s.activation === 'tap' || s.activation === 'dwell' ? s.activation : 'release',
    dwellMs: clamp(s.dwellMs, 300, 3000, d.dwellMs),
    debounceMs: clamp(s.debounceMs, 0, 2000, d.debounceMs),
    scale: clamp(s.scale, 0.8, 1.6, d.scale),
    highContrast: s.highContrast === true,
    speakOnTap: s.speakOnTap !== false,
    rate: clamp(s.rate, 0.5, 1.5, d.rate),
    voiceURI: typeof s.voiceURI === 'string' ? s.voiceURI : '',
    scanning: s.scanning === true,
    scanMs: clamp(s.scanMs, 500, 5000, d.scanMs),
    aiSuggestions: s.aiSuggestions === true,
    strictness: clamp(s.strictness, 0.6, 1.6, d.strictness),
    autoSpeakMs: clamp(s.autoSpeakMs, 0, 10000, d.autoSpeakMs),
    learnFromUse: s.learnFromUse !== false,
    falseYes: isFalseYes(s.falseYes) ? s.falseYes : DEFAULT_FALSE_YES,
    patientName: typeof s.patientName === 'string' ? s.patientName.slice(0, 60) : '',
    gaze: s.gaze === true,
    gazeSelect: s.gazeSelect === 'blink' || s.gazeSelect === 'both' ? s.gazeSelect : 'dwell',
    gazeDwellMs: clamp(s.gazeDwellMs, 600, 1500, d.gazeDwellMs),
    gazeBlinkMs: clamp(s.gazeBlinkMs, 400, 1500, d.gazeBlinkMs),
    gazePoints: s.gazePoints === 5 ? 5 : 9,
    lookHalves: s.lookHalves === true,
    listen: s.listen === true,
    theme: s.theme === 'day' || s.theme === 'night' ? s.theme : 'auto',
    ward: normalizeWard(s.ward),
    wardSample: s.wardSample !== false,
    watchdogMin: isWatchdogMinutes(s.watchdogMin) ? s.watchdogMin : d.watchdogMin,
    watchdogNoSubject: s.watchdogNoSubject === true,
    watchdogSound: s.watchdogSound !== false,
    patientType: PATIENT_TYPES.includes(s.patientType as PatientType) ? (s.patientType as PatientType) : 'custom',
    startTab: START_TABS.includes(s.startTab as StartTab) ? (s.startTab as StartTab) : 'talk',
    startBoard: START_BOARDS.includes(s.startBoard as StartBoard) ? (s.startBoard as StartBoard) : 'needs',
  };
}

const str = (v: unknown, d: string, max: number) => (typeof v === 'string' ? v.slice(0, max) : d);

function normalizeWard(raw: unknown): Ward {
  const w = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Ward, unknown>>;
  const d = SAMPLE_WARD;
  return {
    unit: str(w.unit, d.unit, 30),
    bed: str(w.bed, d.bed, 8),
    name: str(w.name, d.name, 60),
    age: str(w.age, d.age, 4),
    notes: str(w.notes, d.notes, 90),
    nurse: str(w.nurse, d.nurse, 40),
  };
}

/** Night look: chosen, or automatic between 21:00 and 06:00 on this device's clock. */
export function isNight(theme: Theme, at: Date = new Date()): boolean {
  if (theme !== 'auto') return theme === 'night';
  const h = at.getHours();
  return h >= 21 || h < 6;
}
