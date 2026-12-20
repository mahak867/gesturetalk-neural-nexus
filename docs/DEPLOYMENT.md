# GestureTalk: how a ward starts (draft)

> **Draft by the GestureTalk team, 20 Dec 2026.** GestureTalk is not approved or certified as a medical device and has not yet been used with patients. Until the hospital's own review and any approvals in [REGULATORY.md](REGULATORY.md) are in place, use it only inside an approved study such as [CLINICAL_STUDY.md](CLINICAL_STUDY.md). **It never replaces the nurse-call bell.**

## 1. What you need per bed

| Item | Why | Notes | Cost |
|---|---|---|---|
| Android phone or tablet with a front camera | Runs the app; the camera reads hand signs, face and eyes | Chrome on Android is the tested path. A tablet (about 10 inches) makes the boards easier to see and touch. The glove needs Web Bluetooth (Chrome or Edge); iPhones and iPads do not support it, but touch and camera work. | To be priced in pilot |
| Stand or bed-rail mount | Holds the screen steady at arm's length, facing the patient | Must not block care, lines or the call bell; wipeable | To be priced in pilot |
| Charger with a long cable | The device should stay on charge at the bedside | | To be priced in pilot |
| Paper yes/no card and letter board | Backup when the device fails | Keep them within reach | — |
| Optional: GestureTalk glove | Best for patients with hand movement but poor camera view | Hand-built open hardware; parts about ₹4,000 per glove by the team's own parts list ([hardware guide](../hardware/glove/README.md)). Not electrically safety-tested: check with biomedical engineering first. | ≈ ₹4,000 in parts (team estimate) |

Nothing else is needed: no account, no server for patient data, no internet once installed.

## 2. Install it so it works offline

GestureTalk is a web app that installs like an app (PWA).

1. **Host it once** on a hospital web server or any static host with HTTPS. It needs no keys and no database; the server only sends the app's own files. (The optional AI suggestions need a local Ollama server; leave them off on wards.)
2. **On each device,** open the address in Chrome and choose **Add to Home screen / Install app**.
3. **While still online,** open each input you plan to use once (Hand camera, Face camera, Look to choose) so that the on-device models are stored, and check the voice for the patient's language in **Settings**. If Tamil or Hindi has no voice, add it in Android's text-to-speech settings (the app tells you how).
4. **Test offline:** turn on airplane mode, close and reopen the app, and check the camera input and speech still work.
5. Set the device's **screen lock** (privacy) and, in developer options or a kiosk app if your IT team allows, **keep the screen on while charging**.

## 3. Setting up a patient

Time per patient, from the app's own steps: calibrate the glove or camera (about 10 s), teach each sign (about 20 s each, 4 tries), eye-pointing calibration (about 15 s). The hardware guide estimates about 5 minutes per person for the glove. With explanation and a self-test we expect **10 to 20 minutes**; this will be measured in the pilot.

1. Enter the bed details. In a study, use the **study ID, not the name**.
2. Choose the language (English, हिन्दी, தமிழ்) and the input.
3. Calibrate, then teach **Yes**, **No**, **Help** and 1 or 2 of the patient's own choices. Run the self-test.
4. Press Help once and check the alarm can be heard from the nurses' station.
5. Put the paper card and the call bell within reach.

## 4. Training

- **Guided tour (built in):** open the app with `?tour=1` or tap **Guided tour**. Nine steps in under 4 minutes show teaching a sign, recognising and refusing, eye pointing, carer replies, Tamil and Hindi, ability drift, the Nurse screen and privacy, with no patient data and no camera.
- **Hands-on (about 30 minutes, planned):** each nurse sets up a colleague as a "patient", raises and answers a HELP alarm, runs the self-test, uses Carer asks, prints or shows the handoff, and clears all patient data.
- **A staff training module inside the app** is being added. Until your build has it, use the tour and the hands-on session above.
- **Key messages for every nurse:** the call bell stays within reach; check important answers a second way; the attention check and pain cue are aids, never a diagnosis; clear the device between patients.

## 5. Every shift

- [ ] Device on charge, screen on, app open on the patient's profile.
- [ ] Call bell and paper card within reach.
- [ ] Alarm heard from the station (once per day is enough).
- [ ] Any watchdog warning (camera, glove, battery) dealt with.
- [ ] Glove (if used): skin checked, off for 15 minutes every 2 hours.
- [ ] Handoff reviewed at shift change.

## 6. Between patients

1. Export or print the handoff if it is needed for the record.
2. **Settings → Clear all patient data on this device**, type DELETE.
3. Clean the device and stand per the ward's infection-control rules. The glove is for one patient only (wash at 60 °C, wipe the pod with 70% alcohol; see the hardware guide).

## 7. Support

- Problems and suggestions: open an issue on the project's GitHub repository.
- During a pilot, the team names one contact person for the ward before the start, and agrees a response time with the principal investigator.
- Safety problems (a missed HELP, a wrong yes that mattered, any injury) go to the principal investigator first, then to the team, and are added to [RISK_FILE.md](RISK_FILE.md).

## 8. Costs

Device, stand, charger, staff time for training and support: **to be priced in the pilot.** The only figure we have is the glove's parts estimate above, from the team's own parts list; it does not include assembly, testing or sterilisation.
