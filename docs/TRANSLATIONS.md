# Translations

GestureTalk shows patient-facing words in English, Hindi and Tamil as `{ en, hi, ta }` objects
(`app/lib/vocab.ts` and the components that pick from them). `__tests__/i18n.test.ts` fails when
any such object has a missing or empty `hi` / `ta`, one that is just the English copied over, or one
that is not in Devanagari / Tamil script. It also fails when English words are written straight into
an element marked `lang={…}` for Hindi or Tamil, and when the carer banners (fatigue, watchdog) or
the patient boards have English typed into their markup. Proper names (GestureTalk) and the
attention-check letters (S-A-V-E-A-H-A-A-R-T) are left as they are.

## Added on 20 Dec 2026: needs a native speaker check

None of these have been reviewed by a native speaker yet. Please check the wording, tone and
register (polite form for patients) before clinical use, and tick each line when done.

| Where | English | Hindi | Tamil |
| --- | --- | --- | --- |
| `lib/vocab.ts` `ALERTS_NURSE` (urgent tiles, read by screen readers) | Alerts the nurse | नर्स को सूचना जाती है | நர்ஸுக்குத் தெரிவிக்கும் |
| `components/PatientBar.tsx` HELP button, spoken name | Help: call for help now | मदद: अभी मदद बुलाइए | உதவி: இப்போதே உதவிக்கு அழையுங்கள் |
| `components/LookHalves.tsx`, spoken name of a half | Half | हिस्सा | பாதி |
| `components/WatchdogBanner.tsx` | OK | ठीक है | சரி |
| `components/ward/DeliriumScreen.tsx` (attention check, patient instructions) | If only one arm can move: | अगर सिर्फ़ एक हाथ हिल सकता है: | ஒரு கை மட்டும் அசைய முடிந்தால்: |
| `components/FatigueBanner.tsx` | Dwell | रुकने का समय | நிறுத்தும் நேரம் |
| `components/FatigueBanner.tsx` | Size | आकार | அளவு |
| `components/FatigueBanner.tsx` | Look to choose shows two big tiles; pick a half, then pick again | “देखकर चुनें” में दो बड़ी टाइलें दिखेंगी; पहले एक हिस्सा चुनें, फिर दोबारा चुनें | “பார்த்துத் தேர்வு” இரண்டு பெரிய கட்டங்களைக் காட்டும்; ஒரு பாதியைத் தேர்ந்தெடுத்து, பிறகு மீண்டும் தேர்ந்தெடுங்கள் |
| `components/FatigueBanner.tsx` | The patient may be tiring. | मरीज़ शायद थक रहे हैं। | நோயாளி சோர்வடைந்திருக்கலாம். |
| `components/FatigueBanner.tsx` | Apply | लागू करें | பயன்படுத்து |
| `components/FatigueBanner.tsx` | Not now | अभी नहीं | இப்போது வேண்டாம் |
| `components/FatigueBanner.tsx` | A suggestion from on-device use, not a clinical sign. Carer decides. | यह इस डिवाइस के इस्तेमाल से मिला सुझाव है, कोई चिकित्सीय संकेत नहीं। फ़ैसला देखभाल करने वाले का है। | இது இந்தச் சாதனப் பயன்பாட்டிலிருந்து வந்த பரிந்துரை, மருத்துவ அறிகுறி அல்ல. பராமரிப்பாளரே முடிவு செய்வார். |
| `lib/fatigue.ts` `fatigueReasons` | Eye pointing is less accurate (off by X of the screen, was Y) | आँखों से इशारा कम सटीक है (स्क्रीन के X तक चूक, पहले Y) | கண் சுட்டுதல் துல்லியம் குறைந்துள்ளது (திரையில் X விலகல், முன்பு Y) |
| `lib/fatigue.ts` `fatigueReasons` | Choosing with the eyes is slower (X s, was Y s) | आँखों से चुनने में ज़्यादा समय लग रहा है (X सेकंड, पहले Y सेकंड) | கண்ணால் தேர்வு செய்வது மெதுவாகியுள்ளது (X வினாடி, முன்பு Y வினாடி) |
| `lib/fatigue.ts` `fatigueReasons` | More signs are not understood (X, was Y) | ज़्यादा इशारे समझ नहीं आ रहे (X, पहले Y) | அதிக சைகைகள் புரியவில்லை (X, முன்பு Y) |
| `lib/fatigue.ts` `fatigueReasons` | Signs are further from how they were taught | इशारे सिखाए गए तरीके से ज़्यादा अलग हैं | சைகைகள் கற்றுக்கொடுத்த விதத்திலிருந்து அதிகம் மாறியுள்ளன |

The fatigue log keeps the English reasons; only the banner shows them in the app's language.

## Still English only

The app chrome for staff (Settings, Team results, the Nurse tools' buttons and nurse-facing notes,
tab labels inside the Nurse screen) is English, as before. Patient-facing text inside those screens
(attention-check questions, pain cue prompts, handoff headings) is already in all three languages.
