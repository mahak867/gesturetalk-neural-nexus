'use client';

// The guided judge demo: nine presenter-paced steps that play the real app with scripted,
// simulated input (the demo glove, synthetic eye readings and the Nurse screen's own
// camera-free demos). It never asks for the camera
// or the microphone. Step text and the scripted generators are in app/lib/tour.ts.

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../hooks/useApp';
import { useGlove } from '../hooks/useGlove';
import { useProfiles } from '../hooks/useProfiles';
import { useTranslator } from '../hooks/useTranslator';
import type { FaceObservation } from '../lib/cameraSource';
import { signTrend } from '../lib/drift';
import { calibrationQuality, type GazeModel, type P2 } from '../lib/gaze';
import { evaluate, resample, type Seq } from '../lib/recognizer';
import { suggestReplies } from '../lib/replies';
import type { GazeSelect } from '../lib/settings';
import type { Shape } from '../lib/simulator';
import { describeVoice } from '../lib/speech';
import { BOARDS, LANGS, type Lang } from '../lib/vocab';
import { wardDemo, type WardDemoCommand, type WardDemoEvent } from '../lib/wardDemo';
import { loadWardLog } from '../lib/wardLog';
import {
  AMBIGUOUS_SHAPE, blinkAt, CARER_QUESTIONS, DEMO_PROFILE_NAME, demoProfile, gazePath, recordShape, rng, sampleDriftDays,
  NURSE_ATTENTION_RUN, simulatedGazeModel, syntheticEye, TEACH_SAMPLES, TEACH_SHAPE, TOUR_STEPS, tourKey, tourReducer, WATER_TEXT,
  YES_SHAPE, type GazeKey, type TourAction, type TourNav, type TourStepId, type TourTab,
} from '../lib/tour';
import { GazePointer } from './GazeLayer';
import { Icon } from './Icon';
import { askCarer } from './ListenPanel';

type Line = { text: string; tone: 'ok' | 'no' | 'info' };

interface Api {
  app: ReturnType<typeof useApp>;
  glove: ReturnType<typeof useGlove>;
  profiles: ReturnType<typeof useProfiles>;
  tr: ReturnType<typeof useTranslator>;
  setTab: (t: TourTab) => void;
}

const CANCELLED = Symbol('cancelled');

interface Ctx {
  api: React.RefObject<Api>;
  sleep: (ms: number) => Promise<void>;
  /** Poll until `ok()` or `ms` pass. Resolves whether it became true. */
  until: (ok: () => boolean, ms?: number) => Promise<boolean>;
  log: (text: string, tone?: Line['tone']) => void;
  reduced: boolean;
  /** Show the scripted eye pointer, choosing by dwell or by blink. null hides it. */
  setGaze: (g: { model: GazeModel; select: GazeSelect } | null) => void;
  /** Send scripted eye readings to the pointer in real time. */
  look: (keys: GazeKey[]) => Promise<void>;
}

const navReducer = (s: TourNav, a: TourAction) => tourReducer(s, a);

/**
 * Non-modal presenter panel above the tab bar: caption, progress, Back / Next, and Esc to end.
 * Each step plays its script when it is entered; leaving the step stops the script.
 */
export function Tour({ setTab, onClose }: { setTab: (t: TourTab) => void; onClose: () => void }) {
  const app = useApp();
  const glove = useGlove();
  const profiles = useProfiles();
  const tr = useTranslator();
  const [nav, dispatch] = useReducer(navReducer, { step: 0, open: true });
  const api = useRef<Api>({ app, glove, profiles, tr, setTab });
  useEffect(() => {
    api.current = { app, glove, profiles, tr, setTab };
  });

  // Put things back as they were when the tour ends.
  useEffect(() => {
    const before = { profileId: api.current.profiles.active?.id ?? null, demoGlove: api.current.glove.source === 'demo' };
    const current = api;
    return () => {
      const a = current.current;
      a.app.setTourSettings(null);
      a.tr.setSampleLog(null);
      a.tr.setCapture(null);
      const demo = a.profiles.profiles.find((p) => p.name === DEMO_PROFILE_NAME);
      if (before.profileId && before.profileId !== demo?.id && a.profiles.profiles.some((p) => p.id === before.profileId)) a.profiles.select(before.profileId);
      if (demo) a.profiles.remove(demo.id);
      if (!before.demoGlove && a.glove.source === 'demo') a.glove.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!nav.open) onClose();
  }, [nav.open, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.defaultPrevented || t?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === 'Escape' && document.querySelector('[aria-modal="true"]')) return; // an open sheet closes first
      const a = tourKey(e.key);
      if (!a) return;
      e.preventDefault();
      dispatch(a);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const step = TOUR_STEPS[nav.step];
  const last = nav.step === TOUR_STEPS.length - 1;

  return (
    <section aria-label="Guided tour" data-step={step.id} className="tour fixed inset-x-0 z-20 px-3 sm:px-5">
      <div className="card mx-auto grid max-h-[min(52dvh,30rem)] max-w-5xl gap-2 overflow-y-auto p-3 shadow-[var(--shadow-lg)] sm:p-4">
        <div className="flex items-center gap-2 text-[0.8em] font-semibold text-[var(--muted)]">
          <span className="tabular-nums">Step {nav.step + 1} of {TOUR_STEPS.length}</span>
          <div
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]"
            role="progressbar"
            aria-label="Tour progress"
            aria-valuemin={1}
            aria-valuemax={TOUR_STEPS.length}
            aria-valuenow={nav.step + 1}
          >
            <span className="tour-bar block h-full origin-left rounded-full bg-[var(--accent)]" style={{ transform: `scaleX(${(nav.step + 1) / TOUR_STEPS.length})` }} />
          </div>
          <button type="button" className="icon-btn shrink-0" aria-label="End tour" onClick={() => dispatch({ type: 'close' })}>
            <Icon name="x" />
          </button>
        </div>
        <StepPlayer key={step.id} id={step.id} api={api} />
        <div className="flex items-center gap-2 pt-1">
          <button type="button" className="key px-4 py-2.5" disabled={nav.step === 0} onClick={() => dispatch({ type: 'back' })}>
            Back
          </button>
          <span className="hidden flex-1 text-center text-[0.78em] text-[var(--muted)] sm:inline">← → to move · Esc to end</span>
          <button type="button" className="key key--accent ml-auto px-5 py-2.5" onClick={() => dispatch({ type: 'next' })}>
            {last ? 'Finish' : 'Next'}
          </button>
        </div>
      </div>
    </section>
  );
}

/** One step: its caption, and its script, which runs while the step is showing. */
function StepPlayer({ id, api }: { id: TourStepId; api: React.RefObject<Api> }) {
  const step = TOUR_STEPS.find((s) => s.id === id)!;
  const [lines, setLines] = useState<Line[]>([]);
  const [done, setDone] = useState(false);
  const [gaze, setGaze] = useState<{ model: GazeModel; select: GazeSelect } | null>(null);
  const eyes = useRef(new Set<(o: FaceObservation) => void>());
  const subscribeEyes = useCallback((fn: (o: FaceObservation) => void) => {
    const set = eyes.current;
    set.add(fn);
    return () => {
      set.delete(fn);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const listeners = eyes.current;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const sleep = (ms: number) =>
      new Promise<void>((resolve, reject) => setTimeout(() => (cancelled ? reject(CANCELLED) : resolve()), ms));
    const until = async (ok: () => boolean, ms = 5000) => {
      for (let t = 0; t < ms; t += 50) {
        if (ok()) return true;
        await sleep(50);
      }
      return ok();
    };
    const rand = rng(21);
    const ctx: Ctx = {
      api,
      sleep,
      until,
      reduced,
      log: (text, tone = 'info') => {
        if (!cancelled) setLines((l) => [...l, { text, tone }]);
      },
      setGaze: (g) => {
        if (!cancelled) setGaze(g);
      },
      look: async (keys) => {
        const t0 = performance.now();
        for (const k of keys) {
          const wait = t0 + k.at - performance.now();
          if (wait > 0) await sleep(wait);
          else if (cancelled) throw CANCELLED;
          const o: FaceObservation = { t: performance.now(), features: syntheticEye(k.p, rand), blink: k.blink };
          listeners.forEach((fn) => fn(o));
        }
      },
    };
    SCRIPTS[id](ctx)
      .then(() => {
        if (!cancelled) setDone(true);
      })
      .catch((e) => {
        if (e === CANCELLED || cancelled) return;
        ctx.log(`This step stopped early: ${e instanceof Error ? e.message : String(e)}.`, 'no');
        setDone(true);
      });
    const current = api;
    return () => {
      cancelled = true;
      current.current.tr.setCapture(null);
      current.current.tr.setSampleLog(null);
      wardDemo.send({ kind: 'stop' });
    };
  }, [id, api]);

  return (
    <div className="fade-in grid gap-1.5" data-state={done ? 'done' : 'running'}>
      <h2 className="text-[1.15em] font-bold leading-tight">{step.title}</h2>
      <p className="text-[0.95em] leading-snug">{step.caption}</p>
      {step.simulated && (
        <p className="flex items-start gap-1.5 text-[0.8em] font-semibold text-[var(--muted)]">
          <Icon name="sparkles" className="mt-0.5 shrink-0" />
          {step.simulated}
        </p>
      )}
      <div role="status" aria-label="What the demo did">
        <ul className="grid gap-1 text-[0.88em]">
          {lines.map((l, i) => (
            <li key={i} className="fade-in flex items-start gap-1.5">
              <Icon
                name={l.tone === 'ok' ? 'circle-check' : l.tone === 'no' ? 'triangle-alert' : 'circle'}
                className={`mt-0.5 shrink-0 ${l.tone === 'ok' ? 'text-[var(--yes)]' : l.tone === 'no' ? 'text-[var(--alarm-ink)]' : 'text-[var(--muted)]'}`}
              />
              <span>{l.text}</span>
            </li>
          ))}
          {!done && <li className="text-[var(--muted)]">Playing…</li>}
        </ul>
      </div>
      {/* Outside the panel: its transform would otherwise move the fixed-position pointer. */}
      {gaze && createPortal(<GazePointer model={gaze.model} source={subscribeEyes} select={gaze.select} />, document.body)}
    </div>
  );
}

// ---------------------------------------------------------------- shared helpers

const BASE = { speakOnTap: true, listen: false, lang: 'en' as Lang };

/** Demo glove on, demo patient selected (created on first use). */
async function ensureDemo(c: Ctx) {
  const a = () => c.api.current;
  if (a().glove.source !== 'demo' || a().glove.status !== 'connected') a().glove.startDemo();
  if (!(await c.until(() => !!a().glove.demo))) throw new Error('the demo glove did not start');
  const existing = a().profiles.profiles.find((p) => p.name === DEMO_PROFILE_NAME);
  if (!existing) a().profiles.importProfile(JSON.stringify({ gesturetalk: 1, profile: demoProfile() }));
  else if (a().profiles.active?.id !== existing.id) a().profiles.select(existing.id);
  if (!(await c.until(() => a().profiles.active?.name === DEMO_PROFILE_NAME))) throw new Error('the demo patient was not loaded');
}

const water = (c: Ctx) => c.api.current.profiles.active?.signs.find((s) => s.output === WATER_TEXT);
const yes = (c: Ctx) => c.api.current.profiles.active?.signs.find((s) => s.output === 'Yes');

/** If the presenter skipped the teaching step, record the tries offline with the same pipeline. */
async function ensureTaught(c: Ctx) {
  const w = water(c);
  const rest = c.api.current.profiles.active?.rest;
  if (!w || !rest) throw new Error('the demo patient has no “I need water” sign');
  if (w.samples.length >= TEACH_SAMPLES) return;
  c.api.current.profiles.updateSign(w.id, { samples: [...w.samples, ...recordShape(TEACH_SHAPE, TEACH_SAMPLES - w.samples.length, rest)] });
  await c.until(() => (water(c)?.samples.length ?? 0) >= TEACH_SAMPLES);
  c.log(`“${WATER_TEXT}” was taught offline with ${TEACH_SAMPLES} simulated tries, because the teaching step was skipped.`);
}

async function showTab(c: Ctx, tab: TourTab) {
  c.api.current.setTab(tab);
  await c.sleep(450);
}

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`);

function centre(el: HTMLElement): P2 {
  const r = el.getBoundingClientRect();
  return { x: (r.left + r.right) / 2 / window.innerWidth, y: (r.top + r.bottom) / 2 / window.innerHeight };
}

/** Scroll so `el` sits in the middle of the space above the tour panel. */
function reveal(el: Element | null, smooth = false) {
  if (!el) return;
  const panel = document.querySelector('section[aria-label="Guided tour"]')?.getBoundingClientRect().top ?? window.innerHeight;
  const r = el.getBoundingClientRect();
  window.scrollBy({ top: (r.top + r.bottom) / 2 - Math.max(120, panel) / 2, behavior: smooth ? 'smooth' : 'auto' });
}

/** Show which button the script is about to press, then press it as a tap would. */
async function press(c: Ctx, el: HTMLElement) {
  reveal(el, !c.reduced);
  el.classList.add('tour-pick');
  try {
    await c.sleep(800);
  } finally {
    el.classList.remove('tour-pick');
  }
  el.click();
}

const spokeSince = (c: Ctx, text: string, since: number) => c.api.current.app.history.some((h) => h.text === text && h.at >= since);

/** Perform a shape on the demo glove and wait for the recognizer's verdict. */
async function performAndRead(c: Ctx, s: Shape) {
  const prev = c.api.current.tr.last?.at ?? 0;
  c.api.current.glove.demo?.perform(s);
  if (!(await c.until(() => (c.api.current.tr.last?.at ?? 0) > prev, 6000))) return null;
  return c.api.current.tr.last;
}

/** Send a command to the Nurse screen, retrying until the part it needs is showing. */
async function toWard(c: Ctx, cmd: WardDemoCommand, what: string) {
  if (!(await c.until(() => wardDemo.send(cmd), 3000))) throw new Error(`the ${what} is not showing`);
}

/** Wait for the Nurse screen to report an event of this kind. */
async function wardEvent<K extends WardDemoEvent['kind']>(c: Ctx, seen: WardDemoEvent[], kind: K, ms: number) {
  const find = () => seen.find((e): e is Extract<WardDemoEvent, { kind: K }> => e.kind === kind);
  await c.until(() => !!find(), ms);
  return find() ?? null;
}

// ---------------------------------------------------------------- the scripts

const SCRIPTS: Record<TourStepId, (c: Ctx) => Promise<void>> = {
  async why(c) {
    c.api.current.app.setTourSettings(BASE);
    await showTab(c, 'talk');
    await ensureDemo(c);
    c.log('Demo glove connected: 5 finger sensors and motion at 50 Hz, simulated with noise and tremor.', 'ok');
    c.log('Demo patient loaded. Calibration uses the simulator’s known sensor range; “Yes” was pre-taught with the same demo glove.', 'ok');
  },

  async teach(c) {
    c.api.current.app.setTourSettings(BASE);
    await ensureDemo(c);
    await showTab(c, 'signs');
    const w = water(c)!;
    c.api.current.profiles.updateSign(w.id, { samples: [] });
    await c.until(() => water(c)?.samples.length === 0);
    reveal(document.querySelector(`[data-sign="${WATER_TEXT}"]`), !c.reduced);
    const got: Seq[] = [];
    c.api.current.tr.setCapture((seg) => got.push(seg));
    for (let i = 0; i < TEACH_SAMPLES; i++) {
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        c.api.current.glove.demo?.perform(TEACH_SHAPE);
        ok = await c.until(() => got.length > i, 4000);
      }
      if (!ok) throw new Error('the demo glove’s movement was not captured');
      c.api.current.profiles.addSample(w.id, resample(got[i]));
      c.log(`Try ${i + 1} of ${TEACH_SAMPLES} recorded: the segmenter found where the movement starts and ends.`, 'ok');
      await c.sleep(300);
    }
    c.api.current.tr.setCapture(null);
    await c.until(() => (water(c)?.samples.length ?? 0) >= TEACH_SAMPLES);
    const signs = c.api.current.profiles.active?.signs ?? [];
    const report = evaluate(signs.map((s) => ({ id: s.id, samples: s.samples })), c.api.current.app.settings.strictness);
    const r = report[w.id];
    const pct = r?.total ? Math.round((100 * r.correct) / r.total) : 0;
    const mixed = r ? Object.keys(r.confusedWith).filter((k) => k !== '(not recognised)') : [];
    c.log(
      `Self-test, each try checked against the others: ${r?.correct ?? 0} of ${r?.total ?? 0} recognised (${pct}%). ${mixed.length ? 'Sometimes mixed up with another sign.' : 'Never mixed up with “Yes”.'}`,
      pct >= 80 ? 'ok' : 'no',
    );
  },

  async recognise(c) {
    c.api.current.app.setTourSettings(BASE);
    await ensureDemo(c);
    await ensureTaught(c);
    await showTab(c, 'talk');
    await c.sleep(500);
    for (const s of [TEACH_SHAPE, YES_SHAPE, AMBIGUOUS_SHAPE]) {
      const r = await performAndRead(c, s);
      if (!r) c.log(`${s.label}: no movement detected.`, 'no');
      else if (r.sign) c.log(`${s.label} → “${r.sign.output}”, ${Math.round(r.confidence * 100)}% sure, spoken aloud.`, s === AMBIGUOUS_SHAPE ? 'no' : 'ok');
      else c.log(`${s.label} → refused${r.runnerUp ? `: closest was “${r.runnerUp.output}”, but not close enough to be sure` : ''}. Nothing was said; the person is asked to try again.`, 'ok');
      await c.sleep(900);
    }
  },

  async gaze(c) {
    c.api.current.app.setTourSettings(BASE);
    await showTab(c, 'boards');
    const model = simulatedGazeModel();
    c.log(`Simulated 9-dot eye calibration fitted: ${calibrationQuality(model.rms)}, average error ${(model.rms * 100).toFixed(1)}% of the screen.`, 'ok');
    const first = BOARDS[0].phrases.find((p) => p.id === 'water')!.text.en;
    const second = BOARDS[0].phrases.find((p) => p.id === 'reposition')!.text.en;
    const a = byLabel(first), b = byLabel(second);
    if (!a || !b) throw new Error('the Needs board is not showing');
    reveal(a);
    await c.sleep(300);
    c.setGaze({ model, select: 'dwell' });
    await c.sleep(100);
    let since = Date.now();
    await c.look(gazePath({ x: 0.5, y: 0.2 }, centre(a), { holdMs: 2000, reduced: c.reduced }));
    const dwelt = await c.until(() => spokeSince(c, first, since), 1500);
    c.log(dwelt ? `Kept looking for 1 s: “${first}” chosen and spoken.` : `Looking did not choose “${first}”.`, dwelt ? 'ok' : 'no');
    c.setGaze({ model, select: 'blink' });
    since = Date.now();
    const to = centre(b);
    await c.look(gazePath(centre(a), to, { holdMs: 300, reduced: c.reduced, seed: 4 }));
    await c.look(blinkAt(to, 200, 200, 900));
    const early = spokeSince(c, second, since);
    c.log(early ? 'A normal 0.2 s blink chose the button; it should have been ignored.' : `A normal 0.2 s blink on “${second}”: ignored.`, early ? 'no' : 'ok');
    await c.look(blinkAt(to, 200, 800, 1400));
    const blinked = await c.until(() => spokeSince(c, second, since), 1500);
    c.log(blinked ? `Eyes closed on purpose for 0.8 s: “${second}” chosen and spoken.` : `The long blink did not choose “${second}”.`, blinked ? 'ok' : 'no');
  },

  async carer(c) {
    c.api.current.app.setTourSettings({ ...BASE, listen: true });
    await showTab(c, 'carer');
    if (!(await c.until(() => !!byLabel('Type what the carer asked')))) throw new Error('the Carer asks panel is not showing');
    reveal(document.querySelector('[aria-label="Carer asks"]'), !c.reduced);
    for (const q of CARER_QUESTIONS) {
      c.api.current.app.setTourSettings({ ...BASE, listen: true, lang: q.lang });
      await c.sleep(500);
      const replies = suggestReplies(q.text, q.lang, c.api.current.app.learned).replies.map((r) => r.text);
      askCarer(q.text);
      if (!(await c.until(() => replies.every((t) => byLabel(`Answer: ${t}`)), 4000))) throw new Error('the replies did not appear');
      c.log(`Carer typed “${q.text}” → ${replies.map((t) => `“${t}”`).join(' · ')}`, 'ok');
      await c.sleep(1400);
      const pick = replies[q.pick];
      const since = Date.now();
      await press(c, byLabel(`Answer: ${pick}`)!);
      const spoken = await c.until(() => spokeSince(c, pick, since), 2000);
      c.log(spoken ? `Patient picked “${pick}”: spoken${q.lang === 'ta' ? ' in Tamil' : ''}.` : `“${pick}” was not spoken.`, spoken ? 'ok' : 'no');
      await c.sleep(1000);
    }
  },

  async languages(c) {
    await showTab(c, 'boards');
    for (const lang of ['ta', 'hi'] as const) {
      c.api.current.app.setTourSettings({ ...BASE, lang });
      await c.sleep(900);
      const text = BOARDS[0].phrases.find((p) => p.id === 'water')!.text[lang];
      const el = byLabel(text);
      if (!el) throw new Error(`the ${lang} board is not showing`);
      const since = Date.now();
      await press(c, el);
      const spoken = await c.until(() => spokeSince(c, text, since), 2000);
      const name = LANGS.find((l) => l.id === lang)!.name;
      const voices = typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices();
      const voice = describeVoice(voices, lang, '');
      c.log(
        `${name} board: “${text}” ${spoken ? 'spoken' : 'not spoken'}. ${voice.ok ? voice.text : `This computer has no ${name} voice, so the words are shown in large text; a phone adds one under Text-to-speech.`}`,
        spoken ? 'ok' : 'no',
      );
      await c.sleep(1200);
    }
  },

  async drift(c) {
    c.api.current.app.setTourSettings(BASE);
    await ensureDemo(c);
    await ensureTaught(c);
    await showTab(c, 'signs');
    const w = water(c)!, y = yes(c)!;
    const now = Date.now();
    const drifting = sampleDriftDays(now, true), steady = sampleDriftDays(now, false);
    c.api.current.tr.setSampleLog({ [w.id]: drifting, [y.id]: steady });
    await c.sleep(400);
    reveal(document.querySelector(`[data-sign="${WATER_TEXT}"]`), !c.reduced);
    const t = signTrend(drifting);
    c.log(
      `“${WATER_TEXT}”, sample data: from ${Math.round(t.baseline * 100)}% to ${Math.round(t.recent * 100)}% of its refuse limit, and ${Math.round(t.recentMissRate * 100)}% of recent tries refused → “Getting harder to make”, with a Re-record button.`,
      t.status === 'harder' ? 'ok' : 'no',
    );
    c.log(`“Yes”, sample data: ${signTrend(steady).status}, so no nudge.`, 'ok');
  },

  async nurse(c) {
    c.api.current.app.setTourSettings(BASE);
    await showTab(c, 'ward');
    const logBefore = loadWardLog().length;
    const seen: WardDemoEvent[] = [];
    const off = wardDemo.onEvent((e) => seen.push(e));
    try {
      // Attention check: the scripted "Run with misses", no camera.
      await toWard(c, { kind: 'open', sub: 'screen' }, 'Nurse screen');
      await c.sleep(300);
      reveal(document.querySelector('[aria-label="Letters check"]'), !c.reduced);
      await toWard(c, { kind: 'attention', run: NURSE_ATTENTION_RUN }, 'attention check');
      c.log('Attention check, demo run with misses: 10 letters, the patient’s scripted yes signs read as responses.');
      const att = await wardEvent(c, seen, 'attention-result', 30_000);
      if (!att) throw new Error('the attention check gave no result');
      c.log(
        `Letters: ${att.errors} error${att.errors === 1 ? '' : 's'}, ${att.unclear} unclear${att.f4Errors == null ? '' : `; questions and command: ${att.f4Errors} error${att.f4Errors === 1 ? '' : 's'}`}. Screen result: “${att.label}”, for the nurse to act on, not a diagnosis.`,
        'ok',
      );
      reveal(document.querySelector('[aria-label="Result"]'), !c.reduced);
      await c.sleep(2500);

      // Pain cue: the camera-free demo, a scripted resting face and then a grimace.
      await toWard(c, { kind: 'open', sub: 'pain' }, 'Nurse screen');
      await toWard(c, { kind: 'pain' }, 'pain cue');
      c.log('Pain cue demo: 5 s of a scripted resting face as this patient’s baseline, then a scripted grimace.');
      const asked = await wardEvent(c, seen, 'pain-asked', 15_000);
      if (!asked) throw new Error('the pain cue did not ask');
      c.log(`The grimace lasted 2 s above the line: cue level ${asked.level.toFixed(1)} of 10, so it asked “Are you in pain?”.`, 'ok');
      reveal(document.querySelector('[aria-label="Are you in pain"]'), !c.reduced);
      const answered = await wardEvent(c, seen, 'pain-answered', 10_000);
      c.log(
        answered
          ? `Scripted long blink → ${answered.answer === 'yes' ? 'yes, pain confirmed; the pain board opens to show how bad and where' : answered.answer}.`
          : 'No answer from the scripted patient.',
        answered?.answer === 'yes' ? 'ok' : 'no',
      );
      await c.sleep(2000);

      // Handoff summary as an offline QR code.
      await toWard(c, { kind: 'open', sub: 'handoff' }, 'Nurse screen');
      await c.sleep(400);
      await toWard(c, { kind: 'handoff-qr', show: true }, 'handoff summary');
      const qr = await wardEvent(c, seen, 'handoff-qr', 3000);
      if (!qr) throw new Error('the handoff QR code did not appear');
      reveal(document.querySelector('[aria-label="QR code of the handoff text"]'), !c.reduced);
      c.log(
        qr.version != null
          ? `Shift handoff (SBAR) from this device’s records, as a QR code (version ${qr.version}${qr.cut ? ', text cut to fit' : ''}): the next nurse’s phone reads it with no network.`
          : 'Shift handoff (SBAR) from this device’s records: too long for one QR code here, so Copy or Print would be used.',
        qr.version != null ? 'ok' : 'info',
      );
      const added = loadWardLog().length - logBefore;
      c.log(added > 0 ? `${added} entr${added === 1 ? 'y was' : 'ies were'} added to the bedside log during this step.` : 'Bedside log: nothing from this demo was saved.', added > 0 ? 'no' : 'ok');
    } finally {
      off();
    }
  },

  async privacy(c) {
    c.api.current.app.setTourSettings(BASE);
    await showTab(c, 'settings');
    const camera = c.api.current.glove.source === 'camera';
    c.log(`Camera during this tour: ${camera ? 'on' : 'never turned on'}. Microphone: never turned on; the questions were typed.`, camera ? 'no' : 'ok');
    c.log('The app’s security policy lets the page connect only to its own server, and recognition, gaze and replies need no server at all.', 'ok');
    const sw = 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;
    c.log(sw ? 'Offline copy installed: this page opens without a network.' : 'The offline copy installs on the first visit to the deployed app (not in development).', 'info');
  },
};
