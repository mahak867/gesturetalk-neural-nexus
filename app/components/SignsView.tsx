'use client';

import { useMemo, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { useGlove } from '../hooks/useGlove';
import { useProfiles } from '../hooks/useProfiles';
import { useTranslator } from '../hooks/useTranslator';
import { dailySeries, dayKey, signTrend, type DayStat } from '../lib/drift';
import { evaluate } from '../lib/recognizer';
import { INPUT_NAMES, inputKind, inputMismatch, STARTER_SIGNS, starterOutput, type Sign, type SignAction } from '../lib/profiles';
import { Calibrate } from './Calibrate';
import { RecordSign } from './RecordSign';
import { Sheet } from './Sheet';
import { Icon } from './Icon';
import { otherLangs } from '../lib/phrasebook';
import { activeBuiltins, BUILTINS, builtinOutput } from '../lib/builtinSigns';
import { shapePose, type ShapeId } from '../lib/handShapes';
import { HAND_BONES } from '../lib/cameraCoach';

const ACTION_LABEL: Record<SignAction, string> = {
  say: 'Word / phrase',
  speak: 'Speak the sentence',
  delete: 'Delete last word',
  clear: 'Clear sentence',
  help: 'Emergency — alarm',
  next: 'Move highlight (control the boards)',
  select: 'Press highlighted button',
};

type Filter = 'all' | 'attention' | 'untaught';

/** One sign's 14 days as a match score: 100 = made exactly as taught, 50 = the edge of being refused. */
function daysOf(days: DayStat[], today: string) {
  const byDay = new Map(days.map((d) => [d.day, d]));
  const series = dailySeries(days, today, 14);
  const keys = lastKeys(today, 14);
  return series.map((v, i) => ({ day: keys[i], score: v == null ? null : score(v), misses: byDay.get(keys[i])?.misses ?? 0, n: byDay.get(keys[i])?.n ?? 0 }));
}
const score = (ratio: number) => Math.round(Math.max(0, Math.min(100, 100 * (1 - ratio / 2))));
function lastKeys(today: string, span: number) {
  const t = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  return Array.from({ length: span }, (_, k) => new Date(t - (span - 1 - k) * 86_400_000).toISOString().slice(0, 10));
}
const shortDate = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function SignsView({ goLook }: { goLook: () => void }) {
  const { active, addSign, removeSign, updateSign } = useProfiles();
  const { settings } = useApp();
  const { source, cameraMode } = useGlove();
  const [recording, setRecording] = useState<{ sign: Sign; replace: boolean } | null>(null);
  const [adding, setAdding] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [picked, setPicked] = useState<string | null>(null);
  const { signLog, sampleLog } = useTranslator();
  const [today] = useState(() => dayKey(Date.now()));

  const signs = useMemo(() => active?.signs ?? [], [active]);
  const report = useMemo(
    () => evaluate(signs.map((s) => ({ id: s.id, samples: s.samples })), settings.strictness),
    [signs, settings.strictness],
  );
  if (!active) return null;

  const trendOf = (s: Sign) => signTrend(signLog[s.id] ?? []);
  const harder = signs.filter((s) => trendOf(s).status === 'harder');
  const untaught = signs.filter((s) => !s.samples.length);
  const shown = filter === 'attention' ? harder : filter === 'untaught' ? untaught : signs;
  const sel = signs.find((s) => s.id === picked) ?? harder[0] ?? signs.find((s) => s.samples.length) ?? signs[0];
  const tested = Object.values(report).filter((r) => r.total > 0);
  const overall = tested.length ? Math.round((100 * tested.reduce((a, r) => a + r.correct, 0)) / tested.reduce((a, r) => a + r.total, 0)) : null;
  const first = active.name.split(/\s+/)[0];
  const now = inputKind(source, cameraMode);
  const mismatch = inputMismatch(active, now);
  const ready = active.calibrated && !mismatch;
  const what = source === 'camera' ? 'camera' : 'glove';
  const teach = () => (ready ? setAdding(true) : setCalibrating(true));

  const create = (s: Omit<Sign, 'id' | 'createdAt' | 'samples'>) => {
    const sign = addSign({ ...s, samples: [] });
    setAdding(false);
    setRecording({ sign, replace: false });
  };

  return (
    <div className="signs">
      <header className="signs-hd">
        <h1 className="h1 text-[34px]">{first}’s signs</h1>
        <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
          <button type="button" className="chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All {signs.length}</button>
          <button type="button" className="chip" aria-pressed={filter === 'attention'} onClick={() => setFilter('attention')}>Needs attention {harder.length}</button>
          {untaught.length > 0 && <button type="button" className="chip" aria-pressed={filter === 'untaught'} onClick={() => setFilter('untaught')}>Not taught {untaught.length}</button>}
        </div>
        <span className="flex-1" />
        <span className="eyebrow max-[1279px]:hidden">Match score · last 14 days{overall != null ? ` · self-test ${overall}%` : ''}</span>
        <button type="button" className={`btn ${ready ? 'btn--ghost' : 'btn--ink'} signs-btn`} onClick={() => setCalibrating(true)}>
          {ready ? 'Recalibrate' : `① Calibrate ${what}`}
        </button>
        <button type="button" className={`btn ${ready ? 'btn--ink' : 'btn--ghost'} signs-btn`} onClick={teach}>
          ＋ Teach a sign
        </button>
      </header>
      {sampleLog && <p className="tag tag--sig self-start">Drift charts show sample data from the guided demo</p>}
      {mismatch && active.input && now && (
        <p role="status" className="rounded-xl bg-[var(--signal-wash)] p-3 text-[15px]">
          These signs were taught with {INPUT_NAMES[active.input]}, and {INPUT_NAMES[now]} is on now. Calibrate the {what}, then re-record each sign with it (Re-record replaces the old examples).
        </p>
      )}

      {signs.length === 0 ? (
        <div className="card grid justify-items-start gap-4 p-8">
          <Icon name="w-signs" className="text-[40px] text-[var(--ink-2)]" />
          <p className="max-w-xl text-[17px] leading-relaxed text-[var(--ink-2)]">
            With the hand camera, the {BUILTINS.length} built-in signs below work straight away. Every person moves differently, so GestureTalk can also learn <b className="text-[var(--ink)]">{first}’s own</b> signs: each takes about 20 seconds to teach.
          </p>
          <button type="button" className="btn btn--ink" onClick={teach}>Teach the first sign</button>
        </div>
      ) : (
        <div className="signs-body">
          <section aria-label="Signs" className="card signs-tbl">
            <div className="signs-th" aria-hidden>
              <span>Sign · says</span><span>Taught</span><span>14 days</span><span className="text-right">Today</span><span className="text-right">Status</span>
            </div>
            <ul>
              {shown.map((s) => {
                const t = trendOf(s);
                const days = daysOf(signLog[s.id] ?? [], today);
                const todayScore = days[13].score;
                const o = otherLangs(s.output, settings.lang)[0];
                const isSel = sel?.id === s.id;
                return (
                  <li key={s.id} data-sign={s.output} className={`signs-row ${t.status === 'harder' ? 'harder' : ''} ${isSel ? 'sel' : ''}`}>
                    <button type="button" className="signs-name" aria-pressed={isSel} aria-label={`${s.output}: show details`} onClick={() => setPicked(s.id)}>
                      <b>{s.output}</b>
                      {t.status === 'harder' && <span className="eyebrow whitespace-nowrap text-[var(--signal-ink)]">Getting harder</span>}
                      {o && <span lang={o.lang} className={`signs-o ${o.lang === 'ta' ? 'f-ta' : o.lang === 'hi' ? 'f-hi' : ''}`}>{o.text}</span>}
                    </button>
                    <span className="signs-in">
                      <span className="ic" aria-hidden><Icon name={s.urgent ? 'w-bell' : 'w-glove'} /></span>
                      <span className="min-w-0">
                        <span className="block truncate text-[15px]" title={ACTION_LABEL[s.action]}>{s.samples.length} samples</span>
                        <span className="block text-[12.5px] text-[var(--ink-3)]">since {new Date(s.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                      </span>
                    </span>
                    <Spark days={days} status={t.status} />
                    <span className={`signs-today ${t.status === 'harder' ? 'text-[var(--signal-ink)]' : ''}`}>{todayScore ?? '—'}</span>
                    <span className="flex justify-end">
                      {t.status === 'harder' ? (
                        <button type="button" className="btn btn--ink signs-rr" onClick={() => setRecording({ sign: s, replace: true })}>
                          <Icon name="w-undo" /> Re-record
                        </button>
                      ) : (
                        <span className="tag">{!s.samples.length ? 'Not taught' : t.status === 'not-enough' ? 'New' : t.status === 'easier' ? 'Easier' : 'Steady'}</span>
                      )}
                    </span>
                  </li>
                );
              })}
              {!shown.length && <li className="p-6 text-[var(--ink-2)]">Nothing here.</li>}
            </ul>
          </section>
          {sel && (
            <Detail
              key={sel.id}
              sign={sel}
              days={daysOf(signLog[sel.id] ?? [], today)}
              log={signLog[sel.id] ?? []}
              acc={report[sel.id]?.total ? Math.round((100 * report[sel.id].correct) / report[sel.id].total) : null}
              confused={report[sel.id] ? Object.entries(report[sel.id].confusedWith).sort((a, b) => b[1] - a[1])[0]?.[0] : undefined}
              nameOf={(id) => signs.find((x) => x.id === id)?.output ?? id}
              who={first}
              onRerecord={() => setRecording({ sign: sel, replace: true })}
              onPractice={() => setRecording({ sign: sel, replace: false })}
              onInstant={() => updateSign(sel.id, { instant: !sel.instant })}
              onDelete={() => confirm(`Delete “${sel.output}”?`) && removeSign(sel.id)}
              goLook={goLook}
            />
          )}
        </div>
      )}

      <Builtins lang={active.lang} taught={signs} onAdd={teach} />

      <p className="text-[13px] leading-relaxed text-[var(--ink-3)]">
        Match score: 100 is made exactly as taught; below 50 a sign is refused. Self-test checks each recorded attempt against the others.
        Only daily counts are kept, never the movements. As abilities change, re-record: older samples are replaced.
      </p>

      {adding && <AddSign existing={signs} onCreate={create} onClose={() => setAdding(false)} />}
      {recording && <RecordSign sign={recording.sign} replace={recording.replace} onClose={() => setRecording(null)} />}
      {calibrating && <Calibrate onClose={() => setCalibrating(false)} />}
    </div>
  );
}

type Day = { day: string; score: number | null; misses: number; n: number };

/** The built-in hand-camera signs: what each looks like and says, and which are replaced. */
function Builtins({ lang, taught, onAdd }: { lang: string; taught: Sign[]; onAdd: () => void }) {
  const inForce = new Set(activeBuiltins(taught, lang).map((b) => b.id));
  return (
    <section aria-label="Built-in signs" className="card grid gap-4 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[19px] font-semibold">Built-in signs</h2>
        <span className="tag">{inForce.size} ready · hand camera · no teaching</span>
        <span className="flex-1" />
        <button type="button" className="btn btn--ghost signs-btn" onClick={onAdd}>＋ Add a sign</button>
      </div>
      <p className="max-w-3xl text-[14.5px] leading-relaxed text-[var(--ink-2)]">
        Hold the shape still in front of the camera for under a second (Help: a second and a half). Relax your hand before the next one.
        A sign you teach with the same words replaces the built-in one, so it follows this person’s own way of moving.
      </p>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
        {BUILTINS.map((b) => {
          const on = inForce.has(b.id);
          return (
            <li key={b.id} data-builtin={b.id} className={`grid justify-items-center gap-1.5 rounded-2xl border border-[var(--line)] p-3 text-center ${on ? '' : 'opacity-55'}`}>
              <HandSketch shape={b.pose} />
              <b className="text-[15px] leading-snug">{builtinOutput(b, lang)}</b>
              <span className="text-[12.5px] leading-snug text-[var(--ink-3)]">{b.how}</span>
              {!on && <span className="tag">Replaced by your own</span>}
              {b.urgent && on && <span className="tag tag--alarm">Urgent</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function HandSketch({ shape, size = 72 }: { shape: ShapeId; size?: number }) {
  const pts = shapePose(shape);
  return (
    <svg width={size} height={size} viewBox="0 0 1 1" aria-hidden className="rounded-xl bg-[var(--surface-2,rgba(0,0,0,0.04))]">
      <g stroke="currentColor" strokeWidth={0.035} strokeLinecap="round" fill="none" opacity={0.85}>
        {HAND_BONES.map(([a, b]) => (
          <line key={`${a}-${b}`} x1={pts[a].x} y1={pts[a].y} x2={pts[b].x} y2={pts[b].y} />
        ))}
      </g>
    </svg>
  );
}

function Spark({ days, status }: { days: Day[]; status: string }) {
  const pts = days.map((d, i) => (d.score == null ? null : [i * (200 / 13), 32 - ((d.score - 40) / 60) * 30] as const));
  const have = pts.filter((p): p is readonly [number, number] => !!p);
  if (have.length < 2) return <span className="eyebrow">{have.length ? 'Collecting · 1 day' : 'No use yet'}</span>;
  const col = status === 'harder' ? 'var(--signal-ink)' : 'var(--ink-2)';
  const last = have[have.length - 1];
  return (
    <svg viewBox="-2 0 206 36" className="h-9 w-full max-w-[206px]" role="img" aria-label={`Last 14 days, ${status === 'harder' ? 'getting harder' : status}`}>
      <line x1="0" y1={32 - (10 / 60) * 30} x2="200" y2={32 - (10 / 60) * 30} stroke="var(--line-2)" strokeDasharray="2 3" />
      <polyline points={have.map((p) => p.join(',')).join(' ')} fill="none" stroke={col} strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="3" fill={col} />
    </svg>
  );
}

function Detail({ sign, days, log, acc, confused, nameOf, who, onRerecord, onPractice, onInstant, onDelete, goLook }: {
  sign: Sign; days: Day[]; log: DayStat[]; acc: number | null; confused?: string; nameOf: (id: string) => string; who: string;
  onRerecord: () => void; onPractice: () => void; onInstant: () => void; onDelete: () => void; goLook: () => void;
}) {
  const { settings } = useApp();
  const t = signTrend(log);
  const o = otherLangs(sign.output, settings.lang)[0];
  const today = days[13];
  const base = t.baseline ? score(t.baseline) : null;
  const W = 520, H = 220, x = (i: number) => 34 + i * ((W - 44) / 13), y = (v: number) => 10 + ((100 - v) / 50) * (H - 60);
  const pts = days.map((d, i) => (d.score == null ? null : ([x(i), y(Math.max(50, d.score))] as const)));
  const have = pts.filter((p): p is readonly [number, number] => !!p);
  const label = t.status === 'harder' ? 'Getting harder to make' : t.status === 'easier' ? 'Getting easier' : t.status === 'steady' ? 'Steady' : 'Not enough use yet';

  return (
    <section aria-label={`${sign.output}: details`} className="card signs-det">
      <div className="flex items-center justify-between gap-2">
        <span className={`tag ${t.status === 'harder' ? 'tag--sig' : ''}`}><Icon name="w-pulse" /> {label}</span>
        <span className="eyebrow">{sign.instant ? 'Speaks instantly' : ACTION_LABEL[sign.action]}</span>
      </div>
      <div>
        <h2 className="signs-h">{sign.output}</h2>
        {o && <p lang={o.lang} className={`mt-1 text-[22px] font-medium text-[var(--ink-2)] ${o.lang === 'ta' ? 'f-ta' : o.lang === 'hi' ? 'f-hi' : ''}`}>{o.text}</p>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Match score over 14 days: ${label}`}>
        {[100, 90, 80, 70, 60, 50].map((v) => (
          <g key={v}>
            <line x1="34" x2={W - 10} y1={y(v)} y2={y(v)} stroke={v === 50 ? 'var(--ink)' : 'var(--line)'} strokeDasharray={v === 50 ? '4 4' : undefined} />
            <text x="0" y={y(v) + 4} className="signs-ax">{v}</text>
          </g>
        ))}
        <text x="40" y={y(50) - 6} className="signs-ax">REFUSED BELOW 50</text>
        {have.length > 1 && <polyline points={have.map((p) => p.join(',')).join(' ')} fill="none" stroke="var(--ink)" strokeWidth="2" />}
        {pts.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r={i === 13 ? 6 : 4} fill={days[i].score != null && days[i].score! < 75 ? 'var(--signal)' : 'var(--card)'} stroke="var(--ink)" strokeWidth="1.6" />)}
        {days.map((d, i) => (
          <g key={`m${i}`}>
            {[0, 1, 2].map((k) => <rect key={k} x={x(i) - 5} y={H - 40 + k * 6} width="10" height="4" rx="1" fill={k < Math.min(3, d.misses) ? 'var(--signal)' : 'var(--line)'} />)}
          </g>
        ))}
        <text x="0" y={H - 32} className="signs-ax">MISS</text>
        <text x="34" y={H - 4} className="signs-ax">{shortDate(days[0].day)}</text>
        <text x={W - 10} y={H - 4} textAnchor="end" className="signs-ax">Today</text>
      </svg>
      <div className="signs-kpis">
        <div><b className="mono">{today.score ?? '—'}{today.score != null && base != null && <small className={today.score < base ? 'text-[var(--signal-ink)]' : ''}> {today.score - base >= 0 ? '+' : ''}{today.score - base}</small>}</b><span>Match today</span></div>
        <div><b className="mono">{sign.samples.length} / 8</b><span>Samples kept</span></div>
        <div><b className="mono">{today.misses} / {today.n}</b><span>Missed today</span></div>
      </div>
      {t.status === 'harder' ? (
        <p className="signs-nudge">
          <Icon name="w-info" className="mt-0.5 shrink-0 text-[20px] text-[var(--signal-ink)]" />
          <span>
            Lately this sign comes out further from how it was taught{t.recentMissRate >= 0.2 ? `, and ${Math.round(t.recentMissRate * 100)}% of tries were refused` : ''}. <b>Re-record it with {who}</b>, or offer it on Look to choose. Nothing changes until a carer agrees.
          </span>
        </p>
      ) : (
        <p className="signs-nudge">
          <Icon name="w-info" className="mt-0.5 shrink-0 text-[20px] text-[var(--ink-2)]" />
          <span>
            {acc == null ? 'Record at least two samples for the self-test.' : `Self-test ${acc}%.`}
            {confused && acc != null && acc < 100 ? ` Sometimes read as ${confused === '(not recognised)' ? 'nothing' : `“${nameOf(confused)}”`}: add practice or make it more distinct.` : ''}
          </span>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="chip" onClick={onPractice}>{sign.samples.length ? '＋ Practice' : 'Record'}</button>
        {sign.action === 'say' && (
          <button type="button" className="chip" aria-pressed={sign.instant} onClick={onInstant}>{sign.instant ? 'Instant ✓' : 'Instant off'}</button>
        )}
        <button type="button" className="chip" onClick={onDelete}>Delete</button>
      </div>
      <div className="signs-acts">
        <button type="button" className="btn btn--ink" onClick={onRerecord}><Icon name="w-undo" /> Re-record now</button>
        <button type="button" className="btn btn--out" onClick={goLook}><Icon name="w-look" /> Use eyes instead</button>
      </div>
    </section>
  );
}

function AddSign({ existing, onCreate, onClose }: {
  existing: Sign[];
  onCreate: (s: Omit<Sign, 'id' | 'createdAt' | 'samples'>) => void;
  onClose: () => void;
}) {
  const { settings } = useApp();
  const [text, setText] = useState('');
  const [action, setAction] = useState<SignAction>('say');
  const [instant, setInstant] = useState(false);
  const have = new Set(existing.map((s) => s.output.toLowerCase()));
  const starters = STARTER_SIGNS.filter((s) => !have.has(starterOutput(s, settings.lang).toLowerCase()));

  return (
    <Sheet title="Teach a sign" onClose={onClose} wide>
      {starters.length > 0 && (
        <>
          <h3 className="mb-2 font-bold">Suggested</h3>
          <div className="mb-5 grid gap-2 sm:grid-cols-2">
            {starters.map((s) => {
              const out = starterOutput(s, settings.lang);
              return (
                <button
                  key={s.output}
                  type="button"
                  className={`key flex flex-col items-start px-3 py-2.5 text-left ${s.urgent ? 'key--tint-pain' : ''}`}
                  onClick={() => onCreate({ output: out, action: s.action, instant: s.instant, urgent: s.urgent })}
                >
                  <span>{out}</span>
                  {s.tip && <span className="text-[0.75em] font-normal text-[var(--muted)]">{s.tip}</span>}
                </button>
              );
            })}
          </div>
        </>
      )}
      <h3 className="mb-2 font-bold">Your own</h3>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (action === 'say' && !text.trim()) return;
          onCreate({ output: text.trim() || ACTION_LABEL[action], action, instant: action === 'say' && instant, urgent: action === 'help' });
        }}
      >
        <label className="grid gap-1">
          <span className="text-[0.9em] font-semibold">What should it say?</span>
          <input
            className="min-h-12 rounded-xl border-[1.5px] border-[var(--line)] bg-[var(--surface-2)] px-3"
            value={text}
            maxLength={120}
            placeholder="e.g. “my daughter”, “turn me over”, “I love you”"
            onChange={(e) => setText(e.target.value)}
            enterKeyHint="done"
          />
        </label>
        <label className="grid gap-1">
          <span className="text-[0.9em] font-semibold">Type</span>
          <select className="min-h-12 rounded-xl border-[1.5px] border-[var(--line)] bg-[var(--surface-2)] px-3" value={action} onChange={(e) => setAction(e.target.value as SignAction)}>
            {(Object.keys(ACTION_LABEL) as SignAction[]).map((a) => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}
          </select>
        </label>
        {action === 'say' && (
          <label className="flex items-center gap-3">
            <input type="checkbox" className="h-6 w-6 accent-[var(--accent)]" checked={instant} onChange={(e) => setInstant(e.target.checked)} />
            Speak straight away (for whole phrases). Off = add to the sentence being built.
          </label>
        )}
        <button type="submit" className="key key--accent py-3">Next: record it</button>
      </form>
    </Sheet>
  );
}
