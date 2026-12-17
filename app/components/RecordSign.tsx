'use client';

import { useEffect, useRef, useState } from 'react';
import { useGlove } from '../hooks/useGlove';
import { useProfiles } from '../hooks/useProfiles';
import { useTranslator } from '../hooks/useTranslator';
import { classify, dtw, resample, type Seq } from '../lib/recognizer';
import { mergeSamples, SAMPLES_PER_SIGN, STARTER_SIGNS, type Sign } from '../lib/profiles';
import { shapeForSign } from '../lib/handShapes';
import { CameraCoach } from './CameraCoach';
import { DemoPad } from './DemoPad';
import { Glove3D } from './Glove3D';
import { Icon } from './Icon';
import { Ring } from './Ring';
import { useApp } from '../hooks/useApp';
import type { LiveRef } from '../hooks/useSegments';
import { otherLangs } from '../lib/phrasebook';

/**
 * Teach a sign by doing it a few times. Each attempt is checked against the
 * others (inconsistent attempt) and against the person's other signs (too
 * similar), so problems are caught while recording, not in daily use.
 */
export function RecordSign({ sign, onClose, replace = false }: { sign: Sign; onClose: () => void; replace?: boolean }) {
  const { active, updateSign } = useProfiles();
  const { setCapture, live, resetSignLog } = useTranslator();
  const { buzz, status, source, cameraMode, cameraVideo } = useGlove();
  const handCam = status === 'connected' && source === 'camera' && cameraMode === 'hand' && !!cameraVideo;
  const guide = shapeForSign(sign.output, STARTER_SIGNS.find((x) => x.output === sign.output)?.tip ?? '');
  const { settings } = useApp();
  const [samples, setSamples] = useState<Seq[]>([]);
  const [warning, setWarning] = useState('');
  const target = Math.max(SAMPLES_PER_SIGN, sign.samples.length ? 2 : SAMPLES_PER_SIGN);
  const adding = sign.samples.length > 0 && !replace;

  const samplesRef = useRef<Seq[]>([]);
  const commit = (next: Seq[]) => {
    samplesRef.current = next;
    setSamples(next);
  };

  useEffect(() => {
    setCapture((seg) => {
      const prev = samplesRef.current;
      if (prev.length >= target) return;
      const s = resample(seg);
      // When re-recording, compare only with the new tries: the old way is being replaced.
      const all = replace ? prev : [...sign.samples, ...prev];
      let warn = '';
      if (all.length >= 2) {
        const nearest = Math.min(...all.map((x) => dtw(s, x)));
        const spread = dtw(all[0], all[all.length - 1]);
        if (nearest > Math.max(0.25, spread * 3)) warn = 'That attempt looked quite different from the others. Keep it only if it is a real way you make this sign.';
      }
      const others = (active?.signs ?? []).filter((o) => o.id !== sign.id && o.samples.length > 0);
      const clash = classify(s, others.map((o) => ({ id: o.id, samples: o.samples })), 1.3);
      if (clash.id) warn = `This looks a lot like “${others.find((o) => o.id === clash.id)?.output}”. Try a more different movement, or they may get mixed up.`;
      setWarning(warn);
      buzz(80);
      commit([...prev, s]);
    });
    return () => setCapture(null);
  }, [setCapture, sign, active, target, buzz, replace]);

  const done = samples.length >= target;
  const save = () => {
    updateSign(sign.id, { samples: mergeSamples(sign.samples, samples, replace) });
    if (replace) resetSignLog(sign.id);
    onClose();
  };
  const undoLast = () => {
    commit(samplesRef.current.slice(0, -1));
    setWarning('');
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const title = `${replace ? 'Re-record' : adding ? 'Add practice to' : 'Teach'} “${sign.output}”`;
  const o = otherLangs(sign.output, settings.lang);
  const step = done ? 3 : 2;

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="teach fade-in">
      <header className="teach-hd">
        <h2 className="h1 text-[34px]">{replace ? 'Re-record a sign' : adding ? 'Practise a sign' : 'Teach a sign'}</h2>
        <ol className="teach-steps" aria-label="Steps">
          <li className="done"><span><Icon name="w-check" /></span>Name it</li>
          <li className={step === 2 ? 'now' : 'done'}><span>{step > 2 ? <Icon name="w-check" /> : 2}</span>Record {target} samples</li>
          <li className={step === 3 ? 'now' : ''}><span>3</span>Check &amp; save</li>
        </ol>
        <span className="flex-1" />
        <button type="button" className="chip" onClick={onClose}>Cancel</button>
      </header>

      <div className="teach-body">
        <section aria-label="Live hand" className="card teach-stage">
          <p className="eyebrow">{handCam ? 'Live · camera, skeleton only' : status === 'connected' ? 'Live · sensors on this device' : 'Not connected'}</p>
          {status !== 'connected' && <p role="alert" className="rounded-xl bg-[var(--signal-wash)] p-3">Connect the glove (or the demo glove) first.</p>}
          <div className="teach-glove">
            {handCam && cameraVideo ? <CameraCoach video={cameraVideo} live={live} guide={guide} height="h-[300px]" /> : <Glove3D live={live} height="h-[300px]" />}
            <Bends live={live} />
          </div>
          <DemoPad compact />
          <RecBar live={live} n={Math.min(samples.length + 1, target)} target={target} done={done} />
        </section>

        <div className="teach-side">
          <section aria-label="New sign" className="card p-6">
            <span className="eyebrow">{replace ? 'Replacing the old examples' : adding ? 'Adding practice' : 'New sign'}</span>
            <p className="teach-name">{sign.output}</p>
            {o.map((x, i) => (
              <p key={x.lang} lang={x.lang} className={`${i ? 'text-[18px] text-[var(--ink-2)]' : 'text-[24px] font-semibold'} ${x.lang === 'ta' ? 'f-ta' : x.lang === 'hi' ? 'f-hi' : ''}`}>{x.text}</p>
            ))}
            {replace && <p className="mt-3 text-[14px] leading-snug text-[var(--ink-2)]">These tries replace the old examples, so the sign follows how it is made now.</p>}
          </section>

          <section className="card teach-samples">
            <div className="flex justify-between"><span className="eyebrow">Samples</span><span className="eyebrow">{samples.length} of {target} kept</span></div>
            <div aria-live="polite" aria-label={`${samples.length} of ${target} recorded`} className="grid gap-2">
              {Array.from({ length: target }, (_, i) => (
                <div key={i} className={`teach-s ${i < samples.length ? 'kept' : i === samples.length ? 'now' : ''}`}>
                  <span className="n">{i + 1}</span>
                  {i < samples.length ? <SampleLine seq={samples[i]} /> : <span className="flex-1 text-[13px] text-[var(--ink-3)]">{i === samples.length ? 'Waiting for the sign…' : ''}</span>}
                  <span className="mono text-[12px] text-[var(--ink-2)]">{i < samples.length ? 'kept' : i === samples.length ? 'next' : ''}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="card teach-q">
            <div className="flex items-center justify-between gap-2">
              <span className="eyebrow">Sign quality</span>
              <span className={`tag ${warning ? 'tag--sig' : ''}`}>{warning ? 'Check this' : samples.length ? 'Good so far' : 'Not started'}</span>
            </div>
            {warning ? (
              <p role="status" className="text-[15px] leading-snug"><Icon name="w-info" className="mr-1.5 text-[var(--signal-ink)]" />{warning}</p>
            ) : (
              <p className="text-[15px] leading-snug text-[var(--ink-2)]">
                Each try is checked against the others and against {active?.name ?? 'this person'}’s other signs, so a clash shows up now, not at the bedside.
              </p>
            )}
          </section>

          <div className="teach-acts">
            <button type="button" className="btn btn--out" disabled={!samples.length} onClick={undoLast}>
              <Icon name="w-undo" /> Undo last
            </button>
            <button type="button" className="btn btn--ink" disabled={!done} onClick={save}>
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];

/** Live finger bend, read from the segmenter a few times a second. */
function Bends({ live }: { live: React.RefObject<LiveRef> }) {
  const [f, setF] = useState<number[] | null>(null);
  useEffect(() => {
    const id = window.setInterval(() => {
      const x = live.current?.features;
      setF(x ? x.slice(0, 5).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 20) / 20) : null);
    }, 120);
    return () => window.clearInterval(id);
  }, [live]);
  return (
    <div className="teach-bends" aria-hidden>
      <div className="flex justify-between"><span className="eyebrow">Finger bend</span></div>
      {FINGERS.map((n, i) => (
        <div key={n} className="teach-bend">
          <span>{n}</span>
          <span className="bar"><i style={{ width: `${(f?.[i] ?? 0) * 100}%` }} /></span>
          <span className="mono">{f ? Math.round(f[i] * 90) : '–'}°</span>
        </div>
      ))}
    </div>
  );
}

/** The dark recording bar with its Threshold Ring: how long the hand has been held still. */
function RecBar({ live, n, target, done }: { live: React.RefObject<LiveRef>; n: number; target: number; done: boolean }) {
  const [hold, setHold] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => {
      const l = live.current;
      setHold(l?.busy ? Math.round((l.holdProgress ?? 0) * 20) / 20 : 0);
    }, 80);
    return () => window.clearInterval(id);
  }, [live]);
  return (
    <div className="teach-rec">
      <span className="on-alarm-ring">
        <Ring size={76} value={done ? 1 : hold} threshold={1} stroke={8}>
          <span className="mono text-[15px]">{done ? '✓' : `${n}/${target}`}</span>
        </Ring>
      </span>
      <span className="min-w-0">
        <b>{done ? 'All samples recorded' : `Recording sample ${n} of ${target}`}</b>
        <span>{done ? 'Check the quality, then save.' : 'Make the sign the way that is comfortable, then hold it still or relax.'}</span>
      </span>
    </div>
  );
}

/** A tiny line of the sample: how bent the hand was through the movement. */
function SampleLine({ seq }: { seq: Seq }) {
  const ys = seq.map((f) => f.slice(0, 5).reduce((a, b) => a + b, 0) / 5);
  const pts = ys.map((v, i) => `${(i / Math.max(1, ys.length - 1)) * 200},${26 - Math.max(0, Math.min(1, v)) * 22}`).join(' ');
  return (
    <svg viewBox="0 0 200 28" className="h-7 min-w-0 flex-1" aria-hidden>
      <polyline points={pts} fill="none" stroke="var(--ink-2)" strokeWidth="1.5" />
    </svg>
  );
}
