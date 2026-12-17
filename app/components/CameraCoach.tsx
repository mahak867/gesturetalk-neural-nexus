'use client';

import { useEffect, useRef, useState } from 'react';
import { useGlove } from '../hooks/useGlove';
import { useProfiles } from '../hooks/useProfiles';
import type { LiveRef } from '../hooks/useSegments';
import type { SegmenterPhase } from '../lib/recognizer';
import { coach, coachLine, HAND_BONES, isGood, type CoachState } from '../lib/cameraCoach';
import { shapePose, SHAPE_NAMES, type ShapeId } from '../lib/handShapes';
import { CameraHelp } from './CameraHelp';
import { useTranslator } from '../hooks/useTranslator';
import { builtinOutput } from '../lib/builtinSigns';

const HELP_SEEN = 'gt.cameraHelpSeen';

/**
 * The hand camera with framing help: the hand's skeleton drawn over the picture, a
 * live light that says whether the hand is in view, too far, too close or in the dark,
 * an optional faint guide of the shape to make, and a How-to sheet (shown once by itself).
 */
export function CameraCoach({ video, live, guide, height = 'h-[200px]', autoHelp = true, showGuess = false }: {
  video: HTMLVideoElement;
  live?: React.RefObject<LiveRef>;
  guide?: ShapeId | null;
  height?: string;
  autoHelp?: boolean;
  /** Show the best match for the sign being made, as it is made. */
  showGuess?: boolean;
}) {
  const { cameraStats } = useGlove();
  const { active } = useProfiles();
  const { builtins, builtinLive } = useTranslator();
  const [bi, setBi] = useState<{ id: string; p: number } | null>(null);
  const [phase, setPhase] = useState<SegmenterPhase>('rest');
  const [guess, setGuess] = useState<{ id: string; c: number } | null>(null);
  const view = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<CoachState>('nohand');
  const [hold, setHold] = useState(0);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    if (!autoHelp) return;
    try {
      if (!localStorage.getItem(HELP_SEEN)) {
        localStorage.setItem(HELP_SEEN, '1');
        // eslint-disable-next-line react-hooks/set-state-in-effect -- show the how-to the first time only
        setHelp(true);
      }
    } catch {
      /* storage blocked: skip the automatic how-to */
    }
  }, [autoHelp]);

  useEffect(() => {
    const el = view.current;
    if (!el) return;
    el.srcObject = video.srcObject;
    el.play().catch(() => {});
    return () => {
      el.srcObject = null;
    };
  }, [video]);

  useEffect(() => {
    let raf = 0;
    let lastUi = 0;
    const css = getComputedStyle(document.documentElement);
    const signal = css.getPropertyValue('--signal').trim() || '#f0a13e';
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const c = canvas.current;
      const v = view.current;
      const s = cameraStats();
      if (!c || !v || !s) return;
      const w = c.clientWidth, h = c.clientHeight, dpr = window.devicePixelRatio || 1;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const st = coach(s);
      const lm = s.landmarks;
      if (lm && v.videoWidth) {
        // The picture fills the box like object-fit: cover, so map points the same way.
        const k = Math.max(w / v.videoWidth, h / v.videoHeight);
        const ox = (w - v.videoWidth * k) / 2, oy = (h - v.videoHeight * k) / 2;
        const P = (i: number) => [ox + lm[i].x * v.videoWidth * k, oy + lm[i].y * v.videoHeight * k] as const;
        const good = isGood(st);
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.strokeStyle = good ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        for (const [a, b] of HAND_BONES) {
          const [ax, ay] = P(a), [bx, by] = P(b);
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
        }
        ctx.stroke();
        ctx.fillStyle = good ? signal : 'rgba(255,255,255,0.6)';
        for (let i = 0; i < lm.length; i++) {
          const [x, y] = P(i);
          ctx.beginPath();
          ctx.arc(x, y, i === 0 ? 5 : 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (now - lastUi > 200) {
        lastUi = now;
        const l = live?.current;
        setState((p) => (p === st ? p : st));
        const ph = l?.phase ?? 'rest';
        setPhase((p) => (p === ph ? p : ph));
        setHold(ph === 'active' ? Math.round((l?.holdProgress ?? 0) * 10) / 10 : 0);
        const g = l?.guess ? { id: l.guess.signId, c: Math.round(l.guess.closeness * 20) / 20 } : null;
        setGuess((p) => (p?.id === g?.id && p?.c === g?.c ? p : g));
        const b = builtinLive.current;
        const nb = b?.sign && !b.done ? { id: b.sign.id, p: Math.round(b.progress * 10) / 10 } : null;
        setBi((p) => (p?.id === nb?.id && p?.p === nb?.p ? p : nb));
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [cameraStats, live, builtinLive]);

  const good = isGood(state);
  const taught = active?.signs.filter((x) => x.samples.length > 0).length ?? 0;
  const hasBuiltins = builtins.length > 0;
  const noSigns = showGuess && taught === 0 && !hasBuiltins;
  const busy = phase === 'active' && !noSigns;
  const text = coachLine(state, phase, { needsSigns: showGuess && !hasBuiltins, taught });
  const biSign = showGuess && bi ? builtins.find((b) => b.id === bi.id) : undefined;
  const guessSign = !biSign && showGuess && guess && busy ? active?.signs.find((s) => s.id === guess.id) : undefined;

  return (
    <div className={`relative ${height} overflow-hidden rounded-[14px] bg-black`} data-coach={state} data-phase={phase}>
      <div aria-hidden className="absolute inset-0 -scale-x-100">
        <video ref={view} muted playsInline autoPlay className="block h-full w-full object-cover" />
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      </div>
      {guide && <Guide shape={guide} />}
      {biSign && bi && (
        <p data-guess className="absolute left-2 top-2 rounded-lg bg-black/65 px-2.5 py-1.5 text-[12.5px] font-semibold text-[#f3ede2]">
          Looks like “{builtinOutput(biSign, active?.lang ?? 'en')}” · hold {Math.round(bi.p * 100)}%
        </p>
      )}
      {guessSign && guess && (
        <p data-guess className="absolute left-2 top-2 rounded-lg bg-black/65 px-2.5 py-1.5 text-[12.5px] font-semibold text-[#f3ede2]">
          Looks like “{guessSign.output}” · {Math.round(guess.c * 100)}%
        </p>
      )}
      <button
        type="button"
        className="absolute right-2 top-2 rounded-lg bg-black/60 px-2.5 py-1 text-[12px] font-semibold text-[#f3ede2]"
        onClick={() => setHelp(true)}
      >
        How to
      </button>
      <div className="absolute inset-x-2 bottom-2 flex flex-col gap-1.5">
        <p
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 self-start rounded-lg bg-black/65 px-2.5 py-1.5 text-[12.5px] font-semibold text-[#f3ede2]"
        >
          <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${good ? 'bg-[var(--signal)]' : 'bg-[#8a8f95]'}`} />
          {text}
        </p>
        {busy && (
          <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-black/50">
            <span className="block h-full origin-left rounded-full bg-[var(--signal)] transition-transform" style={{ transform: `scaleX(${hold})` }} />
          </span>
        )}
      </div>
      {help && <CameraHelp onClose={() => setHelp(false)} />}
    </div>
  );
}

/** A faint drawing of the hand shape to make, in the picture's corner. */
export function Guide({ shape, size = 84 }: { shape: ShapeId; size?: number }) {
  const pts = shapePose(shape);
  return (
    <figure className="pointer-events-none absolute left-2 top-2 m-0 rounded-xl bg-black/45 p-1.5 text-center" aria-label={`Suggested shape: ${SHAPE_NAMES[shape]}`}>
      <svg width={size} height={size} viewBox="0 0 1 1" aria-hidden>
        <g stroke="rgba(255,255,255,0.85)" strokeWidth={0.035} strokeLinecap="round" fill="none">
          {HAND_BONES.map(([a, b]) => (
            <line key={`${a}-${b}`} x1={pts[a].x} y1={pts[a].y} x2={pts[b].x} y2={pts[b].y} />
          ))}
        </g>
      </svg>
      <figcaption className="text-[10.5px] font-semibold text-[#f3ede2]">{SHAPE_NAMES[shape]}</figcaption>
    </figure>
  );
}
