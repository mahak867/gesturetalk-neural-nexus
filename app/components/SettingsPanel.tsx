'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import { useAiAvailable } from '../hooks/useAiAvailable';
import { useApp } from '../hooks/useApp';
import { describeVoice, speak, speechSupported, VOICE_TEST } from '../lib/speech';
import { isLang, LANGS } from '../lib/vocab';
import { SAMPLE_WARD, START_BOARDS, START_TABS, type Activation, type GazeSelect, type StartBoard, type StartTab, type Theme, type Ward } from '../lib/settings';
import { settingValue } from '../lib/presets';
import { requestGazeCalibration } from './GazeLayer';
import { AccuracyTest } from './AccuracyTest';
import { useTranslator } from '../hooks/useTranslator';
import { FALSE_YES_LEVELS, guaranteeText, isFalseYes } from '../lib/conformal';
import { ClearPatientData, WatchdogSettings } from './SafetySettings';
import { PatientTypes } from './PatientTypes';

function Row({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`set-row ${wide ? 'set-row--wide' : ''}`}>
      <span className="set-txt">
        <span className="set-l">{label}</span>
        {hint && <span className="set-h">{hint}</span>}
      </span>
      <span className="set-c">{children}</span>
    </label>
  );
}

/** An on/off row. A real switch, named by its title and described by its hint. */
function Toggle({ label, hint, on, onChange, disabled }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="set-row">
      <span className="set-txt">
        <span className="set-l" id={`${id}-l`}>{label}</span>
        {hint && <span className="set-h" id={`${id}-h`}>{hint}</span>}
      </span>
      <span className="set-c set-c--end">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby={`${id}-l`}
          aria-describedby={hint ? `${id}-h` : undefined}
          disabled={disabled}
          className="switch"
          onClick={() => onChange(!on)}
        />
      </span>
    </div>
  );
}

function Group({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="set-g">
      <div className="set-gh">
        <h2 className="set-gt">{title}</h2>
        {note}
      </div>
      <div className="card set-card">{children}</div>
    </section>
  );
}

const input = 'set-in';

const WARD_FIELDS: { key: keyof Ward; label: string; max: number }[] = [
  { key: 'name', label: 'Patient’s full name', max: 60 },
  { key: 'age', label: 'Age', max: 3 },
  { key: 'unit', label: 'Unit or ward', max: 40 },
  { key: 'bed', label: 'Bed', max: 8 },
  { key: 'nurse', label: 'Nurse on shift', max: 60 },
  { key: 'notes', label: 'Care notes', max: 80 },
];

function WardProfile() {
  const { settings: s, setSettings } = useApp();
  const set = (key: keyof Ward, value: string) => setSettings({ ward: { ...s.ward, [key]: value }, wardSample: false });
  return (
    <Group
      title="Patient bar"
      note={s.wardSample ? <span className="tag">Sample details · edit to replace</span> : (
        <button type="button" className="chip" onClick={() => setSettings({ ward: SAMPLE_WARD, wardSample: true })}>Use sample details</button>
      )}
    >
      <div className="set-ward">
        {WARD_FIELDS.map((f) => (
          <label key={f.key} className={`set-f ${f.key === 'notes' || f.key === 'name' ? 'set-f--wide' : ''}`}>
            <span className="set-l">{f.label}</span>
            <input className={input} value={s.ward[f.key]} maxLength={f.max} onChange={(e) => set(f.key, e.target.value)} />
          </label>
        ))}
      </div>
      <Row label="Name on the help alert" hint="Shown on the full-screen alert so staff know who is calling. Leave empty to use the name above.">
        <input className={input} value={s.patientName} maxLength={60} onChange={(e) => setSettings({ patientName: e.target.value })} />
      </Row>
    </Group>
  );
}

export function SettingsPanel() {
  const { settings: s, setSettings } = useApp();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const aiAvailable = useAiAvailable();
  const [testing, setTesting] = useState(false);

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
    <div className="set">
      <WardProfile />

      <PatientTypes />

      <Group title="Language and voice">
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
          <button type="button" className="chip shrink-0" onClick={() => speak(VOICE_TEST[s.lang], s)}>
            ▶ Test
          </button>
        </div>
        {voices.length > 0 && (
          <span role="status" className={`text-[0.85em] ${voiceInfo.ok ? 'text-[var(--ink-2)]' : 'font-semibold text-[var(--alarm-ink)]'}`}>{voiceInfo.text}</span>
        )}
      </Row>

      <Row label={`Speaking speed: ${s.rate.toFixed(1)}×`}>
        <input type="range" className="set-range" min={0.5} max={1.5} step={0.1} value={s.rate} onChange={(e) => setSettings({ rate: +e.target.value })} />
      </Row>

      </Group>

      <Group title="Screen">
      <Row label="Theme" hint="Night is a dark, dim look for the ward at night. Auto switches at 9 pm and 6 am.">
        <select className={input} value={s.theme} onChange={(e) => setSettings({ theme: e.target.value as Theme })}>
          <option value="auto">Auto (night from 9 pm to 6 am)</option>
          <option value="day">Day</option>
          <option value="night">Night</option>
        </select>
      </Row>

      <Toggle label="High contrast" on={s.highContrast} onChange={(v) => setSettings({ highContrast: v })} />

      <Row label="Opens on" hint="The screen shown when the app opens, and the board the Boards screen shows first.">
        <div className="flex gap-2">
          <select className={`${input} flex-1`} aria-label="Screen shown first" value={s.startTab} onChange={(e) => setSettings({ startTab: e.target.value as StartTab })}>
            {START_TABS.map((v) => <option key={v} value={v}>{settingValue('startTab', v, 'en')}</option>)}
          </select>
          <select className={`${input} flex-1`} aria-label="Board shown first" value={s.startBoard} onChange={(e) => setSettings({ startBoard: e.target.value as StartBoard })}>
            {START_BOARDS.map((v) => <option key={v} value={v}>{settingValue('startBoard', v, 'en')} board</option>)}
          </select>
        </div>
      </Row>

      <Row label={`Button size: ${Math.round(s.scale * 100)}%`} hint="Bigger buttons are easier to hit with a weak or shaky hand.">
        <input type="range" className="set-range" min={0.8} max={1.6} step={0.1} value={s.scale} onChange={(e) => setSettings({ scale: +e.target.value })} />
      </Row>

      </Group>

      <Group title="Pressing buttons">
      <Row label="How buttons are pressed">
        <select className={input} value={s.activation} onChange={(e) => setSettings({ activation: e.target.value as Activation })}>
          <option value="release">On lift — slide off to cancel (recommended)</option>
          <option value="tap">On touch — fastest</option>
          <option value="dwell">Hold still — for tremor or unsteady hands</option>
        </select>
      </Row>

      {s.activation === 'dwell' && (
        <Row label={`Hold time: ${(s.dwellMs / 1000).toFixed(1)} s`}>
          <input type="range" className="set-range" min={300} max={3000} step={100} value={s.dwellMs} onChange={(e) => setSettings({ dwellMs: +e.target.value })} />
        </Row>
      )}

      <Row label={`Ignore repeat presses for: ${(s.debounceMs / 1000).toFixed(2)} s`} hint="Stops accidental double presses.">
        <input type="range" className="set-range" min={0} max={2000} step={50} value={s.debounceMs} onChange={(e) => setSettings({ debounceMs: +e.target.value })} />
      </Row>

      <Row label="Phrase buttons" hint="Speak straight away, or add to the message so you can build a longer sentence.">
        <select className={input} value={s.speakOnTap ? 'speak' : 'build'} onChange={(e) => setSettings({ speakOnTap: e.target.value === 'speak' })}>
          <option value="speak">Speak straight away</option>
          <option value="build">Add to message</option>
        </select>
      </Row>

      <Toggle label="Switch scanning" hint="Highlights each button in turn. Press Space/Enter or your switch to choose." on={s.scanning} onChange={(v) => setSettings({ scanning: v })} />

      {s.scanning && (
        <Row label={`Scan speed: ${(s.scanMs / 1000).toFixed(1)} s per button`}>
          <input type="range" className="set-range" min={500} max={5000} step={100} value={s.scanMs} onChange={(e) => setSettings({ scanMs: +e.target.value })} />
        </Row>
      )}

      </Group>

      <Group title="Signs">
      <Row label={`Sign recognition: ${s.strictness < 0.9 ? 'lenient' : s.strictness > 1.2 ? 'strict' : 'balanced'}`} hint="Lenient suits tremor or weak movement; strict makes fewer mistakes but asks for clearer signs.">
        <input type="range" className="set-range" min={0.6} max={1.6} step={0.1} value={s.strictness} onChange={(e) => setSettings({ strictness: +e.target.value })} />
      </Row>

      <FalseYesRow />

      <Row label={s.autoSpeakMs ? `Speak sentence after ${(s.autoSpeakMs / 1000).toFixed(1)} s pause` : 'Auto-speak: off'} hint="Off = speak with the speak sign or button.">
        <input type="range" className="set-range" min={0} max={8000} step={500} value={s.autoSpeakMs} onChange={(e) => setSettings({ autoSpeakMs: +e.target.value })} />
      </Row>

      <Toggle label="Learn from use" hint="Signs that are recognised and not undone become new practice, so the glove keeps up as movement changes. Paused while a false-yes guarantee is in force, so the guarantee stays honest." on={s.learnFromUse} onChange={(v) => setSettings({ learnFromUse: v })} />

      <div className="set-row">
        <span className="set-txt">
          <span className="set-l">Accuracy test</span>
          <span className="set-h">A few minutes of prompted signs. Shows how often each sign is recognised, with numbers you can quote. Nothing is spoken or learned.</span>
        </span>
        <span className="set-c set-c--end">
          <button type="button" className="chip" onClick={() => setTesting(true)}>Check accuracy</button>
        </span>
      </div>
      </Group>
      {testing && <AccuracyTest onClose={() => setTesting(false)} />}

      <Group title="Carer’s questions">
      <Toggle label="Carer asks: suggest replies" hint="Shows the carer's question, spoken or typed, with three answers to pick. Off by default. Typing works offline; next to the microphone the app says whether this browser turns speech into text on the device or online." on={s.listen} onChange={(v) => setSettings({ listen: v })} />
      </Group>

      <Group title="Look to choose">
      <Toggle label="Look to choose (eye pointing)" hint="Uses the face camera: look at a button to choose it. Start it from Talk (Eyes & blink) or the Look screen. Calibrates on first use." on={s.gaze} onChange={(v) => setSettings({ gaze: v })} />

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
              <input type="range" className="set-range" min={600} max={1500} step={100} value={s.gazeDwellMs} onChange={(e) => setSettings({ gazeDwellMs: +e.target.value })} />
            </Row>
          )}
          {s.gazeSelect !== 'dwell' && (
            <Row label={`Long blink: at least ${(s.gazeBlinkMs / 1000).toFixed(1)} s`} hint="Normal blinks last about 0.1–0.4 s.">
              <input type="range" className="set-range" min={400} max={1500} step={100} value={s.gazeBlinkMs} onChange={(e) => setSettings({ gazeBlinkMs: +e.target.value })} />
            </Row>
          )}
          <Row label="Calibration dots" hint="9 is more accurate; 5 is quicker for someone who tires easily.">
            <div className="flex gap-2">
              <select className={`${input} flex-1`} value={s.gazePoints} onChange={(e) => setSettings({ gazePoints: +e.target.value === 5 ? 5 : 9 })}>
                <option value={9}>9 dots</option>
                <option value={5}>5 dots</option>
              </select>
              <button type="button" className="chip shrink-0" onClick={requestGazeCalibration}>Recalibrate</button>
            </div>
          </Row>
        </>
      )}

      </Group>

      <WatchdogSettings />

      <Group title="Extras">
      {aiAvailable !== false ? (
        <Toggle
          label="AI sentence suggestions (optional)"
          hint="Uses the Ollama server on the computer serving this app. Off by default; nothing is sent to the internet."
          on={s.aiSuggestions}
          disabled={aiAvailable === null}
          onChange={(v) => setSettings({ aiSuggestions: v })}
        />
      ) : (
        <div className="set-row">
          <span className="set-txt">
            <span className="set-l">AI sentence suggestions</span>
            <span className="set-h">Not available here: this server has no local AI. To use it, run GestureTalk on your own computer with Ollama installed (see the README).</span>
          </span>
        </div>
      )}
      </Group>

      <ClearPatientData />
    </div>
  );
}

/** False-yes limit (conformal.ts): the guarantee, or why it isn't in force yet. */
function FalseYesRow() {
  const { settings: s, setSettings } = useApp();
  const { conformal } = useTranslator();
  const hint = !s.falseYes
    ? 'Off: a sign is added when it is within its reject limit (strictness above).'
    : conformal
      ? `${guaranteeText(conformal)}${conformal.ready ? ' When unsure between 2 or 3 signs it asks “did you mean”.' : ' Until then the strictness rule is used.'}`
      : 'Choose a person first.';
  return (
    <Row label={`False-yes limit: ${s.falseYes ? `${Math.round(s.falseYes * 100)}%` : 'off'}`} hint={hint}>
      <select className={input} value={s.falseYes} onChange={(e) => { const v = +e.target.value; if (isFalseYes(v)) setSettings({ falseYes: v }); }}>
        {FALSE_YES_LEVELS.map((v) => <option key={v} value={v}>{v ? `At most ${Math.round(v * 100)}% wrong` : 'Off'}</option>)}
      </select>
    </Row>
  );
}
