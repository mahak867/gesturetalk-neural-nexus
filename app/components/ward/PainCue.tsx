'use client';

// Face pain cue for patients who cannot sign: watches for a sustained pain grimace
// (PSPI action units approximated from MediaPipe blendshapes, see lib/painCue.ts), then
// asks "Are you in pain?". The patient answers with a long blink, or the nurse taps Yes/No.
// A cue to ask, not a pain score or a diagnosis. Video stays on this device.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../hooks/useApp';
import { useGlove } from '../../hooks/useGlove';
import { useTranslator } from '../../hooks/useTranslator';
import { readSignal } from '../../lib/attentionCheck';
import { BlinkSelect } from '../../lib/gaze';
import {
  BaselineCapture, demoBlink, demoFrame, PainCueDetector, SENSITIVITY, type Blendshapes, type CueReading, type Sensitivity,
} from '../../lib/painCue';
import { speak } from '../../lib/speech';
import { pick, type Text } from '../../lib/vocab';
import { wardDemo, type WardDemoCommand } from '../../lib/wardDemo';
import { addWardEntry, recentWardEntries, type WardEntry } from '../../lib/wardLog';
import { PainBoard } from '../PainBoard';

type Phase = 'idle' | 'starting' | 'baseline' | 'watching' | 'asking' | 'board';
type Source = 'camera' | 'demo';
type Answer = 'yes' | 'no' | 'no-answer';

/** NATIVE-SPEAKER CHECK NEEDED for the Hindi and Tamil. */
const ASK: Text = { en: 'Are you in pain?', hi: 'क्या आपको दर्द हो रहा है?', ta: 'உங்களுக்கு வலிக்கிறதா?' };
const HOW_TO_ANSWER: Text = {
  en: 'Close your eyes for one second, or make your yes sign, for yes.',
  hi: 'हाँ के लिए एक सेकंड आँखें बंद करें।',
  ta: 'ஆம் என்றால் ஒரு வினாடி கண்ணை மூடுங்கள்.',
};

/** How long to wait for an answer before logging "no answer", ms. */
const ANSWER_MS = 20_000;
/** In the demo, the scripted grimace starts this long after the resting capture ends, ms. */
const DEMO_GRIMACE_AFTER = 4000;
/** In the guided demo, the grimace starts at once ("Demo: grimace now"). */
const TOUR_GRIMACE_AFTER = 300;

const fontFor = (l: string) => (l === 'ta' ? 'f-ta' : l === 'hi' ? 'f-hi' : '');
const time = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
type PainCueEntry = Extract<WardEntry, { kind: 'pain-cue' }>;
const recentCues = () => recentWardEntries(12).filter((e): e is PainCueEntry => e.kind === 'pain-cue');

interface DemoState { grimaceAt: number | null; blinkAt: number | null; timer: ReturnType<typeof setInterval> | null }
const NO_DEMO: DemoState = { grimaceAt: null, blinkAt: null, timer: null };

/** Small mirrored live view of the shared camera, so the nurse can see the face is in frame. */
function Preview({ video }: { video: HTMLVideoElement }) {
  const view = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    el.srcObject = video.srcObject;
    void el.play().catch(() => {});
    return () => { el.srcObject = null; };
  }, [video]);
  return (
    <div className="h-[120px] w-[160px] shrink-0 overflow-hidden rounded-[12px] bg-[var(--well)] [transform:scaleX(-1)]">
      <video ref={view} muted playsInline autoPlay className="block h-full w-full object-cover" />
    </div>
  );
}

function Meter({ label, value, max, mark }: { label: string; value: number; max: number; mark?: number }) {
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between gap-2 text-[14px]">
        <span className="text-[var(--ink-2)]">{label}</span>
        <span className="mono">{value.toFixed(1)}</span>
      </div>
      <div className="bar relative" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value * 10) / 10}>
        <i style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
        {mark != null && <span aria-hidden className="absolute inset-y-0 w-[2px] bg-[var(--alarm)]" style={{ left: `${(mark / max) * 100}%` }} />}
      </div>
    </div>
  );
}

export function PainCue() {
  const { settings } = useApp();
  const { source: gloveSource, cameraMode, cameraVideo, status, error, startCamera, subscribeFace, cameraSupported } = useGlove();
  const lang = settings.lang;

  const [phase, setPhase] = useState<Phase>('idle');
  const [source, setSource] = useState<Source | null>(null);
  const [sensitivity, setSensitivity] = useState<Sensitivity>('normal');
  const [baselineProgress, setBaselineProgress] = useState(0);
  const [unsteady, setUnsteady] = useState(false);
  const [reading, setReading] = useState<CueReading | null>(null);
  const [asked, setAsked] = useState<{ level: number; at: number } | null>(null);
  const [blinkHeld, setBlinkHeld] = useState(0);
  const [log, setLog] = useState<PainCueEntry[]>([]);

  // Live state for the ~30 Hz frame handler (refs, so frames do not re-render each time).
  const phaseRef = useRef<Phase>('idle');
  const capture = useRef(new BaselineCapture());
  const detector = useRef<PainCueDetector | null>(null);
  const blink = useRef(new BlinkSelect(600, 2500));
  const askRef = useRef<{ level: number; t: number } | null>(null);
  const lastUi = useRef(0);
  const demo = useRef<DemoState>(NO_DEMO);
  /** True while the guided demo runs the demo here: its answer is not saved to the bedside log. */
  const tourDemo = useRef(false);
  const [inTour, setInTour] = useState(false);
  const settingsRef = useRef(settings);
  const sensRef = useRef(sensitivity);
  useEffect(() => { settingsRef.current = settings; }, [settings]);

  // One-time read of the bedside log from localStorage.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setLog(recentCues()); }, []);

  const go = useCallback((p: Phase) => { phaseRef.current = p; setPhase(p); }, []);

  const answer = useCallback(
    (confirmed: Answer) => {
      const a = askRef.current;
      if (!a || phaseRef.current !== 'asking') return;
      askRef.current = null;
      if (tourDemo.current) wardDemo.emit({ kind: 'pain-answered', answer: confirmed, level: a.level });
      else {
        addWardEntry({ kind: 'pain-cue', at: Date.now(), level: a.level, confirmed });
        setLog(recentCues());
      }
      setAsked(null);
      setBlinkHeld(0);
      go(confirmed === 'yes' ? 'board' : 'watching');
    },
    [go],
  );

  // The patient can also answer with a hand sign: thumb up or their own Yes / No.
  const { last } = useTranslator();
  const lastAt = useRef(last?.at ?? 0);
  const answerRef = useRef(answer);
  useEffect(() => { answerRef.current = answer; }, [answer]);
  useEffect(() => {
    if (!last || last.at <= lastAt.current) return;
    lastAt.current = last.at;
    if (phaseRef.current !== 'asking' || !last.sign) return;
    const sig = readSignal({ id: last.sign.id, output: last.sign.output });
    if (sig === 'yes' || sig === 'no') answerRef.current(sig);
  }, [last]);

  const onFrame = useCallback(
    (scores: Blendshapes | null, eyesClosed: number, t: number) => {
      const p = phaseRef.current;
      if (p === 'baseline') {
        capture.current.push(scores, t);
        if (t - lastUi.current > 100) { lastUi.current = t; setBaselineProgress(capture.current.progress(t)); }
        if (capture.current.done(t)) {
          const b = capture.current.result();
          if (!b) return;
          detector.current = new PainCueDetector(b, { threshold: SENSITIVITY[sensRef.current] });
          setUnsteady(b.unsteady);
          setBaselineProgress(1);
          if (demo.current.timer) demo.current.grimaceAt = t + (tourDemo.current ? TOUR_GRIMACE_AFTER : DEMO_GRIMACE_AFTER);
          go('watching');
        }
        return;
      }
      const d = detector.current;
      if (!d || (p !== 'watching' && p !== 'asking' && p !== 'board')) return;
      const r = d.push(scores, t);
      if (p === 'watching' && r.cue) {
        askRef.current = { level: r.level, t };
        blink.current.reset();
        setAsked({ level: r.level, at: Date.now() });
        go('asking');
        const s = settingsRef.current;
        speak(ASK[s.lang], { lang: s.lang, rate: s.rate, voiceURI: s.voiceURI });
        if (tourDemo.current) wardDemo.emit({ kind: 'pain-asked', level: r.level });
        navigator.vibrate?.(80);
        // Demo: the scripted patient answers yes with a long blink a moment later.
        if (demo.current.timer) demo.current.blinkAt = t + 2500;
      } else if (p === 'asking') {
        const b = blink.current.update(eyesClosed, t);
        setBlinkHeld(b.closed ? b.heldMs : 0);
        if (b.fire) answer('yes');
        else if (askRef.current && t - askRef.current.t > ANSWER_MS) answer('no-answer');
      }
      if (t - lastUi.current > 90 || r.cue) { lastUi.current = t; setReading(r); }
    },
    [answer, go],
  );

  // Frames from the shared face camera.
  useEffect(() => {
    if (source !== 'camera') return;
    return subscribeFace((o) => onFrame(o.scores ?? null, o.blink, o.t));
  }, [source, subscribeFace, onFrame]);

  // Leaving the screen stops the demo timer.
  useEffect(() => {
    const ref = demo;
    return () => { if (ref.current.timer) clearInterval(ref.current.timer); };
  }, []);

  const stopDemo = () => {
    if (demo.current.timer) clearInterval(demo.current.timer);
    demo.current = { ...NO_DEMO };
  };

  const reset = () => {
    capture.current.reset();
    detector.current = null;
    askRef.current = null;
    setReading(null);
    setBaselineProgress(0);
    setUnsteady(false);
    setAsked(null);
  };

  const begin = async (src: Source) => {
    stopDemo();
    reset();
    setSource(src);
    if (src === 'camera') {
      if (!(gloveSource === 'camera' && cameraMode === 'face' && status === 'connected')) {
        go('starting');
        await startCamera('face');
      }
      go('baseline');
      return;
    }
    go('baseline');
    const timer = setInterval(() => {
      const t = performance.now();
      onFrame(demoFrame(t, demo.current.grimaceAt), demoBlink(t, demo.current.blinkAt), t);
    }, 33);
    demo.current = { ...NO_DEMO, timer };
  };

  const recapture = () => {
    reset();
    go('baseline');
  };

  const stop = () => {
    stopDemo();
    reset();
    setSource(null);
    go('idle');
  };

  // The guided demo starts the camera-free demo here, and stops it when the step ends.
  const onTour = useRef<(cmd: WardDemoCommand) => boolean>(() => false);
  useEffect(() => {
    onTour.current = (cmd) => {
      if (cmd.kind === 'pain') {
        tourDemo.current = true;
        setInTour(true);
        void begin('demo');
        return true;
      }
      if (cmd.kind === 'stop' && tourDemo.current) {
        tourDemo.current = false;
        setInTour(false);
        stop();
        return true;
      }
      return false;
    };
  });
  useEffect(() => wardDemo.onCommand((cmd) => onTour.current(cmd)), []);

  const changeSensitivity = (s: Sensitivity) => {
    setSensitivity(s);
    sensRef.current = s;
    detector.current?.setThreshold(SENSITIVITY[s]);
  };

  const threshold = SENSITIVITY[sensitivity];
  const cameraFailed = source === 'camera' && status === 'error';
  const aus = reading?.aus;

  return (
    <div className="grid gap-5">
      <section aria-label="Pain cue" className="card grid gap-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <span className="eyebrow">Face pain cue</span>
            <h2 className="h1 text-[26px]">Ask when the face shows pain</h2>
            <p className="max-w-[62ch] text-[var(--ink-2)]">
              For patients who cannot sign. The camera watches for a pain grimace (brows lowered, eyes squeezed, nose
              wrinkled, upper lip raised) that lasts, compared with this patient&apos;s own resting face, then asks
              &ldquo;Are you in pain?&rdquo;. It is a cue for the nurse to ask, not a pain score and not a diagnosis, and
              it has not been tested on patients. Video stays on this device.
            </p>
          </div>
          {source === 'camera' && cameraVideo && phase !== 'idle' && <Preview video={cameraVideo} />}
        </div>

        {phase === 'idle' && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn--ink" disabled={!cameraSupported} onClick={() => { tourDemo.current = false; setInTour(false); void begin('camera'); }}>
              Start camera
            </button>
            <button type="button" className="btn" onClick={() => { tourDemo.current = false; setInTour(false); void begin('demo'); }}>
              Try the demo (no camera)
            </button>
          </div>
        )}

        {phase === 'starting' && <p aria-live="polite">Starting the camera…</p>}
        {cameraFailed && (
          <p role="alert" className="text-[var(--alarm-ink)]">
            {error || 'Could not start the camera.'} You can still try the demo.
          </p>
        )}

        {phase === 'baseline' && (
          <div className="grid gap-2" aria-live="polite">
            <p className="text-[18px]">
              Step 1 · Resting face. Ask the patient to relax and look at the screen for 5 seconds.
              {source === 'demo' && ' (Demo: a scripted relaxed face.)'}
            </p>
            <div className="bar" role="progressbar" aria-label="Resting face captured" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(baselineProgress * 100)}>
              <i style={{ width: `${baselineProgress * 100}%` }} />
            </div>
            <div>
              <button type="button" className="btn btn--ghost" onClick={stop}>Cancel</button>
            </div>
          </div>
        )}

        {(phase === 'watching' || phase === 'asking' || phase === 'board') && (
          <div className="grid gap-4">
            {unsteady && (
              <p className="text-[var(--signal-ink)]">
                The face moved a lot while resting, so cues may be off.{' '}
                <button type="button" className="btn btn--ghost" onClick={recapture}>Capture again</button>
              </p>
            )}
            <div className="grid gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="eyebrow">Step 2 · Pain cue level (0-10)</span>
                {reading?.coolingDown && <span className="tag">Paused after a cue</span>}
                {reading && !reading.aus && <span className="tag tag--sig">No face in view</span>}
              </div>
              <div className="flex items-center gap-4">
                <span className={`mono text-[44px] leading-none ${reading && reading.level >= threshold ? 'text-[var(--alarm-ink)]' : ''}`}>
                  {(reading?.level ?? 0).toFixed(1)}
                </span>
                <div className="grid flex-1 gap-2">
                  <Meter label="Cue level (red line asks)" value={reading?.level ?? 0} max={10} mark={threshold} />
                  <Meter label="Seconds held above the line (2 s asks)" value={(reading?.progress ?? 0) * 2} max={2} />
                </div>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Meter label="Brows lowered (AU4)" value={aus?.au4 ?? 0} max={5} />
              <Meter label="Eyes narrowed (AU6/7)" value={Math.max(aus?.au6 ?? 0, aus?.au7 ?? 0)} max={5} />
              <Meter label="Nose wrinkle / upper lip (AU9/10)" value={Math.max(aus?.au9 ?? 0, aus?.au10 ?? 0)} max={5} />
              <Meter label="Eyes held shut (AU43)" value={aus?.au43 ?? 0} max={1} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[var(--ink-2)]">Sensitivity</span>
              {(Object.keys(SENSITIVITY) as Sensitivity[]).map((s) => (
                <button key={s} type="button" aria-pressed={sensitivity === s} className={`btn ${sensitivity === s ? 'btn--ink' : ''}`} onClick={() => changeSensitivity(s)}>
                  {s[0].toUpperCase() + s.slice(1)}
                </button>
              ))}
              <span className="flex-1" />
              {source === 'demo' && phase === 'watching' && (
                <button type="button" className="btn btn--out" onClick={() => { demo.current.grimaceAt = performance.now(); }}>
                  Demo: grimace now
                </button>
              )}
              <button type="button" className="btn btn--ghost" onClick={recapture}>New resting face</button>
              <button type="button" className="btn btn--ghost" onClick={stop}>Stop</button>
            </div>
          </div>
        )}
      </section>

      {phase === 'asking' && asked && (
        <section aria-label="Are you in pain" role="alertdialog" aria-live="assertive" className="card grid gap-4 p-6">
          <span className="eyebrow">Cue at level {asked.level.toFixed(1)} · {time(asked.at)}</span>
          <p lang={lang} className={`h1 text-[40px] ${fontFor(lang)}`}>{ASK[lang]}</p>
          {lang !== 'en' && <p className="text-[20px] text-[var(--ink-2)]">{ASK.en}</p>}
          <p lang={lang} className={`text-[18px] ${fontFor(lang)}`}>{HOW_TO_ANSWER[lang]}</p>
          <Meter label="Eyes closed (1 s = yes)" value={Math.min(1, blinkHeld / 1000)} max={1} />
          {source === 'demo' && (
            <p className="text-[var(--ink-2)]">
              Demo: the scripted patient answers with a long blink.{inTour && ' Guided demo answers are not saved.'}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn--ink" onClick={() => answer('yes')}>Nurse: Yes, in pain</button>
            <button type="button" className="btn" onClick={() => answer('no')}>Nurse: No</button>
            <button type="button" className="btn btn--ghost" onClick={() => answer('no-answer')}>No answer</button>
          </div>
        </section>
      )}

      {phase === 'board' && (
        <section aria-label="Pain report" className="grid gap-3">
          <div className="card flex flex-wrap items-center justify-between gap-2 p-4">
            <p lang={lang} className={fontFor(lang)}>
              {pick(lang, { en: 'Pain confirmed. Show how bad and where.', hi: 'दर्द की पुष्टि हुई। बताइए कितना और कहाँ।', ta: 'வலி உறுதி. எவ்வளவு, எங்கே என்று காட்டுங்கள்.' })}
            </p>
            <button type="button" className="btn btn--ghost" onClick={() => go('watching')}>Back to watching</button>
          </div>
          <PainBoard />
        </section>
      )}

      <section aria-label="Recent pain cues" className="card grid gap-2 p-6">
        <span className="eyebrow">Pain cues, last 12 hours (this device)</span>
        {log.length ? (
          <ul className="grid gap-1">
            {log.slice(0, 8).map((e) => (
              <li key={e.at} className="flex flex-wrap gap-3">
                <span className="mono">{time(e.at)}</span>
                <span>level {e.level.toFixed(1)}</span>
                <span className={e.confirmed === 'yes' ? 'text-[var(--alarm-ink)]' : 'text-[var(--ink-2)]'}>
                  {e.confirmed === 'yes' ? 'confirmed pain' : e.confirmed === 'no' ? 'said no' : 'no answer'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[var(--ink-2)]">None yet.</p>
        )}
      </section>
    </div>
  );
}
