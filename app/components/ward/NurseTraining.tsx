'use client';

// Built-in nurse training (about five minutes): short steps on setting GestureTalk up at the
// bedside and answering it, then a five-question quiz with instant feedback. Passing records
// "trained: name, date" on this device only, and the nurse can show it in the handoff.
// Content and scoring are in lib/training.ts. Every word here follows the chosen language.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../hooks/useApp';
import { LANGS, pick, type Lang, type Text } from '../../lib/vocab';
import {
  addRecord, isCorrect, loadTraining, PASS_MARK, QUIZ, removeRecord, saveTraining, scoreQuiz, setInHandoff,
  trainingDate, trainingMinutes, TRAINING_STEPS, type TrainingRecord,
} from '../../lib/training';

type Phase = 'intro' | 'steps' | 'quiz' | 'result';

const n = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));

/** NATIVE-SPEAKER CHECK NEEDED for the Hindi and Tamil. */
const UI = {
  eyebrow: { en: 'Nurse training', hi: 'नर्स प्रशिक्षण', ta: 'செவிலியர் பயிற்சி' },
  title: { en: 'Learn GestureTalk in about {min} minutes', hi: 'लगभग {min} मिनट में GestureTalk सीखें', ta: 'சுமார் {min} நிமிடங்களில் GestureTalk கற்றுக்கொள்ளுங்கள்' },
  intro: {
    en: '{steps} short steps, then {q} questions. Get {pass} of {q} right to record your training on this device.',
    hi: '{steps} छोटे चरण, फिर {q} सवाल। इस डिवाइस पर अपना प्रशिक्षण दर्ज करने के लिए {q} में से {pass} सही करें।',
    ta: '{steps} சிறிய படிகள், பின் {q} கேள்விகள். இந்தச் சாதனத்தில் உங்கள் பயிற்சியைப் பதிவு செய்ய {q}-இல் {pass} சரியாக இருக்க வேண்டும்.',
  },
  scope: {
    en: 'This teaches how to use the app. It is not clinical training and does not replace your hospital’s protocols.',
    hi: 'यह ऐप चलाना सिखाता है। यह क्लिनिकल प्रशिक्षण नहीं है और अस्पताल के नियमों की जगह नहीं लेता।',
    ta: 'இது செயலியைப் பயன்படுத்தக் கற்றுத்தருகிறது. இது மருத்துவப் பயிற்சி அல்ல, மருத்துவமனை நெறிமுறைகளுக்கு மாற்றும் அல்ல.',
  },
  language: { en: 'Language', hi: 'भाषा', ta: 'மொழி' },
  start: { en: 'Start training', hi: 'प्रशिक्षण शुरू करें', ta: 'பயிற்சியைத் தொடங்கு' },
  stepOf: { en: 'Step {i} of {n}', hi: 'चरण {i} / {n}', ta: 'படி {i} / {n}' },
  where: { en: 'Where in the app', hi: 'ऐप में कहाँ', ta: 'செயலியில் எங்கே' },
  back: { en: 'Back', hi: 'पीछे', ta: 'பின்செல்' },
  next: { en: 'Next', hi: 'आगे', ta: 'அடுத்து' },
  toQuiz: { en: 'Start the quiz', hi: 'प्रश्नोत्तरी शुरू करें', ta: 'வினாடி வினாவைத் தொடங்கு' },
  questionOf: { en: 'Question {i} of {n}', hi: 'सवाल {i} / {n}', ta: 'கேள்வி {i} / {n}' },
  right: { en: 'Correct.', hi: 'सही।', ta: 'சரி.' },
  wrong: { en: 'Not quite.', hi: 'सही नहीं।', ta: 'சரியில்லை.' },
  rightMark: { en: 'Right answer', hi: 'सही जवाब', ta: 'சரியான பதில்' },
  yourMark: { en: 'Your answer', hi: 'आपका जवाब', ta: 'உங்கள் பதில்' },
  nextQ: { en: 'Next question', hi: 'अगला सवाल', ta: 'அடுத்த கேள்வி' },
  seeResult: { en: 'See the result', hi: 'नतीजा देखें', ta: 'முடிவைப் பார்' },
  score: { en: '{c} of {n} right', hi: '{n} में से {c} सही', ta: '{n}-இல் {c} சரி' },
  passed: { en: 'Passed', hi: 'पास', ta: 'தேர்ச்சி' },
  notYet: { en: 'Not passed yet: {pass} of {n} are needed.', hi: 'अभी पास नहीं: {n} में से {pass} सही चाहिए।', ta: 'இன்னும் தேர்ச்சி இல்லை: {n}-இல் {pass} தேவை.' },
  review: { en: 'Review these steps, then try again:', hi: 'ये चरण दोबारा देखें, फिर कोशिश करें:', ta: 'இந்தப் படிகளை மீண்டும் பார்த்து, மறுபடி முயலுங்கள்:' },
  retry: { en: 'Try the quiz again', hi: 'प्रश्नोत्तरी फिर से करें', ta: 'வினாடி வினாவை மீண்டும் செய்' },
  name: { en: 'Your name or initials', hi: 'आपका नाम या नाम के पहले अक्षर', ta: 'உங்கள் பெயர் அல்லது முதலெழுத்துகள்' },
  inHandoff: { en: 'Show in the shift handoff', hi: 'शिफ़्ट हैंडओवर में दिखाएँ', ta: 'பணி மாற்ற ஒப்படைப்பில் காட்டு' },
  save: { en: 'Record my training', hi: 'मेरा प्रशिक्षण दर्ज करें', ta: 'என் பயிற்சியைப் பதிவு செய்' },
  stored: {
    en: 'Kept only on this device. “Clear all patient data on this device” erases it.',
    hi: 'सिर्फ़ इसी डिवाइस पर रहता है। “Clear all patient data on this device” से मिट जाता है।',
    ta: 'இந்தச் சாதனத்தில் மட்டுமே இருக்கும். “Clear all patient data on this device” அதை அழிக்கும்.',
  },
  savedAs: { en: 'Recorded: {name}, {date}.', hi: 'दर्ज हुआ: {name}, {date}।', ta: 'பதிவானது: {name}, {date}.' },
  done: { en: 'Back to the start', hi: 'शुरुआत पर लौटें', ta: 'தொடக்கத்துக்குத் திரும்பு' },
  trained: { en: 'Trained on this device', hi: 'इस डिवाइस पर प्रशिक्षित', ta: 'இந்தச் சாதனத்தில் பயிற்சி பெற்றவர்கள்' },
  remove: { en: 'Remove', hi: 'हटाएँ', ta: 'நீக்கு' },
  removeName: { en: 'Remove {name}', hi: '{name} को हटाएँ', ta: '{name}-ஐ நீக்கு' },
} satisfies Record<string, Text>;

export function NurseTraining() {
  const { settings } = useApp();
  const [lang, setLang] = useState<Lang>(settings.lang);
  const t = (x: Text, vars?: Record<string, string | number>) => (vars ? n(pick(lang, x), vars) : pick(lang, x));

  const [phase, setPhase] = useState<Phase>('intro');
  const [step, setStep] = useState(0);
  const [qi, setQi] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>(() => QUIZ.map(() => null));
  const [records, setRecords] = useState<TrainingRecord[]>(() => loadTraining());
  const [name, setName] = useState('');
  const [inHandoff, setInHandoffOn] = useState(true);
  const [saved, setSaved] = useState<TrainingRecord | null>(null);
  const result = useMemo(() => scoreQuiz(answers), [answers]);

  // Move focus to the new heading on every page change, so a screen reader reads it.
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    heading.current?.focus();
  }, [phase, step, qi]);

  const keep = (list: TrainingRecord[]) => { setRecords(list); saveTraining(list); };
  const startQuiz = () => { setAnswers(QUIZ.map(() => null)); setQi(0); setPhase('quiz'); };
  const goStep = (i: number) => { setStep(i); setPhase('steps'); };
  const record = () => {
    const list = addRecord(records, name, result, { now: Date.now(), inHandoff });
    if (!list) return;
    keep(list);
    setSaved(list[0]);
  };
  const restart = () => { setPhase('intro'); setStep(0); setQi(0); setSaved(null); setName(''); };

  const minutes = trainingMinutes();
  const steps = TRAINING_STEPS.length;

  return (
    <section lang={lang} aria-label={t(UI.eyebrow)} className="card grid gap-5 p-6">
      <header className="flex flex-wrap items-center gap-2">
        <span className="eyebrow">{t(UI.eyebrow)}</span>
        <span className="flex-1" />
        <span className="sr-only">{t(UI.language)}</span>
        {LANGS.map((l) => (
          <button key={l.id} type="button" lang={l.bcp47} className={`chip ${lang === l.id ? 'btn--ink' : ''}`} aria-pressed={lang === l.id} onClick={() => setLang(l.id)}>
            {l.label}
          </button>
        ))}
      </header>

      {phase === 'intro' && (
        <div className="grid gap-4">
          <h2 ref={heading} tabIndex={-1} className="h1 text-[1.6em]">{t(UI.title, { min: minutes })}</h2>
          <p>{t(UI.intro, { steps, q: QUIZ.length, pass: PASS_MARK })}</p>
          <p className="text-[0.9em] text-[var(--ink-2)]">{t(UI.scope)}</p>
          <div><button type="button" className="btn btn--ink" onClick={() => goStep(0)}>{t(UI.start)}</button></div>
          {records.length > 0 && (
            <section aria-label={t(UI.trained)} className="grid gap-2 border-t border-[var(--line)] pt-4">
              <h3 className="font-semibold">{t(UI.trained)}</h3>
              <ul className="grid gap-2">
                {records.map((r) => (
                  <li key={r.name} className="flex flex-wrap items-center gap-3">
                    <span className="font-semibold">{r.name}</span>
                    <span className="mono text-[var(--ink-2)]">{trainingDate(r.at)} · {r.correct}/{r.total}</span>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={r.inHandoff} onChange={(e) => keep(setInHandoff(records, r.name, e.target.checked))} />
                      {t(UI.inHandoff)}
                    </label>
                    <button type="button" className="btn btn--ghost" aria-label={t(UI.removeName, { name: r.name })} onClick={() => keep(removeRecord(records, r.name))}>
                      {t(UI.remove)}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {phase === 'steps' && (() => {
        const s = TRAINING_STEPS[step];
        const last = step === steps - 1;
        return (
          <div className="grid gap-4">
            <div className="grid gap-2">
              <span className="mono text-[var(--ink-2)]">{t(UI.stepOf, { i: step + 1, n: steps })}</span>
              <div className="bar" role="progressbar" aria-label={t(UI.stepOf, { i: step + 1, n: steps })} aria-valuemin={1} aria-valuemax={steps} aria-valuenow={step + 1}>
                <i style={{ width: `${((step + 1) / steps) * 100}%` }} />
              </div>
            </div>
            <h2 ref={heading} tabIndex={-1} className="h1 text-[1.5em]">{t(s.title)}</h2>
            <ul className="grid list-disc gap-2 pl-5 text-[1.05em]">
              {s.points.map((p, i) => <li key={i}>{t(p)}</li>)}
            </ul>
            <p className="text-[0.9em] text-[var(--ink-2)]"><span className="font-semibold">{t(UI.where)}:</span> {t(s.where)}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={() => (step === 0 ? setPhase('intro') : setStep(step - 1))}>{t(UI.back)}</button>
              <button type="button" className="btn btn--ink" onClick={() => (last ? startQuiz() : setStep(step + 1))}>{last ? t(UI.toQuiz) : t(UI.next)}</button>
            </div>
          </div>
        );
      })()}

      {phase === 'quiz' && (() => {
        const q = QUIZ[qi];
        const chosen = answers[qi];
        const answered = chosen != null;
        const ok = isCorrect(q, chosen);
        const last = qi === QUIZ.length - 1;
        return (
          <div className="grid gap-4">
            <span className="mono text-[var(--ink-2)]">{t(UI.questionOf, { i: qi + 1, n: QUIZ.length })}</span>
            <h2 ref={heading} tabIndex={-1} className="h1 text-[1.4em]">{t(q.question)}</h2>
            <div role="group" aria-label={t(q.question)} className="grid gap-2">
              {q.options.map((o, i) => {
                const isRight = answered && i === q.answer;
                const isMine = answered && i === chosen;
                return (
                  <button
                    key={i}
                    type="button"
                    disabled={answered}
                    aria-pressed={isMine}
                    className={`btn justify-start text-left ${isRight ? 'btn--ink' : isMine ? 'btn--out' : ''}`}
                    onClick={() => setAnswers((a) => a.map((x, j) => (j === qi ? i : x)))}
                  >
                    <span>{t(o)}</span>
                    {isRight && <span className="ml-auto pl-2 text-[0.85em] font-semibold">✓ {t(UI.rightMark)}</span>}
                    {isMine && !isRight && <span className="ml-auto pl-2 text-[0.85em] font-semibold">✗ {t(UI.yourMark)}</span>}
                  </button>
                );
              })}
            </div>
            <div role="status" aria-live="polite">
              {answered && (
                <p className={`rounded-[12px] p-3 ${ok ? 'bg-[var(--well)]' : 'bg-[var(--signal-wash)]'}`}>
                  <span className="font-bold">{ok ? t(UI.right) : t(UI.wrong)}</span> {t(q.why)}
                </p>
              )}
            </div>
            {answered && (
              <div>
                <button type="button" className="btn btn--ink" onClick={() => (last ? setPhase('result') : setQi(qi + 1))}>
                  {last ? t(UI.seeResult) : t(UI.nextQ)}
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {phase === 'result' && (
        <div className="grid gap-4">
          <h2 ref={heading} tabIndex={-1} className="h1 text-[1.6em]">
            {t(UI.score, { c: result.correct, n: result.total })}{result.passed ? ` · ${t(UI.passed)}` : ''}
          </h2>
          {result.passed ? (
            saved ? (
              <>
                <p role="status">{t(UI.savedAs, { name: saved.name, date: trainingDate(saved.at) })}</p>
                <div><button type="button" className="btn btn--ink" onClick={restart}>{t(UI.done)}</button></div>
              </>
            ) : (
              <form className="grid max-w-md gap-3" onSubmit={(e) => { e.preventDefault(); record(); }}>
                <label className="grid gap-1">
                  <span className="font-semibold">{t(UI.name)}</span>
                  <input className="rounded-[12px] border border-[var(--line-2)] bg-[var(--card)] px-3 py-2" value={name} maxLength={40} autoComplete="name" onChange={(e) => setName(e.target.value)} />
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={inHandoff} onChange={(e) => setInHandoffOn(e.target.checked)} />
                  {t(UI.inHandoff)}
                </label>
                <p className="text-[0.9em] text-[var(--ink-2)]">{t(UI.stored)}</p>
                <div><button type="submit" className="btn btn--ink" disabled={!name.trim()}>{t(UI.save)}</button></div>
              </form>
            )
          ) : (
            <>
              <p>{t(UI.notYet, { pass: PASS_MARK, n: result.total })}</p>
              <p className="font-semibold">{t(UI.review)}</p>
              <ul className="grid gap-2">
                {result.review.map((id) => {
                  const i = TRAINING_STEPS.findIndex((s) => s.id === id);
                  return (
                    <li key={id}>
                      <button type="button" className="btn" onClick={() => goStep(i)}>{t(TRAINING_STEPS[i].title)}</button>
                    </li>
                  );
                })}
              </ul>
              <div><button type="button" className="btn btn--ink" onClick={startQuiz}>{t(UI.retry)}</button></div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
