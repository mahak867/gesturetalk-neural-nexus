'use client';

import { useEffect, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { load, remove, save } from '../lib/storage';
import {
  applyPreset, CUSTOM_NAME, getPreset, isPresetUndo, presetChanges, presetEdited, PRESETS,
  settingLabel, settingValue, undoPreset, type PresetId, type PresetUndo,
} from '../lib/presets';
import type { Text } from '../lib/vocab';

const UNDO_KEY = 'gt.presetUndo';

const t = (en: string, hi: string, ta: string): Text => ({ en, hi, ta });
const W = {
  title: t('Patient type', 'मरीज़ का प्रकार', 'நோயாளி வகை'),
  hint: t(
    'One tap sets the existing settings to fit this patient. You see every change first, and can undo it.',
    'एक टैप से मौजूदा सेटिंग्स इस मरीज़ के हिसाब से हो जाती हैं। हर बदलाव पहले दिखता है, और आप उसे वापस कर सकते हैं।',
    'ஒரு தட்டலில் இருக்கும் அமைப்புகள் இந்த நோயாளிக்கு ஏற்றபடி மாறும். ஒவ்வொரு மாற்றமும் முதலில் தெரியும், திரும்பப் பெறலாம்.',
  ),
  honest: t(
    'Not a diagnosis or treatment: it only changes how the app looks and responds.',
    'यह निदान या इलाज नहीं है: यह केवल ऐप के दिखने और जवाब देने का तरीका बदलता है।',
    'இது நோயறிதலோ சிகிச்சையோ அல்ல: செயலி தோன்றும், பதிலளிக்கும் விதத்தை மட்டும் மாற்றுகிறது.',
  ),
  edited: t('Edited since chosen', 'चुनने के बाद बदला गया', 'தேர்ந்த பிறகு மாற்றப்பட்டது'),
  willChange: t('This will change:', 'यह बदलेगा:', 'இவை மாறும்:'),
  nothing: t('Already set: nothing changes.', 'पहले से सेट है: कुछ नहीं बदलेगा।', 'ஏற்கெனவே அமைந்துள்ளது: எதுவும் மாறாது.'),
  apply: t('Apply', 'लागू करें', 'பயன்படுத்து'),
  cancel: t('Cancel', 'रद्द करें', 'ரத்து'),
  applied: t('Applied', 'लागू किया', 'பயன்படுத்தப்பட்டது'),
  undo: t('Undo', 'पहले जैसा करें', 'முன்போல் மாற்று'),
  custom: t(
    'Custom keeps the current settings and lets you change them by hand.',
    'अपनी पसंद में मौजूदा सेटिंग्स रहती हैं और आप उन्हें खुद बदल सकते हैं।',
    'தனிப்பயன் இப்போதைய அமைப்புகளை வைத்து, நீங்களே மாற்ற விடும்.',
  ),
};

interface Saved { id: PresetId; undo: PresetUndo }
const isSaved = (v: unknown): v is Saved =>
  !!v && typeof v === 'object' && PRESETS.some((p) => p.id === (v as Saved).id) && isPresetUndo((v as Saved).undo);

/** Patient-type presets: preview what changes, apply in one tap, undo, or go back to custom. */
export function PatientTypes() {
  const { settings: s, setSettings } = useApp();
  const lang = s.lang;
  const [preview, setPreview] = useState<PresetId | null>(null);
  const [last, setLast] = useState<Saved | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read device storage after hydration
    setLast(load<Saved | null>(UNDO_KEY, null, (v): v is Saved | null => isSaved(v)));
  }, []);

  const apply = (id: PresetId) => {
    const { next, undo } = applyPreset(s, id);
    setSettings(next);
    const saved = { id, undo };
    setLast(saved);
    save(UNDO_KEY, saved);
    setPreview(null);
  };
  const undo = () => {
    if (!last) return;
    setSettings(undoPreset(s, last.undo));
    setLast(null);
    remove(UNDO_KEY);
  };

  const changes = preview ? presetChanges(s, preview) : [];
  const chosen = s.patientType === 'custom' ? null : getPreset(s.patientType);

  return (
    <section aria-label={W.title[lang]} className="set-g" lang={lang}>
      <div className="set-gh">
        <h2 className="set-gt">{W.title[lang]}</h2>
        {chosen && presetEdited(s) && <span className="tag">{W.edited[lang]}</span>}
      </div>
      <div className="card set-card">
        <div className="set-row set-row--wide">
          <span className="set-txt">
            <span className="set-h">{W.hint[lang]} {W.honest[lang]}</span>
          </span>
        </div>
        <div className="flex flex-wrap gap-2 px-1 pb-3" role="group" aria-label={W.title[lang]}>
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="chip"
              aria-pressed={s.patientType === p.id}
              aria-expanded={preview === p.id}
              onClick={() => setPreview(preview === p.id ? null : p.id)}
            >
              {p.name[lang]}
            </button>
          ))}
          <button type="button" className="chip" aria-pressed={s.patientType === 'custom'} title={W.custom[lang]} onClick={() => { setPreview(null); setSettings({ patientType: 'custom' }); }}>
            {CUSTOM_NAME[lang]}
          </button>
        </div>

        {preview && (
          <div className="set-row set-row--wide" role="region" aria-label={getPreset(preview).name[lang]}>
            <span className="set-txt">
              <span className="set-l">{getPreset(preview).name[lang]}</span>
              <span className="set-h">{getPreset(preview).summary[lang]}</span>
              {getPreset(preview).note && <span className="set-h">{getPreset(preview).note![lang]}</span>}
              {changes.length ? (
                <>
                  <span className="set-h font-semibold">{W.willChange[lang]}</span>
                  <ul className="set-h list-disc pl-5">
                    {changes.map((c) => (
                      <li key={c.key}>
                        {settingLabel(c.key, lang)}: {settingValue(c.key, c.from, lang)} → <b>{settingValue(c.key, c.to, lang)}</b>
                      </li>
                    ))}
                  </ul>
                </>
              ) : <span className="set-h">{W.nothing[lang]}</span>}
            </span>
            <span className="set-c set-c--end flex gap-2">
              <button type="button" className="btn btn--ink" onClick={() => apply(preview)}>{W.apply[lang]}</button>
              <button type="button" className="btn btn--out" onClick={() => setPreview(null)}>{W.cancel[lang]}</button>
            </span>
          </div>
        )}

        {!preview && chosen?.note && (
          <div className="set-row set-row--wide">
            <span className="set-txt"><span className="set-h">{chosen.note[lang]}</span></span>
          </div>
        )}

        {last && !preview && (
          <div className="set-row set-row--wide" role="status">
            <span className="set-txt"><span className="set-l">{W.applied[lang]}: {getPreset(last.id).name[lang]}</span></span>
            <span className="set-c set-c--end">
              <button type="button" className="chip" onClick={undo}>{W.undo[lang]}</button>
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
