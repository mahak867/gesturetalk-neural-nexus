'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp } from './useApp';
import { useGlove } from './useGlove';
import { useProfiles } from './useProfiles';
import { useSegments, type LiveRef } from './useSegments';
import { classify, resample, type Seq } from '../lib/recognizer';
import { sentenceText, type Sign, type Token } from '../lib/profiles';
import { decide, shouldLearn } from '../lib/translate';
import { advanceScan } from './useScanner';
import { recordFatigue } from './useFatigue';
import { forgetSign, isSignLog, logAttempt, pruneLog, type SignLog } from '../lib/drift';
import { load, save } from '../lib/storage';
import { buildCalibration, calibrate, decideSet, loadCalTrials, predictionSet, type Conformal } from '../lib/conformal';
import { activeBuiltins, BuiltinDetector, builtinAsSign, type BuiltinLive, type BuiltinSign } from '../lib/builtinSigns';

export interface Recognition {
  at: number;
  sign: Sign | null; // null = not recognised
  confidence: number;
  /** The next-closest known sign, so the screen can show why it decided (or refused). */
  runnerUp: Sign | null;
  /** The next two candidates and how close each came (0..1), for "also possible". */
  alternatives: { sign: Sign; closeness: number }[];
  /** How close the nearest sign came, 0 (at or past its limit) .. 1 (perfect). */
  closeness?: number;
  /** False-yes limit on and 2–3 signs plausible: ask "did you mean" with these. */
  choices?: Sign[];
  /** The person picked this sign from "did you mean". */
  chosen?: boolean;
  /** The movement, resampled (for the accuracy test's conformal comparison). */
  seq?: Seq;
}

interface TranslatorState {
  tokens: Token[];
  sentence: string;
  last: Recognition | null;
  live: React.RefObject<LiveRef>;
  /** Pause recognition (e.g. while recording a new sign). */
  setPaused: (p: boolean) => void;
  undo: () => void;
  clear: () => void;
  speakSentence: () => void;
  /** Route segments to a recorder instead of the translator. */
  setCapture: (fn: ((seg: Seq) => void) | null) => void;
  /** Per-sign daily closeness log for the active person (ability drift). */
  signLog: SignLog;
  /** Start a sign's drift trend afresh (after it is re-recorded). */
  resetSignLog: (signId: string) => void;
  /** Show a sample log instead of the real one (guided demo; never stored). null = real log. */
  setSampleLog: (log: SignLog | null) => void;
  /** True while a sample log is shown. */
  sampleLog: boolean;
  /** Practice: signs are recognised and scored, but never added, spoken or learned from. */
  practice: boolean;
  setPractice: (p: boolean) => void;
  /** Built-in signs in use now (hand camera only); empty otherwise. */
  builtins: BuiltinSign[];
  /** The built-in shape the camera sees now and how long it has been held. */
  builtinLive: React.RefObject<BuiltinLive>;
  /** The false-yes limit's calibration for the active person; null when the limit is off. */
  conformal: Conformal | null;
  /** Answer "did you mean": a sign id to add it, null for "none of these". */
  choose: (signId: string | null) => void;
  /** Re-read stored accuracy-test turns (after a test). */
  refreshConformal: () => void;
}

const Ctx = createContext<TranslatorState | null>(null);
const LEARN_MIN_CONFIDENCE = 0.55;
const LEARN_DELAY_MS = 5000;
const LOG_KEY = 'gt.signLog';
const isLogs = (v: unknown): v is Record<string, SignLog> => !!v && typeof v === 'object' && Object.values(v).every(isSignLog);

export function TranslatorProvider({ children }: { children: ReactNode }) {
  const { settings, say, setMessage, alarm, dismissAlarm } = useApp();
  const { active, addSample, profiles, ready: profilesReady } = useProfiles();
  const [sampleOverride, setSampleLog] = useState<SignLog | null>(null);
  const { buzz, status, subscribe, source, cameraMode, cameraStats } = useGlove();
  const [tokens, setTokens] = useState<Token[]>([]);
  const [last, setLast] = useState<Recognition | null>(null);
  const [paused, setPaused] = useState(false);
  const [practice, setPractice] = useState(false);
  const capture = useRef<((seg: Seq) => void) | null>(null);
  const pendingLearn = useRef<{ signId: string; sample: Seq; timer: ReturnType<typeof setTimeout> } | null>(null);
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokensRef = useRef<Token[]>([]);
  // Ability drift, per person: only daily counts and sums, no movement data.
  const [logs, setLogs] = useState<Record<string, SignLog>>({});
  const [logsReady, setLogsReady] = useState(false);
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- read device storage after hydration */
    setLogs(load(LOG_KEY, {}, isLogs));
    setLogsReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  useEffect(() => { if (logsReady) save(LOG_KEY, logs); }, [logs, logsReady]);
  const activeId = active?.id;
  // False-yes limit: calibrate on the taught samples (leave-one-out) plus stored accuracy-test turns.
  const [calTick, setCalTick] = useState(0);
  const refreshConformal = useCallback(() => setCalTick((t) => t + 1), []);
  const conformal = useMemo(() => {
    void calTick;
    if (!active || !settings.falseYes) return null;
    const templates = active.signs.filter((s) => s.samples.length > 0).map((s) => ({ id: s.id, samples: s.samples }));
    return calibrate(buildCalibration(templates, loadCalTrials(active.id)), settings.falseYes);
  }, [active, settings.falseYes, calTick]);
  const signIds = useMemo(() => active?.signs.map((s) => s.id).join('|') ?? '', [active]);
  useEffect(() => {
    if (!activeId) return;
    // Forget deleted signs.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- derived cleanup when signs change
    setLogs((l) => (l[activeId] ? { ...l, [activeId]: pruneLog(l[activeId], signIds.split('|')) } : l));
  }, [activeId, signIds]);
  // Forget the logs of deleted people.
  const profileIds = useMemo(() => profiles.map((p) => p.id).join('|'), [profiles]);
  useEffect(() => {
    if (!profilesReady || !logsReady || !profileIds) return;
    const keep = new Set(profileIds.split('|'));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- derived cleanup when people are removed
    setLogs((l) => (Object.keys(l).every((id) => keep.has(id)) ? l : Object.fromEntries(Object.entries(l).filter(([id]) => keep.has(id)))));
  }, [profileIds, profilesReady, logsReady]);
  useEffect(() => {
    tokensRef.current = tokens;
    setMessage(sentenceText(tokens));
  }, [tokens, setMessage]);

  const cancelLearn = () => {
    if (pendingLearn.current) clearTimeout(pendingLearn.current.timer);
    pendingLearn.current = null;
  };

  const speakSentence = useCallback(() => {
    const text = sentenceText(tokensRef.current);
    if (text) say(text);
    setTokens([]);
  }, [say]);

  const undo = useCallback(() => {
    cancelLearn(); // the last recognition was wrong — never learn from it
    setTokens((t) => t.slice(0, -1));
  }, []);

  const clear = useCallback(() => {
    cancelLearn();
    setTokens([]);
  }, []);

  // Adds a recognised sign to the sentence and carries out what it does.
  const apply = useCallback(
    (sign: Sign) => {
      if (autoTimer.current) clearTimeout(autoTimer.current);
      const d = decide(sign, tokensRef.current);
      tokensRef.current = d.tokens;
      setTokens(d.tokens);
      for (const e of d.effects) {
        if (e.kind === 'say') say(e.text, { urgent: e.urgent });
        else if (e.kind === 'scan') advanceScan(e.direction);
        else if (e.kind === 'select') {
          const el = document.activeElement as HTMLElement | null;
          if (el?.hasAttribute('data-scan')) el.click();
          else advanceScan(1);
        }
      }
      if (d.armAutoSpeak && settings.autoSpeakMs > 0) autoTimer.current = setTimeout(speakSentence, settings.autoSpeakMs);
    },
    [say, settings.autoSpeakMs, speakSentence],
  );

  // Built-in signs: still hand shapes the hand camera reads with no teaching.
  const handCam = source === 'camera' && cameraMode === 'hand' && status === 'connected';
  const builtins = useMemo(() => (handCam && active ? activeBuiltins(active.signs, active.lang) : []), [handCam, active]);
  const builtinsRef = useRef<BuiltinSign[]>([]);
  useEffect(() => { builtinsRef.current = builtins; }, [builtins]);
  const detector = useRef<BuiltinDetector | null>(null);
  const builtinLive = useRef<BuiltinLive>({ sign: null, progress: 0, done: false });
  const lastBuiltinAt = useRef(-Infinity);

  const onBuiltin = useCallback(
    (b: BuiltinSign) => {
      if (paused || capture.current || !active) return;
      lastBuiltinAt.current = performance.now();
      const sign = builtinAsSign(b, active.lang);
      setLast({ at: Date.now(), sign, confidence: 1, runnerUp: null, alternatives: [], closeness: 1 });
      if (practice) {
        buzz(80);
        return;
      }
      buzz(sign.urgent ? 300 : 80);
      cancelLearn();
      apply(sign);
    },
    [paused, practice, active, buzz, apply],
  );
  const onBuiltinRef = useRef(onBuiltin);
  useEffect(() => { onBuiltinRef.current = onBuiltin; }, [onBuiltin]);

  useEffect(() => {
    if (!handCam) return;
    const det = (detector.current = new BuiltinDetector(() => builtinsRef.current));
    let raf = 0;
    let prev: unknown = undefined;
    const loop = () => {
      const st = cameraStats();
      const lm = st?.landmarks ?? null;
      const now = performance.now();
      if (lm !== prev || !lm) {
        prev = lm;
        const b = det.push(lm, now, st?.aspect ?? 4 / 3);
        builtinLive.current = det.live;
        if (b) onBuiltinRef.current(b);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      det.reset();
      builtinLive.current = { sign: null, progress: 0, done: false };
    };
  }, [handCam, cameraStats]);

  const onSegment = useCallback(
    (seg: Seq) => {
      if (capture.current) {
        capture.current(seg);
        return;
      }
      if (paused || !active) return;
      // A built-in sign was just given (or is being held): this movement was that sign.
      if (builtinsRef.current.length && (builtinLive.current.sign || performance.now() - lastBuiltinAt.current < 2000)) return;
      // Nothing taught yet: only the built-in signs can be read.
      if (builtinsRef.current.length && !active.signs.some((x) => x.samples.length > 0)) return;
      const templates = active.signs.map((s) => ({ id: s.id, samples: s.samples }));
      const m = classify(seg, templates, settings.strictness);
      const closeness = Math.round(Math.max(0, 1 - m.distance / m.limit) * 100) / 100;
      let sign = active.signs.find((s) => s.id === m.id) ?? null;
      let confidence = m.confidence;
      let choices: Sign[] = [];
      if (conformal?.ready && m.scores) {
        // Prediction set at the false-yes limit: add one sign, ask about 2–3, refuse otherwise.
        const d = decideSet(predictionSet(m.scores, conformal), m.id);
        sign = d.kind === 'accept' ? active.signs.find((s) => s.id === d.id) ?? null : null;
        if (sign && sign.id !== m.id) confidence = Math.max(0.15, closeness);
        if (!sign) confidence = 0;
        if (d.kind === 'confirm') choices = d.ids.flatMap((id) => active.signs.filter((s) => s.id === id));
      }
      const runnerUp = active.signs.find((s) => s.id === (sign ? m.runnerUp : m.closest)) ?? null;
      const alternatives = m.alternatives.flatMap((a) => {
        const s = active.signs.find((x) => x.id === a.id);
        return s ? [{ sign: s, closeness: a.closeness }] : [];
      });
      setLast({ at: Date.now(), sign, confidence, runnerUp, alternatives, closeness, choices, seq: resample(seg) });
      if (practice) {
        buzz(sign ? 80 : 25);
        return;
      }
      if (m.closest) {
        const pid = active.id, closest = m.closest, ratio = m.distance / m.limit, ok = !!sign;
        setLogs((l) => ({ ...l, [pid]: logAttempt(l[pid] ?? {}, closest, ratio, ok, Date.now()) }));
        recordFatigue({ kind: 'sign', at: Date.now(), ratio, accepted: ok });
      }

      if (!sign) {
        buzz(25); // short tick: "seen, not understood"
        return;
      }
      buzz(sign.urgent ? 300 : 80);

      // Learn from use: if nobody undoes this within a few seconds, keep it as a new sample.
      cancelLearn();
      // While a false-yes guarantee is in force, accepted signs are not added back as samples:
      // they passed the limit, so they would make the calibration look easier than real use.
      if (!conformal?.ready && shouldLearn(sign, confidence, settings.learnFromUse, LEARN_MIN_CONFIDENCE)) {
        const sample = resample(seg);
        pendingLearn.current = {
          signId: sign.id,
          sample,
          timer: setTimeout(() => {
            addSample(sign.id, sample);
            pendingLearn.current = null;
          }, LEARN_DELAY_MS),
        };
      }

      apply(sign);
    },
    [paused, practice, active, settings.strictness, settings.learnFromUse, conformal, buzz, addSample, apply],
  );

  const choose = useCallback(
    (signId: string | null) => {
      const sign = signId ? active?.signs.find((s) => s.id === signId) ?? null : null;
      setLast((l) => (l ? { ...l, choices: [], ...(sign ? { sign, chosen: true, confidence: Math.max(0.15, l.confidence) } : {}) } : l));
      if (!sign) return;
      buzz(sign.urgent ? 300 : 80);
      if (practice) return;
      cancelLearn();
      apply(sign);
    },
    [active, practice, buzz, apply],
  );

  const live = useSegments(active, onSegment, status === 'connected');
  // Carer button on the glove pod: stops an alarm, otherwise speaks the sentence.
  const buttonAction = useRef<() => void>(() => {});
  useEffect(() => {
    buttonAction.current = () => (alarm ? dismissAlarm() : speakSentence());
  }, [alarm, dismissAlarm, speakSentence]);
  useEffect(() => {
    let wasDown = false;
    let downAt = 0;
    return subscribe((f) => {
      if (f.button && !wasDown) downAt = performance.now();
      // Act on release after a deliberate press (debounces contact bounce and brushes).
      if (!f.button && wasDown && performance.now() - downAt > 60) buttonAction.current();
      wasDown = f.button;
    });
  }, [subscribe]);


  useEffect(() => () => {
    cancelLearn();
    if (autoTimer.current) clearTimeout(autoTimer.current);
  }, []);

  const setCapture = useCallback((fn: ((seg: Seq) => void) | null) => {
    capture.current = fn;
  }, []);

  const resetSignLog = useCallback((signId: string) => {
    if (!activeId) return;
    setLogs((l) => (l[activeId] ? { ...l, [activeId]: forgetSign(l[activeId], signId) } : l));
  }, [activeId]);

  const value = useMemo<TranslatorState>(
    () => ({ tokens, sentence: sentenceText(tokens), last, live, setPaused, undo, clear, speakSentence, setCapture, signLog: sampleOverride ?? ((active && logs[active.id]) || {}), resetSignLog, setSampleLog, sampleLog: !!sampleOverride, practice, setPractice, builtins, builtinLive, conformal, choose, refreshConformal }),
    [tokens, last, live, undo, clear, speakSentence, setCapture, active, logs, resetSignLog, sampleOverride, practice, builtins, conformal, choose, refreshConformal],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTranslator(): TranslatorState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTranslator must be used inside <TranslatorProvider>');
  return v;
}
