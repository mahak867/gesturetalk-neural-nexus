'use client';

// "Look to choose": point with the eyes using the face camera, and choose the looked-at
// button by dwelling on it or by a deliberate long blink. Works on every screen: it drives
// the same [data-scan] buttons that switch scanning and the glove use.
// Maths is in app/lib/gaze.ts. Ideas credited there to Project Iris and OptiKey.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { recordFatigue } from '../hooks/useFatigue';
import { useGlove } from '../hooks/useGlove';
import {
  accuracyLevel, applyGazeModel, BlinkSelect, calibrationTargets, CHECK_TARGETS, checkError, DriftCorrector, Dwell,
  fitGazeModel, fitLookFusion, headGain, isGazeModel, Median3, modelError, OneEuro2D, recentre, robustMean, snapReach,
  snapTarget, type GazeModel, type P2, type Target,
} from '../lib/gaze';
import type { FaceObservation } from '../lib/cameraSource';
import type { GazeSelect } from '../lib/settings';
import { load, save } from '../lib/storage';
import { Icon } from './Icon';

// v3: adds the eyeLook blending. Older saved models are ignored, so calibration runs once more.
const MODEL_KEY = 'gt.gazeModel.v3';
const CALIBRATE_EVENT = 'gt:gaze-calibrate';

/** Ask the gaze layer to (re)run calibration, e.g. from Settings. */
export function requestGazeCalibration() {
  window.dispatchEvent(new Event(CALIBRATE_EVENT));
}

export function GazeLayer() {
  const { settings, setSettings } = useApp();
  const { source, cameraMode } = useGlove();
  const live = settings.gaze && source === 'camera' && cameraMode === 'face';
  const [model, setModel] = useState<GazeModel | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [centring, setCentring] = useState(false);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- read device storage after hydration */
    setModel(load(MODEL_KEY, null, isGazeModel));
    setLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    const ask = () => setCalibrating(true);
    window.addEventListener(CALIBRATE_EVENT, ask);
    return () => window.removeEventListener(CALIBRATE_EVENT, ask);
  }, []);

  if (!live || !loaded) return null;
  if (calibrating || !model) {
    return (
      <GazeCalibration
        points={settings.gazePoints}
        onDone={(m) => {
          save(MODEL_KEY, m);
          setModel(m);
          setCalibrating(false);
        }}
        onCancel={() => {
          setCalibrating(false);
          if (!model) setSettings({ gaze: false });
        }}
      />
    );
  }
  if (centring) {
    return (
      <GazeRecentre
        model={model}
        onDone={(m) => {
          save(MODEL_KEY, m);
          setModel(m);
          setCentring(false);
        }}
        onRecalibrate={() => { setCentring(false); setCalibrating(true); }}
        onCancel={() => setCentring(false)}
      />
    );
  }
  return (
    <GazePointer
      model={model}
      onRecentre={() => setCentring(true)}
      onRecalibrate={() => setCalibrating(true)}
      onStop={() => setSettings({ gaze: false })}
    />
  );
}

interface Hit { t: Target; el: HTMLElement }

const ids = new WeakMap<HTMLElement, string>();
let nextId = 0;
const idOf = (el: HTMLElement) => {
  let id = ids.get(el);
  if (!id) ids.set(el, (id = `g${nextId++}`));
  return id;
};

/**
 * Buttons the eyes can choose: scan targets in the top-most open dialog, else the page.
 * `board` is true when the page is a board of a few big tiles (marked data-gaze-board),
 * where the pointer may snap from further away.
 */
function collectTargets(): { hits: Hit[]; board: boolean } {
  const modals = [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].filter((m) => !m.closest('[data-gaze-ui]'));
  const scope: ParentNode = modals[modals.length - 1] ?? document;
  const board = !!scope.querySelector('[data-gaze-board]');
  const out: Hit[] = [];
  for (const el of scope.querySelectorAll<HTMLElement>('[data-scan]')) {
    if (el.closest('[data-gaze-ui]') || (el as HTMLButtonElement).disabled || el.offsetParent === null) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > window.innerHeight) continue;
    out.push({ el, t: { id: idOf(el), left: r.left, top: r.top, right: r.right, bottom: r.bottom } });
  }
  return { hits: out, board };
}

const RING = 64;
const R = (RING - 8) / 2;
const CIRC = 2 * Math.PI * R;

/**
 * The eye pointer. Reads face observations from the camera, or from `source` when given
 * (the guided demo feeds scripted eye readings through the same smoothing, snapping,
 * dwell and blink logic, and the caller shows its own status). `select` overrides the
 * dwell / blink setting.
 */
export function GazePointer({ model, onRecentre, onRecalibrate, onStop, source, select }: {
  model: GazeModel;
  onRecentre?: () => void;
  onRecalibrate?: () => void;
  onStop?: () => void;
  source?: (fn: (o: FaceObservation) => void) => () => void;
  select?: GazeSelect;
}) {
  const { settings } = useApp();
  const { subscribeFace: cameraFace } = useGlove();
  const subscribeFace = source ?? cameraFace;
  const selectRef = useRef(select);
  useEffect(() => { selectRef.current = select; }, [select]);
  // Only real eye readings feed the tiring check, not the guided demo's script.
  const liveRef = useRef(!source);
  useEffect(() => { liveRef.current = !source; }, [source]);
  const cursor = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const ring = useRef<SVGSVGElement>(null);
  const arc = useRef<SVGCircleElement>(null);
  const cfg = useRef(settings);
  const [seen, setSeen] = useState(true);

  useEffect(() => { cfg.current = settings; }, [settings]);

  useEffect(() => {
    // Filter in 0..1 screen units: ~0.6 Hz cut-off at rest, opening up quickly during a saccade.
    const smooth = new OneEuro2D(0.6, 1.2);
    // Drops one-frame tracking glitches before smoothing.
    const median = new Median3();
    const dwell = new Dwell(cfg.current.gazeDwellMs);
    const blink = new BlinkSelect(cfg.current.gazeBlinkMs);
    // Each choice made with the eyes nudges out slow drift (the head settling, the camera shifting).
    const drift = new DriftCorrector();
    const error = modelError(model);
    let targets: Hit[] = [];
    let board = false;
    let targetsAt = -Infinity;
    let current: Hit | null = null;
    let point: P2 | null = null;
    let wasSeen = true;
    // When the pointer first rested on a button since the last choice (for the tiring check).
    let acquiredAt: number | null = null;
    let lastOn = -Infinity;

    const draw = (hit: Hit | null, progress: number) => {
      const c = cursor.current, f = frame.current, g = ring.current, a = arc.current;
      if (!c || !f || !g || !a) return;
      if (point) {
        c.style.opacity = '1';
        c.style.transform = `translate(${point.x * window.innerWidth}px, ${point.y * window.innerHeight}px)`;
      } else c.style.opacity = '0';
      if (hit) {
        const { left, top, right, bottom } = hit.t;
        f.style.opacity = '1';
        f.style.transform = `translate(${left - 6}px, ${top - 6}px)`;
        f.style.width = `${right - left + 12}px`;
        f.style.height = `${bottom - top + 12}px`;
        g.style.opacity = progress > 0 ? '1' : '0';
        g.style.transform = `translate(${(left + right) / 2 - RING / 2}px, ${(top + bottom) / 2 - RING / 2}px)`;
        a.style.strokeDashoffset = `${CIRC * (1 - progress)}`;
      } else {
        f.style.opacity = '0';
        g.style.opacity = '0';
      }
    };

    const choose = (hit: Hit, t: number) => {
      if (point && liveRef.current) {
        const { left, top, right, bottom } = hit.t;
        const w = window.innerWidth, h = window.innerHeight;
        const error = Math.hypot(point.x * w - (left + right) / 2, point.y * h - (top + bottom) / 2) / Math.hypot(w, h);
        recordFatigue({ kind: 'gaze', at: Date.now(), error, ms: acquiredAt == null ? 0 : Math.max(0, t - acquiredAt) });
      }
      acquiredAt = null;
      if (point) {
        const { left, top, right, bottom } = hit.t;
        drift.learn(point, { x: (left + right) / 2 / window.innerWidth, y: (top + bottom) / 2 / window.innerHeight });
      }
      navigator.vibrate?.(30);
      hit.el.click();
      const f = frame.current;
      if (f) {
        f.classList.remove('gaze-chosen');
        void f.offsetWidth;
        f.classList.add('gaze-chosen');
      }
      dwell.reset();
      targetsAt = -Infinity; // the screen may have changed
    };

    const unsubscribe = subscribeFace((o) => {
      const c = cfg.current;
      const mode = selectRef.current ?? c.gazeSelect;
      dwell.dwellMs = c.gazeDwellMs;
      blink.minMs = c.gazeBlinkMs;
      if (o.t - targetsAt > 300) {
        ({ hits: targets, board } = collectTargets());
        targetsAt = o.t;
        if (current) current = targets.find((h) => h.t.id === current!.t.id) ?? null;
      }
      const isSeen = !!o.features;
      if (isSeen !== wasSeen) { wasSeen = isSeen; setSeen(isSeen); }
      if (!o.features) {
        point = null;
        blink.reset();
        smooth.reset();
        median.reset();
        current = null;
        dwell.update(null, o.t);
        draw(null, 0);
        return;
      }
      const b = blink.update(o.blink, o.t);
      // While the eyes are shut the iris reading is meaningless: hold the pointer still.
      if (!b.closed) {
        const raw = median.filter(drift.apply(applyGazeModel(model, o.features)));
        point = smooth.filter({ x: Math.min(1.05, Math.max(-0.05, raw.x)), y: Math.min(1.05, Math.max(-0.05, raw.y)) }, o.t);
        const px = { x: point.x * window.innerWidth, y: point.y * window.innerHeight };
        // Snap from further away when the measured error is larger, and on boards of big tiles.
        const reach = snapReach(window.innerWidth, window.innerHeight, error, board);
        const t = snapTarget(px, targets.map((h) => h.t), reach, current?.t.id ?? null);
        current = t ? targets.find((h) => h.t.id === t.id) ?? null : null;
      }
      if (current) {
        if (acquiredAt == null || o.t - lastOn > 3000) acquiredAt = o.t;
        lastOn = o.t;
      }
      let progress = 0;
      if (mode !== 'blink') {
        // Emergency buttons need a longer look, so a wandering gaze doesn't raise the alarm.
        const urgent = !!current?.el.matches('.key--urgent, .pill--urgent');
        const d = dwell.update(b.closed ? null : current?.t.id ?? null, o.t, c.gazeDwellMs * (urgent ? 1.5 : 1));
        progress = d.progress;
        if (d.fire && current) { choose(current, o.t); progress = 0; }
      }
      if (b.fire && mode !== 'dwell' && current) choose(current, o.t);
      draw(current, progress);
    });
    return unsubscribe;
  }, [model, subscribeFace]);

  const hi = settings.lang === 'hi';
  const level = accuracyLevel(modelError(model));
  const levelText = hi
    ? { good: 'सटीकता: अच्छी', fair: 'सटीकता: ठीक', poor: 'सटीकता: कम' }[level]
    : { good: 'Accuracy: good', fair: 'Accuracy: fair', poor: 'Accuracy: low' }[level];
  return (
    <div data-gaze-ui>
      <div ref={cursor} className="gaze-cursor" style={{ opacity: 0 }} aria-hidden />
      <div ref={frame} className="gaze-frame" style={{ opacity: 0 }} aria-hidden />
      <svg ref={ring} className="gaze-ring" width={RING} height={RING} style={{ opacity: 0 }} aria-hidden>
        <circle cx={RING / 2} cy={RING / 2} r={R} stroke="rgb(0 0 0 / 0.25)" />
        <circle
          ref={arc}
          cx={RING / 2}
          cy={RING / 2}
          r={R}
          stroke="var(--focus)"
          strokeLinecap="round"
          strokeDasharray={CIRC}
          strokeDashoffset={CIRC}
          transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
        />
      </svg>
      {!source && <div className="fixed bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+0.5rem)] left-1/2 z-[62] flex -translate-x-1/2 items-center gap-1 rounded-full border-[1.5px] border-[var(--line)] bg-[var(--surface)] p-1 pl-3 text-[0.85em] shadow-[var(--shadow-lg)]">
        <Icon name="eye" className={seen ? 'text-[var(--accent)]' : 'text-[var(--alarm-ink)]'} />
        <span role="status" className="px-1 font-semibold">
          {seen
            ? (select ?? settings.gazeSelect) === 'blink'
              ? hi ? 'देखें, फिर लंबी पलक झपकाएँ' : 'Look, then a long blink'
              : hi ? 'चुनने के लिए देखते रहें' : 'Look to choose'
            : hi ? 'आँखें नहीं दिख रहीं' : 'Can’t see your eyes'}
        </span>
        <span className={`hidden pr-1 sm:inline ${level === 'poor' ? 'text-[var(--alarm-ink)]' : 'text-[var(--muted)]'}`}>{levelText}</span>
        {onRecentre && <button type="button" className="pill py-1.5" onClick={onRecentre} title={hi ? 'एक बिंदु देखकर पॉइंटर को फिर से बीच में लाएँ' : 'Look at one dot to line the pointer up again'}>{hi ? 'केंद्र ठीक करें' : 'Re-centre'}</button>}
        {onRecalibrate && <button type="button" className="pill py-1.5" onClick={onRecalibrate}>{hi ? 'फिर से सेट करें' : 'Recalibrate'}</button>}
        {onStop && <button type="button" className="pill py-1.5" onClick={onStop} aria-label="Stop look to choose"><Icon name="x" /></button>}
      </div>}
    </div>
  );
}


// Calibration timing. Each dot: let the eyes settle, then collect; move on once enough
// clean frames are in (or give up on that dot after MAX_MS, e.g. while the eyes were shut).
const SETTLE_MS = 600;
const COLLECT_MS = 1000;
const CHECK_COLLECT_MS = 800;
const HEAD_MS = 4500;
const MAX_MS = 4000;
const MIN_SAMPLES = 8;
/** Frames with the eyes more than this closed are skipped: the iris reading is unreliable. */
const BLINK_SKIP = 0.35;

interface Step { kind: 'dot' | 'head' | 'check'; t: P2; n: number; of: number }

function buildSteps(points: 5 | 9): Step[] {
  const dots = calibrationTargets(points);
  return [
    ...dots.map((t, i) => ({ kind: 'dot' as const, t, n: i + 1, of: dots.length })),
    { kind: 'head' as const, t: { x: 0.5, y: 0.5 }, n: 1, of: 1 },
    ...CHECK_TARGETS.map((t, i) => ({ kind: 'check' as const, t, n: i + 1, of: CHECK_TARGETS.length })),
  ];
}

const stepMs = (s: Step) => (s.kind === 'head' ? HEAD_MS : SETTLE_MS + (s.kind === 'check' ? CHECK_COLLECT_MS : COLLECT_MS));

interface CalResult { model: GazeModel | null; error: number | null; headMeasured: boolean }

/**
 * Full-screen calibration in three parts: dots to look at (fit the eyes → screen map), a
 * short head check (measure how the eyes move against the head, so head movement doesn't
 * move the pointer), and four check dots that measure the real accuracy. During the check
 * and on the result screen a live dot shows where the eyes land.
 */
function GazeCalibration({ points, onDone, onCancel }: { points: 5 | 9; onDone: (m: GazeModel) => void; onCancel: () => void }) {
  const { settings } = useApp();
  const { subscribeFace } = useGlove();
  const [phase, setPhase] = useState<'intro' | 'run' | 'result'>('intro');
  const [idx, setIdx] = useState(0);
  const [result, setResult] = useState<CalResult | null>(null);
  const [seen, setSeen] = useState(false);
  const steps = useMemo(() => buildSteps(points), [points]);
  const samples = useRef<number[][][]>([]);
  const started = useRef(0);
  const idxRef = useRef(0);
  const modelRef = useRef<GazeModel | null>(null);
  const headRef = useRef(false);
  const live = useRef<HTMLDivElement>(null);
  const hi = settings.lang === 'hi';

  const begin = useCallback(() => {
    samples.current = steps.map(() => []);
    modelRef.current = null;
    headRef.current = false;
    idxRef.current = 0;
    started.current = performance.now();
    setIdx(0);
    setResult(null);
    setPhase('run');
  }, [steps]);

  useEffect(() => {
    const smooth = new OneEuro2D(0.6, 1.2);
    const median = new Median3();
    return subscribeFace((o) => {
      setSeen(!!o.features);
      const step = steps[idxRef.current];
      if (phase === 'run' && o.features && o.blink < BLINK_SKIP && o.t - started.current >= SETTLE_MS) {
        samples.current[idxRef.current]?.push(o.features);
      }
      // Live dot: once a model exists (check dots and the result screen).
      const el = live.current;
      if (!el) return;
      const m = modelRef.current;
      const show = m && o.features && o.blink < BLINK_SKIP && (phase === 'result' || (phase === 'run' && step?.kind === 'check'));
      if (!show) {
        el.style.opacity = '0';
        if (!o.features) { smooth.reset(); median.reset(); }
        return;
      }
      const raw = median.filter(applyGazeModel(m, o.features!));
      const p = smooth.filter({ x: Math.min(1, Math.max(0, raw.x)), y: Math.min(1, Math.max(0, raw.y)) }, o.t);
      el.style.opacity = '1';
      el.style.transform = `translate(${p.x * window.innerWidth}px, ${p.y * window.innerHeight}px)`;
    });
  }, [subscribeFace, phase, steps]);

  useEffect(() => {
    if (phase !== 'run') return;
    const dotSteps = () => steps.map((s, i) => ({ s, i })).filter((x) => x.s.kind === 'dot');
    const checkSteps = () => steps.map((s, i) => ({ s, i })).filter((x) => x.s.kind === 'check');
    const fit = (extra: { samples: number[][]; t: P2 }[], gain: { kx: number; ky: number }) => {
      const pts = [...dotSteps().map(({ s, i }) => ({ samples: samples.current[i], t: s.t })), ...extra].filter((p) => p.samples.length >= 3);
      if (pts.length < 4) return null;
      // How much to trust the eyeLook scores against the iris, from the spread at each dot.
      const fuse = fitLookFusion(pts.map((p) => p.samples));
      return fitGazeModel(pts.map((p) => robustMean(p.samples)), pts.map((p) => p.t), { ...gain, fuse });
    };
    const finish = (r: CalResult) => {
      window.clearInterval(id);
      modelRef.current = r.model;
      setResult(r);
      setPhase('result');
    };
    const id = window.setInterval(() => {
      const step = steps[idxRef.current];
      const el = performance.now() - started.current;
      const n = samples.current[idxRef.current]?.length ?? 0;
      const done = step.kind === 'head' ? el >= HEAD_MS : (el >= stepMs(step) && n >= MIN_SAMPLES) || el >= MAX_MS;
      if (!done) return;
      if (step.kind === 'head') {
        const g = headGain(samples.current[idxRef.current]);
        headRef.current = g.moved;
        const m = fit([], g);
        if (!m) return finish({ model: null, error: null, headMeasured: false });
        modelRef.current = m;
      }
      if (idxRef.current >= steps.length - 1) {
        const m = modelRef.current!;
        const checks = checkSteps().map(({ s, i }) => ({ samples: samples.current[i], t: s.t }));
        const error = checkError(m, checks, window.innerWidth / window.innerHeight);
        // Measure on the check dots first, then learn from them too: the final map uses every dot.
        const all = fit(checks, { kx: m.kx, ky: m.ky });
        const final = all ?? m;
        return finish({ model: { ...final, error }, error, headMeasured: headRef.current });
      }
      idxRef.current += 1;
      started.current = performance.now();
      setIdx(idxRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, steps]);

  const step = steps[idx];
  const shown = result?.model ? (result.error ?? result.model.loo) : null;
  const level = shown != null ? accuracyLevel(shown) : null;
  const pct = shown != null ? Math.max(1, Math.round(shown * 100)) : 0;
  const total = Math.round(steps.reduce((s, x) => s + stepMs(x), 0) / 1000);

  const runText = !seen
    ? hi ? 'आँखें नहीं दिख रहीं — कैमरे की ओर देखें' : 'Can’t see your eyes — face the camera'
    : step.kind === 'dot'
      ? hi ? `बिंदु को देखें · ${step.n} / ${step.of}` : `Look at the dot · ${step.n} of ${step.of}`
      : step.kind === 'head'
        ? hi
          ? 'बिंदु को देखते रहें, और सिर को धीरे से थोड़ा दाएँ-बाएँ और ऊपर-नीचे घुमाएँ। सिर न हिला सकें तो बस देखते रहें।'
          : 'Keep looking at the dot and gently turn your head a little side to side, then up and down. If you can’t move your head, just keep looking.'
        : hi ? `जाँच: बिंदु को देखें · ${step.n} / ${step.of}` : `Checking: look at the dot · ${step.n} of ${step.of}`;

  return (
    <div data-gaze-ui role="dialog" aria-modal="true" aria-label="Eye calibration" className="overlay fixed inset-0 z-[70] bg-[var(--bg)]">
      <div ref={live} className="gaze-cursor" style={{ opacity: 0, zIndex: 72 }} aria-hidden />
      {phase === 'run' && (
        <span
          key={idx}
          aria-hidden
          className={`gaze-dot absolute h-9 w-9 rounded-full border-[6px] bg-[var(--focus)] ${step.kind === 'head' ? 'border-[var(--ink)]' : 'border-[var(--accent)]'}`}
          style={{ left: `${step.t.x * 100}%`, top: `${step.t.y * 100}%`, ['--dot-ms' as string]: `${stepMs(step)}ms` }}
        />
      )}
      {phase === 'run' && (
        <p
          role="status"
          className={`absolute inset-x-0 mx-auto max-w-xl px-6 text-center ${step.kind === 'head' ? 'top-[calc(50%+3rem)] text-[1.1em] font-semibold' : 'top-[max(1rem,env(safe-area-inset-top))] text-[0.95em] text-[var(--muted)]'}`}
        >
          {runText}
        </p>
      )}
      {phase !== 'run' && (
        <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
          <Icon name="eye" className="text-[3rem] text-[var(--accent)]" />
          {phase === 'intro' ? (
            <>
              <h2 className="text-[1.5em] font-bold">{hi ? 'आँखों से चुनना सेट करें' : 'Set up Look to choose'}</h2>
              <p className="text-[var(--muted)]">
                {hi
                  ? `${points} बिंदु एक-एक करके दिखेंगे। हर बिंदु को देखते रहें जब तक वह छोटा न हो जाए। फिर बीच के बिंदु को देखते हुए सिर थोड़ा घुमाएँ, और आख़िर में 4 बिंदुओं से जाँच होगी। लगभग ${total} सेकंड।`
                  : `${points} dots will appear one at a time. Look at each dot until it shrinks. Then keep looking at the middle dot while you gently move your head, and last, 4 more dots check how accurate it is. About ${total} seconds.`}
              </p>
              <p role="status" className={`text-[0.9em] font-semibold ${seen ? 'text-[var(--yes)]' : 'text-[var(--alarm-ink)]'}`}>
                {seen ? (hi ? 'आँखें दिख रही हैं' : 'Eyes seen') : hi ? 'आँखें नहीं दिख रहीं' : 'Can’t see the eyes yet'}
              </p>
              <button type="button" className="key key--accent w-full py-4 text-[1.1em]" disabled={!seen} onClick={begin}>
                {hi ? 'शुरू करें' : 'Start'}
              </button>
            </>
          ) : result?.model && level ? (
            <>
              <h2 className="text-[1.5em] font-bold">
                {level === 'good'
                  ? hi ? 'आँखों से चुनना सटीक है' : 'Eye pointing is accurate'
                  : level === 'fair'
                    ? hi ? 'आँखों से चुनना ठीक-ठाक है' : 'Eye pointing is fair'
                    : hi ? 'अभी पर्याप्त सटीक नहीं' : 'Not accurate enough yet'}
              </h2>
              <p className="text-[var(--muted)]">
                {hi
                  ? `आप जहाँ देखते हैं, पॉइंटर उससे लगभग स्क्रीन की चौड़ाई के ${pct}% के भीतर पहुँचता है। ${
                    level === 'good' ? 'हर बोर्ड के लिए काफ़ी है।' : level === 'fair' ? 'देखकर चुनें के बड़े खानों के लिए ठीक है।' : 'चेहरे पर रोशनी बढ़ाएँ, कैमरा आँखों की ऊँचाई पर रखें, और फिर से सेट करें।'}`
                  : `The pointer lands within about ${pct}% of the screen width of where you look. ${
                    level === 'good'
                      ? 'That is enough for every board.'
                      : level === 'fair'
                        ? 'That is fine for the big tiles on the Look screen; small buttons may need a second look.'
                        : 'Put more light on the face, bring the camera to eye level, and calibrate again.'}`}
              </p>
              <p className="text-[0.9em] text-[var(--muted)]">
                {result.headMeasured
                  ? hi ? 'सिर की हलचल भी मापी गई, इसलिए सिर थोड़ा हिलने से पॉइंटर नहीं भटकेगा।' : 'Head movement was measured too, so small head movements won’t throw the pointer off.'
                  : hi ? 'सिर अभी जहाँ है वहीं रखने की कोशिश करें।' : 'Try to keep your head about where it is now.'}
                {' '}
                {hi ? 'चारों ओर देखें: बिंदु दिखाता है कि आँखें कहाँ पहुँचती हैं।' : 'Look around: the dot shows where your eyes land.'}
              </p>
              {level === 'poor' ? (
                <>
                  <button type="button" className="key key--accent w-full py-4 text-[1.1em]" onClick={begin}>{hi ? 'फिर से सेट करें' : 'Calibrate again'}</button>
                  <button type="button" className="key w-full py-3" onClick={() => onDone(result.model!)}>{hi ? 'फिर भी इस्तेमाल करें' : 'Use it anyway'}</button>
                </>
              ) : (
                <>
                  <button type="button" className="key key--accent w-full py-4 text-[1.1em]" onClick={() => onDone(result.model!)}>{hi ? 'इसे इस्तेमाल करें' : 'Use it'}</button>
                  <button type="button" className="key w-full py-3" onClick={begin}>{hi ? 'फिर से सेट करें' : 'Calibrate again'}</button>
                </>
              )}
            </>
          ) : (
            <>
              <h2 className="text-[1.5em] font-bold">{hi ? 'आँखें ठीक से नहीं दिखीं' : 'Couldn’t see the eyes well enough'}</h2>
              <p className="text-[var(--muted)]">{hi ? 'चेहरे पर रोशनी बढ़ाएँ और फिर से करें।' : 'Put more light on the face, bring the camera closer, and try again.'}</p>
              <button type="button" className="key key--accent w-full py-4" onClick={begin}>{hi ? 'फिर से करें' : 'Try again'}</button>
            </>
          )}
          <button type="button" className="key key--ghost w-full py-3" onClick={onCancel}>{hi ? 'रद्द करें' : 'Cancel'}</button>
        </div>
      )}
    </div>
  );
}

const CENTRE: P2 = { x: 0.5, y: 0.5 };

/**
 * Quick re-centre: one dot in the middle for about 2 seconds. Shifts the saved map so the
 * pointer lines up again after the camera, screen or bed has moved, without a full calibration.
 */
function GazeRecentre({ model, onDone, onRecalibrate, onCancel }: {
  model: GazeModel;
  onDone: (m: GazeModel) => void;
  onRecalibrate: () => void;
  onCancel: () => void;
}) {
  const { settings } = useApp();
  const { subscribeFace } = useGlove();
  const [failed, setFailed] = useState(false);
  const [seen, setSeen] = useState(true);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);
  const hi = settings.lang === 'hi';

  useEffect(() => {
    if (failed) return;
    const samples: number[][] = [];
    const start = performance.now();
    const unsubscribe = subscribeFace((o) => {
      setSeen(!!o.features);
      if (o.features && o.blink < BLINK_SKIP && o.t - start >= SETTLE_MS) samples.push(o.features);
    });
    const id = window.setInterval(() => {
      const el = performance.now() - start;
      if (!((el >= SETTLE_MS + COLLECT_MS && samples.length >= MIN_SAMPLES) || el >= MAX_MS)) return;
      window.clearInterval(id);
      const m = recentre(model, samples, CENTRE);
      if (m) done.current(m);
      else setFailed(true);
    }, 100);
    return () => { unsubscribe(); window.clearInterval(id); };
  }, [failed, model, subscribeFace]);

  return (
    <div data-gaze-ui role="dialog" aria-modal="true" aria-label="Re-centre eye pointing" className="overlay fixed inset-0 z-[70] bg-[var(--bg)]">
      {!failed ? (
        <>
          <span
            aria-hidden
            className="gaze-dot absolute h-9 w-9 rounded-full border-[6px] border-[var(--accent)] bg-[var(--focus)]"
            style={{ left: `${CENTRE.x * 100}%`, top: `${CENTRE.y * 100}%`, ['--dot-ms' as string]: `${SETTLE_MS + COLLECT_MS}ms` }}
          />
          <p role="status" className="absolute inset-x-0 top-[max(1rem,env(safe-area-inset-top))] mx-auto max-w-xl px-6 text-center text-[0.95em] text-[var(--muted)]">
            {!seen
              ? hi ? 'आँखें नहीं दिख रहीं — कैमरे की ओर देखें' : 'Can’t see your eyes — face the camera'
              : hi ? 'बिंदु को देखते रहें' : 'Keep looking at the dot'}
          </p>
        </>
      ) : (
        <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
          <Icon name="eye" className="text-[3rem] text-[var(--accent)]" />
          <h2 className="text-[1.5em] font-bold">{hi ? 'केंद्र ठीक नहीं हो सका' : 'Couldn’t re-centre'}</h2>
          <p className="text-[var(--muted)]">
            {hi
              ? 'आँखें बिंदु पर नहीं टिकीं, या पॉइंटर बहुत दूर था। फिर से करें, या पूरा सेटअप दोबारा करें।'
              : 'The eyes didn’t stay on the dot, or the pointer was too far off. Try again, or calibrate fully.'}
          </p>
          <button type="button" className="key key--accent w-full py-4 text-[1.1em]" onClick={() => setFailed(false)}>{hi ? 'फिर से करें' : 'Try again'}</button>
          <button type="button" className="key w-full py-3" onClick={onRecalibrate}>{hi ? 'फिर से सेट करें' : 'Calibrate fully'}</button>
          <button type="button" className="key key--ghost w-full py-3" onClick={onCancel}>{hi ? 'रद्द करें' : 'Cancel'}</button>
        </div>
      )}
    </div>
  );
}
