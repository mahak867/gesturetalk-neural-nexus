'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAiAvailable } from '../hooks/useAiAvailable';
import { useApp } from '../hooks/useApp';
import { useListen } from '../hooks/useListen';
import { useProfiles } from '../hooks/useProfiles';
import { listenNote } from '../lib/listen';
import { otherLangs } from '../lib/phrasebook';
import { classifyQuestion, suggestReplies, type Intent } from '../lib/replies';
import { speak } from '../lib/speech';
import { LANGS, QUICK, pick, type Lang } from '../lib/vocab';
import { Icon } from './Icon';
import { Key } from './Key';

const ASK_EVENT = 'gt:carer-ask';

/** Put a typed carer question into the panel, as if typed and sent (the guided demo uses this). */
export function askCarer(text: string) {
  window.dispatchEvent(new CustomEvent<string>(ASK_EVENT, { detail: text }));
}

type More = 'pain' | 'needs';

/** The patient's first name for "Ravi can reply": the person's sign profile, else the bed's. */
export function usePatientFirstName(): string {
  const { settings } = useApp();
  const { active } = useProfiles();
  const full = active && active.name !== 'Patient' ? active.name : settings.ward.name || 'The patient';
  return full.split(/\s+/)[0];
}

type Asked = { at: number; q: string; a: string };
/** Questions and answers from this visit, newest first (kept in memory only, never stored). */
let earlierStore: Asked[] = [];
function remember(q: string, a: string): Asked[] {
  earlierStore = [{ at: Date.now(), q, a }, ...earlierStore].slice(0, 6);
  return earlierStore;
}

const ABOUT: Record<Intent, string> = {
  painLevel: 'pain, how much', painWhere: 'pain, where', pain: 'pain', breathing: 'breathing', drink: 'drink',
  food: 'food', toilet: 'toilet', sleep: 'sleep', temperature: 'comfort, temperature', family: 'family',
  feeling: 'feelings', need: 'needs', yesno: 'yes or no', unknown: 'not sure',
};

/**
 * "Carer asks": the carer says (or types) a question, the patient gets three big
 * answers to pick with one tap, glance, blink or sign. Offline replies appear at once;
 * optional local-AI replies are added if they arrive, and never hold anything up.
 * Nothing touches the microphone or the speech API until the feature is turned on.
 */
export function ListenPanel({ onMore }: { onMore?: (board: More) => void }) {
  const { settings } = useApp();
  return settings.listen ? <ListenBody onMore={onMore} /> : null;
}

function ListenBody({ onMore }: { onMore?: (board: More) => void }) {
  const { settings, say, learned } = useApp();
  const lang = settings.lang;
  const name = usePatientFirstName();
  const [question, setQuestion] = useState('');
  const [heardAt, setHeardAt] = useState(0);
  const [typed, setTyped] = useState('');
  const [earlier, setEarlier] = useState<Asked[]>(() => earlierStore);
  const ask = (q: string) => {
    setQuestion(q);
    setHeardAt(Date.now());
  };
  const { supported, onDevice, listening, interim, error, start, stop, install } = useListen(lang, ask);
  const suggestion = useMemo(() => (question ? suggestReplies(question, lang, learned) : null), [question, lang, learned]);
  const kind = useMemo(() => (question ? classifyQuestion(question) : null), [question]);
  const aiAvailable = useAiAvailable();
  const ai = useSmartReplies(question, settings.aiSuggestions && aiAvailable === true, lang);
  const langName = LANGS.find((l) => l.id === lang)?.name ?? 'English';
  // The pill names the language the question came in (by its script), not only the app's.
  const qLang: typeof lang = /[\u0B80-\u0BFF]/.test(question) ? 'ta' : /[\u0900-\u097F]/.test(question) ? 'hi' : question ? 'en' : lang;
  const qLangName = LANGS.find((l) => l.id === qLang)?.name ?? langName;
  const note = listenNote(onDevice, langName);
  const nurse = settings.ward.nurse.trim();
  const initials = (nurse || 'Carer').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAsk = (e: Event) => {
      const text = (e as CustomEvent<string>).detail;
      if (typeof text !== 'string' || !text.trim()) return;
      // Show it in the box for a moment, then send it, so the audience sees what was typed.
      setTyped(text);
      clearTimeout(timer);
      timer = setTimeout(() => {
        setQuestion(text.trim());
        setHeardAt(Date.now());
        setTyped('');
      }, 700);
    };
    window.addEventListener(ASK_EVENT, onAsk);
    return () => {
      window.removeEventListener(ASK_EVENT, onAsk);
      clearTimeout(timer);
    };
  }, []);

  const answer = (text: string) => {
    say(text);
    if (question) setEarlier(remember(question, text));
    setQuestion('');
  };
  const extra = ai.filter((a) => !suggestion?.replies.some((r) => r.text.toLowerCase() === a.toLowerCase()));
  const why = !kind
    ? ''
    : kind.yesNo
      ? `A yes/no question${kind.intent !== 'yesno' && kind.intent !== 'unknown' ? ` about ${ABOUT[kind.intent]}` : ''}, so a clear yes and a clear no are offered. Words ${name} has used before come first.`
      : kind.intent === 'unknown'
        ? `GestureTalk could not tell what this is about, so it offers yes, no and “say that again”.`
        : `A question about ${ABOUT[kind.intent]}: answers from the boards, with words ${name} has used before first.`;
  const t = (k: 'yes' | 'no') => QUICK[k].text[lang];

  return (
    <div className="carer">
      <section aria-label="Carer asks" className="card carer-q">
        <div className="flex items-center gap-3.5">
          <span className="carer-av" aria-hidden>{initials}</span>
          <div className="min-w-0 flex-1">
            <b className="block text-[17px] font-semibold">{nurse ? `Nurse ${nurse.split(/\s+/)[0]} asks` : 'The carer asks'}</b>
            <span className="block truncate text-[13.5px] text-[var(--ink-2)]">
              {question && heardAt ? `Asked ${new Date(heardAt).toLocaleTimeString('en-GB')} · ` : ''}
              {note.local || !supported ? 'on this device, nothing uploaded' : 'say it or type it'}
            </span>
          </div>
          <span className="carer-lang"><span lang={qLang} className={`carer-lang-g ${qLang === 'ta' ? 'f-ta' : qLang === 'hi' ? 'f-hi' : ''}`}>{qLang === 'ta' ? 'த' : qLang === 'hi' ? 'हि' : 'En'}</span>{qLangName}</span>
        </div>

        {question ? (
          <div className="fade-in">
            <p className="carer-big" lang={qLang}><q>{question}</q></p>
            {otherLangs(question, qLang).sort((a, b) => +(b.lang === 'en') - +(a.lang === 'en')).slice(0, 1).map((o) => (
              <p key={o.lang} className="mt-3 flex items-baseline gap-3 text-[24px] text-[var(--ink-2)]"><span className="eyebrow">{o.lang}</span>{o.text}</p>
            ))}
            {kind && (
              <div className="carer-tags mt-4 flex flex-wrap gap-2">
                {kind.yesNo && <span className="tag">Yes / no question</span>}
                <span className="tag">About: {ABOUT[kind.intent]}</span>
              </div>
            )}
          </div>
        ) : (
          <p className="carer-big text-[var(--ink-3)]">{listening ? 'Listening…' : 'Waiting for a question'}</p>
        )}

        <div className="carer-mic">
          {supported && (
            <button
              type="button"
              className={`carer-mic-b ${listening ? 'on' : ''}`}
              aria-pressed={listening}
              aria-label={listening ? 'Stop listening' : 'Hear the carer'}
              onClick={listening ? stop : start}
            >
              <Icon name="w-mic" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            {(listening || interim) && <p aria-live="polite" className="mb-1 truncate text-[16px] italic">{interim || 'Listening…'}</p>}
            <form
              className="flex min-w-0 gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (typed.trim()) ask(typed.trim());
                setTyped('');
              }}
            >
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                aria-label="Type what the carer asked"
                placeholder={pick(lang, { en: 'Or type the carer’s question', hi: 'या सवाल लिखें', ta: 'அல்லது கேள்வியைத் தட்டச்சு செய்யுங்கள்' })}
                className="carer-input"
                enterKeyHint="go"
              />
              <button type="submit" className="chip" disabled={!typed.trim()}>
                {pick(lang, { en: 'Ask', hi: 'पूछें', ta: 'கேள்' })}
              </button>
            </form>
          </div>
        </div>
        {supported && (
          <p className={`-mt-2 text-[12.5px] ${note.local ? 'text-[var(--ink-2)]' : 'text-[var(--ink-3)]'}`}>
            {note.text}
            {onDevice === 'downloadable' && (
              <>
                {' '}
                <button type="button" className="font-semibold underline underline-offset-2" onClick={() => void install()}>
                  Download the on-device model
                </button>
              </>
            )}
          </p>
        )}
        {error && <p role="alert" className="rounded-xl bg-[var(--alarm-wash)] p-2 text-[14px]">{error}</p>}

        {question && (
          <div>
            <div className="carer-why">
              <span className="eyebrow">Why these three</span>
              <p className="mt-2 text-[15.5px] leading-snug text-[var(--ink-2)]">{why}</p>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="chip" onClick={() => speak(question, { lang, rate: settings.rate, voiceURI: settings.voiceURI })}>
                <Icon name="w-speak" /> Read question aloud
              </button>
              <Key label="Dismiss the question" variant="ghost" className="chip" onActivate={() => setQuestion('')}>
                <Icon name="w-x" /> {pick(lang, { en: 'Dismiss', hi: 'हटाएँ', ta: 'மூடு' })}
              </Key>
            </div>
          </div>
        )}

        {earlier.length > 0 && (
          <div className="mt-auto">
            <span className="eyebrow">Earlier</span>
            {earlier.slice(0, 3).map((e) => (
              <div key={e.at} className="carer-log">
                <span className="mono text-[12px] text-[var(--ink-3)]">{new Date(e.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                <span className="min-w-0 flex-1 truncate">{e.q}</span>
                <b className="shrink-0 font-medium">{e.a}</b>
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Replies" className="carer-r">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="h1">{name} can reply</h2>
          <span className="eyebrow">Tap · sign · or look and hold</span>
        </div>
        {suggestion ? (
          suggestion.replies.map((r, i) => {
            const o = otherLangs(r.text, lang)[0];
            return (
              <Key key={r.id} label={`Answer: ${r.text}`} className={`carer-rep ${i === 0 ? 'first' : ''}`} onActivate={() => answer(r.text)}>
                <span className="n">{i + 1}</span>
                <span className="min-w-0 flex-1 text-left">
                  <span lang={lang} className={`carer-rep-t ${lang === 'ta' ? 'f-ta' : lang === 'hi' ? 'f-hi' : ''}`}>{r.text}</span>
                  {o && <span lang={o.lang} className="mt-1 block text-[18px] font-medium text-[var(--ink-2)]">{o.text}</span>}
                </span>
                <span className="carer-fing" aria-hidden>
                  {[0, 1, 2, 3].map((k) => <i key={k} className={k <= i ? 'on' : ''} />)}
                </span>
              </Key>
            );
          })
        ) : (
          <div className="carer-empty">
            <Icon name="w-carer" className="text-[34px] text-[var(--ink-3)]" />
            <p>Three answers appear here as soon as the carer asks, in {langName}.</p>
          </div>
        )}
        {extra.length > 0 && (
          <div className="grid gap-2" aria-label="Replies from local AI">
            {extra.map((x) => (
              <Key key={x} label={`Answer: ${x}`} variant="soft" className="px-4 py-3 text-left text-[17px]" onActivate={() => answer(x)}>
                {x}
              </Key>
            ))}
          </div>
        )}
        <div className="carer-yn">
          <Key label={t('yes')} variant="yes" className="carer-ynk" onActivate={() => answer(t('yes'))}>
            <Icon name="w-check" /> {t('yes')}
          </Key>
          <Key label={t('no')} variant="no" className="carer-ynk" onActivate={() => answer(t('no'))}>
            <Icon name="w-x" /> {t('no')}
          </Key>
          {onMore && (
            <Key label="More answers" variant="ghost" className="carer-none" onActivate={() => { onMore(suggestion?.more ?? 'needs'); setQuestion(''); }}>
              <b>None of these</b>
              <span>Opens the {suggestion?.more === 'pain' ? 'Pain' : 'Needs'} board</span>
            </Key>
          )}
        </div>
      </section>
    </div>
  );
}

/** Optional replies from the local AI (Ollama on the machine serving the app). Silent when off or slow. */
function useSmartReplies(question: string, enabled: boolean, lang: Lang): string[] {
  const [out, setOut] = useState<{ q: string; replies: string[] }>({ q: '', replies: [] });
  const active = enabled && question.trim().length > 0;

  useEffect(() => {
    if (!active) return;
    const ctl = new AbortController();
    fetch('/api/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: question, lang, mode: 'reply' }),
      signal: ctl.signal,
    })
      .then((r) => r.json())
      .then((j: { suggestions?: unknown }) => {
        const replies = Array.isArray(j.suggestions) ? j.suggestions.filter((s): s is string => typeof s === 'string') : [];
        setOut({ q: question, replies });
      })
      .catch(() => {
        /* AI is optional */
      });
    return () => ctl.abort();
  }, [question, lang, active]);

  return active && out.q === question ? out.replies : [];
}
