'use client';

import { useEffect, useRef, useState } from 'react';
import type { LiveRef } from '../hooks/useSegments';
import { describeHand } from '../lib/glove3d/describe';
import { bendsFromFeatures, directionFromFeatures, type DirectionSource } from '../lib/glove3d/mapping';
import { createGloveScene, type GloveScene } from '../lib/glove3d/scene';
import { GLOVE_VIEW_HEIGHT } from '../lib/glove3d/support';

interface Props {
  live: React.RefObject<LiveRef>;
  source: DirectionSource;
  reducedMotion: boolean;
  onDemote: (why: 'slow' | 'failed') => void;
  /** Tailwind height class for the canvas; defaults to the full-size view. */
  height?: string;
}

/** The WebGL canvas for the 3D glove, plus the same signing state and hold bar as the 2D view. */
export default function Glove3DCanvas({ live, source, reducedMotion, onDemote, height = GLOVE_VIEW_HEIGHT }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const sourceRef = useRef(source);
  const demote = useRef(onDemote);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    sourceRef.current = source;
    demote.current = onDemote;
  }, [source, onDemote]);

  useEffect(() => {
    const box = wrap.current;
    if (!box) return;
    // A fresh canvas per scene: a disposed scene releases its WebGL context with its canvas.
    const el = document.createElement('canvas');
    el.className = 'absolute inset-0 h-full w-full';
    box.prepend(el);
    let scene: GloveScene | null = null;
    let cancelled = false;
    let visible = true;
    const cleanups: (() => void)[] = [];
    const sync = () => scene?.setPaused(!visible || document.hidden);

    createGloveScene({
      canvas: el,
      reducedMotion,
      read: () => ({ features: live.current?.features ?? null, source: sourceRef.current }),
      onVerdict: (v) => { if (v === 'poor') demote.current('slow'); },
      onLost: () => demote.current('failed'),
    })
      .then((s) => {
        if (cancelled) return s.dispose();
        scene = s;
        const ro = new ResizeObserver(([e]) => s.resize(e.contentRect.width, e.contentRect.height));
        ro.observe(el);
        const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); });
        io.observe(el);
        document.addEventListener('visibilitychange', sync);
        // Expose timing for checking performance from the browser (no network, no logging).
        const id = setInterval(() => {
          const st = s.stats();
          box.dataset.frameMs = st.medianFrameMs.toFixed(1);
          box.dataset.frameP95Ms = st.p95FrameMs.toFixed(1);
          box.dataset.renderCpuMs = st.renderCpuMs.toFixed(2);
          box.dataset.renders = String(st.renders);
          box.dataset.dpr = String(st.dpr);
          box.dataset.wristDeg = st.wristDeg.toFixed(0);
        }, 250);
        cleanups.push(() => { ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', sync); clearInterval(id); });
        setReady(true);
      })
      .catch(() => { if (!cancelled) demote.current('failed'); });

    return () => {
      cancelled = true;
      cleanups.forEach((f) => f());
      scene?.dispose();
      el.remove();
    };
  }, [live, reducedMotion]);

  // Accessible name follows the hand, a couple of times a second (not a live region: no chatter).
  useEffect(() => {
    const id = setInterval(() => {
      const f = live.current?.features ?? null;
      const name = describeHand(f ? bendsFromFeatures(f) : null, directionFromFeatures(f), sourceRef.current);
      if (wrap.current && wrap.current.getAttribute('aria-label') !== name) wrap.current.setAttribute('aria-label', name);
    }, 500);
    return () => clearInterval(id);
  }, [live]);

  // Signing state and hold progress, as in the 2D view (DOM writes only, no re-render).
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const l = live.current;
      if (ring.current) ring.current.style.transform = `scaleX(${l?.holdProgress ?? 0})`;
      if (label.current) {
        const s = !l?.features ? 'Waiting for glove…' : l.busy ? 'Reading sign…' : 'Ready — relaxed';
        if (label.current.textContent !== s) label.current.textContent = s;
        label.current.dataset.busy = String(!!l?.busy);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [live]);

  return (
    <div className="grid gap-2">
      <div ref={wrap} role="img" aria-label="3D glove: waiting for the glove" className={`relative ${height} w-full`} data-glove3d>
        {!ready && <span className="absolute inset-0 grid place-items-center text-[0.85em] text-[var(--muted)]">Loading 3D glove…</span>}
      </div>
      <div className="flex items-center gap-3" aria-hidden>
        <span ref={label} className="live-label shrink-0 text-[0.9em] font-semibold" />
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
          <span ref={ring} className="block h-full origin-left rounded-full bg-[var(--focus)]" style={{ transform: 'scaleX(0)' }} />
        </div>
      </div>
    </div>
  );
}
