'use client';

// "Look to choose": point with the eyes using the face camera, and choose the looked-at
// button by dwelling on it or by a deliberate long blink. Works on every screen: it drives
// the same [data-scan] buttons that switch scanning and the glove use.
// Maths is in app/lib/gaze.ts. Ideas credited there to Project Iris and OptiKey.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { useGlove } from '../hooks/useGlove';
import {
  applyGazeModel, BlinkSelect, calibrationQuality, calibrationTargets, Dwell, fitGazeModel, isGazeModel,
  medianFeatures, OneEuro2D, snapTarget, type GazeModel, type P2, type Target,
} from '../lib/gaze';
import type { FaceObservation } from '../lib/cameraSource';
import type { GazeSelect } from '../lib/settings';
import { load, save } from '../lib/storage';
import { Icon } from './Icon';

const MODEL_KEY = 'gt.gazeModel';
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
  return <GazePointer model={model} onRecalibrate={() => setCalibrating(true)} onStop={() => setSettings({ gaze: false })} />;
}

interface Hit { t: Target; el: HTMLElement }

const ids = new WeakMap<HTMLElement, string>();
let nextId = 0;
const idOf = (el: HTMLElement) => {
  let id = ids.get(el);
  if (!id) ids.set(el, (id = `g${nextId++}`));
  return id;
};

/** Buttons the eyes can choose: scan targets in the top-most open dialog, else the page. */
function collectTargets(): Hit[] {
  const modals = [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].filter((m) => !m.closest('[data-gaze-ui]'));
  const scope: ParentNode = modals[modals.length - 1] ?? document;
  const out: Hit[] = [];
  for (const el of scope.querySelectorAll<HTMLElement>('[data-scan]')) {
    if (el.closest('[data-gaze-ui]') || (el as HTMLButtonElement).disabled || el.offsetParent === null) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > window.innerHeight) continue;
    out.push({ el, t: { id: idOf(el), left: r.left, top: r.top, right: r.right, bottom: r.bottom } });
  }
  return out;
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
export function GazePointer({ model, onRecalibrate, onStop, source, select }: {
  model: GazeModel;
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
    const dwell = new Dwell(cfg.current.gazeDwellMs);
    const blink = new BlinkSelect(cfg.current.gazeBlinkMs);
    let targets: Hit[] = [];
    let targetsAt = -Infinity;
    let current: Hit | null = null;
    let point: P2 | null = null;
    let wasSeen = true;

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

    const choose = (hit: Hit) => {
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
        targets = collectTargets();
        targetsAt = o.t;
        if (current) current = targets.find((h) => h.t.id === current!.t.id) ?? null;
      }
      const isSeen = !!o.features;
      if (isSeen !== wasSeen) { wasSeen = isSeen; setSeen(isSeen); }
      if (!o.features) {
        point = null;
        blink.reset();
        smooth.reset();
        current = null;
        dwell.update(null, o.t);
        draw(null, 0);
        return;
      }
      const b = blink.update(o.blink, o.t);
      // While the eyes are shut the iris reading is meaningless: hold the pointer still.
      if (!b.closed) {
        const raw = applyGazeModel(model, o.features);
        point = smooth.filter({ x: Math.min(1.05, Math.max(-0.05, raw.x)), y: Math.min(1.05, Math.max(-0.05, raw.y)) }, o.t);
        const px = { x: point.x * window.innerWidth, y: point.y * window.innerHeight };
        const reach = Math.min(window.innerWidth, window.innerHeight) * 0.12;
        const t = snapTarget(px, targets.map((h) => h.t), reach, current?.t.id ?? null);
        current = t ? targets.find((h) => h.t.id === t.id) ?? null : null;
      }
      let progress = 0;
      if (mode !== 'blink') {
        // Emergency buttons need a longer look, so a wandering gaze doesn't raise the alarm.
        const urgent = !!current?.el.matches('.key--urgent, .pill--urgent');
        const d = dwell.update(b.closed ? null : current?.t.id ?? null, o.t, c.gazeDwellMs * (urgent ? 1.5 : 1));
        progress = d.progress;
        if (d.fire && current) { choose(current); progress = 0; }
      }
      if (b.fire && mode !== 'dwell' && current) choose(current);
      draw(current, progress);
    });
    return unsubscribe;
  }, [model, subscribeFace]);

  const hi = settings.lang === 'hi';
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
        {onRecalibrate && <button type="button" className="pill py-1.5" onClick={onRecalibrate}>{hi ? 'फिर से सेट करें' : 'Recalibrate'}</button>}
        {onStop && <button type="button" className="pill py-1.5" onClick={onStop} aria-label="Stop look to choose"><Icon name="x" /></button>}
      </div>}
    </div>
  );
}

const SETTLE_MS = 600;
const COLLECT_MS = 1000;
const MAX_MS = 4000;
const MIN_SAMPLES = 6;

/** Full-screen dots. The person follows each with their eyes; the fit maps eyes → screen. */
function GazeCalibration({ points, onDone, onCancel }: { points: 5 | 9; onDone: (m: GazeModel) => void; onCancel: () => void }) {
  const { settings } = useApp();
  const { subscribeFace } = useGlove();
  const [phase, setPhase] = useState<'intro' | 'run' | 'result'>('intro');
  const [idx, setIdx] = useState(0);
  const [result, setResult] = useState<GazeModel | null>(null);
  const [seen, setSeen] = useState(false);
  const dots = useMemo(() => calibrationTargets(points), [points]);
  const samples = useRef<number[][][]>([]);
  const started = useRef(0);
  const idxRef = useRef(0);
  const hi = settings.lang === 'hi';

  const begin = useCallback(() => {
    samples.current = calibrationTargets(points).map(() => []);
    idxRef.current = 0;
    started.current = performance.now();
    setIdx(0);
    setResult(null);
    setPhase('run');
  }, [points]);

  useEffect(() => {
    return subscribeFace((o) => {
      setSeen(!!o.features);
      if (phase !== 'run' || !o.features || o.blink > 0.5) return;
      const el = o.t - started.current;
      if (el >= SETTLE_MS) samples.current[idxRef.current]?.push(o.features);
    });
  }, [subscribeFace, phase]);

  useEffect(() => {
    if (phase !== 'run') return;
    const id = window.setInterval(() => {
      const el = performance.now() - started.current;
      const n = samples.current[idxRef.current]?.length ?? 0;
      if (!((el >= SETTLE_MS + COLLECT_MS && n >= MIN_SAMPLES) || el >= MAX_MS)) return;
      if (idxRef.current < dots.length - 1) {
        idxRef.current += 1;
        started.current = performance.now();
        setIdx(idxRef.current);
        return;
      }
      window.clearInterval(id);
      const feats: number[][] = [];
      const targets: P2[] = [];
      samples.current.forEach((s, i) => {
        if (s.length >= 3) {
          feats.push(medianFeatures(s));
          targets.push(dots[i]);
        }
      });
      setResult(feats.length >= 4 ? fitGazeModel(feats, targets, 0.05) : null);
      setPhase('result');
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, dots]);

  const quality = result ? calibrationQuality(result.rms) : null;

  return (
    <div data-gaze-ui role="dialog" aria-modal="true" aria-label="Eye calibration" className="overlay fixed inset-0 z-[70] bg-[var(--bg)]">
      {phase === 'run' && (
        <span
          key={idx}
          aria-hidden
          className="gaze-dot absolute h-9 w-9 rounded-full border-[6px] border-[var(--accent)] bg-[var(--focus)]"
          style={{ left: `${dots[idx].x * 100}%`, top: `${dots[idx].y * 100}%`, ['--dot-ms' as string]: `${SETTLE_MS + COLLECT_MS}ms` }}
        />
      )}
      {phase === 'run' && (
        <p role="status" className="absolute inset-x-0 top-[max(1rem,env(safe-area-inset-top))] text-center text-[0.95em] text-[var(--muted)]">
          {seen ? `${idx + 1} / ${dots.length}` : hi ? 'आँखें नहीं दिख रहीं — कैमरे की ओर देखें' : 'Can’t see your eyes — face the camera'}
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
                  ? `${points} बिंदु दिखेंगे। हर बिंदु को देखते रहें जब तक वह छोटा न हो जाए। सिर स्थिर रखें।`
                  : `${points} dots will appear one at a time. Look at each dot until it shrinks. Keep your head as still as you comfortably can. About ${Math.round((points * (SETTLE_MS + COLLECT_MS)) / 1000)} seconds.`}
              </p>
              <p role="status" className={`text-[0.9em] font-semibold ${seen ? 'text-[var(--yes)]' : 'text-[var(--alarm-ink)]'}`}>
                {seen ? (hi ? 'आँखें दिख रही हैं' : 'Eyes seen') : hi ? 'आँखें नहीं दिख रहीं' : 'Can’t see the eyes yet'}
              </p>
              <button type="button" className="key key--accent w-full py-4 text-[1.1em]" disabled={!seen} onClick={begin}>
                {hi ? 'शुरू करें' : 'Start'}
              </button>
            </>
          ) : result && quality ? (
            <>
              <h2 className="text-[1.5em] font-bold">
                {quality === 'good' ? (hi ? 'बढ़िया' : 'Good calibration') : quality === 'fair' ? (hi ? 'ठीक-ठाक' : 'Fair calibration') : hi ? 'कमज़ोर' : 'Poor calibration'}
              </h2>
              <p className="text-[var(--muted)]">
                {hi
                  ? `औसत त्रुटि: स्क्रीन का ${Math.round(result.rms * 100)}%।`
                  : `Average error: ${Math.round(result.rms * 100)}% of the screen. Buttons snap to your gaze, so ${quality === 'poor' ? 'redo it with better light on the face, or use fewer, larger buttons.' : 'this is enough for the boards.'}`}
              </p>
              <button type="button" className="key key--accent w-full py-4 text-[1.1em]" onClick={() => onDone(result)}>{hi ? 'इसे इस्तेमाल करें' : 'Use it'}</button>
              <button type="button" className="key w-full py-3" onClick={begin}>{hi ? 'फिर से करें' : 'Redo'}</button>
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
