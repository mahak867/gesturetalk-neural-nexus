'use client';

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { H, SHAPES, W, type RegionShape } from '../lib/bodymap/paths';
import { REGION_BY_ID, type RegionId, type View } from '../lib/bodymap/regions';
import type { Lang } from '../lib/vocab';

export type { RegionId } from '../lib/bodymap/regions';

export interface BodyMapProps {
  side?: View | 'both';
  /** Regions the patient picked now: filled marigold with a halo and a label. */
  selected?: RegionId[];
  /** Regions from an earlier report: dashed, with a muted label. */
  previous?: RegionId[];
  onSelect: (id: RegionId) => void;
  /** When set, a press must be held this long to select (the app's "dwell" activation). */
  dwellMs?: number;
  lang: Lang;
  /** Force a palette; by default it follows the page (data-theme / prefers-color-scheme). */
  theme?: 'day' | 'night';
  className?: string;
}

const GUTTER = 160;
const NARROW = 560; // px: below this, 'both' flips between front and back // room beside a figure for leader-line labels
type Gutter = 'left' | 'right' | 'both';
const T: Record<string, Record<Lang, string>> = {
  map: { en: 'Body map: where does it hurt?', ta: 'உடல் வரைபடம்: எங்கே வலிக்கிறது?', hi: 'शरीर का नक्शा: दर्द कहाँ है?' },
  front: { en: 'Front', ta: 'முன்பக்கம்', hi: 'आगे' },
  back: { en: 'Back', ta: 'பின்பக்கம்', hi: 'पीछे' },
  earlier: { en: 'earlier', ta: 'முன்பு', hi: 'पहले' },
  showFront: { en: 'Show front', ta: 'முன்பக்கம் காட்டு', hi: 'आगे का हिस्सा दिखाएँ' },
  showBack: { en: 'Show back', ta: 'பின்பக்கம் காட்டு', hi: 'पीछे का हिस्सा दिखाएँ' },
};


/** SVGElement has no click(); the gaze layer and the glove "select" call el.click() on [data-scan] targets. */
function withClick(el: SVGGElement | null) {
  const e = el as unknown as { click?: () => void } | null;
  if (e && typeof e.click !== 'function') {
    e.click = function (this: SVGGElement) {
      this.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    };
  }
}

/**
 * Anatomical muscle map for the pain board. Front and back are separate inline SVGs.
 * Each region is a focusable role="button" with data-scan, so taps, keyboard arrows,
 * switch scanning, the glove and the eye pointer (GazeLayer) all reach it.
 */
export function BodyMap({ side = 'both', selected = [], previous = [], onSelect, dwellMs, lang, theme, className = '' }: BodyMapProps) {
  const root = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [tabStop, setTabStop] = useState<RegionId | null>(null);
  const [dwelling, setDwelling] = useState<RegionId | null>(null);
  const timer = useRef<number | null>(null);
  const pointerUsed = useRef(false);
  // Side by side needs room; in a narrow box (a phone) 'both' shows one view at a time
  // with a flip button. Measured with a ResizeObserver, so nothing runs per frame.
  const [narrow, setNarrow] = useState(false);
  const [faceChoice, setFaceChoice] = useState<View | null>(null);
  useEffect(() => {
    const el = root.current;
    if (side !== 'both' || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < NARROW));
    ro.observe(el);
    return () => ro.disconnect();
  }, [side]);
  const lastSel = selected[selected.length - 1];
  const face: View = faceChoice ?? (lastSel ? REGION_BY_ID[lastSel]?.view : undefined) ?? 'front';
  const flipping = side === 'both' && narrow;
  const views: View[] = side === 'both' ? (narrow ? [face] : ['front', 'back']) : [side];
  const allIds = views.flatMap((v) => SHAPES[v].regions.map((r) => r.id));
  const stop = tabStop && allIds.includes(tabStop) ? tabStop : selected.find((id) => allIds.includes(id)) ?? allIds[0];

  const cancelDwell = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    setDwelling(null);
  }, []);
  useEffect(() => cancelDwell, [cancelDwell]);

  const choose = (id: RegionId) => {
    setTabStop(id);
    onSelect(id);
  };

  const move = (from: SVGGElement, key: string) => {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
    if (!dir || !root.current) return false;
    const r0 = from.getBoundingClientRect();
    const c0 = [r0.left + r0.width / 2, r0.top + r0.height / 2];
    let best: SVGGElement | null = null;
    let bestScore = Infinity;
    for (const el of root.current.querySelectorAll<SVGGElement>('[data-region]')) {
      if (el === from) continue;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const dx = r.left + r.width / 2 - c0[0], dy = r.top + r.height / 2 - c0[1];
      const along = dx * dir[0] + dy * dir[1];
      if (along <= 2) continue;
      const across = Math.abs(dx * dir[1] - dy * dir[0]);
      const score = along + across * 2.2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) {
      best.focus();
      setTabStop(best.dataset.region as RegionId);
    }
    return true;
  };

  const onKey = (e: KeyboardEvent<SVGGElement>, id: RegionId) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(id);
    } else if (move(e.currentTarget, e.key)) e.preventDefault();
  };

  return (
    <div
      ref={root}
      role="group"
      aria-label={T.map[lang]}
      data-theme={theme}
      className={`bm ${className}`}
      style={dwellMs ? ({ '--bm-dwell': `${dwellMs}ms` } as CSSProperties) : undefined}
    >
      <style>{CSS}</style>
      {flipping && (
        <button
          type="button"
          data-scan=""
          className="bm-flip"
          aria-label={face === 'front' ? T.showBack[lang] : T.showFront[lang]}
          onClick={() => setFaceChoice(face === 'front' ? 'back' : 'front')}
        >
          <svg viewBox="0 0 20 20" aria-hidden><path d="M4 7h11l-3-3M16 13H5l3 3" /></svg>
          {face === 'front' ? T.back[lang] : T.front[lang]}
        </button>
      )}
      {views.map((view) => {
        // Side by side, labels go to the outer edges; a single view has room on both sides.
        const gutter: Gutter = side !== 'both' ? 'both' : flipping ? 'right' : view === 'front' ? 'left' : 'right';
        const vb = gutter === 'both' ? `${-GUTTER} 0 ${W + 2 * GUTTER} ${H}` : gutter === 'left' ? `${-GUTTER} 0 ${W + GUTTER} ${H}` : `0 0 ${W + GUTTER} ${H}`;
        const pid = (id: RegionId) => `bm${uid}-${id}`;
        const shapes = SHAPES[view];
        return (
          <figure key={view} className={`bm-view bm-view--${view} bm-view--g${gutter[0]}`}>
            <figcaption className="bm-cap">{T[view][lang]}</figcaption>
            <svg viewBox={vb} className="bm-svg">
              {/* Each outline is defined once and drawn three times with <use>: thick underneath as
                  the body's silhouette (so the thin gaps between muscles read as engraved seams),
                  as an invisible padded hit area, and as the visible muscle. */}
              <defs>
                {shapes.regions.map((r) => <path key={r.id} id={pid(r.id)} d={r.d} />)}
              </defs>
              <g className="bm-sil" aria-hidden>
                {shapes.regions.map((r) => <use key={r.id} href={`#${pid(r.id)}`} />)}
                {shapes.plain && <path d={shapes.plain} />}
              </g>
              {shapes.plain && <path className="bm-plain" d={shapes.plain} />}
              {shapes.regions.map((r) => (
                <HaloIf key={`h-${r.id}`} r={r} on={selected.includes(r.id)} />
              ))}
              {shapes.regions.map((r) => {
                const sel = selected.includes(r.id);
                const prev = !sel && previous.includes(r.id);
                const label = REGION_BY_ID[r.id].label[lang];
                return (
                  <g
                    key={r.id}
                    ref={withClick}
                    role="button"
                    tabIndex={r.id === stop ? 0 : -1}
                    aria-label={prev ? `${label} (${T.earlier[lang]})` : label}
                    aria-pressed={sel}
                    data-scan=""
                    data-region={r.id}
                    className={`bm-r${r.plain ? ' bm-r--plain' : ''}${sel ? ' bm-r--sel' : ''}${prev ? ' bm-r--prev' : ''}${dwelling === r.id ? ' bm-r--dwell' : ''}`}
                    onFocus={() => setTabStop(r.id)}
                    onKeyDown={(e) => onKey(e, r.id)}
                    onPointerDown={(e) => {
                      pointerUsed.current = true;
                      if (!dwellMs) return;
                      cancelDwell();
                      (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
                      setDwelling(r.id);
                      timer.current = window.setTimeout(() => {
                        timer.current = null;
                        setDwelling(null);
                        choose(r.id);
                      }, dwellMs);
                    }}
                    onPointerUp={cancelDwell}
                    onPointerLeave={cancelDwell}
                    onPointerCancel={cancelDwell}
                    onClick={() => {
                      // With dwell on, a pointer selects by holding; clicks from the keyboard,
                      // the eye pointer, the glove or a switch still select at once.
                      if (dwellMs && pointerUsed.current) {
                        pointerUsed.current = false;
                        return;
                      }
                      pointerUsed.current = false;
                      choose(r.id);
                    }}
                  >
                    <use className="bm-hit" href={`#${pid(r.id)}`} strokeWidth={hitPad(r)} />
                    <use className="bm-shape" href={`#${pid(r.id)}`} />
                    {r.strands && <path className="bm-strand" d={r.strands} />}
                  </g>
                );
              })}
              {shapes.details && <path className="bm-detail" d={shapes.details} />}
              <Labels view={view} gutter={gutter} selected={selected} previous={previous} lang={lang} />
            </svg>
          </figure>
        );
      })}
    </div>
  );
}

/** Invisible padding around small regions so they are easy to tap and to look at. */
function hitPad(r: RegionShape): number {
  const minSide = Math.min(r.box[2], r.box[3]);
  return minSide < 30 ? 16 : minSide < 50 ? 10 : 6;
}

function HaloIf({ r, on }: { r: RegionShape; on: boolean }) {
  if (!on) return null;
  const [x, y, w, h] = r.box;
  const rad = Math.min(Math.max(w, h) / 2 + 7, 56);
  return (
    <g className="bm-halo" aria-hidden>
      <circle cx={x + w / 2} cy={y + h / 2} r={rad + 13} className="bm-halo-2" />
      <circle cx={x + w / 2} cy={y + h / 2} r={rad} className="bm-halo-1" />
    </g>
  );
}

/** Rough width budget (characters per line) for a label in the gutter; Tamil glyphs run wide. */
const LINE_CHARS: Record<Lang, number> = { en: 19, hi: 19, ta: 13 };
const LINE_CHARS_2: Record<Lang, number> = { en: 25, hi: 25, ta: 17 };

/** Split a label into at most two lines at the space nearest the middle, when it is long. */
function wrap(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const mid = text.length / 2;
  let at = -1;
  for (let i = 0; i < text.length; i++) if (text[i] === ' ' && (at < 0 || Math.abs(i - mid) < Math.abs(at - mid))) at = i;
  if (at < 0) return [text];
  return [text.slice(0, at), text.slice(at + 1)].map((t) => t.replace(/^\/ | \/$/g, '').trim());
}

const L1 = 17; // primary line height (SVG units)
const L2 = 15; // secondary line height

function Labels({ view, gutter, selected, previous, lang }: { view: View; gutter: Gutter; selected: RegionId[]; previous: RegionId[]; lang: Lang }) {
  const items = [
    ...selected.map((id) => ({ id, prev: false })),
    ...previous.filter((id) => !selected.includes(id)).map((id) => ({ id, prev: true })),
  ].filter(({ id }) => REGION_BY_ID[id]?.view === view);
  if (!items.length) return null;
  const second: Lang = lang === 'en' ? 'ta' : 'en';
  const shapes = new Map(SHAPES[view].regions.map((r) => [r.id, r]));
  const all = items.map((it) => {
    const [x, y, w, h] = shapes.get(it.id)!.box;
    const reg = REGION_BY_ID[it.id];
    const left = gutter === 'left' || (gutter === 'both' && x + w / 2 < W / 2);
    const one = wrap(reg.label[lang], LINE_CHARS[lang]);
    const two = wrap(it.prev ? `${reg.label[second]} · ${T.earlier[lang]}` : reg.label[second], LINE_CHARS_2[second]);
    const hgt = one.length * L1 + two.length * L2 + 8;
    return { ...it, left, one, two, hgt, ax: left ? x : x + w, ay: y + h / 2, ly: y + h / 2 };
  });
  // Keep labels on each side from overlapping. ly is where the leader line meets the first line.
  for (const onLeft of [true, false]) {
    const col = all.filter((p) => p.left === onLeft).sort((p, q) => p.ay - q.ay);
    let floor = 20;
    for (const p of col) {
      p.ly = Math.max(p.ly, floor);
      floor = p.ly + p.hgt;
    }
    // If the last one ran off the bottom, push the column back up.
    let over = col.length ? col[col.length - 1].ly + col[col.length - 1].hgt - 8 - H : 0;
    for (let i = col.length - 1; i >= 0 && over > 0; i--) {
      col[i].ly -= over;
      over = i > 0 ? col[i - 1].ly + col[i - 1].hgt - col[i].ly : 0;
    }
  }
  return (
    <g className="bm-labels" aria-hidden>
      {all.map((p) => {
        const left = p.left;
        const tx = left ? -14 : W + 14;
        const end = left ? tx + 6 : tx - 6;
        const anchor = left ? 'end' : 'start';
        return (
          <g key={p.id} className={p.prev ? 'bm-lab bm-lab--prev' : 'bm-lab'}>
            <path className="bm-lead" d={`M${p.ax} ${p.ay}C${(p.ax + end) / 2} ${p.ay} ${(p.ax + end) / 2} ${p.ly} ${end} ${p.ly}`} />
            <circle className="bm-dot" cx={p.ax} cy={p.ay} r={p.prev ? 2 : 2.6} />
            <text textAnchor={anchor} className="bm-t1">
              {p.one.map((t, i) => <tspan key={i} x={tx} y={p.ly + 4 + i * L1}>{t}</tspan>)}
            </text>
            <text textAnchor={anchor} className="bm-t2">
              {p.two.map((t, i) => <tspan key={i} x={tx} y={p.ly + 4 + p.one.length * L1 + i * L2}>{t}</tspan>)}
            </text>
          </g>
        );
      })}
    </g>
  );
}

const DAY = `
  --bm-paper: var(--paper, #F2EEE5);
  --bm-under: #E6E0D2;
  --bm-fill: #FBF9F4;
  --bm-plain: #E9E3D6;
  --bm-stroke: #CFC6B4;
  --bm-strand: rgb(150 132 100 / 0.32);
  --bm-ink: var(--ink, #141A22);
  --bm-ink-3: var(--ink-3, #7E838A);
  --bm-sig: var(--signal, #E8871E);
  --bm-sig-ink: #A85A0B;
  --bm-sig-wash: var(--signal-wash, #FBEBD3);
  --bm-sig-2: var(--signal-2, #F6C98E);
  --bm-sel-strand: rgb(120 56 0 / 0.38);
`;
const NIGHT = `
  --bm-paper: #0D1013;
  --bm-under: #0A0C0F;
  --bm-fill: #1B2127;
  --bm-plain: #262E35;
  --bm-stroke: #343D46;
  --bm-strand: rgb(238 232 219 / 0.13);
  --bm-ink: #EEE8DB;
  --bm-ink-3: #8B9096;
  --bm-sig: #F0A13E;
  --bm-sig-ink: #F6BE73;
  --bm-sig-wash: #2A2116;
  --bm-sig-2: #7A5426;
  --bm-sel-strand: rgb(80 36 0 / 0.42);
`;

const CSS = `
.bm{${DAY}position:relative;display:flex;gap:0;align-items:flex-start;justify-content:center;width:100%;color:var(--bm-ink);-webkit-tap-highlight-color:transparent}
.bm[data-theme="night"],[data-theme="night"] .bm:not([data-theme]){${NIGHT}}
@media (prefers-color-scheme: dark){:root:not([data-theme]) .bm:not([data-theme]){${NIGHT}}}
.bm-flip{position:absolute;top:0;right:0;z-index:1;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--bm-stroke);background:var(--bm-fill);color:var(--bm-ink);font:600 14px/1 var(--ui, system-ui, sans-serif);cursor:pointer}
.bm-flip svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.bm-flip:focus-visible{outline:2px solid var(--bm-ink);outline-offset:2px}
.bm-view{margin:0;flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center}
.bm-view--gl .bm-cap{padding-left:calc(100% * ${GUTTER} / ${W + GUTTER})}
.bm-view--gr .bm-cap{padding-right:calc(100% * ${GUTTER} / ${W + GUTTER})}
.bm-cap{font-family:var(--mono, ui-monospace, monospace);font-size:11.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--bm-ink-3);margin-bottom:6px;width:100%;text-align:center;box-sizing:border-box}
.bm-svg{width:100%;height:auto;display:block;overflow:visible;touch-action:manipulation;user-select:none}
.bm-sil{fill:var(--bm-under);stroke:var(--bm-under);stroke-width:7;stroke-linejoin:round;pointer-events:none}
.bm-plain{fill:var(--bm-plain);stroke:var(--bm-stroke);stroke-width:.8;pointer-events:none}
.bm-detail{fill:none;stroke:var(--bm-stroke);stroke-width:.9;stroke-linecap:round;pointer-events:none}
.bm-r{cursor:pointer;outline:none}
.bm-hit{fill:transparent;stroke:transparent;stroke-linejoin:round;pointer-events:all}
.bm-shape{fill:var(--bm-fill);stroke:var(--bm-stroke);stroke-width:.8;stroke-linejoin:round;transition:fill .18s ease,stroke .18s ease;pointer-events:none}
.bm-r--plain .bm-shape{fill:var(--bm-plain)}
.bm-strand{fill:none;stroke:var(--bm-strand);stroke-width:.55;stroke-linecap:round;pointer-events:none}
@media (hover:hover){.bm-r:hover .bm-shape{fill:var(--bm-sig-wash);stroke:var(--bm-sig-2)}}
.bm-r:focus-visible .bm-shape{stroke:var(--bm-ink);stroke-width:1.8}
.bm-r--prev .bm-shape{fill:var(--bm-sig-wash);stroke:var(--bm-sig);stroke-width:1;stroke-dasharray:3 2.2}
.bm-r--sel .bm-shape,.bm-r--sel:hover .bm-shape{fill:var(--bm-sig);stroke:var(--bm-sig-ink);stroke-width:1}
.bm-r--sel .bm-strand{stroke:var(--bm-sel-strand);stroke-width:.65}
.bm-r--sel:focus-visible .bm-shape{stroke:var(--bm-ink);stroke-width:1.8}
.bm-r--dwell .bm-shape{animation:bm-dwell var(--bm-dwell,1s) linear forwards}
@keyframes bm-dwell{from{fill:var(--bm-fill)}to{fill:var(--bm-sig-2)}}
.bm-halo{pointer-events:none}
.bm-halo-1{fill:var(--bm-sig-wash);fill-opacity:.55;stroke:var(--bm-sig);stroke-opacity:.45;stroke-width:1}
.bm-halo-2{fill:none;stroke:var(--bm-sig);stroke-opacity:.2;stroke-width:1}
.bm-labels{pointer-events:none}
.bm-lead{fill:none;stroke:var(--bm-ink);stroke-width:1.1}
.bm-dot{fill:var(--bm-ink)}
.bm-t1{font-family:var(--display, system-ui, sans-serif);font-size:15px;font-weight:600;fill:var(--bm-ink)}
.bm-t2{font-family:var(--ui, system-ui, sans-serif);font-size:12.5px;fill:var(--bm-ink-3)}
.bm-lab--prev .bm-lead{stroke:var(--bm-ink-3);stroke-dasharray:3 3}
.bm-lab--prev .bm-dot{fill:var(--bm-ink-3)}
.bm-lab--prev .bm-t1{font-size:12.5px;font-weight:500;fill:var(--bm-ink-3)}
.bm-lab--prev .bm-t2{font-size:11px}
@media (prefers-reduced-motion:reduce){.bm-shape{transition:none}}
`;
