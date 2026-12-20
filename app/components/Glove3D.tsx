'use client';

import dynamic from 'next/dynamic';
import { useState, useSyncExternalStore } from 'react';
import type { LiveRef } from '../hooks/useSegments';
import { useGlove } from '../hooks/useGlove';
import { useApp } from '../hooks/useApp';
import { liteEffects } from '../lib/liteMode';
import { load, save } from '../lib/storage';
import { GLOVE_VIEW_HEIGHT, initialView, isViewChoice, probeGpu, VIEW_KEY, type GpuInfo, type HandViewChoice } from '../lib/glove3d/support';
import { HandViz } from './HandViz';

// three.js and the glove model load only when the 3D view is actually shown, never on the server.
const Glove3DCanvas = dynamic(() => import('./Glove3DCanvas'), {
  ssr: false,
  loading: () => <GlovePlaceholder text="Loading 3D glove…" />,
});

interface ViewEnv { gpu: GpuInfo; reduced: boolean; saved: HandViewChoice | null }
let envCache: ViewEnv | null = null;
const readEnv = (): ViewEnv => {
  envCache ??= {
    gpu: probeGpu(),
    reduced: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    saved: load<HandViewChoice | null>(VIEW_KEY, null, (v): v is HandViewChoice | null => v === null || isViewChoice(v)),
  };
  return envCache;
};
const noSubscribe = () => () => {};

type Demoted = 'slow' | 'failed' | null;

/**
 * Live hand view: a realistic 3D glove that mirrors finger bends and wrist turn, with the 2D
 * sensor bars (HandViz) as the fallback. 3D starts by itself only with WebGL2 on a real GPU
 * and without "reduce motion"; it drops back to 2D if frames come too slowly or WebGL fails.
 * A 2D/3D switch lets the person choose, and the choice is remembered on this device.
 */
export function Glove3D({ live, inactive = [], height }: { live: React.RefObject<LiveRef>; inactive?: boolean[]; height?: string }) {
  const env = useSyncExternalStore(noSubscribe, readEnv, () => null);
  const { source, cameraMode } = useGlove();
  const { settings } = useApp();
  const lite = !liteEffects(settings.liteMode).glove3d;
  const [choice, setChoice] = useState<HandViewChoice | null>(null);
  const [demoted, setDemoted] = useState<Demoted>(null);

  // Face camera channels are blinks and expressions, not fingers: a hand would be misleading.
  const handData = !(source === 'camera' && cameraMode === 'face');
  const can3d = !!env?.gpu.webgl2 && handData && !lite;
  const wanted: HandViewChoice = env ? choice ?? initialView(env.gpu, env.reduced, env.saved) : '2d';
  const view: HandViewChoice = can3d && !demoted ? wanted : '2d';

  const pick = (v: HandViewChoice) => {
    setChoice(v);
    setDemoted(null);
    save(VIEW_KEY, v);
  };

  const note = !env
    ? ''
    : lite
      ? '2D because Lite mode is on (Settings).'
      : !env.gpu.webgl2
      ? '3D needs WebGL2, which this browser does not offer.'
      : !handData
        ? '3D shows hands; face camera signals are shown as bars.'
        : demoted === 'slow'
          ? 'Switched to 2D: 3D was drawing too slowly on this device.'
          : demoted === 'failed'
            ? 'Switched to 2D: the 3D view could not start.'
            : view === '2d' && !choice && !env.saved && env.gpu.software
              ? '2D because this device has no graphics acceleration.'
              : view === '2d' && !choice && !env.saved && env.reduced
                ? '2D because reduce motion is on.'
                : '';

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-end gap-2">
        {note && <p className="mr-auto text-[0.78em] text-[var(--muted)]">{note}</p>}
        <div role="group" aria-label="Hand view" className="flex shrink-0 rounded-full border border-[var(--line-2)] bg-[var(--card)] p-0.5">
          {(['2d', '3d'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              aria-label={v === '2d' ? '2D sensor bars' : '3D glove'}
              disabled={v === '3d' && !can3d}
              onClick={() => pick(v)}
              className={`min-h-8 min-w-11 rounded-full px-3 py-1 font-mono text-[0.72em] font-semibold disabled:text-[var(--ink-4)] ${view === v ? 'bg-[var(--ink)] text-[var(--paper)]' : 'text-[var(--ink-2)]'}`}
            >
              {v.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      {view === '3d' ? (
        <Glove3DCanvas
          live={live}
          source={source === 'camera' ? 'camera' : 'glove'}
          reducedMotion={env?.reduced ?? false}
          height={height}
          // A slow device drops to 2D by itself, unless the person picked 3D here themselves.
          onDemote={(why) => { if (why === 'failed' || choice !== '3d') setDemoted(why); }}
        />
      ) : (
        <HandViz live={live} inactive={inactive} />
      )}
    </div>
  );
}

export function GlovePlaceholder({ text }: { text: string }) {
  return (
    <div className={`grid ${GLOVE_VIEW_HEIGHT} place-items-center rounded-2xl text-[0.85em] text-[var(--muted)]`}>{text}</div>
  );
}
