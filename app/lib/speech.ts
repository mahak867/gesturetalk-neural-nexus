import { LANGS, type Lang } from './vocab';

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/** The fields of SpeechSynthesisVoice that voice choice uses (so tests can pass plain objects). */
export type VoiceLike = Pick<SpeechSynthesisVoice, 'voiceURI' | 'name' | 'lang' | 'localService'>;

/**
 * How well the voice fits the language:
 *  chosen   – the person picked it in Settings
 *  exact    – same language and region, e.g. ta-IN for Tamil
 *  language – same language, other region, e.g. ta-LK or en-GB
 *  none     – no voice for this language; the browser default is used and may not read the script
 */
export type VoiceMatch = 'chosen' | 'exact' | 'language' | 'none';

const norm = (tag: string) => tag.replace('_', '-').toLowerCase();

/** Best voice for the language: the chosen one, else an Indian-locale voice, else any voice of the language. On-device voices win ties. */
export function resolveVoice<V extends VoiceLike>(voices: V[], lang: Lang, voiceURI: string): { voice: V | null; match: VoiceMatch } {
  const tag = norm(LANGS.find((l) => l.id === lang)?.bcp47 ?? 'en-IN');
  const base = tag.split('-')[0];
  const chosen = voiceURI ? voices.find((v) => v.voiceURI === voiceURI) : undefined;
  if (chosen) return { voice: chosen, match: 'chosen' };
  const rank = (v: V) => {
    const t = norm(v.lang);
    const lang = t === tag ? 2 : t.split('-')[0] === base ? 1 : 0;
    return lang * 2 + (v.localService ? 1 : 0);
  };
  let best: V | null = null;
  let bestRank = 1; // must at least match the language
  for (const v of voices) {
    const r = rank(v);
    if (r > bestRank) { best = v; bestRank = r; }
  }
  if (!best) return { voice: null, match: 'none' };
  return { voice: best, match: norm(best.lang) === tag ? 'exact' : 'language' };
}

/** Pick the chosen voice, else the best match for the language, else null (browser default). */
export function pickVoice<V extends VoiceLike>(voices: V[], lang: Lang, voiceURI: string): V | null {
  return resolveVoice(voices, lang, voiceURI).voice;
}

/** One line for Settings saying which voice will speak and whether it suits the language. */
export function describeVoice(voices: VoiceLike[], lang: Lang, voiceURI: string): { text: string; ok: boolean } {
  const { voice, match } = resolveVoice(voices, lang, voiceURI);
  const name = LANGS.find((l) => l.id === lang)?.name ?? 'this language';
  if (!voice) {
    return {
      ok: false,
      text: `No ${name} voice on this device, so speech may be silent or wrong. The message is still shown in large text. On Android: Settings → Text-to-speech → Speech Services by Google → install ${name} voice data.`,
    };
  }
  const where = voice.localService ? 'on this device' : 'online voice, needs internet';
  const fit = match === 'language' ? ` (${voice.lang}, not the Indian accent)` : ` (${voice.lang})`;
  return { ok: true, text: `Speaking with ${voice.name}${fit}, ${where}.` };
}

/** A short sample sentence to test the voice in each language. */
export const VOICE_TEST: Record<Lang, string> = {
  en: 'Hello, this is my voice',
  hi: 'नमस्ते, यह मेरी आवाज़ है',
  ta: 'வணக்கம், இது என் குரல்',
};

export function speak(text: string, opts: { lang: Lang; rate: number; voiceURI: string }) {
  if (!speechSupported() || !text.trim()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(synth.getVoices(), opts.lang, opts.voiceURI);
  if (voice) u.voice = voice;
  u.lang = voice?.lang ?? LANGS.find((l) => l.id === opts.lang)?.bcp47 ?? 'en-IN';
  u.rate = opts.rate;
  synth.speak(u);
}

export function stopSpeaking() {
  if (speechSupported()) window.speechSynthesis.cancel();
}

let ctx: AudioContext | null = null;

/**
 * Loud repeating two-tone chime to get a carer's attention. Returns a stop function.
 * `urgent` (after an alarm has waited unanswered) plays louder, faster and three-tone.
 */
export function startAlarm(opts: { urgent?: boolean } = {}): () => void {
  if (typeof window === 'undefined') return () => {};
  try {
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return () => {};
    ctx ??= new Ctor();
    const audio = ctx;
    void audio.resume();
    const tones = opts.urgent ? [988, 740, 988] : [880, 660];
    const gain = opts.urgent ? 0.9 : 0.4;
    const beep = () => {
      tones.forEach((f, i) => {
        const o = audio.createOscillator();
        const g = audio.createGain();
        o.frequency.value = f;
        o.connect(g);
        g.connect(audio.destination);
        const t = audio.currentTime + i * 0.3;
        g.gain.setValueAtTime(gain, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        o.start(t);
        o.stop(t + 0.3);
      });
      navigator.vibrate?.(opts.urgent ? [300, 80, 300, 80, 300] : [200, 100, 200]);
    };
    beep();
    const id = window.setInterval(beep, opts.urgent ? 1000 : 1200);
    return () => window.clearInterval(id);
  } catch {
    return () => {};
  }
}

/** One quiet, low chime for the carer (input watchdog). Not an alarm. */
export function softChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx ??= new Ctor();
    const audio = ctx;
    void audio.resume();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = 'sine';
    o.frequency.value = 523;
    o.connect(g);
    g.connect(audio.destination);
    const t = audio.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.start(t);
    o.stop(t + 1);
  } catch {
    /* no audio on this device */
  }
}
