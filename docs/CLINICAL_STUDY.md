# GestureTalk: first pilot study protocol (draft)

> **Draft by the GestureTalk team, 20 Dec 2026, for discussion with a clinical lead and an ethics committee.** It has not been approved by any ethics committee or regulator, and no patient has used GestureTalk. A clinician must be the principal investigator and finalise this protocol. The regulatory steps that may be needed first (for example CDSCO permission for a clinical investigation) are in [REGULATORY.md](REGULATORY.md).

## 1. Title

Feasibility and safety of a bedside communication aid (GestureTalk) for adults who cannot speak in an intensive care unit and a stroke ward: a single-site pilot.

## 2. Why this study

Patients on ventilators, after a stroke, with ALS or after major surgery often cannot say what they need. GestureTalk turns a sign they can still make (camera or glove), eye pointing, a blink or a touch into spoken words and large text, and has a HELP alarm. It has only been tested with a simulated glove and synthetic hands. This pilot asks whether it can be used on real wards, whether it helps patients get their needs understood, and what goes wrong, before any larger study.

## 3. Aims

1. **Feasibility:** can nurses set it up and patients use it within a normal shift?
2. **Effect, estimated (not proven):** how often do patients get a need understood correctly with it?
3. **Safety:** what hazards from [RISK_FILE.md](RISK_FILE.md) actually happen, and how often?

The pilot is **not** powered to prove that GestureTalk is better than usual care.

## 4. Design and setting

- Single-site, single-arm, prospective, with a short **usual-care baseline in the same patient** (the first observation block uses the ward's usual methods: lip reading, head nods, letter board).
- **Settings:** one adult ICU and one stroke ward in the same hospital.
- **Version:** one fixed release of the app (commit recorded) for the whole study. AI suggestions off. The **attention check and face pain cue are used for data collection only and must not change care**; their results are hidden from the clinical team or clearly marked as research data, as the ethics committee prefers.

## 5. Participants

**Inclusion**
- Adults (18 years or older).
- Unable to speak understandably for an expected 24 hours or more (for example intubated or tracheostomy, aphasia or dysarthria after stroke, ALS, after head and neck surgery).
- Awake enough to follow a simple instruction (for example RASS −1 to +1 in the ICU, as judged by the treating team).
- Can make at least one repeatable movement: a hand movement, eye movement, blink or touch.
- Consent given by the patient or, when the patient cannot consent, by a legally authorised representative (see section 7).

**Exclusion**
- Not able to see the screen even with glasses, or severe hearing loss with no reading ability in English, Hindi or Tamil.
- Unstable condition where the treating team judges the study a burden.
- Known delirium or dementia so severe that no instruction can be followed (the patient may join later if this improves).
- For the glove only: broken skin, IV or arterial line on that hand, planned MRI with the glove (camera and touch can still be used).
- Children: **not in this first pilot.** Children are part of the intended users; a later study would add parental consent and the child's assent, with child-sized boards and gloves.

## 6. What happens

1. **Setup (by the research nurse, aim under 20 minutes):** pick the patient's language and input (touch, hand camera, face camera and eye pointing, or glove); calibrate; teach 3 to 5 signs (Yes, No, Help, and the patient's choices); run the self-test; check the alarm can be heard from the nurses' station.
2. **Baseline block (usual care, 1 session):** structured communication tasks (section 8) with the ward's usual methods.
3. **GestureTalk blocks:** the same tasks with GestureTalk, twice a day (day shift and evening), for up to 7 days or until the patient can speak, is discharged, or withdraws.
4. **In between,** the patient can use GestureTalk freely. The call bell stays within reach at all times.
5. **End:** short interviews with the patient (when able), a family member and the nurse.

## 7. Consent and ethics

- **Ethics committee approval** before the first patient, from an ethics committee registered with CDSCO, plus any CDSCO permission found to be needed.
- **Registration** in the Clinical Trials Registry – India (CTRI) before the first patient is enrolled.
- **Consent by the patient when possible**, using a consent form in English, Hindi or Tamil, read aloud, with yes/no answers checked twice using two different methods (for example head nod and the letter board).
- **When the patient cannot consent,** consent from a legally authorised representative (nominee), as the ICMR 2017 national guidelines allow, with an impartial witness if the representative cannot read.
- **Re-consent** from the patient as soon as they regain capacity, if the ethics committee approves this approach; if the patient then declines, their data are withdrawn.
- Audio-visual recording of consent if the ethics committee requires it.
- Patients and families can stop at any time without any change to their care.

## 8. Outcomes

### Primary outcome: needs understood correctly

**Structured communication tasks.** In each block the research nurse runs 10 short tasks:
- **5 patient-initiated:** the patient picks a card from a shuffled set of common needs (for example "I am in pain", "I need suction", "Call my family"), seen only by the patient, and tries to communicate it.
- **5 nurse-asked questions** from a fixed list, with the true answer confirmed afterwards (see below).

**Success** for one task = the bedside nurse, who did not see the card, states the need correctly within **2 minutes**, and the patient confirms it with a second, independent method (for example the card itself, or the letter board).

**Primary measure** = share of tasks that succeed, per patient, with GestureTalk, compared descriptively with the baseline block.

### Secondary outcomes

- **Nurse response to HELP**, from the app's own ward log: time from alarm raised to "I'm here" tapped (`app/lib/alarm.ts`, `app/lib/wardLog.ts`), and the share of alarms that escalated. Note: this is the time to tap, not the time to reach the bed, and an alarm left unanswered when the app closed has no answer time. A sample of alarms will also be timed by an observer to check the log.
- **Wrong messages:** tasks where GestureTalk produced a different need or a wrong yes, from the observer's record.
- **Patient-reported frustration** with communicating, on a 0 to 10 picture scale answered at the end of each block. This scale is not validated; the clinical lead may replace it with a published communication-difficulty instrument.
- **Nurse workload** for communicating with the patient, with the raw NASA-TLX at the end of the shift (baseline shift and one GestureTalk shift).
- **Feasibility:** patients screened, eligible, enrolled; setup and training time; hours per day in use; reasons for stopping.
- **Technical faults:** watchdog warnings by kind (camera, glove, battery, hidden tab) from the app.
- **Safety:** any adverse event, skin problem from the glove, missed HELP (a need for help found later that the app did not raise), privacy incidents.
- **Research-only data:** attention-check and pain-cue results compared with the ward's own assessments (for example CAM-ICU done by staff, CPOT or BPS for pain), to plan a later validation study. Not used for care.

## 9. Sample size

This is a feasibility pilot, so the number is chosen for useful precision, not to test a hypothesis.

- **30 patients** (about 15 in the ICU and 15 in the stroke ward).
- With 30 patients, a share near 50% is estimated within about ±18 percentage points (95% confidence, normal approximation: 1.96 × √(0.25 / 30) ≈ 0.18), and a share near 80% within about ±14 points. Each patient gives many tasks, so the task-level estimate will be tighter, after allowing for tasks being grouped by patient.
- A problem that happens in 10% of patients has about a 96% chance of being seen at least once in 30 patients (1 − 0.9³⁰ ≈ 0.96).

**Progression to a larger study** (to agree with the clinical lead in advance), for example: at least half of eligible patients enrolled, setup under 20 minutes in most patients, no serious adverse event caused by the app, and no missed HELP caused by the app.

## 10. Duration

- Up to 7 days per patient.
- About 6 months of recruitment, depending on how many eligible patients the two wards see; plus 1 month to set up and 2 months to analyse and write up.

## 11. Data handling

- **Study ID, not names.** In the app's bed details, enter the study ID instead of the patient's name.
- **On the device,** GestureTalk keeps data in the browser on that device only; nothing is sent to the team.
- **Each day,** the research nurse exports the 24-hour handoff (and, if wanted, the FHIR file) and saves it to the hospital's research computer. The app's handoff covers at most the last 24 hours, and its ward log keeps the latest 500 entries, so a daily export avoids gaps.
- **At the end of each patient,** after the last export, the research nurse uses **Clear all patient data on this device** before the next patient.
- **Paper forms** (consent, observer records, scales) are kept locked in the hospital; the link between study ID and name is kept only by the principal investigator.
- **Analysis** uses only pseudonymised data. The team that built the app does not see names.
- **Retention and sharing** as required by the ethics committee and the hospital, and in line with the Digital Personal Data Protection Act, 2023.

## 12. Safety monitoring

- The principal investigator reviews every adverse event and every missed HELP within 24 hours.
- The study stops early if a serious harm is judged likely caused by the app, until the ethics committee reviews it.
- Findings feed back into [RISK_FILE.md](RISK_FILE.md).

## 13. Analysis

Descriptive: counts and percentages with 95% confidence intervals; medians and ranges for times. Baseline and GestureTalk blocks compared within patients, descriptively. Results reported for the ICU and stroke ward separately and together. All numbers reported will come from this study's data only.
