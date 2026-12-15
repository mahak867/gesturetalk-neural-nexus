import { joinResults, listenError, listenNote, onDeviceStatus, recognitionCtor, recognitionTag, type RecognitionCtor } from '../app/lib/listen';

const res = (items: [string, boolean][]) => items.map(([t, f]) => Object.assign([{ transcript: t }], { isFinal: f }));

describe('listening to the carer', () => {
  it('finds the browser recogniser, prefixed or not', () => {
    const C = function () {} as unknown as RecognitionCtor;
    expect(recognitionCtor({ webkitSpeechRecognition: C })).toBe(C);
    expect(recognitionCtor({ SpeechRecognition: C, webkitSpeechRecognition: null })).toBe(C);
    expect(recognitionCtor({})).toBeNull();
    expect(recognitionCtor(undefined)).toBeNull();
  });
  it('listens in Indian locales', () => {
    expect(recognitionTag('ta')).toBe('ta-IN');
    expect(recognitionTag('hi')).toBe('hi-IN');
    expect(recognitionTag('en')).toBe('en-IN');
  });
  it('asks the browser whether it can recognise on the device', async () => {
    const calls: unknown[] = [];
    const C = Object.assign(function () {}, {
      available: async (o: unknown) => { calls.push(o); return 'downloadable'; },
    }) as unknown as RecognitionCtor;
    expect(await onDeviceStatus(C, 'ta')).toBe('downloadable');
    expect(calls[0]).toEqual({ langs: ['ta-IN'], processLocally: true });
    expect(await onDeviceStatus(function () {} as unknown as RecognitionCtor, 'en')).toBe('unknown');
    const broken = Object.assign(function () {}, { available: async () => { throw new Error('x'); } }) as unknown as RecognitionCtor;
    expect(await onDeviceStatus(broken, 'en')).toBe('unknown');
    expect(await onDeviceStatus(null, 'en')).toBe('unknown');
  });
  it('is honest about where the audio goes', () => {
    expect(listenNote('available', 'Tamil').local).toBe(true);
    expect(listenNote('unknown', 'Tamil')).toMatchObject({ local: false });
    expect(listenNote('unknown', 'Tamil').text).toContain('online speech service');
    expect(listenNote('downloadable', 'Tamil').text).toContain('Tamil');
  });
  it('joins final and live results', () => {
    expect(joinResults(res([['are you ', true], ['in pain', false]]))).toEqual({ final: 'are you', interim: 'in pain' });
  });
  it('explains errors in plain words', () => {
    expect(listenError('not-allowed')).toContain('microphone');
    expect(listenError('network')).toContain('internet');
    expect(listenError('aborted')).toBe('');
    expect(listenError('weird')).toBeTruthy();
  });
});
