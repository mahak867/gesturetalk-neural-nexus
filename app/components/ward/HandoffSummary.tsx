'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../hooks/useApp';
import { useTranslator } from '../../hooks/useTranslator';
import { useProfiles } from '../../hooks/useProfiles';
import { buildHandoff, handoffText, HANDOFF_NOTE, HANDOFF_PERIODS, HEADINGS, SBAR_KEYS, clock } from '../../lib/handoff';
import { qrPath, textToQr } from '../../lib/qr';
import { loadWardLog } from '../../lib/wardLog';
import { fhirFileName, handoffToFhir } from '../../lib/fhir';
import { wardDemo } from '../../lib/wardDemo';
import { loadTraining, trainingHandoffLine } from '../../lib/training';

// Print only the summary card, on plain white paper.
const PRINT_CSS = `@media print {
  body * { visibility: hidden !important; }
  .handoff-print, .handoff-print * { visibility: visible !important; }
  .handoff-print { position: absolute; inset: 0 auto auto 0; width: 100%; background: #fff; color: #000; box-shadow: none; border: 0; }
  .handoff-noprint { display: none !important; }
}`;

/** Shift handoff in SBAR form, from this device's own records, with Copy, Print and an offline QR code. */
export function HandoffSummary() {
  const { history, settings } = useApp();
  const { signLog } = useTranslator();
  const { active } = useProfiles();
  const [hours, setHours] = useState<number>(12);
  const [snap, setSnap] = useState(() => ({ now: Date.now(), ward: loadWardLog(), trained: trainingHandoffLine(loadTraining()) }));
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);

  const signNames = useMemo(() => Object.fromEntries((active?.signs ?? []).map((s) => [s.id, s.output])), [active]);
  const h = useMemo(
    () => buildHandoff({ hours, now: snap.now, history, ward: snap.ward, signLog, signNames, bed: settings.ward, bedSample: settings.wardSample }),
    [hours, snap, history, signLog, signNames, settings.ward, settings.wardSample],
  );
  const text = useMemo(() => handoffText(h) + (snap.trained ? `\n\n${snap.trained}` : ''), [h, snap.trained]);
  const qr = useMemo(() => (showQr ? textToQr(handoffText(h, { localHeadings: false })) : null), [showQr, h]);

  // The guided demo shows the QR code without clicking, reports it, and hides it again when its step ends.
  const tourQr = useRef<'idle' | 'asked' | 'shown'>('idle');
  useEffect(
    () =>
      wardDemo.onCommand((cmd) => {
        if (cmd.kind === 'handoff-qr') {
          tourQr.current = cmd.show ? 'asked' : 'idle';
          setShowQr(cmd.show);
          return true;
        }
        if (cmd.kind === 'stop' && tourQr.current !== 'idle') {
          tourQr.current = 'idle';
          setShowQr(false);
          return true;
        }
        return false;
      }),
    [],
  );
  useEffect(() => {
    if (tourQr.current !== 'asked' || !showQr) return;
    tourQr.current = 'shown';
    wardDemo.emit({ kind: 'handoff-qr', version: qr ? qr.code.version : null, cut: qr?.cut ?? false });
  }, [showQr, qr]);

  const refresh = () => { setSnap({ now: Date.now(), ward: loadWardLog(), trained: trainingHandoffLine(loadTraining()) }); setCopied(false); };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
      window.prompt('Copy the handoff text:', text);
    }
  };

  // FHIR R4 Bundle of the same period, saved as a file (no network).
  const exportFhir = () => {
    const bundle = handoffToFhir({ hours, now: snap.now, history, ward: snap.ward, bed: settings.ward, bedSample: settings.wardSample });
    const url = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/fhir+json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fhirFileName(snap.now);
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section aria-label="Handoff summary" className="grid gap-4">
      <style>{PRINT_CSS}</style>
      <div className="handoff-noprint flex flex-wrap items-center gap-2">
        <span className="font-semibold">Period</span>
        {HANDOFF_PERIODS.map((p) => (
          <button key={p} type="button" className={`btn ${hours === p ? 'btn--ink' : ''}`} aria-pressed={hours === p} onClick={() => { setHours(p); setCopied(false); }}>
            Last {p} h
          </button>
        ))}
        <span className="flex-1" />
        <button type="button" className="btn" onClick={refresh}>Refresh</button>
        <button type="button" className="btn" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy as text'}</button>
        <button type="button" className="btn" onClick={() => window.print()}>Print</button>
        <button type="button" className="btn" onClick={exportFhir} title="FHIR R4 Bundle with local GestureTalk codes only (no LOINC or SNOMED); for the hospital's IT team to map.">Export FHIR JSON</button>
        <button type="button" className={`btn ${showQr ? 'btn--ink' : ''}`} aria-pressed={showQr} onClick={() => setShowQr((v) => !v)}>Show as QR</button>
      </div>

      {showQr && (
        <div className="handoff-noprint card grid justify-items-center gap-2 p-5">
          {qr ? (
            <>
              <svg
                role="img"
                aria-label="QR code of the handoff text"
                viewBox={`0 0 ${qr.code.size + 8} ${qr.code.size + 8}`}
                className="w-full max-w-[22rem] bg-white"
                shapeRendering="crispEdges"
              >
                <path d={qrPath(qr.code)} fill="#000" />
              </svg>
              <p className="max-w-prose text-center text-[0.9em] text-[var(--ink-2)]">
                Scan with the next nurse’s phone camera: the text goes straight to the phone, no network needed.
                English headings in the code (version {qr.code.version}, level {qr.code.ecc}).
                {qr.cut && ' The text was too long for one code and was cut: use Copy or Print for all of it.'}
              </p>
            </>
          ) : (
            <p className="text-[var(--ink-2)]">This summary is too long for a QR code. Use Copy or Print.</p>
          )}
        </div>
      )}

      <article className="handoff-print card grid gap-4 p-6">
        <header className="grid gap-1">
          <h2 className="h1 text-[1.6em]">Shift handoff (SBAR)</h2>
          <span className="text-[var(--ink-2)]">
            {clock(h.from)}–{clock(h.to)}, last {h.hours} h · {new Date(h.to).toLocaleDateString()}
          </span>
        </header>
        {SBAR_KEYS.map((k) => (
          <section key={k} aria-label={HEADINGS[k].en} className="grid gap-1">
            <h3 className="flex flex-wrap items-baseline gap-x-2 text-[1.15em] font-bold">
              <span>{k[0].toUpperCase()} · {HEADINGS[k].en}</span>
              <span lang="hi" className="f-hi text-[0.8em] font-semibold text-[var(--ink-2)]">{HEADINGS[k].hi}</span>
              <span lang="ta" className="f-ta text-[0.8em] font-semibold text-[var(--ink-2)]">{HEADINGS[k].ta}</span>
            </h3>
            <ul className="grid list-disc gap-1 pl-5">
              {h[k].map((line, i) => <li key={i}>{line}</li>)}
            </ul>
          </section>
        ))}
        {snap.trained && <p className="text-[0.9em] text-[var(--ink-2)]">{snap.trained}</p>}
        <p className="border-t border-[var(--line)] pt-3 text-[0.9em] font-semibold">{HANDOFF_NOTE}</p>
      </article>
    </section>
  );
}
