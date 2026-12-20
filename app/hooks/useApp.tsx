'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '../lib/settings';
import { load, save } from '../lib/storage';
import { learn, type Learned } from '../lib/prediction';
import { speak, startAlarm, stopSpeaking } from '../lib/speech';
import { ALARM_ESCALATE_MS, alarmStage, repeatDue } from '../lib/alarm';
import { acknowledgeAlarms, addWardEntry } from '../lib/wardLog';
import { requestKind } from '../lib/responseTimes';

export interface HistoryItem {
  text: string;
  at: number;
  urgent?: boolean;
}

interface AppState {
  settings: Settings;
  setSettings: (patch: Partial<Settings>) => void;
  /**
   * Temporary settings laid over the saved ones and never stored (the guided demo uses
   * this to switch language or show Carer asks). null removes the overlay.
   */
  setTourSettings: (patch: Partial<Settings> | null) => void;
  message: string;
  setMessage: (m: string | ((m: string) => string)) => void;
  history: HistoryItem[];
  clearHistory: () => void;
  learned: Learned;
  /** Speak text aloud, log it, and raise the alarm if urgent. */
  say: (text: string, opts?: { urgent?: boolean }) => void;
  alarm: string | null;
  /** When the current HELP alarm was first raised (null when none is up). */
  alarmSince: number | null;
  /** True once the alarm has waited unanswered long enough to turn louder. */
  alarmLoud: boolean;
  dismissAlarm: () => void;
  /** Shared guard so tremor / double hits don't fire twice. */
  allowActivation: () => boolean;
}

const Ctx = createContext<AppState | null>(null);

const K = { settings: 'gt.settings', history: 'gt.history', learned: 'gt.learned' };
const MAX_HISTORY = 100;

const isHistory = (v: unknown): v is HistoryItem[] =>
  Array.isArray(v) && v.every((h) => h && typeof h.text === 'string' && typeof h.at === 'number');
const isLearned = (v: unknown): v is Learned =>
  !!v && typeof v === 'object' && Object.values(v).every((n) => typeof n === 'number');

export function AppProvider({ children }: { children: ReactNode }) {
  const [stored, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [overlay, setTourSettings] = useState<Partial<Settings> | null>(null);
  const settings = useMemo(() => (overlay ? normalizeSettings({ ...stored, ...overlay }) : stored), [stored, overlay]);
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [learned, setLearned] = useState<Learned>({});
  const [alarm, setAlarm] = useState<string | null>(null);
  const [alarmSince, setAlarmSince] = useState<number | null>(null);
  const [alarmLoud, setAlarmLoud] = useState(false);
  const openAlarms = useRef<number[]>([]);
  const loudRef = useRef(false);
  const [ready, setReady] = useState(false);
  const stopAlarmRef = useRef<() => void>(() => {});
  const lastActivation = useRef(0);

  // Load after mount so server and client render the same first frame.
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- one-time hydration from localStorage */
    setSettingsState(normalizeSettings(load(K.settings, {})));
    setHistory(load(K.history, [], isHistory));
    setLearned(load(K.learned, {}, isLearned));
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => { if (ready) save(K.settings, stored); }, [stored, ready]);
  useEffect(() => { if (ready) save(K.history, history); }, [history, ready]);
  useEffect(() => { if (ready) save(K.learned, learned); }, [learned, ready]);

  const settingsRef = useRef(settings);
  useEffect(() => { settingsRef.current = settings; }, [settings]);

  const setSettings = useCallback((patch: Partial<Settings>) => {
    setSettingsState((s) => normalizeSettings({ ...s, ...patch }));
  }, []);

  const dismissAlarm = useCallback(() => {
    stopAlarmRef.current();
    stopAlarmRef.current = () => {};
    stopSpeaking();
    const now = Date.now();
    const open = openAlarms.current;
    if (open.length) acknowledgeAlarms(open, now, open.filter((at) => now - at >= ALARM_ESCALATE_MS));
    openAlarms.current = [];
    loudRef.current = false;
    setAlarmLoud(false);
    setAlarmSince(null);
    setAlarm(null);
  }, []);

  const say = useCallback((text: string, opts?: { urgent?: boolean }) => {
    const t = text.trim();
    if (!t) return;
    const s = settingsRef.current;
    speak(t, { lang: s.lang, rate: s.rate, voiceURI: s.voiceURI });
    setHistory((h) => [{ text: t, at: Date.now(), urgent: opts?.urgent }, ...h].slice(0, MAX_HISTORY));
    setLearned((l) => learn(l, t));
    if (opts?.urgent) {
      const at = Date.now();
      // Raised and acknowledged times go to the ward log for the handoff.
      addWardEntry({ kind: 'alarm', at, message: t });
      if (!openAlarms.current.length) setAlarmSince(at);
      openAlarms.current = [...openAlarms.current, at];
      stopAlarmRef.current();
      stopAlarmRef.current = startAlarm({ urgent: loudRef.current });
      setAlarm(t);
    } else {
      // Pain reports and needs wait for a nurse or carer to tap "Seen to" (response-time report).
      const need = requestKind(t);
      if (need) addWardEntry({ kind: 'request', at: Date.now(), need, message: t });
    }
  }, []);

  // While HELP is up: say the message again every 30 s, and turn louder after 2 min.
  useEffect(() => {
    if (alarm == null || alarmSince == null) return;
    let lastSpoken = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      if (!loudRef.current && alarmStage(alarmSince, now) === 'escalated') {
        loudRef.current = true;
        setAlarmLoud(true);
        stopAlarmRef.current();
        stopAlarmRef.current = startAlarm({ urgent: true });
      }
      if (repeatDue(alarmSince, lastSpoken, now)) {
        lastSpoken = now;
        const s = settingsRef.current;
        speak(alarm, { lang: s.lang, rate: s.rate, voiceURI: s.voiceURI });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [alarm, alarmSince]);

  const allowActivation = useCallback(() => {
    const now = Date.now();
    if (now - lastActivation.current < settingsRef.current.debounceMs) return false;
    lastActivation.current = now;
    return true;
  }, []);

  useEffect(() => () => { stopAlarmRef.current(); stopSpeaking(); }, []);

  const value = useMemo<AppState>(
    () => ({
      settings, setSettings, setTourSettings, message, setMessage, history,
      clearHistory: () => setHistory([]),
      learned, say, alarm, alarmSince, alarmLoud, dismissAlarm, allowActivation,
    }),
    [settings, setSettings, message, history, learned, say, alarm, alarmSince, alarmLoud, dismissAlarm, allowActivation],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside <AppProvider>');
  return v;
}
