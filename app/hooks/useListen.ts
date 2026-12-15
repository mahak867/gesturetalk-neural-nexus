'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { joinResults, listenError, onDeviceStatus, recognitionCtor, recognitionTag, type OnDevice, type RecognitionLike } from '../lib/listen';
import type { Lang } from '../lib/vocab';

/** One-shot listening to the carer: press, they speak, the text arrives. Never starts by itself. */
export function useListen(lang: Lang, onHeard: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [onDevice, setOnDevice] = useState<OnDevice>('unknown');
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const rec = useRef<RecognitionLike | null>(null);
  const heard = useRef(onHeard);
  useEffect(() => { heard.current = onHeard; }, [onHeard]);

  useEffect(() => {
    const ctor = recognitionCtor();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser capability, known only after mount
    setSupported(!!ctor);
    let live = true;
    onDeviceStatus(ctor, lang).then((s) => live && setOnDevice(s));
    return () => {
      live = false;
      rec.current?.abort();
    };
  }, [lang]);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    rec.current?.abort();
    const r = new Ctor();
    r.lang = recognitionTag(lang);
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    if (onDevice === 'available') r.processLocally = true;
    let final = '';
    r.onresult = (e) => {
      const j = joinResults(e.results);
      final = j.final;
      setInterim(j.final ? `${j.final} ${j.interim}`.trim() : j.interim);
    };
    r.onerror = (e) => setError(listenError(e.error));
    r.onend = () => {
      setListening(false);
      setInterim('');
      if (final) heard.current(final);
    };
    rec.current = r;
    setError('');
    setInterim('');
    setListening(true);
    try {
      r.start();
    } catch {
      setListening(false);
      setError(listenError('start'));
    }
  }, [lang, onDevice]);

  const stop = useCallback(() => rec.current?.stop(), []);

  /** Ask the browser to fetch its on-device model (Chrome 139+). The browser does the download. */
  const install = useCallback(async () => {
    const Ctor = recognitionCtor();
    if (!Ctor?.install) return;
    setOnDevice('downloading');
    try {
      await Ctor.install({ langs: [recognitionTag(lang)], processLocally: true });
    } catch {
      /* falls through to a fresh check */
    }
    setOnDevice(await onDeviceStatus(Ctor, lang));
  }, [lang]);

  return { supported, onDevice, listening, interim, error, start, stop, install };
}
