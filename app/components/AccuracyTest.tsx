'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { useGlove } from '../hooks/useGlove';
import { useProfiles } from '../hooks/useProfiles';
import { useTranslator } from '../hooks/useTranslator';
import {
  DEFAULT_PLAN,
  NONE,
  outcomeOf,
  planTrials,
  scoreTrials,
  sessionJson,
  summaryText,
  type Outcome,
  type PlannedTrial,
  type Session,
  type TestSign,
  type TrialResult,
} from '../lib/accuracy';
import { INPUT_NAMES, inputKind } from '../lib/profiles';
import { CameraCoach } from './CameraCoach';
import { DemoPad } from './DemoPad';
import { Glove3D } from './Glove3D';
import { Icon } from './Icon';
import { Ring } from './Ring';
import { BUILTINS, builtinOutput, type BuiltinSign } from '../lib/builtinSigns';
import { SignPicture } from './SignPicture';
import { addCalTrials, compareRules, type CalTrial } from '../lib/conformal';
import { attachScores, cleanLabel, DEFAULT_TESTER, deviceLabel, inputTypeOf, MAX_LABEL } from '../lib/pooled';
import { load, save } from '../lib/storage';
import { TeamResults } from './TeamResults';

const TESTER_KEY = 'gt.testerLabel';
/** Quick picks for the test condition; any text can be typed. */
const CONDITIONS = ['Good light', 'Dim light', 'Weaker hand'];

/** Time to read the prompt before "Go". */
const READY_MS = 2000;
/** How long to wait for an answer after "Go". */
const WINDOW_MS: Record<PlannedTrial['kind'], number> = { sign: 7000, rest: 4000, junk: 7000 };
/** How long a tick or cross stays up. */
const RESULT_MS = 1200;

type Stage = 'setup' | 'run' | 'done';
type Phase = 'ready' | 'go' | 'result';

const OUTCOME_TEXT: Record<Outcome, string> = {
  correct: 'Correct',
  wrong: 'Wrong sign',
  missed: 'Not recognised',
  refused: 'Correctly ignored',
  'false-accept': 'Wrongly taken as a sign',
  skipped: 'Skipped',
};

/** The signs of the active person that have been taught (have examples). */
export function useTaughtSigns(): TestSign[] {
  const { active } = useProfiles();
  return useMemo(() => (active?.signs ?? []).filter((s) => s.samples.length > 0).map((s) => ({ id: s.id, label: s.output })), [active]);
}

/**
 * Full-screen accuracy test. Prompts each sign several times in a random order, plus
 * "relax" and "random movement" trials, and records what the recogniser said each time.
 * Recognition runs in Practice mode: nothing is added to the sentence, spoken or learned.
 *
 * `extraSigns` adds signs that are not taught, e.g. built-in signs (ids "builtin:…").
 */
const NO_EXTRA: TestSign[] = [];

export function AccuracyTest({ onClose, extraSigns = NO_EXTRA }: { onClose: () => void; extraSigns?: TestSign[] }) {
  const taught = useTaughtSigns();
  const { settings } = useApp();
  const { active } = useProfiles();
  const { last, live, practice, setPractice, builtins, refreshConformal } = useTranslator();
  const lang = active?.lang ?? 'en';
  const allSigns = useMemo(() => {
    const seen = new Set<string>();
    // Built-in signs in use (hand camera) are tested too.
    const built = builtins.map((b) => ({ id: 'builtin:' + b.id, label: builtinOutput(b, lang) }));
    return [...taught, ...built, ...extraSigns].filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
  }, [taught, builtins, lang, extraSigns]);
  const { status, source, cameraMode, cameraVideo } = useGlove();
  const connected = status === 'connected';
  const handCam = connected && source === 'camera' && cameraMode === 'hand' && !!cameraVideo;
  const kind = connected ? inputKind(source, cameraMode) : null;
  const simulated = connected && source === 'demo';

  // Practice mode for the whole test; put it back as it was afterwards.
  const practiceBefore = useRef(practice);
  useEffect(() => {
    const before = practiceBefore.current;
    setPractice(true);
    return () => setPractice(before);
  }, [setPractice]);

  // ── setup ──
  const [chosen, setChosen] = useState<Set<string> | null>(null); // null = all
  const picked = allSigns.filter((s) => !chosen || chosen.has(s.id));
  const [perSign, setPerSign] = useState(DEFAULT_PLAN.perSign);
  const [nonSigns, setNonSigns] = useState(true);
  const [tester, setTesterState] = useState(() => load(TESTER_KEY, DEFAULT_TESTER, (v): v is string => typeof v === 'string'));
  const setTester = (v: string) => {
    setTesterState(v.slice(0, MAX_LABEL));
    save(TESTER_KEY, v.slice(0, MAX_LABEL));
  };
  const [condition, setCondition] = useState(CONDITIONS[0]);

  // ── run ──
  const [stage, setStage] = useState<Stage>('setup');
  const [session, setSession] = useState<Session | null>(null);
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<Phase>('ready');
  const [paused, setPaused] = useState(false);
  const [phaseAt, setPhaseAt] = useState(0);
  const [now, setNow] = useState(0);
  const goAt = useRef(0);
  const recorded = useRef(-1);

  const trial = session?.trials[idx];
  const labelOf = useCallback((id: string | null) => {
    if (!id || id === NONE) return 'Not sure / nothing';
    return allSigns.find((s) => s.id === id)?.label ?? id.replace(/^builtin:/, '');
  }, [allSigns]);

  const enter = useCallback((p: Phase) => {
    setPhase(p);
    setPhaseAt(Date.now());
  }, []);

  const start = () => {
    const plan = { perSign, rest: nonSigns ? DEFAULT_PLAN.rest : 0, junk: nonSigns ? DEFAULT_PLAN.junk : 0 };
    setSession({
      startedAt: Date.now(),
      input: kind ? INPUT_NAMES[kind] : 'an unknown input',
      simulated,
      people: 1,
      strictness: settings.strictness,
      plan,
      signs: picked,
      trials: planTrials(picked, plan),
      results: [],
      tester: cleanLabel(tester) || DEFAULT_TESTER,
      condition: cleanLabel(condition) || undefined,
      inputType: inputTypeOf(kind),
      device: deviceLabel(typeof navigator === 'undefined' ? null : navigator.userAgent),
      appVersion: process.env.NEXT_PUBLIC_APP_VERSION || undefined,
    });
    recorded.current = -1;
    setIdx(0);
    setPaused(false);
    setStage('run');
    enter('ready');
  };

  const record = useCallback((r: TrialResult) => {
    if (recorded.current === idx) return;
    recorded.current = idx;
    setSession((s) => (s ? { ...s, results: [...s.results, r] } : s));
    enter('result');
  }, [idx, enter]);

  const finish = useCallback(() => {
    setSession((s) => (s ? { ...s, endedAt: Date.now() } : s));
    setStage('done');
  }, []);

  // The trial clock: ready → go → (answer or time out) → result → next.
  useEffect(() => {
    if (stage !== 'run' || paused || !trial) return;
    if (phase === 'ready') {
      const t = setTimeout(() => {
        goAt.current = Date.now();
        enter('go');
      }, READY_MS);
      return () => clearTimeout(t);
    }
    if (phase === 'go') {
      const t = setTimeout(() => {
        record({ kind: trial.kind, prompted: trial.signId ?? null, recognised: null, candidates: [], closeness: null, ms: null });
      }, WINDOW_MS[trial.kind]);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => {
      if (session && idx + 1 >= session.trials.length) finish();
      else {
        setIdx((i) => i + 1);
        enter('ready');
      }
    }, RESULT_MS);
    return () => clearTimeout(t);
  }, [stage, paused, phase, trial, idx, session, record, finish, enter]);

  // An answer from the recogniser during "Go".
  useEffect(() => {
    if (stage !== 'run' || paused || phase !== 'go' || !trial || !last || last.at <= goAt.current) return;
    const top = last.sign ?? last.runnerUp;
    const candidates = [top, ...last.alternatives.map((a) => a.sign)].filter((s): s is NonNullable<typeof s> => !!s).map((s) => s.id).slice(0, 3);
    record({
      kind: trial.kind,
      prompted: trial.signId ?? null,
      recognised: last.sign?.id ?? null,
      candidates,
      closeness: last.closeness ?? null,
      ms: last.at - goAt.current,
      seq: last.seq,
    });
  }, [last, stage, paused, phase, trial, record]);

  // A finished real (not simulated) test calibrates the false-yes limit: keep its turns.
  const savedAt = useRef(0);
  useEffect(() => {
    if (stage !== 'done' || !session || simulated || !active || savedAt.current === session.startedAt) return;
    savedAt.current = session.startedAt;
    const taughtIds = new Set(active.signs.map((s) => s.id));
    addCalTrials(active.id, calTrialsOf(session.results, taughtIds));
    refreshConformal();
  }, [stage, session, simulated, active, refreshConformal]);

  // A clock for the countdown display.
  useEffect(() => {
    if (stage !== 'run' || paused) return;
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [stage, paused]);

  const pause = useCallback(() => {
    setPaused(true);
    if (phase !== 'result') enter('ready'); // the trial starts over on resume
  }, [phase, enter]);
  const resume = () => {
    setPaused(false);
    enter(phase === 'result' ? 'result' : 'ready');
  };
  const skip = () => {
    if (!trial) return;
    record({ kind: trial.kind, prompted: trial.signId ?? null, recognised: null, candidates: [], closeness: null, ms: null, skipped: true });
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (stage === 'run' && !paused) pause();
      else if (stage !== 'run') onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [stage, paused, pause, onClose]);

  const lastResult = session?.results[session.results.length - 1];
  const doneCount = session?.results.length ?? 0;
  const total = session?.trials.length ?? 0;
  const elapsed = Math.max(0, now - phaseAt);
  const span = phase === 'ready' ? READY_MS : trial ? WINDOW_MS[trial.kind] : 1;

  return (
    <div role="dialog" aria-modal="true" aria-label="Check accuracy" className="teach fade-in">
      <header className="teach-hd">
        <h2 className="h1 text-[34px]">Check accuracy</h2>
        {stage === 'run' && (
          <span className="mono text-[15px] text-[var(--ink-2)]" aria-live="polite">
            Trial {Math.min(doneCount + (phase === 'result' ? 0 : 1), total)} of {total}
          </span>
        )}
        <span className="flex-1" />
        {stage === 'run' && (
          <>
            {paused ? (
              <button type="button" className="chip" onClick={resume}>Resume</button>
            ) : (
              <button type="button" className="chip" onClick={pause}><Icon name="w-pause" /> Pause</button>
            )}
            <button type="button" className="chip" onClick={finish}>Stop and see results</button>
          </>
        )}
        <button type="button" className="chip" onClick={onClose}>{stage === 'run' ? 'Cancel' : 'Close'}</button>
      </header>

      {stage === 'run' && (
        <div className="h-2 overflow-hidden rounded-full bg-[var(--well)]" aria-hidden>
          <div className="h-full bg-[var(--ink)] transition-[width]" style={{ width: `${total ? (doneCount / total) * 100 : 0}%` }} />
        </div>
      )}

      {stage === 'setup' && (
        <Setup
          signs={allSigns}
          chosen={chosen}
          setChosen={setChosen}
          perSign={perSign}
          setPerSign={setPerSign}
          nonSigns={nonSigns}
          setNonSigns={setNonSigns}
          picked={picked.length}
          connected={connected}
          inputName={kind ? INPUT_NAMES[kind] : null}
          simulated={simulated}
          person={active?.name ?? null}
          tester={tester}
          setTester={setTester}
          condition={condition}
          setCondition={setCondition}
          onStart={start}
        />
      )}
      {stage === 'setup' && <TeamResults />}

      {stage === 'run' && trial && (
        <div className="teach-body">
          <section aria-label="Live input" className="card teach-stage">
            <p className="eyebrow">{handCam ? 'Live · camera, skeleton only' : connected ? 'Live · sensors' : 'Not connected'}</p>
            {!connected && <p role="alert" className="rounded-xl bg-[var(--signal-wash)] p-3">The input disconnected. Reconnect it, then press Resume.</p>}
            <div className="teach-glove">
              {handCam && cameraVideo ? <CameraCoach video={cameraVideo} live={live} height="h-[320px]" /> : <Glove3D live={live} height="h-[320px]" />}
            </div>
            {simulated && <DemoPad compact />}
          </section>

          <div className="teach-side">
            <section aria-live="assertive" className="card grid gap-4 p-6">
              <span className="eyebrow">{paused ? 'Paused' : phase === 'ready' ? 'Get ready' : phase === 'go' ? 'Go' : 'Result'}</span>
              <Prompt trial={trial} label={labelOf(trial.signId ?? null)} builtin={BUILTINS.find((b) => 'builtin:' + b.id === trial.signId)} />
              {phase === 'result' && lastResult ? (
                <TrialOutcome r={lastResult} labelOf={labelOf} />
              ) : (
                <div className="flex items-center gap-4">
                  <Ring size={84} value={paused ? 0 : Math.min(1, elapsed / span)} stroke={8} tone={phase === 'go' ? 'signal' : 'ink'}>
                    <span className="mono text-[18px]">{paused ? '‖' : phase === 'ready' ? Math.max(1, Math.ceil((READY_MS - elapsed) / 1000)) : 'Go'}</span>
                  </Ring>
                  <p className="text-[15px] leading-snug text-[var(--ink-2)]">
                    {paused
                      ? 'Paused. This trial starts again when you resume.'
                      : phase === 'ready'
                        ? 'Read the prompt. Start when the ring says Go.'
                        : trial.kind === 'rest'
                          ? 'Keep still. The app should not recognise anything.'
                          : 'Make it now, then hold still or relax so the app can answer.'}
                  </p>
                </div>
              )}
            </section>

            <section className="card grid gap-2 p-5" aria-label="Trials so far">
              <span className="eyebrow">So far</span>
              <div className="flex flex-wrap gap-1.5">
                {session!.results.map((r, i) => {
                  const o = outcomeOf(r);
                  return (
                    <span
                      key={i}
                      title={`${i + 1}: ${OUTCOME_TEXT[o]}`}
                      className={`grid h-7 w-7 place-items-center rounded-lg text-[13px] ${o === 'skipped' ? 'bg-[var(--well)] text-[var(--ink-3)]' : o === 'correct' || o === 'refused' ? 'bg-[var(--ink)] text-[var(--paper)]' : 'bg-[var(--alarm-wash)] text-[var(--alarm-ink)]'}`}
                    >
                      {o === 'skipped' ? '–' : o === 'correct' || o === 'refused' ? '✓' : '✕'}
                    </span>
                  );
                })}
              </div>
            </section>

            <div className="teach-acts">
              <button type="button" className="btn btn--out" disabled={phase === 'result'} onClick={skip}>Skip this one</button>
              {paused ? (
                <button type="button" className="btn btn--ink" onClick={resume}>Resume</button>
              ) : (
                <button type="button" className="btn btn--ink" onClick={pause}>Pause</button>
              )}
            </div>
            <p className="text-[13.5px] leading-snug text-[var(--ink-2)]">
              Use Skip only if something went wrong that was not the app’s fault (for example, you looked away). Skipped trials are counted and reported, but left out of the scores.
            </p>
          </div>
        </div>
      )}

      {stage === 'done' && session && (
        <Results session={session} labelOf={labelOf} onAgain={() => setStage('setup')} simulated={simulated} />
      )}
    </div>
  );
}

function Prompt({ trial, label, builtin }: { trial: PlannedTrial; label: string; builtin?: BuiltinSign }) {
  if (trial.kind === 'rest') {
    return (
      <div>
        <p className="teach-name">Do nothing</p>
        <p className="text-[16px] text-[var(--ink-2)]">Keep your hand relaxed and still.</p>
      </div>
    );
  }
  if (trial.kind === 'junk') {
    return (
      <div>
        <p className="teach-name">Any movement</p>
        <p className="text-[16px] text-[var(--ink-2)]">Make a movement that is <b>not</b> one of your signs, e.g. scratch your nose or wave.</p>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-4">
      {/* A built-in sign shows its picture, so the person knows the shape to make. */}
      {builtin && <SignPicture shape={builtin.pose} size={96} />}
      <div>
        <p className="text-[16px] text-[var(--ink-2)]">Sign:</p>
        <p className="teach-name">{label}</p>
        {builtin && <p className="text-[14px] leading-snug text-[var(--ink-3)]">{builtin.how}</p>}
      </div>
    </div>
  );
}

function TrialOutcome({ r, labelOf }: { r: TrialResult; labelOf: (id: string | null) => string }) {
  const o = outcomeOf(r);
  const good = o === 'correct' || o === 'refused';
  return (
    <div className={`flex items-center gap-3 rounded-2xl p-4 ${o === 'skipped' ? 'bg-[var(--well)]' : good ? 'bg-[var(--signal-wash)]' : 'bg-[var(--alarm-wash)]'}`}>
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-full text-[24px] ${good ? 'bg-[var(--ink)] text-[var(--paper)]' : o === 'skipped' ? 'bg-[var(--card)]' : 'bg-[var(--alarm)] text-white'}`} aria-hidden>
        {o === 'skipped' ? '–' : good ? '✓' : '✕'}
      </span>
      <span>
        <b className="block text-[20px]">{OUTCOME_TEXT[o]}</b>
        <span className="text-[14.5px] text-[var(--ink-2)]">
          {o === 'skipped'
            ? 'Left out of the scores.'
            : r.kind !== 'sign' && r.recognised === null
              ? 'Nothing was recognised.'
              : r.ms === null && r.recognised === null
                ? 'No answer in time.'
              : `App said: ${labelOf(r.recognised)}${r.ms !== null ? ` · ${(r.ms / 1000).toFixed(1)} s` : ''}`}
        </span>
      </span>
    </div>
  );
}

function Setup(p: {
  signs: TestSign[];
  chosen: Set<string> | null;
  setChosen: (s: Set<string> | null) => void;
  perSign: number;
  setPerSign: (n: number) => void;
  nonSigns: boolean;
  setNonSigns: (b: boolean) => void;
  picked: number;
  connected: boolean;
  inputName: string | null;
  simulated: boolean;
  person: string | null;
  tester: string;
  setTester: (s: string) => void;
  condition: string;
  setCondition: (s: string) => void;
  onStart: () => void;
}) {
  const isOn = (id: string) => !p.chosen || p.chosen.has(id);
  const toggle = (id: string) => {
    const next = new Set(p.chosen ?? p.signs.map((s) => s.id));
    if (next.has(id)) next.delete(id);
    else next.add(id);
    p.setChosen(next);
  };
  const trials = p.picked * p.perSign + (p.nonSigns ? DEFAULT_PLAN.rest + DEFAULT_PLAN.junk : 0);
  const minutes = Math.max(1, Math.round((trials * 5) / 60));
  const ready = p.connected && p.picked >= 2;

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4">
      <section className="card grid gap-3 p-6">
        <p className="text-[17px] leading-snug">
          The app will ask for each sign several times in a random order, plus a few “do nothing” and “random movement” turns. It records what it recognised each time and gives you honest numbers you can quote.
        </p>
        <p className="text-[15px] leading-snug text-[var(--ink-2)]">
          Nothing is spoken, added to the message or learned during the test. {p.person ? `Signs of ${p.person}.` : ''}
        </p>
      </section>

      <section className="card grid gap-3 p-6" aria-label="Signs to test">
        <div className="flex items-center justify-between gap-2">
          <span className="eyebrow">Signs to test · {p.picked} of {p.signs.length}</span>
          {p.chosen && <button type="button" className="chip" onClick={() => p.setChosen(null)}>Select all</button>}
        </div>
        {p.signs.length ? (
          <div className="flex flex-wrap gap-2">
            {p.signs.map((s) => (
              <button key={s.id} type="button" className="chip" aria-pressed={isOn(s.id)} onClick={() => toggle(s.id)}>{s.label}</button>
            ))}
          </div>
        ) : (
          <p className="text-[15px] text-[var(--ink-2)]">No taught signs yet. Teach a few on the Signs screen first.</p>
        )}
      </section>

      <section className="card grid gap-4 p-6" aria-label="Test length">
        <div className="flex flex-wrap items-center gap-3">
          <span className="eyebrow mr-2">Tries per sign</span>
          {[3, 5, 10].map((n) => (
            <button key={n} type="button" className="chip" aria-pressed={p.perSign === n} onClick={() => p.setPerSign(n)}>{n}</button>
          ))}
        </div>
        <label className="flex items-center gap-3 text-[15px]">
          <input type="checkbox" checked={p.nonSigns} onChange={(e) => p.setNonSigns(e.target.checked)} />
          Include {DEFAULT_PLAN.rest + DEFAULT_PLAN.junk} non-sign turns ({DEFAULT_PLAN.rest} resting, {DEFAULT_PLAN.junk} random movements) to measure false alarms
        </label>
        <p className="mono text-[13px] text-[var(--ink-2)]">{trials} turns · about {minutes} min</p>
      </section>

      <section className="card grid gap-3 p-6" aria-label="Tester and condition">
        <label className="grid gap-1.5 text-[15px]">
          <span className="eyebrow">Tester label (for team results)</span>
          <input className="rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2" value={p.tester} maxLength={MAX_LABEL} onChange={(e) => p.setTester(e.target.value)} />
          <span className="text-[13.5px] text-[var(--ink-2)]">A team label such as “Tester 2”. Never a patient’s name. It goes in the downloaded file.</span>
        </label>
        <div className="grid gap-1.5">
          <span className="eyebrow">Condition</span>
          <div className="flex flex-wrap items-center gap-2">
            {CONDITIONS.map((c) => (
              <button key={c} type="button" className="chip" aria-pressed={p.condition === c} onClick={() => p.setCondition(c)}>{c}</button>
            ))}
            <input aria-label="Other condition" className="min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-[15px]" value={p.condition} maxLength={MAX_LABEL} onChange={(e) => p.setCondition(e.target.value)} />
          </div>
        </div>
      </section>

      {!p.connected && <p role="alert" className="rounded-xl bg-[var(--signal-wash)] p-3">Connect the hand camera or the glove first (on the Talk screen).</p>}
      {p.connected && p.simulated && (
        <p role="status" className="rounded-xl bg-[var(--signal-wash)] p-3">The demo glove is connected. Results will be marked as simulated, not a real person.</p>
      )}
      {p.connected && p.picked < 2 && <p role="status" className="rounded-xl bg-[var(--signal-wash)] p-3">Pick at least two signs.</p>}

      <button type="button" className="btn btn--ink" disabled={!ready} onClick={p.onStart}>
        Start test{p.inputName ? ` with ${p.inputName}` : ''}
      </button>
    </div>
  );
}

/** Turns usable for conformal calibration: a movement was seen, and the answer is a taught sign or a non-sign. */
function calTrialsOf(results: TrialResult[], taught: Set<string>): CalTrial[] {
  return results.flatMap((r) =>
    !r.skipped && r.seq && (r.kind !== 'sign' || (r.prompted && taught.has(r.prompted))) ? [{ kind: r.kind, prompted: r.prompted, seq: r.seq }] : [],
  );
}

function Results({ session, labelOf, onAgain, simulated }: { session: Session; labelOf: (id: string | null) => string; onAgain: () => void; simulated: boolean }) {
  const m = useMemo(() => scoreTrials(session.results, session.signs), [session]);
  const summary = useMemo(() => summaryText(session, m), [session, m]);
  const { active } = useProfiles();
  const [copied, setCopied] = useState(false);
  const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const download = () => {
    // Conformal scores (numbers only, no movement) let the team check the false-yes limit across people.
    const templates = (active?.signs ?? []).filter((s) => s.samples.length > 0).map((s) => ({ id: s.id, samples: s.samples }));
    const scored = { ...session, results: attachScores(session.results, templates, session.strictness ?? 1) };
    const blob = new Blob([JSON.stringify(sessionJson(scored), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const tag = (x?: string) => (x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    a.download = `gesturetalk-accuracy-${[tag(session.tester), tag(session.condition)].filter(Boolean).map((x) => x + '-').join('')}${new Date(session.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const rowName = (id: string) => (id === 'rest' ? 'Resting' : id === 'junk' ? 'Random movement' : labelOf(id));
  const { rows, cols, counts } = m.confusion;
  const shownRows = rows.filter((_, i) => counts[i].some((c) => c > 0));

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Recognised correctly" value={pct(m.top1)} sub={`${m.correct} of ${m.signTrials} tries`} />
        <Stat label="Right sign in top 3" value={pct(m.top3)} sub={`${m.top3Hits} of ${m.signTrials} tries`} />
        <Stat label="Non-signs wrongly accepted" value={pct(m.falseAcceptRate)} sub={`${m.falseAccepts} of ${m.nonSignTrials} turns`} />
        <Stat label="Median time to answer" value={m.medianMs === null ? '–' : `${(m.medianMs / 1000).toFixed(1)} s`} sub="from Go, correct ones" />
      </div>

      <section className="card grid gap-3 p-6" aria-label="Summary to copy">
        <span className="eyebrow">Summary for the abstract</span>
        <p className="text-[16px] leading-relaxed">{summary}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn--ink" onClick={copy}>{copied ? <><Icon name="w-check" /> Copied</> : 'Copy summary'}</button>
          <button type="button" className="btn btn--out" onClick={download}>Download JSON</button>
          <button type="button" className="btn btn--ghost" onClick={onAgain}>Run again</button>
        </div>
        {m.signTrials < 20 && <p className="text-[14px] text-[var(--ink-2)]">Small test: with fewer than 20 tries the numbers can move a lot. The 95% range in the summary shows how much.</p>}
      </section>

      <ConformalCompare session={session} simulated={simulated} />

      <section className="card grid gap-3 p-6" aria-label="Each sign">
        <span className="eyebrow">Each sign</span>
        {m.perSign.filter((s) => s.tries > 0).map((s) => (
          <div key={s.id} className="grid grid-cols-[minmax(0,10rem)_1fr_5.5rem] items-center gap-3 text-[15px]">
            <span className="truncate">{s.label}</span>
            <span className="h-3 overflow-hidden rounded-full bg-[var(--well)]">
              <span className="block h-full rounded-full bg-[var(--ink)]" style={{ width: `${(s.accuracy ?? 0) * 100}%` }} />
            </span>
            <span className="mono text-right text-[13px] text-[var(--ink-2)]">{s.correct}/{s.tries} · {pct(s.accuracy)}</span>
          </div>
        ))}
      </section>

      <section className="card grid gap-3 overflow-x-auto p-6" aria-label="Confusion table">
        <span className="eyebrow">What was asked (rows) and what the app said (columns)</span>
        <table className="mono w-full border-collapse text-[13px]">
          <thead>
            <tr>
              <th className="p-1.5 text-left font-normal text-[var(--ink-3)]">Asked ↓ · Said →</th>
              {cols.map((c) => <th key={c} className="p-1.5 font-semibold">{labelOf(c)}</th>)}
            </tr>
          </thead>
          <tbody>
            {shownRows.map((r) => {
              const i = rows.indexOf(r);
              return (
                <tr key={r} className="border-t border-[var(--line)]">
                  <th className="p-1.5 text-left font-semibold">{rowName(r)}</th>
                  {cols.map((c, j) => {
                    const n = counts[i][j];
                    const right = (r === c) || ((r === 'rest' || r === 'junk') && c === NONE);
                    return (
                      <td key={c} className={`p-1.5 text-center ${n === 0 ? 'text-[var(--ink-3)]' : right ? 'bg-[var(--signal-wash)] font-semibold' : 'bg-[var(--alarm-wash)] font-semibold text-[var(--alarm-ink)]'}`}>
                        {n || '·'}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card grid gap-1 p-5">
      <span className="eyebrow">{label}</span>
      <span className="h1 text-[40px]">{value}</span>
      <span className="mono text-[12.5px] text-[var(--ink-2)]">{sub}</span>
    </div>
  );
}

/** The same turns judged by the old reject rule and by the false-yes limit (conformal.ts). */
function ConformalCompare({ session, simulated }: { session: Session; simulated: boolean }) {
  const { settings } = useApp();
  const { active } = useProfiles();
  const alpha = settings.falseYes || 0.05;
  const cmp = useMemo(() => {
    if (!active) return null;
    const templates = active.signs.filter((s) => s.samples.length > 0).map((s) => ({ id: s.id, samples: s.samples }));
    const trials = calTrialsOf(session.results, new Set(templates.map((t) => t.id)));
    return trials.length ? compareRules(trials, templates, alpha, session.strictness ?? 1) : null;
  }, [active, session, alpha]);
  if (!cmp) return null;
  const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`);
  const n = cmp.signTrials + cmp.nonSignTrials;
  const oldBad = cmp.old.wrong + cmp.old.falseAccepts;
  const newBad = cmp.conformal.wrong + cmp.conformal.falseAccepts;
  const a = `${Math.round(alpha * 100)}%`;
  return (
    <section className="card grid gap-3 p-6" aria-label="False-yes limit">
      <span className="eyebrow">False-yes limit ({a}) vs the old rule · {n} turns with a movement</span>
      <table className="mono w-full border-collapse text-[13px]">
        <thead>
          <tr><th className="p-1.5 text-left font-normal text-[var(--ink-3)]" /><th className="p-1.5 font-semibold">Old rule</th><th className="p-1.5 font-semibold">Limit {a}</th></tr>
        </thead>
        <tbody>
          <tr className="border-t border-[var(--line)]"><th className="p-1.5 text-left font-semibold">False yes (any wrong add)</th><td className="p-1.5 text-center">{oldBad} of {n} · {pct(n ? oldBad / n : null)}</td><td className="p-1.5 text-center">{newBad} of {n} · {pct(n ? newBad / n : null)}</td></tr>
          <tr className="border-t border-[var(--line)]"><th className="p-1.5 text-left font-semibold">Wrong sign added</th><td className="p-1.5 text-center">{cmp.old.wrong} of {cmp.signTrials}</td><td className="p-1.5 text-center">{cmp.conformal.wrong} of {cmp.signTrials}</td></tr>
          <tr className="border-t border-[var(--line)]"><th className="p-1.5 text-left font-semibold">Non-sign added</th><td className="p-1.5 text-center">{cmp.old.falseAccepts} of {cmp.nonSignTrials}</td><td className="p-1.5 text-center">{cmp.conformal.falseAccepts} of {cmp.nonSignTrials}</td></tr>
          <tr className="border-t border-[var(--line)]"><th className="p-1.5 text-left font-semibold">Right sign added alone</th><td className="p-1.5 text-center">{cmp.old.correct} of {cmp.signTrials}</td><td className="p-1.5 text-center">{cmp.conformal.correct} of {cmp.signTrials}</td></tr>
          <tr className="border-t border-[var(--line)]"><th className="p-1.5 text-left font-semibold">Asked “did you mean”</th><td className="p-1.5 text-center">–</td><td className="p-1.5 text-center">{cmp.conformal.confirms} ({cmp.conformal.confirmHits} listed the right sign)</td></tr>
        </tbody>
      </table>
      <p className="text-[15px]">
        Coverage (the meant sign was in the set): {pct(cmp.coverage)} of {cmp.signTrials} sign turns
        {cmp.noneCoverage !== null && `; “not a sign” was in the set for ${pct(cmp.noneCoverage)} of non-sign turns`}. Target: at least {pct(1 - alpha)}.
      </p>
      <p className="text-[15px] font-semibold">
        {cmp.ready
          ? `At most ${a} false yes, guaranteed on ${cmp.nSign} calibration examples${cmp.nNone >= Math.ceil(1 / alpha - 1 - 1e-9) ? ` (and ${cmp.nNone} non-sign examples)` : '; non-signs not covered yet'}.`
          : `Too few examples for a ${a} guarantee (needs ${Math.ceil(1 / alpha - 1 - 1e-9)}, has ${cmp.nSign}).`}
      </p>
      <p className="text-[14px] text-[var(--ink-2)]">
        Each turn is judged with a calibration that leaves that turn out (taught samples plus the other turns). The guarantee is on average over many signs, holds only while signs are made like the examples, and a {n}-turn test can only roughly check it.{simulated ? ' Simulated run: demo glove, not a real person.' : ''}
      </p>
    </section>
  );
}
