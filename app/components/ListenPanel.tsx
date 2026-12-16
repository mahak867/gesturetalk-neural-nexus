'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAiAvailable } from '../hooks/useAiAvailable';
import { useApp } from '../hooks/useApp';
import { useListen } from '../hooks/useListen';
import { listenNote } from '../lib/listen';
import { suggestReplies } from '../lib/replies';
import { LANGS, pick } from '../lib/vocab';
import { Icon } from './Icon';
import { Key } from './Key';

const ASK_EVENT = 'gt:carer-ask';

/** Put a typed carer question into the panel, as if typed and sent (the guided demo uses this). */
export function askCarer(text: string) {
  window.dispatchEvent(new CustomEvent<string>(ASK_EVENT, { detail: text }));
}

/**
 * "Carer asks": the carer says (or types) a question, the patient gets three big
 * answers to pick with one tap, glance, blink or sign. Offline replies appear at once;
 * optional local-AI replies are added if they arrive, and never hold anything up.
 */
export function ListenPanel({ onMore }: { onMore?: (board: 'pain' | 'needs') => void }) {
  const { settings } = useApp();
  // Nothing touches the microphone or the speech API until the feature is turned on.
  return settings.listen ? <ListenBody onMore={onMore} /> : null;
}

function ListenBody({ onMore }: { onMore?: (board: 'pain' | 'needs') => void }) {
  const { settings, say, learned } = useApp();
  const [question, setQuestion] = useState('');
  const [typed, setTyped] = useState('');
  const { supported, onDevice, listening, interim, error, start, stop, install } = useListen(settings.lang, setQuestion);
  const suggestion = useMemo(() => (question ? suggestReplies(question, settings.lang, learned) : null), [question, settings.lang, learned]);
  const aiAvailable = useAiAvailable();
  const ai = useSmartReplies(question, settings.aiSuggestions && aiAvailable === true, settings.lang);
  const langName = LANGS.find((l) => l.id === settings.lang)?.name ?? 'English';
  const note = listenNote(onDevice, langName);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = (e: Event) => {
      const text = (e as CustomEvent<string>).detail;
      if (typeof text !== 'string' || !text.trim()) return;
      // Show it in the box for a moment, then send it, so the audience sees what was typed.
      setTyped(text);
      clearTimeout(timer);
      timer = setTimeout(() => {
        setQuestion(text.trim());
        setTyped('');
      }, 700);
    };
    window.addEventListener(ASK_EVENT, ask);
    return () => {
      window.removeEventListener(ASK_EVENT, ask);
      clearTimeout(timer);
    };
  }, []);

  const answer = (text: string) => {
    say(text);
    setQuestion('');
  };
  const extra = ai.filter((a) => !suggestion?.replies.some((r) => r.text.toLowerCase() === a.toLowerCase()));

  return (
    <section aria-label="Carer asks" className="card grid gap-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        {supported && (
          <button
            type="button"
            className={`pill shrink-0 ${listening ? 'pill--urgent' : 'pill--cta'}`}
            aria-pressed={listening}
            onClick={listening ? stop : start}
          >
            <Icon name="mic" />
            {listening
              ? pick(settings.lang, { en: 'Listening… tap to stop', hi: 'सुन रहे हैं… रोकें', ta: 'கேட்கிறது… நிறுத்து' })
              : pick(settings.lang, { en: 'Hear the carer', hi: 'देखभालकर्ता को सुनें', ta: 'கேள்வியைக் கேள்' })}
          </button>
        )}
        <form
          className="flex min-w-0 flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) setQuestion(typed.trim());
            setTyped('');
          }}
        >
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            aria-label="Type what the carer asked"
            placeholder={pick(settings.lang, { en: 'Or type the carer’s question', hi: 'या सवाल लिखें', ta: 'அல்லது கேள்வியைத் தட்டச்சு செய்யுங்கள்' })}
            className="min-h-11 min-w-0 flex-1 rounded-xl border-[1.5px] border-[var(--line)] bg-[var(--surface-2)] px-3 text-[var(--fg)]"
            enterKeyHint="go"
          />
          <button type="submit" className="pill shrink-0" disabled={!typed.trim()}>
            {pick(settings.lang, { en: 'Ask', hi: 'पूछें', ta: 'கேள்' })}
          </button>
        </form>
      </div>

      {supported && (
        <p className={`text-[0.8em] ${note.local ? 'text-[var(--yes)]' : 'text-[var(--muted)]'}`}>
          {note.text}
          {onDevice === 'downloadable' && (
            <>
              {' '}
              <button type="button" className="font-bold underline underline-offset-2" onClick={() => void install()}>
                Download the on-device model
              </button>
            </>
          )}
        </p>
      )}
      {(listening || interim) && <p aria-live="polite" className="text-[1.05em] italic">{interim || '…'}</p>}
      {error && <p role="alert" className="rounded-xl bg-[var(--tint-pain)] p-2 text-[0.9em]">{error}</p>}

      {suggestion && (
        <div className="fade-in grid gap-2">
          <p className="text-[0.95em]">
            <span className="text-[var(--muted)]">{pick(settings.lang, { en: 'Carer:', hi: 'सवाल:', ta: 'கேள்வி:' })} </span>
            <q className="font-semibold">{question}</q>
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {suggestion.replies.map((r) => (
              <Key key={r.id} label={`Answer: ${r.text}`} variant="tint-talk" className="px-3 py-4 text-[1.1em] leading-tight" onActivate={() => answer(r.text)}>
                {r.text}
              </Key>
            ))}
          </div>
          {extra.length > 0 && (
            <div className="grid gap-2" aria-label="Replies from local AI">
              {extra.map((t) => (
                <Key key={t} label={`Answer: ${t}`} variant="soft" className="px-3 py-2.5 text-left" onActivate={() => answer(t)}>
                  <Icon name="sparkles" className="mr-1.5" />{t}
                </Key>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            {suggestion.more && onMore && (
              <Key label="More answers" variant="ghost" className="flex-1 py-2.5 text-[0.9em]" onActivate={() => { onMore(suggestion.more!); setQuestion(''); }}>
                {pick(settings.lang, { en: 'More answers', hi: 'और जवाब', ta: 'மேலும் பதில்கள்' })}
              </Key>
            )}
            <Key label="Dismiss the question" variant="ghost" className="flex-1 py-2.5 text-[0.9em]" onActivate={() => setQuestion('')}>
              {pick(settings.lang, { en: 'Dismiss', hi: 'हटाएँ', ta: 'மூடு' })}
            </Key>
          </div>
        </div>
      )}
    </section>
  );
}

/** Optional replies from the local AI (Ollama on the machine serving the app). Silent when off or slow. */
function useSmartReplies(question: string, enabled: boolean, lang: string): string[] {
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
