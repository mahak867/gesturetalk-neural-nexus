// Built-in nurse training: about five minutes of short steps on setting GestureTalk up at
// the bedside and answering it, then a five-question quiz with instant feedback. Passing
// (PASS_MARK of QUIZ.length) records "trained: name, date" on this device only; the nurse
// can choose to show it in the shift handoff.
//
// This trains staff to use the app. It is not clinical training and does not replace the
// hospital's own protocols. The Hindi and Tamil need a native speaker's check before ward use.
//
// Pure apart from loadTraining / saveTraining (localStorage through lib/storage).

import { load, save } from './storage';
import type { Text } from './vocab';

export type TrainingStepId = 'input' | 'place' | 'teach' | 'help' | 'cues' | 'handoff' | 'privacy';

export interface TrainingStep {
  id: TrainingStepId;
  title: Text;
  /** Short points, read in order. */
  points: Text[];
  /** Where in the app this is done. */
  where: Text;
  /** Rough seconds to read, for the five-minute budget. */
  seconds: number;
}

export const TRAINING_STEPS: TrainingStep[] = [
  {
    id: 'input',
    title: {
      en: 'Choose how the patient will talk',
      hi: 'चुनें कि मरीज़ कैसे बात करेंगे',
      ta: 'நோயாளி எப்படிப் பேசுவார் என்று தேர்வு செய்யுங்கள்',
    },
    points: [
      {
        en: 'Start from the movement the patient still has. No sign language is needed.',
        hi: 'मरीज़ जो हरकत अभी कर सकते हैं, वहीं से शुरू करें। सांकेतिक भाषा की ज़रूरत नहीं है।',
        ta: 'நோயாளியால் இன்னும் செய்ய முடிந்த அசைவிலிருந்து தொடங்குங்கள். சைகை மொழி தேவையில்லை.',
      },
      {
        en: 'Hand moves: a personal sign seen by the camera. Small or weak finger moves: the glove (Connect glove).',
        hi: 'हाथ चलता है: कैमरा से पहचाना जाने वाला अपना इशारा। उँगलियों की छोटी या कमज़ोर हरकत: दस्ताना (Connect glove)।',
        ta: 'கை அசைகிறது: கேமரா பார்க்கும் சொந்தச் சைகை. விரல் அசைவு சிறியது அல்லது பலவீனம்: கையுறை (Connect glove).',
      },
      {
        en: 'Only the eyes move: eye pointing on the Look tab. The patient chooses by holding their gaze or with a long blink.',
        hi: 'सिर्फ़ आँखें चलती हैं: Look टैब पर आँखों से चुनना। मरीज़ नज़र टिकाकर या लंबी पलक झपककर चुनते हैं।',
        ta: 'கண்கள் மட்டும் அசைகின்றன: Look தாவலில் கண்ணால் சுட்டுதல். நோயாளி பார்வையை நிறுத்தி அல்லது நீண்ட கண் சிமிட்டலால் தேர்வு செய்வார்.',
      },
      {
        en: 'Anyone who can tap can also use the picture boards (Boards tab).',
        hi: 'जो छू सकते हैं, वे चित्र बोर्ड (Boards टैब) भी इस्तेमाल कर सकते हैं।',
        ta: 'தொட முடிந்த எவரும் படப் பலகைகளையும் (Boards தாவல்) பயன்படுத்தலாம்.',
      },
    ],
    where: { en: 'Signs, Look and Boards tabs; the glove button', hi: 'Signs, Look और Boards टैब; दस्ताने का बटन', ta: 'Signs, Look, Boards தாவல்கள்; கையுறைப் பொத்தான்' },
    seconds: 30,
  },
  {
    id: 'place',
    title: {
      en: 'Place the phone at the bedside',
      hi: 'फ़ोन को बिस्तर के पास रखें',
      ta: 'தொலைபேசியைப் படுக்கை அருகே வையுங்கள்',
    },
    points: [
      {
        en: 'Fix the phone or tablet on a stand or clamp. Never rest it on the patient, or on lines and tubes.',
        hi: 'फ़ोन या टैबलेट को स्टैंड या क्लैंप पर लगाएँ। उसे कभी मरीज़ पर, या नलियों और लाइनों पर न रखें।',
        ta: 'தொலைபேசி அல்லது டேப்லெட்டை ஸ்டாண்ட் அல்லது கிளாம்ப்பில் பொருத்துங்கள். நோயாளி மீதோ, குழாய்கள் மீதோ ஒருபோதும் வைக்காதீர்கள்.',
      },
      {
        en: 'Point the camera at the hand the patient signs with. Light from the front: face a window or turn on a light.',
        hi: 'कैमरा उस हाथ की ओर रखें जिससे मरीज़ इशारा करते हैं। रोशनी सामने से हो: खिड़की की ओर करें या बत्ती जलाएँ।',
        ta: 'நோயாளி சைகை செய்யும் கையை நோக்கிக் கேமராவை வையுங்கள். வெளிச்சம் முன்னிருந்து வர வேண்டும்: ஜன்னலை நோக்கி வையுங்கள் அல்லது விளக்கைப் போடுங்கள்.',
      },
      {
        en: 'Read the line under the camera and adjust until it says “Hand found. Ready.”',
        hi: 'कैमरे के नीचे की पंक्ति पढ़ें और तब तक ठीक करें जब तक “Hand found. Ready.” न दिखे।',
        ta: 'கேமராவின் கீழ் உள்ள வரியைப் படித்து, “Hand found. Ready.” என்று வரும் வரை சரிசெய்யுங்கள்.',
      },
      {
        en: 'For eye pointing: screen in front of the face at eye level, then calibrate. Keep the device charging.',
        hi: 'आँखों से चुनने के लिए: स्क्रीन चेहरे के सामने आँखों की ऊँचाई पर रखें, फिर कैलिब्रेट करें। डिवाइस को चार्ज पर रखें।',
        ta: 'கண்ணால் சுட்ட: திரையை முகத்துக்கு முன் கண் உயரத்தில் வைத்து, பின் அளவீடு (calibrate) செய்யுங்கள். சாதனத்தைச் சார்ஜில் வையுங்கள்.',
      },
    ],
    where: { en: 'The line under the camera; Look, Calibrate again', hi: 'कैमरे के नीचे की पंक्ति; Look, Calibrate again', ta: 'கேமராவின் கீழ் உள்ள வரி; Look, Calibrate again' },
    seconds: 35,
  },
  {
    id: 'teach',
    title: {
      en: 'Teach the patient’s own sign',
      hi: 'मरीज़ का अपना इशारा सिखाएँ',
      ta: 'நோயாளியின் சொந்தச் சைகையைக் கற்றுக்கொடுங்கள்',
    },
    points: [
      {
        en: 'Open Signs and teach Yes, No and Help first.',
        hi: 'Signs खोलें और सबसे पहले Yes, No और Help सिखाएँ।',
        ta: 'Signs-ஐத் திறந்து முதலில் Yes, No, Help ஆகியவற்றைக் கற்றுக்கொடுங்கள்.',
      },
      {
        en: 'The patient makes the same movement 3 times. The app then checks how well it can tell this sign apart from the others.',
        hi: 'मरीज़ एक ही हरकत 3 बार करते हैं। फिर ऐप जाँचता है कि यह इशारा बाक़ी इशारों से कितना अलग पहचाना जाता है।',
        ta: 'நோயாளி ஒரே அசைவை 3 முறை செய்வார். பின் இந்தச் சைகையை மற்றவற்றிலிருந்து எவ்வளவு நன்றாகப் பிரித்தறிய முடியும் என்று செயலி சோதிக்கும்.',
      },
      {
        en: 'Test it: ask the patient to make it and check it is spoken. If it is refused or mixed up, record it again or pick a more different movement.',
        hi: 'जाँचें: मरीज़ से इशारा करवाएँ और देखें कि वह बोला गया। अगर मना हो या गड़बड़ हो, तो दोबारा रिकॉर्ड करें या ज़्यादा अलग हरकत चुनें।',
        ta: 'சோதியுங்கள்: நோயாளியைச் சைகை செய்யச் சொல்லி அது பேசப்படுகிறதா என்று பாருங்கள். மறுக்கப்பட்டால் அல்லது குழம்பினால், மீண்டும் பதிவு செய்யுங்கள் அல்லது வேறுபட்ட அசைவைத் தேர்வு செய்யுங்கள்.',
      },
      {
        en: 'Teach it again when the patient’s movement changes, for example when tired or after sedation.',
        hi: 'जब मरीज़ की हरकत बदल जाए, जैसे थकान में या बेहोशी की दवा के बाद, तो इशारा फिर से सिखाएँ।',
        ta: 'நோயாளியின் அசைவு மாறும்போது, உதாரணமாகச் சோர்வில் அல்லது மயக்க மருந்துக்குப் பின், மீண்டும் கற்றுக்கொடுங்கள்.',
      },
    ],
    where: { en: 'Signs tab, Teach', hi: 'Signs टैब, Teach', ta: 'Signs தாவல், Teach' },
    seconds: 35,
  },
  {
    id: 'help',
    title: {
      en: 'HELP: what it looks like and how to answer',
      hi: 'HELP: यह कैसा दिखता है और कैसे जवाब दें',
      ta: 'HELP: இது எப்படித் தெரியும், எப்படிப் பதிலளிப்பது',
    },
    points: [
      {
        en: 'When the patient holds Help or sends an urgent message, the screen turns red with “Call for help” and a chime sounds.',
        hi: 'जब मरीज़ Help दबाकर रखते हैं या ज़रूरी संदेश भेजते हैं, तो स्क्रीन लाल हो जाती है, “Call for help” दिखता है और घंटी बजती है।',
        ta: 'நோயாளி Help-ஐ அழுத்திப் பிடிக்கும்போது அல்லது அவசரச் செய்தி அனுப்பும்போது, திரை சிவப்பாகி “Call for help” தெரியும், மணி ஒலிக்கும்.',
      },
      {
        en: 'The message is spoken again every 30 seconds. After 2 minutes with no answer, the alarm gets louder. It does not stop by itself.',
        hi: 'संदेश हर 30 सेकंड में दोबारा बोला जाता है। 2 मिनट तक जवाब न मिले तो अलार्म तेज़ हो जाता है। यह अपने आप बंद नहीं होता।',
        ta: 'செய்தி ஒவ்வொரு 30 வினாடிக்கும் மீண்டும் பேசப்படும். 2 நிமிடம் பதில் இல்லையென்றால் அலாரம் சத்தமாகும். அது தானாக நிற்காது.',
      },
      {
        en: 'Go to the patient first. Then, at the bedside, tap “I’m here — stop alarm”.',
        hi: 'पहले मरीज़ के पास जाएँ। फिर बिस्तर के पास “I’m here — stop alarm” दबाएँ।',
        ta: 'முதலில் நோயாளியிடம் செல்லுங்கள். பின் படுக்கை அருகே “I’m here — stop alarm” என்பதைத் தொடுங்கள்.',
      },
      {
        en: 'How long HELP waited is saved and shown in the handoff. Check the alarm can be heard from where staff sit.',
        hi: 'HELP ने कितनी देर इंतज़ार किया, यह सेव होता है और हैंडओवर में दिखता है। जाँचें कि अलार्म स्टाफ़ के बैठने की जगह से सुनाई दे।',
        ta: 'HELP எவ்வளவு நேரம் காத்திருந்தது என்பது சேமிக்கப்பட்டு ஒப்படைப்பில் காட்டப்படும். ஊழியர்கள் அமரும் இடத்திலிருந்து அலாரம் கேட்கிறதா என்று சரிபாருங்கள்.',
      },
    ],
    where: { en: 'The red alarm screen', hi: 'लाल अलार्म स्क्रीन', ta: 'சிவப்பு அலாரத் திரை' },
    seconds: 35,
  },
  {
    id: 'cues',
    title: {
      en: 'Pain cue and attention check: they assist, they do not diagnose',
      hi: 'दर्द संकेत और ध्यान जाँच: ये मदद करते हैं, निदान नहीं करते',
      ta: 'வலிக் குறிப்பும் கவனச் சோதனையும்: உதவுகின்றன, நோயறிதல் செய்வதில்லை',
    },
    points: [
      {
        en: 'The pain cue compares the face with the patient’s own resting face. A cue means: ask the patient about pain. It is not a pain score.',
        hi: 'दर्द संकेत चेहरे की तुलना मरीज़ के अपने आराम वाले चेहरे से करता है। संकेत का मतलब है: मरीज़ से दर्द के बारे में पूछें। यह दर्द का स्कोर नहीं है।',
        ta: 'வலிக் குறிப்பு முகத்தை நோயாளியின் சொந்த ஓய்வு முகத்துடன் ஒப்பிடுகிறது. குறிப்பு என்றால்: நோயாளியிடம் வலியைப் பற்றிக் கேளுங்கள். இது வலி மதிப்பெண் அல்ல.',
      },
      {
        en: 'The patient answers with a long blink or their Yes sign, or you tap Yes or No. The pain board then shows where and how much.',
        hi: 'मरीज़ लंबी पलक झपककर या अपने Yes इशारे से जवाब देते हैं, या आप Yes या No दबाते हैं। फिर दर्द बोर्ड दिखाता है कहाँ और कितना।',
        ta: 'நோயாளி நீண்ட கண் சிமிட்டல் அல்லது தன் Yes சைகையால் பதில் சொல்வார், அல்லது நீங்கள் Yes அல்லது No தொடுவீர்கள். பின் வலிப் பலகை எங்கே, எவ்வளவு என்று காட்டும்.',
      },
      {
        en: 'The attention check is adapted from the CAM-ICU and has not been validated. It supports your own screening; follow your hospital’s protocol and tell the doctor.',
        hi: 'ध्यान जाँच CAM-ICU से ली गई है और प्रमाणित नहीं है। यह आपकी अपनी जाँच में मदद करती है; अस्पताल के नियम मानें और डॉक्टर को बताएँ।',
        ta: 'கவனச் சோதனை CAM-ICU-விலிருந்து தழுவப்பட்டது, சரிபார்க்கப்படவில்லை. இது உங்கள் சொந்தப் பரிசோதனைக்கு உதவுகிறது; மருத்துவமனை நெறிமுறையைப் பின்பற்றி மருத்துவரிடம் சொல்லுங்கள்.',
      },
      {
        en: 'Your clinical judgement comes first. Never treat on the app alone.',
        hi: 'आपका क्लिनिकल निर्णय सबसे पहले है। सिर्फ़ ऐप के आधार पर कभी इलाज न करें।',
        ta: 'உங்கள் மருத்துவத் தீர்ப்பே முதன்மை. செயலியை மட்டும் வைத்து ஒருபோதும் சிகிச்சை அளிக்காதீர்கள்.',
      },
    ],
    where: { en: 'Nurse tab: Pain cue, Attention check', hi: 'Nurse टैब: Pain cue, Attention check', ta: 'Nurse தாவல்: Pain cue, Attention check' },
    seconds: 40,
  },
  {
    id: 'handoff',
    title: {
      en: 'The shift handoff',
      hi: 'शिफ़्ट हैंडओवर',
      ta: 'பணி மாற்ற ஒப்படைப்பு',
    },
    points: [
      {
        en: 'Handoff summary builds an SBAR summary from what this device recorded: messages, HELP calls and wait times, pain reports and cues, checks.',
        hi: 'Handoff summary इस डिवाइस के रिकॉर्ड से SBAR सारांश बनाता है: संदेश, HELP कॉल और इंतज़ार का समय, दर्द की रिपोर्ट और संकेत, जाँचें।',
        ta: 'Handoff summary இந்தச் சாதனம் பதிவு செய்தவற்றிலிருந்து SBAR சுருக்கத்தை உருவாக்கும்: செய்திகள், HELP அழைப்புகளும் காத்திருப்பு நேரமும், வலி அறிக்கைகளும் குறிப்புகளும், சோதனைகள்.',
      },
      {
        en: 'Pick the last 8, 12 or 24 hours, then Copy, Print, or Show as QR for the next nurse’s phone. The QR needs no network.',
        hi: 'पिछले 8, 12 या 24 घंटे चुनें, फिर Copy, Print, या अगली नर्स के फ़ोन के लिए Show as QR। QR को नेटवर्क नहीं चाहिए।',
        ta: 'கடந்த 8, 12 அல்லது 24 மணி நேரத்தைத் தேர்வு செய்து, பின் Copy, Print, அல்லது அடுத்த செவிலியரின் தொலைபேசிக்கு Show as QR. QR-க்கு இணையம் தேவையில்லை.',
      },
      {
        en: 'It only knows what happened on this device. Read it together with the next nurse and add what you saw to the hospital record.',
        hi: 'इसे सिर्फ़ वही पता है जो इस डिवाइस पर हुआ। इसे अगली नर्स के साथ पढ़ें और आपने जो देखा वह अस्पताल के रिकॉर्ड में लिखें।',
        ta: 'இந்தச் சாதனத்தில் நடந்தது மட்டுமே இதற்குத் தெரியும். அடுத்த செவிலியருடன் சேர்ந்து படித்து, நீங்கள் கண்டதை மருத்துவமனைப் பதிவில் சேருங்கள்.',
      },
    ],
    where: { en: 'Nurse tab: Handoff summary', hi: 'Nurse टैब: Handoff summary', ta: 'Nurse தாவல்: Handoff summary' },
    seconds: 30,
  },
  {
    id: 'privacy',
    title: {
      en: 'Privacy and erasing data',
      hi: 'निजता और डेटा मिटाना',
      ta: 'தனியுரிமையும் தரவை அழித்தலும்',
    },
    points: [
      {
        en: 'Patient data is kept only in this browser on this device. Camera video is processed on the device and not uploaded.',
        hi: 'मरीज़ का डेटा सिर्फ़ इसी डिवाइस के इस ब्राउज़र में रहता है। कैमरा वीडियो डिवाइस पर ही प्रोसेस होता है और अपलोड नहीं होता।',
        ta: 'நோயாளித் தரவு இந்தச் சாதனத்தின் இந்த உலாவியில் மட்டுமே இருக்கும். கேமரா வீடியோ சாதனத்திலேயே செயலாக்கப்படும், பதிவேற்றப்படாது.',
      },
      {
        en: 'Share the handoff only through your hospital’s approved channels, not personal chat apps.',
        hi: 'हैंडओवर सिर्फ़ अस्पताल के मंज़ूर तरीक़ों से साझा करें, निजी चैट ऐप से नहीं।',
        ta: 'ஒப்படைப்பை மருத்துவமனை அனுமதித்த வழிகளில் மட்டுமே பகிருங்கள், தனிப்பட்ட அரட்டைச் செயலிகளில் அல்ல.',
      },
      {
        en: 'When the patient leaves, or the device goes to another patient: Settings, “Clear all patient data on this device”, type DELETE.',
        hi: 'जब मरीज़ जाएँ, या डिवाइस दूसरे मरीज़ को दिया जाए: Settings, “Clear all patient data on this device”, DELETE लिखें।',
        ta: 'நோயாளி வெளியேறும்போது, அல்லது சாதனம் வேறு நோயாளிக்குச் செல்லும்போது: Settings, “Clear all patient data on this device”, DELETE என்று தட்டச்சு செய்யுங்கள்.',
      },
      {
        en: 'That also erases the training records kept on this device.',
        hi: 'इससे इस डिवाइस पर रखे प्रशिक्षण रिकॉर्ड भी मिट जाते हैं।',
        ta: 'இது இந்தச் சாதனத்தில் உள்ள பயிற்சிப் பதிவுகளையும் அழிக்கும்.',
      },
    ],
    where: { en: 'Settings: Clear all patient data on this device', hi: 'Settings: “Clear all patient data on this device” (सारा मरीज़ डेटा मिटाएँ)', ta: 'Settings: “Clear all patient data on this device” (எல்லா நோயாளித் தரவையும் அழி)' },
    seconds: 30,
  },
];

export interface QuizQuestion {
  id: string;
  /** The step this question checks, for "review this step". */
  step: TrainingStepId;
  question: Text;
  options: Text[];
  /** Index of the right option. */
  answer: number;
  /** Shown after answering, right or wrong. */
  why: Text;
}

export const QUIZ: QuizQuestion[] = [
  {
    id: 'q-help',
    step: 'help',
    question: {
      en: 'The red HELP screen is up and the chime is sounding. What do you do?',
      hi: 'लाल HELP स्क्रीन खुली है और घंटी बज रही है। आप क्या करेंगे?',
      ta: 'சிவப்பு HELP திரை தெரிகிறது, மணி ஒலிக்கிறது. நீங்கள் என்ன செய்வீர்கள்?',
    },
    options: [
      {
        en: 'Tap “I’m here — stop alarm” from the nurses’ station to stop the noise',
        hi: 'शोर रोकने के लिए नर्स स्टेशन से ही “I’m here — stop alarm” दबाएँ',
        ta: 'சத்தத்தை நிறுத்தச் செவிலியர் நிலையத்திலிருந்தே “I’m here — stop alarm” தொடுங்கள்',
      },
      {
        en: 'Go to the patient first, then tap “I’m here — stop alarm” at the bedside',
        hi: 'पहले मरीज़ के पास जाएँ, फिर बिस्तर के पास “I’m here — stop alarm” दबाएँ',
        ta: 'முதலில் நோயாளியிடம் சென்று, பின் படுக்கை அருகே “I’m here — stop alarm” தொடுங்கள்',
      },
      {
        en: 'Wait: it stops by itself after 2 minutes',
        hi: 'रुकें: यह 2 मिनट बाद अपने आप बंद हो जाता है',
        ta: 'காத்திருங்கள்: 2 நிமிடத்தில் தானாக நிற்கும்',
      },
    ],
    answer: 1,
    why: {
      en: 'HELP is a call for a person. Stop it only when you are with the patient. It never stops by itself; after 2 minutes it gets louder.',
      hi: 'HELP किसी इंसान के लिए पुकार है। इसे तभी बंद करें जब आप मरीज़ के पास हों। यह अपने आप कभी बंद नहीं होता; 2 मिनट बाद तेज़ हो जाता है।',
      ta: 'HELP என்பது ஒரு மனிதருக்கான அழைப்பு. நோயாளியுடன் இருக்கும்போது மட்டுமே நிறுத்துங்கள். அது தானாக ஒருபோதும் நிற்காது; 2 நிமிடத்துக்குப் பின் சத்தமாகும்.',
    },
  },
  {
    id: 'q-pain',
    step: 'cues',
    question: {
      en: 'The pain cue has asked “Are you in pain?”. What does the cue mean?',
      hi: 'दर्द संकेत ने पूछा है “क्या आपको दर्द हो रहा है?”। इस संकेत का क्या मतलब है?',
      ta: 'வலிக் குறிப்பு “உங்களுக்கு வலிக்கிறதா?” என்று கேட்டுள்ளது. இந்தக் குறிப்பின் பொருள் என்ன?',
    },
    options: [
      {
        en: 'The pain score is high: give pain relief now',
        hi: 'दर्द का स्कोर ज़्यादा है: अभी दर्द की दवा दें',
        ta: 'வலி மதிப்பெண் அதிகம்: இப்போதே வலி நிவாரணம் கொடுங்கள்',
      },
      {
        en: 'The face changed like a pain grimace: ask the patient and assess them yourself',
        hi: 'चेहरा दर्द जैसा बदला: मरीज़ से पूछें और ख़ुद उनकी जाँच करें',
        ta: 'முகம் வலியைப் போல மாறியது: நோயாளியிடம் கேட்டு, நீங்களே மதிப்பிடுங்கள்',
      },
      {
        en: 'Nothing: cues can be ignored',
        hi: 'कुछ नहीं: संकेतों को अनदेखा किया जा सकता है',
        ta: 'ஒன்றுமில்லை: குறிப்புகளைப் புறக்கணிக்கலாம்',
      },
    ],
    answer: 1,
    why: {
      en: 'A cue is a prompt to ask, not a score and not a diagnosis. Your own assessment decides what happens next.',
      hi: 'संकेत पूछने का इशारा है, स्कोर या निदान नहीं। आगे क्या करना है, यह आपकी अपनी जाँच तय करती है।',
      ta: 'குறிப்பு என்பது கேட்பதற்கான தூண்டல், மதிப்பெண்ணும் அல்ல நோயறிதலும் அல்ல. அடுத்து என்ன என்பதை உங்கள் மதிப்பீடே முடிவு செய்யும்.',
    },
  },
  {
    id: 'q-input',
    step: 'input',
    question: {
      en: 'A patient cannot move their hands but can move their eyes. What do you set up?',
      hi: 'मरीज़ हाथ नहीं हिला सकते पर आँखें चला सकते हैं। आप क्या सेट करेंगे?',
      ta: 'நோயாளியால் கைகளை அசைக்க முடியாது, ஆனால் கண்களை அசைக்க முடியும். நீங்கள் எதை அமைப்பீர்கள்?',
    },
    options: [
      {
        en: 'Eye pointing on the Look tab, after calibrating',
        hi: 'कैलिब्रेट करके Look टैब पर आँखों से चुनना',
        ta: 'அளவீடு செய்த பின் Look தாவலில் கண்ணால் சுட்டுதல்',
      },
      {
        en: 'The glove',
        hi: 'दस्ताना',
        ta: 'கையுறை',
      },
      {
        en: 'A personal hand sign with the camera',
        hi: 'कैमरा के साथ हाथ का अपना इशारा',
        ta: 'கேமராவுடன் சொந்தக் கைச் சைகை',
      },
    ],
    answer: 0,
    why: {
      en: 'Start from the movement the patient still has. Eyes only: eye pointing, chosen by holding the gaze or a long blink.',
      hi: 'मरीज़ की बची हुई हरकत से शुरू करें। सिर्फ़ आँखें: आँखों से चुनना, नज़र टिकाकर या लंबी पलक झपककर।',
      ta: 'நோயாளியிடம் உள்ள அசைவிலிருந்து தொடங்குங்கள். கண்கள் மட்டும்: கண்ணால் சுட்டுதல், பார்வையை நிறுத்தி அல்லது நீண்ட கண் சிமிட்டலால்.',
    },
  },
  {
    id: 'q-place',
    step: 'place',
    question: {
      en: 'The line under the camera says “Too dark”. What do you fix?',
      hi: 'कैमरे के नीचे की पंक्ति में “Too dark” लिखा है। आप क्या ठीक करेंगे?',
      ta: 'கேமராவின் கீழ் உள்ள வரி “Too dark” என்கிறது. நீங்கள் எதைச் சரிசெய்வீர்கள்?',
    },
    options: [
      {
        en: 'Teach the sign again',
        hi: 'इशारा फिर से सिखाएँ',
        ta: 'சைகையை மீண்டும் கற்றுக்கொடுங்கள்',
      },
      {
        en: 'The light: face a window or turn on a light',
        hi: 'रोशनी: खिड़की की ओर करें या बत्ती जलाएँ',
        ta: 'வெளிச்சம்: ஜன்னலை நோக்கி வையுங்கள் அல்லது விளக்கைப் போடுங்கள்',
      },
      {
        en: 'Restart the phone',
        hi: 'फ़ोन दोबारा चालू करें',
        ta: 'தொலைபேசியை மறுதொடக்கம் செய்யுங்கள்',
      },
    ],
    answer: 1,
    why: {
      en: 'The camera needs light from the front to see the hand. Follow the line under the camera until it says the hand is found.',
      hi: 'हाथ देखने के लिए कैमरे को सामने से रोशनी चाहिए। कैमरे के नीचे की पंक्ति का पालन करें जब तक हाथ न मिल जाए।',
      ta: 'கையைப் பார்க்கக் கேமராவுக்கு முன்னிருந்து வெளிச்சம் தேவை. கை கண்டறியப்பட்டது என்று வரும் வரை கேமராவின் கீழ் உள்ள வரியைப் பின்பற்றுங்கள்.',
    },
  },
  {
    id: 'q-privacy',
    step: 'privacy',
    question: {
      en: 'The patient is discharged. What do you do with this device?',
      hi: 'मरीज़ को छुट्टी मिल गई। आप इस डिवाइस के साथ क्या करेंगे?',
      ta: 'நோயாளி வீடு திரும்பிவிட்டார். இந்தச் சாதனத்தை என்ன செய்வீர்கள்?',
    },
    options: [
      {
        en: 'Leave the data for the next patient',
        hi: 'डेटा अगले मरीज़ के लिए छोड़ दें',
        ta: 'அடுத்த நோயாளிக்காகத் தரவை அப்படியே விடுங்கள்',
      },
      {
        en: 'Send the history to your own phone first',
        hi: 'पहले इतिहास अपने फ़ोन पर भेज लें',
        ta: 'முதலில் வரலாற்றை உங்கள் தொலைபேசிக்கு அனுப்புங்கள்',
      },
      {
        en: 'Settings, “Clear all patient data on this device”, type DELETE',
        hi: 'Settings, “Clear all patient data on this device”, DELETE लिखें',
        ta: 'Settings, “Clear all patient data on this device”, DELETE என்று தட்டச்சு செய்யுங்கள்',
      },
    ],
    answer: 2,
    why: {
      en: 'The data belongs to that patient and stays only on this device. Erase it before the device is used for anyone else.',
      hi: 'डेटा उसी मरीज़ का है और सिर्फ़ इसी डिवाइस पर है। डिवाइस किसी और के लिए इस्तेमाल करने से पहले इसे मिटाएँ।',
      ta: 'தரவு அந்த நோயாளிக்கே உரியது, இந்தச் சாதனத்தில் மட்டுமே உள்ளது. வேறொருவருக்குப் பயன்படுத்தும் முன் அதை அழியுங்கள்.',
    },
  },
];

/** Right answers needed to pass. */
export const PASS_MARK = 4;
/** Rough seconds to answer the quiz, for the time budget. */
export const QUIZ_SECONDS = 60;

/** Whole minutes the training takes, steps plus quiz, rounded up. */
export function trainingMinutes(steps: TrainingStep[] = TRAINING_STEPS, quizSeconds = QUIZ_SECONDS): number {
  return Math.ceil((steps.reduce((s, x) => s + x.seconds, 0) + quizSeconds) / 60);
}

/** True when `choice` is the right option for the question. */
export function isCorrect(q: QuizQuestion, choice: number | null | undefined): boolean {
  return choice != null && choice === q.answer;
}

export interface QuizResult {
  correct: number;
  total: number;
  passed: boolean;
  /** Ids of questions answered wrong or not answered. */
  missed: string[];
  /** Steps to review, one per missed question, in step order. */
  review: TrainingStepId[];
}

/** Score answers given by option index (null or missing = not answered). */
export function scoreQuiz(answers: (number | null | undefined)[], quiz: QuizQuestion[] = QUIZ, passMark = PASS_MARK): QuizResult {
  const missedQs = quiz.filter((q, i) => !isCorrect(q, answers[i]));
  const correct = quiz.length - missedQs.length;
  const order = TRAINING_STEPS.map((s) => s.id);
  const review = [...new Set(missedQs.map((q) => q.step))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return { correct, total: quiz.length, passed: correct >= passMark, missed: missedQs.map((q) => q.id), review };
}

// ───────── training records (this device only) ─────────

export interface TrainingRecord {
  /** Name or initials, as the nurse typed it. */
  name: string;
  /** When the quiz was passed (ms). */
  at: number;
  correct: number;
  total: number;
  /** Show "trained: name, date" in the shift handoff. */
  inHandoff: boolean;
}

/** Starts with "gt." so "Clear all patient data on this device" erases it too. */
export const TRAINING_KEY = 'gt.training.v1';
export const MAX_RECORDS = 30;
export const MAX_NAME = 40;

/** Trimmed, single-spaced, at most MAX_NAME characters. */
export function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim();
}

function isRecord(v: unknown): v is TrainingRecord {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.name === 'string' && r.name.trim() !== '' &&
    typeof r.at === 'number' && Number.isFinite(r.at) &&
    typeof r.correct === 'number' && typeof r.total === 'number' &&
    typeof r.inHandoff === 'boolean'
  );
}

export function isRecordList(v: unknown): v is TrainingRecord[] {
  return Array.isArray(v) && v.every(isRecord);
}

/**
 * The list with a new record for a passed quiz, newest first. A record for the same name
 * (case ignored) is replaced. Returns null, and records nothing, when the quiz was not
 * passed or the name is empty.
 */
export function addRecord(
  list: TrainingRecord[],
  name: string,
  result: Pick<QuizResult, 'correct' | 'total' | 'passed'>,
  opts: { now: number; inHandoff: boolean },
): TrainingRecord[] | null {
  const clean = cleanName(name);
  if (!result.passed || !clean) return null;
  const rec: TrainingRecord = { name: clean, at: opts.now, correct: result.correct, total: result.total, inHandoff: opts.inHandoff };
  const key = clean.toLowerCase();
  return [rec, ...list.filter((r) => r.name.toLowerCase() !== key)].slice(0, MAX_RECORDS);
}

/** The list without the record of that name (case ignored). */
export function removeRecord(list: TrainingRecord[], name: string): TrainingRecord[] {
  const key = cleanName(name).toLowerCase();
  return list.filter((r) => r.name.toLowerCase() !== key);
}

/** The list with "show in handoff" turned on or off for that name. */
export function setInHandoff(list: TrainingRecord[], name: string, inHandoff: boolean): TrainingRecord[] {
  const key = cleanName(name).toLowerCase();
  return list.map((r) => (r.name.toLowerCase() === key ? { ...r, inHandoff } : r));
}

export function loadTraining(): TrainingRecord[] {
  return load<TrainingRecord[]>(TRAINING_KEY, [], isRecordList);
}

export function saveTraining(list: TrainingRecord[]): void {
  save(TRAINING_KEY, list);
}

/** Local date as YYYY-MM-DD, the same in every language and on paper. */
export function trainingDate(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The handoff line, or null when nobody chose to show it. English, like the rest of the handoff. */
export function trainingHandoffLine(list: TrainingRecord[]): string | null {
  const shown = list.filter((r) => r.inHandoff);
  if (!shown.length) return null;
  return `Trained in GestureTalk on this device: ${shown.map((r) => `${r.name} (${trainingDate(r.at)})`).join(', ')}.`;
}
