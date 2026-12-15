// Speech-to-text for the carer's question, via the browser's Web Speech API.
//
// Where it runs depends on the browser. Chrome 139+ can recognise on the device
// (SpeechRecognition.available / install with processLocally); otherwise Chrome sends
// the audio to Google's speech service, and other browsers vary. The app checks and
// tells the user which applies before anything is heard. Typing the question always
// works offline.

import { LANGS, type Lang } from './vocab';

/** Minimal shape of the Web Speech API that the app uses (not in TypeScript's DOM lib everywhere). */
export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type OnDevice = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unknown';

export interface RecognitionCtor {
  new (): RecognitionLike;
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string>;
  install?: (o: { langs: string[]; processLocally: boolean }) => Promise<boolean>;
}

export function recognitionCtor(w: unknown = typeof window === 'undefined' ? undefined : window): RecognitionCtor | null {
  const win = w as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor } | undefined;
  return win?.SpeechRecognition ?? win?.webkitSpeechRecognition ?? null;
}

export const recognitionTag = (lang: Lang) => LANGS.find((l) => l.id === lang)?.bcp47 ?? 'en-IN';

/** Can this browser recognise this language on the device? 'unknown' when it can't say. */
export async function onDeviceStatus(ctor: RecognitionCtor | null, lang: Lang): Promise<OnDevice> {
  if (!ctor?.available) return 'unknown';
  try {
    const r = await ctor.available({ langs: [recognitionTag(lang)], processLocally: true });
    return r === 'available' || r === 'downloadable' || r === 'downloading' || r === 'unavailable' ? r : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** What to tell the user about where the carer's voice is processed. */
export function listenNote(status: OnDevice, langName: string): { text: string; local: boolean } {
  switch (status) {
    case 'available':
      return { local: true, text: `Speech is turned into text on this device. No audio leaves it.` };
    case 'downloading':
      return { local: false, text: `The on-device ${langName} speech model is downloading. Until it finishes, the browser's online speech service is used.` };
    case 'downloadable':
      return { local: false, text: `This browser can recognise ${langName} on the device after a one-time download. Until then it sends the audio to its online speech service (Google, in Chrome).` };
    default:
      return { local: false, text: `This browser sends the audio to its online speech service to turn it into text (Google, in Chrome). Only listen with the patient's and carer's consent. Typing the question works offline.` };
  }
}

/** Join recognition results into the text so far: everything final, then the live guess. */
export function joinResults(results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>): { final: string; interim: string } {
  let final = '', interim = '';
  for (let i = 0; i < results.length; i++) {
    const t = results[i][0]?.transcript ?? '';
    if (results[i].isFinal) final += t;
    else interim += t;
  }
  return { final: final.trim(), interim: interim.trim() };
}

/** Plain-language message for a recognition error code. */
export function listenError(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'The microphone was refused. Allow it for this site, or type the question.';
    case 'network':
      return 'Speech recognition needs the internet on this browser. Type the question instead.';
    case 'language-not-supported':
      return 'This browser can’t recognise this language. Type the question instead.';
    case 'no-speech':
      return 'Didn’t hear anything. Try again, closer to the device.';
    case 'aborted':
      return '';
    default:
      return 'Couldn’t listen just now. Type the question instead.';
  }
}
