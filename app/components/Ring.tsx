// The Threshold Ring: GestureTalk's one gauge. A track, an arc for the current value and a
// notch where the value starts to count (the speak threshold, the end of a dwell, a full
// recording). Optional tick marks turn it into a dial. The same drawing is the logo.
//
// Rings are the only things in the app that move: the arc eases to its new value, and the
// ease is switched off under "reduce motion" (globals.css, .ring-arc).

import type { ReactNode } from 'react';

export interface RingProps {
  /** Diameter in CSS pixels. */
  size: number;
  /** 0..1 */
  value: number;
  /** Where the notch sits, 0..1. Leave out for no notch. */
  threshold?: number;
  /** Track and arc width; defaults to the dial's proportions. */
  stroke?: number;
  /** Draw 60 tick marks around the ring (every fifth one long). */
  ticks?: boolean;
  /** Arc colour: marigold while something is live, ink for a settled value. */
  tone?: 'signal' | 'ink';
  /** Notch colour (the logo's notch is marigold). */
  notch?: 'ink' | 'signal';
  className?: string;
  children?: ReactNode;
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

export function Ring({ size, value, threshold, stroke, ticks = false, tone = 'signal', notch = 'ink', className = '', children }: RingProps) {
  const v = clamp01(value);
  const c = size / 2;
  const k = size / 262; // the dial was drawn at 262 px
  const sw = stroke ?? (ticks ? 17 * k : Math.max(3, size * 0.11));
  const r = ticks ? 105.5 * k : c - sw / 2 - 1;
  const len = 2 * Math.PI * r;
  const at = (turn: number, rad: number) => {
    const a = turn * 2 * Math.PI;
    return [c + rad * Math.sin(a), c - rad * Math.cos(a)] as const;
  };

  const tickEls = ticks
    ? Array.from({ length: 60 }, (_, i) => {
        const t = i / 60;
        const major = i % 5 === 0;
        const [x1, y1] = at(t, 130 * k);
        const [x2, y2] = at(t, (major ? 121 : 125) * k);
        return (
          <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={t <= v ? 'var(--ink-3)' : 'var(--line-2)'} strokeWidth={major ? 1.6 : 1.1} strokeLinecap="round" />
        );
      })
    : null;

  let notchEl: ReactNode = null;
  if (threshold != null) {
    const t = clamp01(threshold);
    const [x1, y1] = at(t, r + sw / 2 + (ticks ? 5 * k : sw * 0.35));
    const [x2, y2] = at(t, r - sw / 2 - (ticks ? 5 * k : sw * 0.35));
    notchEl = (
      <>
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--card)" strokeWidth={Math.max(4, sw * 0.42)} strokeLinecap="round" />
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={notch === 'signal' ? 'var(--signal)' : 'var(--ink)'} strokeWidth={Math.max(2, sw * 0.18)} strokeLinecap="round" />
      </>
    );
  }

  return (
    <span className={`relative inline-block shrink-0 ${className}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false" className="block">
        {tickEls}
        <circle cx={c} cy={c} r={r} fill="none" stroke={tone === 'ink' && !ticks ? 'var(--line-2)' : 'var(--well)'} strokeWidth={sw} />
        {v > 0 && (
          <circle
            className="ring-arc"
            cx={c}
            cy={c}
            r={r}
            fill="none"
            stroke={tone === 'ink' ? 'var(--ink)' : 'var(--signal)'}
            strokeWidth={sw}
            strokeLinecap="round"
            strokeDasharray={`${len * v} ${len}`}
            transform={`rotate(-90 ${c} ${c})`}
          />
        )}
        {notchEl}
      </svg>
      {children && <span className="absolute inset-0 flex flex-col items-center justify-center">{children}</span>}
    </span>
  );
}

/** The logo: an ink Threshold Ring stopped at its marigold notch. */
export function Logo({ size = 40 }: { size?: number }) {
  return <Ring size={size} value={0.78} threshold={0.78} stroke={size / 8} tone="ink" notch="signal" />;
}
