'use client';

import { useRef, useState } from 'react';
import { pct, poolFiles, rangeText, type Pooled, type Rate } from '../lib/pooled';
import { Icon } from './Icon';

/**
 * Team results: pick several downloaded accuracy-test files from this device and pool them
 * into one multi-person result (pooled.ts). Files are read here only; nothing is uploaded.
 */
export function TeamResults() {
  const input = useRef<HTMLInputElement>(null);
  const [pooled, setPooled] = useState<Pooled | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const read = await Promise.all(
      [...files].map(async (f) => {
        try {
          return { name: f.name, data: JSON.parse(await f.text()) as unknown };
        } catch {
          return { name: f.name, data: null };
        }
      }),
    );
    setPooled(poolFiles(read));
    setCopied(false);
    setBusy(false);
    if (input.current) input.current.value = '';
  };

  const download = () => {
    if (!pooled) return;
    const blob = new Blob([JSON.stringify(pooled, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gesturetalk-accuracy-team-${pooled.createdAt.slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const copy = async () => {
    if (!pooled) return;
    try {
      await navigator.clipboard.writeText(pooled.summary);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const cell = (r: Rate) => (r.n ? `${r.k}/${r.n} · ${pct(r.rate)}` : '–');
  const range = (r: Rate) => (r.n ? rangeText(r) : '');
  const c5 = pooled?.conformal?.find((c) => Math.abs(c.alpha - 0.05) < 1e-9);

  return (
    <section className="card mx-auto grid w-full max-w-3xl gap-3 p-6" aria-label="Team results">
      <span className="eyebrow">Team results</span>
      <p className="text-[15px] leading-snug text-[var(--ink-2)]">
        Pool several downloaded test files (one per teammate and condition) into one result. The files are read on this device only.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn--out" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Reading…' : 'Choose test files'}
        </button>
        {pooled && pooled.sessions.length > 0 && (
          <>
            <button type="button" className="btn btn--ink" onClick={download}>Download pooled JSON</button>
            <button type="button" className="btn btn--ghost" onClick={copy}>{copied ? <><Icon name="w-check" /> Copied</> : 'Copy summary'}</button>
          </>
        )}
        <input ref={input} type="file" accept="application/json,.json" multiple hidden onChange={(e) => pick(e.target.files)} />
      </div>

      {pooled && (
        <div className="grid gap-3">
          {pooled.files.rejected.length > 0 && (
            <ul role="status" className="grid gap-1 rounded-xl bg-[var(--alarm-wash)] p-3 text-[14px] text-[var(--alarm-ink)]">
              {pooled.files.rejected.map((r) => <li key={r.file + r.reason}>Left out {r.file}: {r.reason}</li>)}
            </ul>
          )}
          {pooled.sessions.length > 0 ? (
            <>
              <p className="text-[15.5px] leading-relaxed">{pooled.summary}</p>
              <div className="overflow-x-auto">
                <table className="mono w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="text-left">
                      <th className="p-1.5 font-semibold">Person</th>
                      <th className="p-1.5 font-semibold">Top-1</th>
                      <th className="p-1.5 font-normal text-[var(--ink-3)]">95% range</th>
                      <th className="p-1.5 font-semibold">Top-3</th>
                      <th className="p-1.5 font-semibold">Non-signs accepted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pooled.perPerson.map((g) => (
                      <tr key={g.name} className="border-t border-[var(--line)]">
                        <th className="p-1.5 text-left font-semibold">{g.name} <span className="font-normal text-[var(--ink-3)]">· {g.sessions}</span></th>
                        <td className="p-1.5">{cell(g.top1)}</td>
                        <td className="p-1.5 text-[var(--ink-2)]">{range(g.top1)}</td>
                        <td className="p-1.5">{cell(g.top3)}</td>
                        <td className="p-1.5">{cell(g.nonSign)}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-[var(--ink)]">
                      <th className="p-1.5 text-left font-semibold">All {pooled.people}</th>
                      <td className="p-1.5 font-semibold">{cell(pooled.overall.top1)}</td>
                      <td className="p-1.5 text-[var(--ink-2)]">{range(pooled.overall.top1)}</td>
                      <td className="p-1.5 font-semibold">{cell(pooled.overall.top3)}</td>
                      <td className="p-1.5 font-semibold">{cell(pooled.overall.nonSign)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {pooled.perSign.length > 0 && (
                <p className="mono text-[13px] leading-relaxed text-[var(--ink-2)]">
                  Each sign: {pooled.perSign.map((s) => `${s.label} ${s.top1.k}/${s.top1.n}`).join(' · ')}
                </p>
              )}
              {c5 && (
                <p className="text-[14px] leading-snug text-[var(--ink-2)]">
                  False-yes limit 5%, leave one person out: right sign in the set {cell(c5.coverage)}, false yes {cell(c5.falseYes)}
                  {c5.notReady.length ? ` (not enough calibration for ${c5.notReady.join(', ')})` : ''}.
                </p>
              )}
              <p className="text-[13.5px] leading-snug text-[var(--ink-3)]">
                The 95% ranges treat every try as independent; tries from one person are not, so look at each person’s row too. Healthy teammates, not patients.
              </p>
            </>
          ) : (
            <p role="status" className="text-[15px]">No usable test files.</p>
          )}
        </div>
      )}
    </section>
  );
}
