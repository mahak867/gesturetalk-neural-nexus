'use client';

// Bedside attention check (CAM-ICU Feature 2 letters test answered with the patient's own
// signs), with the nurse's Feature 1, RASS and the optional Feature 4, combined with the
// CAM-ICU flowsheet logic. A nurse-assist screen, not a diagnosis.
// Source: SCCM CAM-ICU flowsheet,
// https://www.sccm.org/getmedia/f9be2a60-e5a3-4e23-afff-b128e2857421/Delirium-CAM-ICU-flowsheet.pdf

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../hooks/useApp';
import { useGlove } from '../../hooks/useGlove';
import { useTranslator } from '../../hooks/useTranslator';
import {
  assignResponses, attentionEntry, camIcu, cycleResponse, DEMO_RUNS, F4_COMMAND, F4_QUESTIONS, INSTRUCTIONS, LETTER_MS, LETTERS,
  letterEvent, RASS_LABEL, RASS_LEVELS, readSignal, RESPONSE_LAG_MS, scoreF4, scoreLetters,
  type DemoRun, type LetterResponse, type ResponseEvent, type Signal, type YesNo,
} from '../../lib/attentionCheck';
import { BlinkSelect } from '../../lib/gaze';
import { speak, stopSpeaking } from '../../lib/speech';
import { wardDemo, type WardDemoCommand } from '../../lib/wardDemo';
import { addWardEntry } from '../../lib/wardLog';
import type { Lang, Text } from '../../lib/vocab';

type Mode = 'signs' | 'nurse' | 'demo';
type Phase = 'setup' | 'letters' | 'review' | 'f4' | 'done';

/** Demo letters run twice as fast so judges see a whole run in about 15 s. */
const DEMO_PERIOD = LETTER_MS / 2;
const ONE_ARM: Text = { en: 'If only one arm can move:', hi: 'अगर सिर्फ़ एक हाथ हिल सकता है:', ta: 'ஒரு கை மட்டும் அசைய முடிந்தால்:' };
const SEEN_MS = 2500;
const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'ta', label: 'தமிழ்' },
];
const fontFor = (l: Lang) => (l === 'ta' ? 'f-ta' : l === 'hi' ? 'f-hi' : '');
const SIGNAL_LABEL: Record<Signal, string> = { yes: 'Yes sign', no: 'No sign', other: 'Another sign', unclear: 'A movement it could not read' };
const RESPONSE_MARK: Record<LetterResponse, string> = { yes: '✓', none: '–', unclear: '?' };
const RESPONSE_WORD: Record<LetterResponse, string> = { yes: 'yes', none: 'no response', unclear: 'could not read' };
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function DeliriumScreen() {
  const { settings, say } = useApp();
  const { last, practice, setPractice } = useTranslator();
  const { source, status, cameraMode, subscribeFace } = useGlove();
  const [lang, setLang] = useState<Lang>(settings.lang);
  const [mode, setMode] = useState<Mode>('signs');
  const [demo, setDemo] = useState<DemoRun>(DEMO_RUNS[0]);
  const [rass, setRass] = useState<number | null>(null);
  const [f1, setF1] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<Phase>('setup');
  const [letterIdx, setLetterIdx] = useState(-1);
  const [responses, setResponses] = useState<LetterResponse[] | null>(null);
  const [answers, setAnswers] = useState<YesNo[]>([]);
  const [qIdx, setQIdx] = useState(0);
  const [command, setCommand] = useState<boolean | null>(null);
  const [seen, setSeen] = useState<string | null>(null);
  const [eyesClosed, setEyesClosed] = useState(false);
  const [saved, setSaved] = useState(false);
  const run = useRef<{ start: number; period: number; events: ResponseEvent[] }>({ start: 0, period: LETTER_MS, events: [] });
  /** The scripted run the guided demo started here (null: none). It also answers Feature 4 from the script. */
  const tourRun = useRef<DemoRun | null>(null);
  const tourReported = useRef(false);

  const say1 = useCallback(
    (text: string, l: Lang) => speak(text, { lang: l, rate: settings.rate, voiceURI: l === settings.lang ? settings.voiceURI : '' }),
    [settings.rate, settings.voiceURI, settings.lang],
  );

  // The live "saw" line fades after a moment.
  useEffect(() => {
    if (!seen) return;
    const id = window.setTimeout(() => setSeen(null), SEEN_MS);
    return () => window.clearTimeout(id);
  }, [seen]);

  // ── input: what can read the patient right now ──
  const input =
    status !== 'connected' || source === 'none'
      ? 'none'
      : source === 'camera'
        ? cameraMode === 'face' ? 'eyes' : 'hand'
        : source === 'demo' ? 'demo-glove' : 'glove';
  const inputText = {
    none: 'No camera or glove is on. Start one on the Talk screen, or use “Nurse marks”.',
    hand: 'Hand camera on: thumb up or the patient’s taught Yes counts.',
    eyes: 'Face camera on: a deliberate long blink counts as yes.',
    glove: 'Glove on: the patient’s taught Yes sign counts.',
    'demo-glove': 'Simulated glove on: taught Yes signs count.',
  }[input];

  // ── reading signs: listen to the translator's recognitions (in practice mode, so nothing
  // is added to the sentence or spoken) and, for eye users, to long blinks ──
  const listening = mode === 'signs' && (phase === 'letters' || phase === 'f4');
  const onSignal = useRef<(s: Signal, label: string) => void>(() => {});
  useEffect(() => {
    onSignal.current = (s, label) => {
      setSeen(label);
      if (phase === 'letters') run.current.events.push(letterEvent(s, Date.now()));
      else if (phase === 'f4' && qIdx < F4_QUESTIONS.length && (s === 'yes' || s === 'no')) {
        setAnswers((a) => Object.assign([...a], { [qIdx]: s }));
      }
    };
  }, [phase, qIdx]);

  const lastAt = useRef(last?.at ?? 0);
  useEffect(() => {
    if (!last || last.at <= lastAt.current) return;
    lastAt.current = last.at;
    if (!listening) return;
    // Practice mode swallows every action, so an urgent sign (Help) still raises the alarm here.
    if (last.sign?.urgent) say(last.sign.output, { urgent: true });
    const s = readSignal(last.sign ? { id: last.sign.id, output: last.sign.output } : null);
    onSignal.current(s, last.sign ? `${SIGNAL_LABEL[s]} (${last.sign.output})` : SIGNAL_LABEL[s]);
  }, [last, listening, say]);

  const practiceRef = useRef({ practice, setPractice });
  useEffect(() => { practiceRef.current = { practice, setPractice }; }, [practice, setPractice]);
  useEffect(() => {
    if (!listening) return;
    const before = practiceRef.current.practice;
    practiceRef.current.setPractice(true);
    return () => practiceRef.current.setPractice(before);
  }, [listening]);

  // Eye-pointing users: a deliberate long blink is their yes (the same detector as Look to choose).
  useEffect(() => {
    if (!listening || input !== 'eyes') return;
    const blink = new BlinkSelect(settings.gazeBlinkMs);
    let closed = false;
    const unsub = subscribeFace((o) => {
      const r = blink.update(o.blink, o.t);
      if (r.closed !== closed) setEyesClosed((closed = r.closed));
      if (r.fire) onSignal.current('yes', 'Long blink (yes)');
    });
    return () => {
      unsub();
      setEyesClosed(false);
    };
  }, [listening, input, subscribeFace, settings.gazeBlinkMs]);

  // ── the letters ──
  const lagFor = (period: number) => (RESPONSE_LAG_MS * period) / LETTER_MS;
  const finishLetters = useCallback(() => {
    const r = run.current;
    const got = assignResponses(r.events, r.start, r.period, lagFor(r.period));
    setResponses(got);
    setLetterIdx(-1);
    const t = tourRun.current;
    if (t && camIcu({ f1: t.f1, f2: scoreLetters(got), rass: t.rass, f4: null }).next === 'f4') {
      // Guided demo: the scripted patient answers the Feature 4 questions too (as "Ask the questions" does in a demo run).
      setAnswers(t.f4);
      setCommand(t.command);
      setQIdx(F4_QUESTIONS.length);
      setPhase('done');
      return;
    }
    setPhase('review');
  }, []);

  useEffect(() => {
    if (phase !== 'letters') return;
    const r = run.current;
    r.start = Date.now();
    const timers = LETTERS.map((L, i) =>
      window.setTimeout(() => {
        setLetterIdx(i);
        say1(L, 'en');
      }, i * r.period),
    );
    if (mode === 'demo') {
      const scale = r.period / LETTER_MS;
      for (const e of demo.events) {
        timers.push(
          window.setTimeout(() => {
            r.events.push({ t: Date.now(), kind: e.kind });
            setSeen(e.kind === 'yes' ? 'Yes sign (scripted)' : 'A movement it could not read (scripted)');
          }, e.letter * r.period + e.at * scale),
        );
      }
    }
    timers.push(window.setTimeout(finishLetters, LETTERS.length * r.period + lagFor(r.period)));
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      stopSpeaking();
    };
  }, [phase, mode, demo, say1, finishLetters]);

  const startLetters = (m: Mode = mode, d: DemoRun = demo) => {
    run.current = { start: Date.now(), period: m === 'demo' ? DEMO_PERIOD : LETTER_MS, events: [] };
    if (m === 'demo') {
      setF1(d.f1);
      setRass(d.rass);
    }
    setResponses(null);
    setSeen(null);
    setLetterIdx(-1);
    setAnswers([]);
    setQIdx(0);
    setCommand(null);
    setSaved(false);
    setPhase('letters');
  };
  const nurseMark = () => {
    run.current.events.push({ t: Date.now(), kind: 'yes' });
    setSeen('Nurse marked a response');
  };

  // ── scoring ──
  const f2 = useMemo(() => (responses ? scoreLetters(responses) : null), [responses]);
  const f4 = answers.filter(Boolean).length === F4_QUESTIONS.length && command != null ? scoreF4(answers, command) : null;
  const camInput = { f1, f2, rass, f4 };
  const result = camIcu(camInput);
  const needF4 = result.next === 'f4' || !!f4;

  const startF4 = () => {
    setQIdx(0);
    setSeen(null);
    if (mode === 'demo') {
      setAnswers(demo.f4);
      setCommand(demo.command);
      setQIdx(F4_QUESTIONS.length);
      setPhase('done');
      return;
    }
    setAnswers([]);
    setCommand(null);
    say1(`${INSTRUCTIONS.questions[lang]} ${F4_QUESTIONS[0].text[lang]}`, lang);
    setPhase('f4');
  };
  const answer = (a: YesNo) => {
    setAnswers((prev) => Object.assign([...prev], { [qIdx]: a }));
    const next = qIdx + 1;
    setQIdx(next);
    setSeen(null);
    say1(next < F4_QUESTIONS.length ? F4_QUESTIONS[next].text[lang] : F4_COMMAND.show[lang], lang);
  };
  const commandDone = (done: boolean) => {
    setCommand(done);
    setPhase('done');
  };

  const save = () => {
    if (!f2 || mode === 'demo' || saved) return;
    addWardEntry(attentionEntry({ ...camInput, f2 }));
    setSaved(true);
  };
  const reset = () => {
    stopSpeaking();
    tourRun.current = null;
    setPhase('setup');
    setLetterIdx(-1);
    setResponses(null);
    setAnswers([]);
    setCommand(null);
    setQIdx(0);
    setSeen(null);
    setSaved(false);
    if (mode === 'demo') {
      setF1(null);
      setRass(null);
    }
  };

  // ── the guided demo: run the scripted demo on request, report its result, and stop cleanly ──
  const onTour = useRef<(cmd: WardDemoCommand) => boolean>(() => false);
  useEffect(() => {
    onTour.current = (cmd) => {
      if (cmd.kind === 'attention') {
        const d = DEMO_RUNS.find((x) => x.id === cmd.run) ?? DEMO_RUNS[0];
        stopSpeaking();
        tourRun.current = d;
        tourReported.current = false;
        setMode('demo');
        setDemo(d);
        startLetters('demo', d);
        return true;
      }
      if (cmd.kind === 'stop' && tourRun.current) {
        tourRun.current = null;
        reset();
        setMode('signs');
        setDemo(DEMO_RUNS[0]);
        setF1(null);
        setRass(null);
        return true;
      }
      return false;
    };
  });
  useEffect(() => wardDemo.onCommand((cmd) => onTour.current(cmd)), []);
  useEffect(() => {
    const t = tourRun.current;
    if (!t || tourReported.current || !f2 || (phase !== 'review' && phase !== 'done')) return;
    if (result.status === 'incomplete') return;
    tourReported.current = true;
    wardDemo.emit({
      kind: 'attention-result', run: t.id, errors: f2.errors, unclear: f2.unclear, f4Errors: f4 ? f4.errors : null, status: result.status, label: result.label,
    });
  }, [phase, f2, f4, result.status, result.label]);

  const running = phase === 'letters';
  const tone = result.status === 'positive' ? 'var(--alarm)' : result.status === 'negative' ? 'var(--yes)' : 'var(--ink-3)';
  const liveLine = eyesClosed
    ? 'Eyes closed… hold for a long blink'
    : seen
      ? `Saw: ${seen}`
      : mode === 'signs' ? 'Watching…' : mode === 'nurse' ? 'Waiting for the nurse’s tap' : 'Demo playing';

  return (
    <div className="grid gap-4">
      <div className="card grid gap-2 p-5">
        <p className="eyebrow">Attention check · adapted from the CAM-ICU</p>
        <h2 className="h1">Bedside attention check</h2>
        <p className="text-[var(--ink-2)]">
          A nurse-assist screen. It is <b>not a diagnosis</b>, and answering with signs instead of a hand squeeze has not been
          clinically validated. Your judgement and your hospital’s protocol decide.
        </p>
      </div>

      {/* Nurse entries: RASS (Feature 3) and Feature 1 */}
      <section className="card grid gap-3 p-5" aria-label="Nurse entries">
        <h3 className="font-semibold">RASS now (Feature 3)</h3>
        <div className="flex flex-wrap gap-2" role="group" aria-label="RASS">
          {RASS_LEVELS.map((v) => (
            <button key={v} type="button" className="chip" aria-pressed={rass === v} disabled={running} onClick={() => setRass(v)}>
              {signed(v)} <span className="text-[0.85em] opacity-75">{RASS_LABEL[v]}</span>
            </button>
          ))}
        </div>
        <h3 className="mt-2 font-semibold">Feature 1: acute change from baseline, or a fluctuating course in the last 24 hours?</h3>
        <div className="flex gap-2" role="group" aria-label="Feature 1">
          <button type="button" className="chip" aria-pressed={f1 === true} disabled={running} onClick={() => setF1(true)}>Yes</button>
          <button type="button" className="chip" aria-pressed={f1 === false} disabled={running} onClick={() => setF1(false)}>No</button>
        </div>
      </section>

      {/* Feature 2: letters */}
      <section className="card grid gap-3 p-5" aria-label="Letters check">
        <h3 className="font-semibold">Feature 2: letters (inattention)</h3>
        {phase === 'setup' && (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="How responses are read">
              <button type="button" className="chip" aria-pressed={mode === 'signs'} onClick={() => setMode('signs')}>Patient’s signs</button>
              <button type="button" className="chip" aria-pressed={mode === 'nurse'} onClick={() => setMode('nurse')}>Nurse marks</button>
              <button type="button" className="chip" aria-pressed={mode === 'demo'} onClick={() => setMode('demo')}>Demo (no camera)</button>
            </div>
            {mode === 'signs' && <p className="text-[0.92em] text-[var(--ink-2)]">{inputText}</p>}
            {mode === 'nurse' && (
              <p className="text-[0.92em] text-[var(--ink-2)]">Tap “Patient responded” each time the patient gives their yes sign. No camera needed.</p>
            )}
            {mode === 'demo' && (
              <div className="flex flex-wrap items-center gap-2">
                {DEMO_RUNS.map((d) => (
                  <button key={d.id} type="button" className="chip" aria-pressed={demo.id === d.id} onClick={() => setDemo(d)}>{d.title}</button>
                ))}
                <span className="text-[0.9em] text-[var(--ink-2)]">Scripted, fills in the nurse entries too, and is never saved.</span>
              </div>
            )}
            <div className="flex flex-wrap gap-2" role="group" aria-label="Patient language">
              {LANGS.map((l) => (
                <button key={l.id} type="button" className="chip" aria-pressed={lang === l.id} onClick={() => setLang(l.id)}>{l.label}</button>
              ))}
            </div>
            <div className={`grid gap-1 rounded-2xl bg-[var(--well)] p-4 text-[1.1em] ${fontFor(lang)}`} lang={lang}>
              <p>{INSTRUCTIONS.letters[lang]}</p>
              <p className="text-[var(--ink-2)]">{INSTRUCTIONS.yesSign[lang]}</p>
              <p className="text-[0.8em] text-[var(--ink-3)]">{INSTRUCTIONS.lettersNote[lang]}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={() => say1(`${INSTRUCTIONS.letters[lang]} ${INSTRUCTIONS.yesSign[lang]}`, lang)}>
                Read instructions aloud
              </button>
              <button type="button" className="btn btn--ink" onClick={() => startLetters()} disabled={mode === 'signs' && input === 'none'}>
                Start letters
              </button>
            </div>
          </>
        )}

        {running && (
          <div className="grid justify-items-center gap-4 py-2">
            <div className="disp leading-none" style={{ fontSize: 'min(40vw, 220px)' }} aria-live="assertive">
              {letterIdx >= 0 ? LETTERS[letterIdx] : '…'}
            </div>
            <ol className="flex gap-2" aria-label={`Letter ${letterIdx + 1} of ${LETTERS.length}`}>
              {LETTERS.map((_, i) => (
                <li
                  key={i}
                  className="h-3 w-3 rounded-full"
                  style={{ background: i < letterIdx ? 'var(--ink-3)' : i === letterIdx ? 'var(--ink)' : 'var(--line-2)' }}
                />
              ))}
            </ol>
            <p className="min-h-[1.5em] text-center text-[var(--ink-2)]" aria-live="polite">{liveLine}</p>
            {mode === 'signs' && input === 'eyes' && <p className="text-[0.85em] text-[var(--ink-3)]">Eye users: look at the letter, not at the buttons.</p>}
            <div className="flex flex-wrap justify-center gap-2">
              {mode !== 'demo' && (
                <button type="button" className={`btn ${mode === 'nurse' ? 'btn--ink px-10 py-6 text-[1.2em]' : ''}`} onClick={nurseMark}>
                  Patient responded
                </button>
              )}
              <button type="button" className="btn btn--ghost" onClick={reset}>Stop</button>
            </div>
          </div>
        )}

        {f2 && !running && (
          <div className="grid gap-2">
            <p className="text-[0.9em] text-[var(--ink-2)]">Tap a letter to correct it (✓ yes · – no response · ? could not read). Red letters are errors.</p>
            <div className="flex flex-wrap gap-2">
              {f2.letters.map((l, i) => (
                <button
                  key={i}
                  type="button"
                  className="grid w-12 justify-items-center rounded-xl border p-1"
                  style={{ borderColor: l.error ? 'var(--alarm)' : 'var(--line-2)', background: l.error ? 'var(--alarm-wash)' : 'var(--card)' }}
                  disabled={saved}
                  onClick={() => setResponses((r) => r && Object.assign([...r], { [i]: cycleResponse(r[i]) }))}
                  aria-label={`${l.letter}: ${RESPONSE_WORD[l.response]}${l.error ? ', error' : ''}`}
                >
                  <span className="disp text-[1.4em]">{l.letter}</span>
                  <span aria-hidden>{RESPONSE_MARK[l.response]}</span>
                </button>
              ))}
            </div>
            <p>
              <b>{plural(f2.errors, 'error')}</b>, {f2.unclear} unclear ·{' '}
              {f2.verdict === 'positive'
                ? 'inattention present (more than 2 errors)'
                : f2.verdict === 'negative'
                  ? 'attention intact (0-2 errors)'
                  : 'not readable enough: repeat, or correct by hand'}
            </p>
            {phase === 'review' && <button type="button" className="btn justify-self-start" onClick={() => startLetters()}>Repeat letters</button>}
          </div>
        )}
      </section>

      {/* Feature 4: disorganised thinking, only when the flowsheet needs it */}
      {f2 && needF4 && (
        <section className="card grid gap-3 p-5" aria-label="Disorganised thinking">
          <h3 className="font-semibold">Feature 4: disorganised thinking</h3>
          {phase === 'review' && !f4 && (
            <button type="button" className="btn btn--ink justify-self-start" onClick={startF4}>Ask the questions</button>
          )}
          {phase === 'f4' && qIdx < F4_QUESTIONS.length && (
            <div className="grid gap-3">
              <p className="eyebrow">Question {qIdx + 1} of {F4_QUESTIONS.length}</p>
              <p className={`text-[1.5em] font-semibold ${fontFor(lang)}`} lang={lang}>{F4_QUESTIONS[qIdx].text[lang]}</p>
              <p className="text-[var(--ink-2)]" aria-live="polite">
                {eyesClosed
                  ? 'Eyes closed…'
                  : answers[qIdx]
                    ? `App read: ${answers[qIdx] === 'yes' ? 'Yes' : 'No'}. Tap to confirm or change.`
                    : mode === 'signs' ? 'Watching for a yes or no sign…' : 'Tap what the patient answered.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn" onClick={() => say1(F4_QUESTIONS[qIdx].text[lang], lang)}>Read again</button>
                {(['yes', 'no', 'none'] as const).map((a) => (
                  <button key={a} type="button" className={`btn ${answers[qIdx] === a ? 'btn--ink' : ''}`} onClick={() => answer(a)}>
                    {a === 'yes' ? 'Yes' : a === 'no' ? 'No' : 'No answer'}
                  </button>
                ))}
              </div>
            </div>
          )}
          {phase === 'f4' && qIdx >= F4_QUESTIONS.length && (
            <div className="grid gap-2">
              <p className="text-[var(--ink-2)]">Command: hold up two fingers in front of the patient, then say:</p>
              <p className={`text-[1.3em] font-semibold ${fontFor(lang)}`} lang={lang}>{F4_COMMAND.show[lang]} {F4_COMMAND.other[lang]}</p>
              <p className={`text-[0.9em] text-[var(--ink-2)] ${fontFor(lang)}`} lang={lang}>{ONE_ARM[lang]} {F4_COMMAND.oneArm[lang]}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn" onClick={() => say1(`${F4_COMMAND.show[lang]} ${F4_COMMAND.other[lang]}`, lang)}>Read aloud</button>
                <button type="button" className="btn" onClick={() => commandDone(true)}>Did it fully</button>
                <button type="button" className="btn" onClick={() => commandDone(false)}>Did not</button>
              </div>
            </div>
          )}
          {f4 && (
            <p>
              Answers: {F4_QUESTIONS.map((q, i) => `${i + 1} ${answers[i] === q.answer ? '✓' : '✗'}`).join(' · ')} · command {command ? '✓' : '✗'} ·{' '}
              <b>{plural(f4.errors, 'error')}</b> ({f4.positive ? 'present, more than 1' : 'absent, 0-1'})
            </p>
          )}
        </section>
      )}

      {/* Result */}
      <section className="card grid gap-3 p-5" aria-label="Result">
        <h3 className="font-semibold">Result</h3>
        <ul className="grid gap-1 text-[0.95em]">
          <li>Feature 1, acute change: {f1 == null ? '—' : f1 ? 'present' : 'absent'}</li>
          <li>
            Feature 2, inattention:{' '}
            {f2 ? `${f2.verdict === 'unclear' ? 'unclear' : f2.positive ? 'present' : 'absent'} (${plural(f2.errors, 'error')}, ${f2.unclear} unclear)` : '—'}
          </li>
          <li>Feature 3, RASS: {rass == null ? '—' : `${signed(rass)} (${rass === 0 ? 'absent' : 'present'})`}</li>
          <li>Feature 4, disorganised thinking: {f4 ? `${f4.positive ? 'present' : 'absent'} (${plural(f4.errors, 'error')})` : needF4 ? 'to do' : 'not needed'}</li>
        </ul>
        <p className="text-[1.4em] font-semibold" style={{ color: tone }} aria-live="polite">{result.label}</p>
        <p className="text-[var(--ink-2)]">{result.reason}</p>
        <p className="text-[0.85em] text-[var(--ink-3)]">
          Rule (CAM-ICU flowsheet): screen positive when Features 1 and 2 are present, and either Feature 3 (RASS not 0) or Feature 4.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {mode !== 'demo' && f2 && (result.status === 'positive' || result.status === 'negative') && (
            <button type="button" className="btn btn--ink" onClick={save} disabled={saved}>
              {saved ? 'Saved to the bedside log' : 'Save to the bedside log'}
            </button>
          )}
          {mode === 'demo' && f2 && <span className="text-[0.9em] text-[var(--ink-2)]">Demo run, not saved.</span>}
          {phase !== 'setup' && !running && <button type="button" className="btn" onClick={reset}>New check</button>}
        </div>
      </section>
    </div>
  );
}
