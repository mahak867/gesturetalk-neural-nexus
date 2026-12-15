'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useAiAvailable } from '../hooks/useAiAvailable';
import { useApp } from '../hooks/useApp';
import { describeVoice, speak, speechSupported, VOICE_TEST } from '../lib/speech';
import { isLang, LANGS } from '../lib/vocab';
import type { Activation, GazeSelect } from '../lib/settings';
import { requestGazeCalibration } from './GazeLayer';

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="card flex min-w-0 flex-col gap-1.5 p-4">
      <span className="font-semibold">{label}</span>
      {hint && <span className="text-[0.85em] text-[var(--muted)]">{hint}</span>}
      {children}
    </label>
  );
}

const input = 'w-full min-w-0 min-h-12 rounded-xl border-[1.5px] border-[var(--line)] bg-[var(--surface-2)] px-3 text-[var(--fg)]';

export function SettingsPanel() {
  const { settings: s, setSettings } = useApp();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const aiAvailable = useAiAvailable();

  useEffect(() => {
    if (!speechSupported()) return;
    const update = () => setVoices(window.speechSynthesis.getVoices());
    update();
    window.speechSynthesis.addEventListener('voiceschanged', update);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', update);
  }, []);

  const langVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(s.lang));
  const voiceInfo = describeVoice(voices, s.lang, s.voiceURI);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
      <Row label="Language" hint={s.lang === 'ta' ? 'Tamil phrases are new and still need checking by a native speaker.' : undefined}>
        <select className={input} value={s.lang} onChange={(e) => setSettings({ lang: isLang(e.target.value) ? e.target.value : 'en', voiceURI: '' })}>
          {LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      </Row>

      <Row label="Voice">
        <div className="flex gap-2">
          <select className={`${input} flex-1`} value={s.voiceURI} onChange={(e) => setSettings({ voiceURI: e.target.value })}>
            <option value="">Automatic</option>
            {langVoices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
          </select>
          <button type="button" className={input} onClick={() => speak(VOICE_TEST[s.lang], s)}>
            ▶ Test
          </button>
        </div>
        {voices.length > 0 && (
          <span role="status" className={`text-[0.85em] ${voiceInfo.ok ? 'text-[var(--muted)]' : 'font-semibold text-[var(--urgent)]'}`}>{voiceInfo.text}</span>
        )}
      </Row>

      <Row label={`Speaking speed: ${s.rate.toFixed(1)}×`}>
        <input type="range" className="h-10 accent-[var(--accent)]" min={0.5} max={1.5} step={0.1} value={s.rate} onChange={(e) => setSettings({ rate: +e.target.value })} />
      </Row>

      <Row label={`Button size: ${Math.round(s.scale * 100)}%`} hint="Bigger buttons are easier to hit with a weak or shaky hand.">
        <input type="range" className="h-10 accent-[var(--accent)]" min={0.8} max={1.6} step={0.1} value={s.scale} onChange={(e) => setSettings({ scale: +e.target.value })} />
      </Row>

      <Row label="How buttons are pressed">
        <select className={input} value={s.activation} onChange={(e) => setSettings({ activation: e.target.value as Activation })}>
          <option value="release">On lift — slide off to cancel (recommended)</option>
          <option value="tap">On touch — fastest</option>
          <option value="dwell">Hold still — for tremor or unsteady hands</option>
        </select>
      </Row>

      {s.activation === 'dwell' && (
        <Row label={`Hold time: ${(s.dwellMs / 1000).toFixed(1)} s`}>
          <input type="range" className="h-10 accent-[var(--accent)]" min={300} max={3000} step={100} value={s.dwellMs} onChange={(e) => setSettings({ dwellMs: +e.target.value })} />
        </Row>
      )}

      <Row label={`Ignore repeat presses for: ${(s.debounceMs / 1000).toFixed(2)} s`} hint="Stops accidental double presses.">
        <input type="range" className="h-10 accent-[var(--accent)]" min={0} max={2000} step={50} value={s.debounceMs} onChange={(e) => setSettings({ debounceMs: +e.target.value })} />
      </Row>

      <Row label="Phrase buttons" hint="Speak straight away, or add to the message so you can build a longer sentence.">
        <select className={input} value={s.speakOnTap ? 'speak' : 'build'} onChange={(e) => setSettings({ speakOnTap: e.target.value === 'speak' })}>
          <option value="speak">Speak straight away</option>
          <option value="build">Add to message</option>
        </select>
      </Row>

      <Row label="Switch scanning" hint="Highlights each button in turn. Press Space/Enter or your switch to choose.">
        <input type="checkbox" className="h-7 w-7 accent-[var(--accent)]" checked={s.scanning} onChange={(e) => setSettings({ scanning: e.target.checked })} />
      </Row>

      {s.scanning && (
        <Row label={`Scan speed: ${(s.scanMs / 1000).toFixed(1)} s per button`}>
          <input type="range" className="h-10 accent-[var(--accent)]" min={500} max={5000} step={100} value={s.scanMs} onChange={(e) => setSettings({ scanMs: +e.target.value })} />
        </Row>
      )}

      <Row label={`Sign recognition: ${s.strictness < 0.9 ? 'lenient' : s.strictness > 1.2 ? 'strict' : 'balanced'}`} hint="Lenient suits tremor or weak movement; strict makes fewer mistakes but asks for clearer signs.">
        <input type="range" className="h-10 accent-[var(--accent)]" min={0.6} max={1.6} step={0.1} value={s.strictness} onChange={(e) => setSettings({ strictness: +e.target.value })} />
      </Row>

      <Row label={s.autoSpeakMs ? `Speak sentence after ${(s.autoSpeakMs / 1000).toFixed(1)} s pause` : 'Auto-speak: off'} hint="Off = speak with the speak sign or button.">
        <input type="range" className="h-10 accent-[var(--accent)]" min={0} max={8000} step={500} value={s.autoSpeakMs} onChange={(e) => setSettings({ autoSpeakMs: +e.target.value })} />
      </Row>

      <Row label="Learn from use" hint="Signs that are recognised and not undone become new practice, so the glove keeps up as movement changes.">
        <input type="checkbox" className="h-7 w-7 accent-[var(--accent)]" checked={s.learnFromUse} onChange={(e) => setSettings({ learnFromUse: e.target.checked })} />
      </Row>

      <Row label="Carer asks: suggest replies" hint="Shows the carer's question, spoken or typed, with three answers to pick. Off by default. Typing works offline; next to the microphone the app says whether this browser turns speech into text on the device or online.">
        <input type="checkbox" className="h-7 w-7 accent-[var(--accent)]" checked={s.listen} onChange={(e) => setSettings({ listen: e.target.checked })} />
      </Row>

      <Row label="Look to choose (eye pointing)" hint="Uses the face camera: look at a button to choose it. Turn on the camera in face mode from the glove pill. Calibrates on first use.">
        <input type="checkbox" className="h-7 w-7 accent-[var(--accent)]" checked={s.gaze} onChange={(e) => setSettings({ gaze: e.target.checked })} />
      </Row>

      {s.gaze && (
        <>
          <Row label="Choose a looked-at button by" hint="A long blink is ignored if it is a normal blink. If you choose by blink, don’t also teach blink signs.">
            <select className={input} value={s.gazeSelect} onChange={(e) => setSettings({ gazeSelect: e.target.value as GazeSelect })}>
              <option value="dwell">Keep looking (dwell)</option>
              <option value="blink">A long blink</option>
              <option value="both">Either</option>
            </select>
          </Row>
          {s.gazeSelect !== 'blink' && (
            <Row label={`Look time: ${(s.gazeDwellMs / 1000).toFixed(1)} s`} hint="Emergency buttons take 1.5× longer.">
              <input type="range" className="h-10 accent-[var(--accent)]" min={600} max={1500} step={100} value={s.gazeDwellMs} onChange={(e) => setSettings({ gazeDwellMs: +e.target.value })} />
            </Row>
          )}
          {s.gazeSelect !== 'dwell' && (
            <Row label={`Long blink: at least ${(s.gazeBlinkMs / 1000).toFixed(1)} s`} hint="Normal blinks last about 0.1–0.4 s.">
              <input type="range" className="h-10 accent-[var(--accent)]" min={400} max={1500} step={100} value={s.gazeBlinkMs} onChange={(e) => setSettings({ gazeBlinkMs: +e.target.value })} />
            </Row>
          )}
          <Row label="Calibration dots" hint="9 is more accurate; 5 is quicker for someone who tires easily.">
            <div className="flex gap-2">
              <select className={`${input} flex-1`} value={s.gazePoints} onChange={(e) => setSettings({ gazePoints: +e.target.value === 5 ? 5 : 9 })}>
                <option value={9}>9 dots</option>
                <option value={5}>5 dots</option>
              </select>
              <button type="button" className={input} onClick={requestGazeCalibration}>Recalibrate</button>
            </div>
          </Row>
        </>
      )}

      <Row label="High contrast">
        <input type="checkbox" className="h-7 w-7 accent-[var(--accent)]" checked={s.highContrast} onChange={(e) => setSettings({ highContrast: e.target.checked })} />
      </Row>

      <Row label="Patient name" hint="Shown on the urgent alert so staff know who is calling.">
        <input className={input} value={s.patientName} maxLength={60} onChange={(e) => setSettings({ patientName: e.target.value })} />
      </Row>

      {aiAvailable !== false ? (
        <Row label="AI sentence suggestions (optional)" hint="Uses the Ollama server on the computer serving this app. Off by default; nothing is sent to the internet.">
          <input
            type="checkbox"
            className="h-7 w-7 accent-[var(--accent)]"
            checked={s.aiSuggestions}
            disabled={aiAvailable === null}
            onChange={(e) => setSettings({ aiSuggestions: e.target.checked })}
          />
        </Row>
      ) : (
        <div className="card flex flex-col gap-1.5 p-4">
          <span className="font-semibold">AI sentence suggestions</span>
          <span className="text-[0.85em] text-[var(--muted)]">
            Not available here: this server has no local AI. To use it, run GestureTalk on your own computer with Ollama installed (see the README).
          </span>
        </div>
      )}
    </div>
  );
}
