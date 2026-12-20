# GestureTalk and India's DPDP Act 2023

How GestureTalk's design lines up with the duties in the Digital Personal Data Protection Act, 2023 (DPDP), for a hospital that wants to use it with patients.

**Read this first.** This is an engineering note, not legal advice. Nobody has audited GestureTalk against DPDP or the DPDP Rules, and it holds no certification. Under DPDP the hospital that deploys GestureTalk is the **Data Fiduciary**: it decides why and how patient data is used, and it remains responsible for compliance. GestureTalk gives the hospital tools that make those duties easier to meet on the device. The hospital's privacy or legal team should check this against the current Act and Rules before clinical use.

## What GestureTalk stores, and where

Everything is kept in the browser's `localStorage` on the one device, under keys that start with `gt.`. There is no account, no GestureTalk server, no analytics and no upload. The list of keys is in `app/lib/privacy.ts` (`CLEARED_ITEMS`): people and their recorded sign samples (hand landmark numbers, not video), message history, learned words, the ability log, the ward log (bedside checks, pain cues, HELP alarm times), calibration, bed and patient details, settings, and the consent record (`gt.consent.v1`).

Two optional features can send data off the device. Both are off by default and the consent notice names them:

- **Carer asks / Hear the carer** uses the browser's speech recognition. On some browsers (Chrome without an on-device model) the carer's audio goes to the browser maker's service. The app says which applies before it listens.
- **AI sentence suggestions** send typed text to the Ollama server configured by whoever runs the app (by default, the same computer).

## Duty by duty

| DPDP duty | What GestureTalk does | Limits the hospital must cover |
|---|---|---|
| **Notice** (s. 5): say what data is collected, why, how to withdraw consent and how to complain, in English or a language of the Eighth Schedule if asked | Before first use with a patient, a full-screen notice (`app/components/ConsentGate.tsx`, text in `app/lib/consent.ts` `NOTICE`) in English, Hindi and Tamil: what is kept, where (this device only), why (talking with nurse and family), the two optional extras, how to export and withdraw, and whom to ask. A link opens the full privacy page. | The hospital should name its own data protection contact on the ward and in its patient information. Other Indian languages are not translated yet. The Tamil and Hindi wording awaits a native speaker's check. |
| **Consent** (s. 6): free, specific, informed, unambiguous, by a clear affirmative action, limited to the stated purpose | Nothing is assumed: the patient presses "Yes, I agree" (by tap, single-switch scanning, or a clear nod or blink that the carer presses for them), or a family member or nominee agrees on their behalf. "No" saves nothing. The notice says agreeing is a free choice. | The app cannot judge whether the patient has the capacity to consent, or whether a nod was meant as yes. That is a clinical judgement for the treating team. |
| **Record of consent** (s. 6(10): the fiduciary must be able to show consent was given) | Saves who agreed (patient or nominee, relationship, optional name), when, the notice version and the language shown (`gt.consent.v1`). Settings shows it. Changing the notice text bumps `NOTICE_VERSION` and everyone is asked again. | The record lives only on the device, and withdrawing consent erases it with everything else. If the hospital must keep proof of consent or withdrawal, it should note both in its own records (for example the case sheet). |
| **Withdrawal** (s. 6(4): as easy as giving consent; s. 6(6): stop processing) | Settings → Consent and your data → Withdraw consent: one button and a typed confirmation erase all patient data on the device (reusing "Clear all patient data") and the app returns to the consent step. Writes are blocked until the reload, so nothing in memory is written back. | Copies outside the app (a printed or exported handoff, an export file) are not reached. |
| **Consent on behalf of others** (s. 9: children, and persons with disability who have a lawful guardian; s. 14 nominees) | A nominee path records the relationship (husband or wife, parent, son or daughter, brother or sister, legal guardian, other) and an optional name. The screen says to ask the patient again once they can answer. | The app does not verify age, identity or legal guardianship, and does not do the verifiable parental consent the Rules ask for children. The hospital's existing consent process must cover that. |
| **Purpose limitation** (s. 4, s. 6(1)) | The app has one purpose: bedside communication and the nurse's bedside notes. No advertising, profiling, analytics or sharing. | Hospital staff should not repurpose exports (for research, for example) without a separate basis. |
| **Data minimisation** | Camera frames are processed in the browser and never stored; only hand landmark numbers from signs the carer chooses to record are kept. No account, phone number or ID is asked for. Bed number and patient name are optional and capped at 60 characters. | Staff should not type more identifying detail than the ward needs. |
| **Right to access** (s. 11) | Settings → Consent and your data → Export all data: downloads one JSON file with every `gt.` key and its value (`exportAllData`). The older per-person "Back up" still exports one person's signs. | The export is unencrypted. Hand it over and store it as you would a patient record. |
| **Correction and erasure** (s. 12; s. 8(7): erase when the purpose is served) | History can be deleted, people and signs edited or removed, and "Clear all patient data on this device" erases everything at discharge or when the device moves beds. | The app does not delete data by itself after a time limit. The hospital should make "clear at discharge" part of the discharge checklist. |
| **Security safeguards** (s. 8(5)) | No server to breach and no network traffic for core features. Data stays in the browser's per-site storage. | Storage is not encrypted at rest by the app. Use hospital-managed devices with a screen lock, kiosk mode, and device encryption turned on. |
| **Breach notification** (s. 8(6): tell the Data Protection Board and each affected person) | With no server, the realistic breach is a lost or stolen device. | The app cannot detect or report a breach. The hospital's incident process must cover lost devices: note which bed each device served, and notify as the Act and Rules require. |
| **Grievance redressal** (s. 8(10), s. 13) | The notice tells patients and families to ask the nurse in charge or the hospital's data protection contact. | The hospital must publish that contact and answer within the time the Rules set. |
| **Cross-border transfer** (s. 16) | Core features transfer nothing. | If "Hear the carer" is used on a browser that sends audio to its maker's cloud, that audio may leave India. Prefer typed questions or a browser with on-device recognition. |

## Where to look in the code

- `app/lib/consent.ts`: notice text, consent record, export, withdrawal (tests in `__tests__/consent.test.ts`).
- `app/components/ConsentGate.tsx`: the consent step (smoke test in `__tests__/consentGate.smoke.test.ts`).
- `app/components/SafetySettings.tsx`: Consent and your data, and Clear all patient data.
- `app/lib/privacy.ts`: the list of stored keys and the erase routine.

The guided demo (`?tour=1`) skips the consent step, because it is meant for a projector, not a patient.
