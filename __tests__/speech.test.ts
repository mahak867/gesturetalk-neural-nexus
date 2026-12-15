import { describeVoice, pickVoice, resolveVoice, VOICE_TEST, type VoiceLike } from '../app/lib/speech';
import { LANGS } from '../app/lib/vocab';

const v = (name: string, lang: string, localService = true): VoiceLike => ({ name, lang, voiceURI: name, localService });

const android = [v('English US', 'en-US'), v('English India', 'en-IN'), v('Hindi', 'hi-IN'), v('Tamil Lanka', 'ta-LK'), v('Tamil India', 'ta_IN')];

describe('voice choice', () => {
  it('prefers the Indian-locale voice for each language', () => {
    expect(pickVoice(android, 'en', '')!.name).toBe('English India');
    expect(pickVoice(android, 'hi', '')!.name).toBe('Hindi');
    // Android sometimes reports ta_IN with an underscore.
    expect(resolveVoice(android, 'ta', '')).toMatchObject({ voice: { name: 'Tamil India' }, match: 'exact' });
  });
  it('falls back to the same language in another region', () => {
    const r = resolveVoice([v('English US', 'en-US'), v('Tamil Lanka', 'ta-LK')], 'ta', '');
    expect(r).toMatchObject({ voice: { name: 'Tamil Lanka' }, match: 'language' });
  });
  it('reports none rather than reading Tamil with an English voice', () => {
    const r = resolveVoice([v('English US', 'en-US')], 'ta', '');
    expect(r).toEqual({ voice: null, match: 'none' });
    const d = describeVoice([v('English US', 'en-US')], 'ta', '');
    expect(d.ok).toBe(false);
    expect(d.text).toContain('Tamil');
  });
  it('keeps the voice the person chose', () => {
    expect(resolveVoice(android, 'ta', 'English US')).toMatchObject({ voice: { name: 'English US' }, match: 'chosen' });
    expect(resolveVoice(android, 'ta', 'gone-voice').match).toBe('exact');
  });
  it('prefers an on-device voice over an online one', () => {
    const voices = [v('Online Tamil', 'ta-IN', false), v('Offline Tamil', 'ta-IN', true)];
    expect(pickVoice(voices, 'ta', '')!.name).toBe('Offline Tamil');
    expect(describeVoice(voices, 'ta', '').text).toContain('on this device');
    expect(describeVoice([v('Online Tamil', 'ta-IN', false)], 'ta', '').text).toContain('needs internet');
  });
  it('has a test sentence for every language', () => {
    LANGS.forEach((l) => expect(VOICE_TEST[l.id]).toBeTruthy());
  });
});
