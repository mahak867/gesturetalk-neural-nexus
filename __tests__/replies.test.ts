import { classifyQuestion, familiarity, hurtsIn, suggestReplies } from '../app/lib/replies';

const intent = (q: string) => classifyQuestion(q).intent;

describe('understanding the carer’s question', () => {
  it.each([
    ['Are you in pain?', 'pain'],
    ['How bad is the pain from 1 to 10?', 'painLevel'],
    ['On a scale of one to ten, how much does it hurt', 'painLevel'],
    ['Where does it hurt?', 'painWhere'],
    ['Is it hard to breathe?', 'breathing'],
    ['Do you want some water', 'drink'],
    ['Have you eaten lunch?', 'food'],
    ['Do you need the bedpan', 'toilet'],
    ['Do you want to sleep now', 'sleep'],
    ['Are you cold? Should I get a blanket', 'temperature'],
    ['Shall I call your daughter', 'family'],
    ['How are you feeling today', 'feeling'],
    ['Do you need anything?', 'need'],
    ['Did the doctor come this morning', 'yesno'],
    ['The doctor will come at five', 'unknown'],
    ['', 'unknown'],
  ])('%s → %s', (q, want) => expect(intent(q)).toBe(want));

  it('understands Hindi, in Devanagari and romanised', () => {
    expect(intent('क्या आपको दर्द हो रहा है?')).toBe('pain');
    expect(intent('दर्द कितना है?')).toBe('painLevel');
    expect(intent('दर्द कहाँ है')).toBe('painWhere');
    expect(intent('kya aapko paani chahiye')).toBe('drink');
    expect(intent('क्या आपको कुछ चाहिए?')).toBe('need');
    expect(classifyQuestion('क्या डॉक्टर आए थे?')).toEqual({ intent: 'yesno', yesNo: true });
  });

  it('understands Tamil, in script and romanised', () => {
    expect(intent('வலிக்கிறதா?')).toBe('pain');
    expect(intent('வலி எவ்வளவு இருக்கிறது?')).toBe('painLevel');
    expect(intent('எங்கே வலிக்கிறது?')).toBe('painWhere');
    expect(intent('தண்ணீர் வேண்டுமா?')).toBe('drink');
    expect(intent('thanni venuma')).toBe('drink');
    expect(intent('எப்படி இருக்கிறீர்கள்?')).toBe('feeling');
    expect(classifyQuestion('டாக்டர் வந்தாரா?')).toEqual({ intent: 'yesno', yesNo: true });
  });
});

describe('suggested replies', () => {
  it('always gives exactly three distinct answers', () => {
    for (const q of ['Are you in pain?', 'Do you need anything?', 'blah', 'Where does it hurt?', 'How are you feeling']) {
      for (const lang of ['en', 'hi', 'ta'] as const) {
        const r = suggestReplies(q, lang).replies;
        expect(r).toHaveLength(3);
        expect(new Set(r.map((x) => x.id)).size).toBe(3);
        r.forEach((x) => expect(x.text.trim()).not.toBe(''));
      }
    }
  });
  it('answers a pain-scale question with levels and offers the pain board', () => {
    const s = suggestReplies('How bad is the pain out of 10', 'en');
    expect(s.replies.map((r) => r.text)).toEqual(['A little pain (2/10)', 'Bad pain (6/10)', 'Very bad pain (8/10)']);
    expect(s.more).toBe('pain');
  });
  it('answers breathing questions with statements, not an ambiguous yes', () => {
    const texts = suggestReplies('Is it hard to breathe?', 'en').replies.map((r) => r.text);
    expect(texts).toContain('I’m breathing fine');
    expect(texts).not.toContain('Yes');
  });
  it('answers in the patient’s language whatever language the carer used', () => {
    expect(suggestReplies('Do you want water?', 'ta').replies[0].text).toBe('எனக்குத் தண்ணீர் வேண்டும்');
    expect(suggestReplies('क्या आपको पानी चाहिए', 'en').replies[0].text).toBe('I want water');
    expect(suggestReplies('Did you sleep?', 'hi').replies.map((r) => r.id)).toEqual(['sleep', 'notTired', 'not-now']);
  });
  it('falls back to yes / no / say again for anything else', () => {
    expect(suggestReplies('Did your son visit', 'en').intent).toBe('family');
    expect(suggestReplies('Did the scan go well', 'en').replies.map((r) => r.id)).toEqual(['yes', 'no', 'maybe']);
    expect(suggestReplies('We are moving you to ward 3', 'en').replies.map((r) => r.id)).toEqual(['yes', 'no', 'repeat']);
  });
  it('puts what the patient usually says first', () => {
    expect(suggestReplies('Where does it hurt', 'en').replies[0].text).toBe('My chest hurts');
    const s = suggestReplies('Where does it hurt', 'en', { stomach: 5, leg: 9 });
    expect(s.replies.map((r) => r.id)).toEqual(['hurts-leg', 'hurts-stomach', 'hurts-chest']);
    const n = suggestReplies('Do you need anything', 'en', { phone: 4 });
    expect(n.replies[0].id).toBe('phone');
    expect(familiarity('I want my phone', { phone: 4, my: 1 })).toBe(5);
  });
  it('says where it hurts in each language', () => {
    expect(hurtsIn('stomach', 'ta')).toBe('என் வயிற்றில் வலிக்கிறது');
    expect(hurtsIn('head', 'hi')).toBe('मेरे सिर में दर्द है');
  });
});

describe('Tamil yes/no detection', () => {
  it('does not mistake kinship words for questions', () => {
    expect(classifyQuestion('அம்மா வந்தாங்க').yesNo).toBe(false);
    expect(classifyQuestion('சாப்பிட்டீர்களா').yesNo).toBe(true);
  });
});
