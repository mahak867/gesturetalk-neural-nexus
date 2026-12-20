<div align="center">

# GestureTalk

### A sensor glove that learns *your* signs and speaks for you

**For people who have lost their voice to ALS/MND, stroke, cerebral palsy, a tracheostomy or a ventilator.**
No sign language needed. Teach the glove a movement you *can* make, and it says the words you choose.

[![Tests](https://img.shields.io/badge/tests-463%20passing-17803d?style=flat-square)](#testing)
[![Demo glove](https://img.shields.io/badge/demo%20glove-results%20in%20README-2457c5?style=flat-square)](#performance)
[![Hardware](https://img.shields.io/badge/glove-~%E2%82%B94%2C000%20open%20hardware-c2321f?style=flat-square)](hardware/glove/README.md)
[![Offline](https://img.shields.io/badge/works-offline-555?style=flat-square)](#privacy-and-safety)
[![License](https://img.shields.io/badge/license-MIT-555?style=flat-square)](LICENSE)

<img src="docs/images/02-translate.png" width="230" alt="Translate screen: the glove's sign is shown as 'Water', 89% sure, with live finger sensor bars" />
&nbsp;
<img src="docs/images/06-signs.png" width="230" alt="Signs screen listing the person's taught signs, each with a 100% self-test score" />
&nbsp;
<img src="docs/images/08-alarm.png" width="230" alt="Full-screen red emergency alert reading 'Help! I need someone now'" />

</div>

---

## Contents

- [Guided demo (under 4 minutes, no hardware)](#guided-demo-under-4-minutes-no-hardware)
- [The problem](#the-problem)
- [What GestureTalk does](#what-gesturetalk-does)
- [Nurse screen: bedside checks and handoff](#nurse-screen-bedside-checks-and-handoff)
- [A limit on false "yes"](#a-limit-on-false-yes)
- [How it compares](#how-it-compares)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [Camera input (no glove needed)](#camera-input-no-glove-needed)
- [Look to choose (eye pointing)](#look-to-choose-eye-pointing)
- [Languages and voices](#languages-and-voices)
- [Carer asks: suggested replies](#carer-asks-suggested-replies)
- [How recognition works](#how-recognition-works)
- [Performance](#performance)
- [The glove (hardware)](#the-glove-hardware)
- [Getting started](#getting-started)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Privacy and safety](#privacy-and-safety)
- [For hospitals](#for-hospitals)
- [Roadmap](#roadmap)
- [Acknowledgements](#acknowledgements)

---

## Guided demo (under 4 minutes, no hardware)

Open the app with **`?tour=1`** (for example `http://localhost:3000/?tour=1`), or tap **Guided tour** on the first screen. A caption panel walks through nine steps; the presenter moves with **Next / Back**, the arrow keys or a clicker's Page Up / Page Down, and **Esc** ends it. It is made for a projector: no camera, microphone, glove or network is needed, and the tour never asks for camera or microphone permission.

| Step | What the audience sees | What is simulated |
|---|---|---|
| 1. Who it's for | Why picture boards, eye-gaze devices and sign gloves fail ICU, ALS and stroke patients. The demo glove connects and a demo patient is loaded. | The demo glove (sensor noise and tremor) and its calibration |
| 2. Teach a sign | "I need water" is taught with **3 tries** on the Signs screen; the leave-one-out self-test score is shown. | The demo glove performs a pointing hand |
| 3. Recognise or refuse | The sign is recognised and spoken, "Yes" is recognised, and a movement halfway between the two is **refused**, naming the closest sign. | The demo glove's movements |
| 4. Look to choose | An eye pointer glides to a big phrase button and the dwell ring fills to choose it; then a normal 0.2 s blink is ignored and a deliberate 0.8 s blink chooses another button. | Eye readings: a 9-dot calibration is fitted with the app's real least-squares model from synthetic iris and head-pose readings, which then drive the real One Euro filter, button snapping, dwell and blink logic |
| 5. Carer asks | "Are you in pain?" is typed, three replies appear, one is picked and spoken; then the same in Tamil. | The questions are typed by the tour (the microphone stays off) |
| 6. Tamil and Hindi | The Needs board in தமிழ் and हिन्दी; a phrase is spoken in each, with the voice the device has (or a note that it has none). | Nothing |
| 7. Ability drift | Signs screen with a 14-day chart: "I need water" drifts towards its refuse limit, gets *Getting harder to make* and a **Re-record** button; "Yes" stays steady. | **Sample data** (seeded, labelled on screen), not a patient's log |
| 8. Nurse screen | The Nurse tab: the attention check (adapted from the CAM-ICU) plays its scripted *Run with misses* to a screen result; the face pain cue captures a resting face, sees a lasting grimace and asks "Are you in pain?", answered yes with a long blink; the shift handoff (SBAR) is shown as an offline QR code. All labelled as screening aids for the nurse, not a diagnosis. | The Nurse screen's own camera-free demos (scripted letters responses and a scripted face). Nothing from this step is saved to the bedside log |
| 9. Privacy and offline | What ran where, and that the camera and microphone stayed off. | Nothing |

Everything after the input is the real app: the segmenter, DTW recognizer and self-test, the gaze model and selection logic, the offline reply engine, the boards, the drift trend and the Nurse screen's checks and handoff. The tour drives the Nurse screen through a small command bus ([`app/lib/wardDemo.ts`](app/lib/wardDemo.ts)) instead of clicking its buttons, and stops any demo it started when the step is left, Back is pressed or Esc ends the tour. The tour uses its own temporary "Demo patient (tour)" profile and temporary settings (language, Carer asks) that are never saved, and puts the previous person, language and glove back when it ends. Phrases it speaks are kept in History like any other. Step text and the scripted generators are in [`app/lib/tour.ts`](app/lib/tour.ts) (unit-tested); the player is [`app/components/Tour.tsx`](app/components/Tour.tsx).

The camera itself (hand shapes, face and eye pointing) is not part of the tour; it needs a real face or hand in front of a camera and is best shown live.

## The problem

When someone loses speech through ALS, a stroke or a breathing tube, they still have a lot to say: *I'm in pain*, *turn me over*, *call my daughter*, *I love you*. The tools they're offered usually fall short:

- **Sign-language gloves** recognise a fixed alphabet or word list, trained on fluent, able-bodied signers. Most people who lose speech later in life never learned to sign, and their hands often can't form textbook handshapes.
- **Eye-gaze and AAC devices** work, but they cost ₹80,000–₹12,00,000 and are rarely available on a hospital ward.
- **Letter boards** are free, but slow, and depend on someone patiently watching.

## What GestureTalk does

GestureTalk turns **whatever hand movement a person can still make** into speech:

1. **Calibrate** (10 s): relax, then bend as far as is comfortable. Fingers that can't move are detected and ignored.
2. **Teach** (about 20 s per sign): do the movement 4 times and choose what it means: a word, a phrase, or an action like *speak* or *emergency*.
3. **Talk**: sign, and the app shows the words in large text, speaks them aloud, and raises an alarm for emergencies.

It runs on any phone or tablet browser, works offline, and the glove costs about ₹4,000 in parts.

When it can't tell a sign apart, it says so and names the nearest sign it considered, instead of guessing. A red **Help** button sits in the header on every screen, so an emergency is always one tap away.

The glove can also drive the whole app hands-free: *next* and *select* signs move a highlight through the touch phrase boards and press buttons. A carer button on the glove's wrist pod stops an alarm or speaks the current sentence.

## Nurse screen: bedside checks and handoff

A **Nurse** tab gathers the checks a ward needs, all on the device:

- **Attention check (delirium screen):** the CAM-ICU letters test (S-A-V-E-A-H-A-A-R-T) answered with the patient's own *yes* sign or a long blink, plus the Feature 4 questions and the nurse's RASS. It only ever says "screen positive, tell the doctor" or "screen negative". It is a screening aid, not a diagnosis. Source: SCCM CAM-ICU flowsheet.
- **Pain cue:** for patients who cannot sign, the camera watches for a sustained grimace against the patient's own resting face (PSPI, Prkachin and Solomon 2008, approximated from MediaPipe face blendshapes), asks "Are you in pain?", and opens the pain board on a yes. It is a cue for the nurse, not a pain score.
- **Handoff summary:** an SBAR summary of the last 8, 12 or 24 hours (what the patient said, pain reports, Help calls, checks, signs getting harder), with copy, print and an offline QR code for the next nurse.
- **Tiredness during the day:** when eye pointing or signing gets slower or less accurate within the day, the app suggests a longer dwell, bigger tiles or yes/no halves. Nothing changes until the carer taps Apply.

| Attention check (demo run with misses) | Pain cue (demo) | Handoff as an offline QR |
|---|---|---|
| ![Attention check result](docs/images/nurse-attention-result.jpg) | ![Pain cue](docs/images/nurse-pain-cue.jpg) | ![Handoff QR](docs/images/nurse-handoff-qr.jpg) |

Screenshots from the hosted test build on 20 Dec 2026, using the built-in demos and sample bed details, not a patient.

Every screen has a demo mode, so it can be tried with no camera. None of these features has been tested with patients yet.

## A limit on false "yes"

A wrongly heard *yes* is the worst mistake an assistive app can make. With enough calibration examples, GestureTalk can **guarantee at most 10%, 5% or 2% false yes**, using split conformal prediction with the finite-sample correction (`app/lib/conformal.ts`). One likely sign is spoken, two or three show "Did you mean...", and none is refused. Settings shows the guarantee in force, or how many more examples it needs. The guarantee holds when new signs resemble the calibration examples; it is checked on synthetic data in the tests, not yet on patients.

## How it compares

Sign-language gloves are a well-explored idea: [SignAloud](https://www.kqed.org/futureofyou/165394/invention-translates-sign-language-into-speech-some-in-deaf-community-unimpressed) (University of Washington, 2016), [SignSpeak](https://arxiv.org/html/2407.12020v2) (2024, open dataset), and many ESP32/Arduino projects. They were built to translate a sign language. GestureTalk is built for people who **can't** use one.

| | Typical sign-language glove | **GestureTalk** |
|---|---|---|
| Designed for | Fluent signers | **Anyone who can move a hand a little**: ALS, stroke, CP, ICU |
| Vocabulary | Fixed alphabet or word list | **Each person's own signs**, in any language |
| Limited finger movement | Fails | **Unused fingers are detected and ignored** |
| Changing ability (e.g. ALS) | Retrain from scratch | **Learns from use**: confirmed signs become new examples |
| Unclear sign | Outputs its best guess | **Rejects it** and shows confidence. One-tap undo. |
| Quality feedback | None | **Self-test score per sign**, plus warnings when two signs are too alike |
| Emergencies | — | **Help sign → full-screen alarm** until a carer responds |
| Without the glove | Nothing | Touch phrase boards, pain scale, keyboard, switch scanning |
| Try before building | Need the hardware | **Built-in demo glove** with realistic noise and tremor |
| Data | Often cloud-processed | **On-device**. Nothing uploaded. |

## Screenshots

| Start | Calibrate | Teach a sign | Record |
|:---:|:---:|:---:|:---:|
| <img src="docs/images/01-welcome.png" width="190" alt="Start screen inviting the user to connect the glove or use the demo glove" /> | <img src="docs/images/03-calibrate.png" width="190" alt="Calibration result showing all five fingers detected" /> | <img src="docs/images/04-teach-menu.png" width="190" alt="Teach a sign menu with suggested signs: Yes, No, Help, pain, water" /> | <img src="docs/images/05-record.png" width="190" alt="Recording a sign: four green check marks for four attempts" /> |
| **Translate** | **Sign library** | **Emergency** | **Touch board** |
| <img src="docs/images/02-translate.png" width="190" alt="Translate screen showing a recognised sign" /> | <img src="docs/images/06-signs.png" width="190" alt="Sign library with self-test scores" /> | <img src="docs/images/08-alarm.png" width="190" alt="Emergency alarm screen" /> | <img src="docs/images/07-board.png" width="190" alt="Touch phrase board with hospital needs" /> |

All screenshots were taken from the running app using the built-in demo glove.

## Architecture

```mermaid
flowchart LR
  subgraph Glove["🧤 Glove (XIAO ESP32-S3)"]
    F["5 × flex sensors"] --> MCU
    IMU["MPU-6050<br/>accel + gyro"] --> MCU
    MCU["Firmware<br/>samples at 50 Hz"]
    MOT["Vibration motor"]
  end

  MCU -- "BLE notify<br/>20-byte frames" --> GP
  GP -- "BUZZ ms" --> MOT

  subgraph App["📱 GestureTalk web app (on-device)"]
    GP["useGlove<br/>BLE or demo glove"] --> SEG["Segmenter<br/>finds each sign"]
    SEG --> REC["Recognizer<br/>DTW nearest neighbour<br/>+ rejection"]
    PROF[("Profile<br/>calibration + signs")] --> SEG
    PROF --> REC
    REC --> TR["Translator<br/>sentence · actions"]
    TR --> OUT["🔊 Speech<br/>🪧 Large text<br/>🚨 Alarm<br/>🕘 History"]
    TR -. "learn from use" .-> PROF
  end
```

The glove only **measures**; all learning happens in the app. A person's signs can be taught, improved and backed up without reflashing, one glove can serve several patients, and recognition improves with app updates.

### 3D glove view

The Translate and Teach screens show a 3D sensor glove that mirrors the live finger bends and wrist turn: a knitted glove with a flex-sensor pocket on each finger, fingertip pads, a ribbed cuff and the electronics pod. It is drawn with [three.js](https://threejs.org/) from a rigged hand model and textures generated in the browser, so nothing is fetched from another site. Bends come from the same calibrated features the recognizer uses and are smoothed by a critically damped spring; the wrist follows the glove's accelerometer, or the palm direction in camera hand mode. The mapping is pure, unit-tested code in [`app/lib/glove3d/`](app/lib/glove3d/). The camera fits itself to the hand's bounds every frame, so the hand stays centred with the cuff fully in view at any pose, wrist angle or window shape.

3D loads only when shown and starts by itself only with WebGL2 on a real GPU and without the system's "reduce motion" setting. It switches back to the 2D sensor bars if frames come too slowly or WebGL fails, and a **2D / 3D** switch lets the person choose (remembered on the device). Face camera mode always uses the bars.

## Camera input (no glove needed)

The glove is the best input for bedside use, but nobody should have to wait for hardware to start. Open the glove sheet (the pill at the top) and pick one of the camera options. The phone or laptop camera then acts as a **virtual glove**.

- **Hand shapes.** [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) finds 21 points on the hand. How far each finger is bent becomes that finger's flex channel, the direction the palm faces becomes the accelerometer, and how fast the palm turns becomes the gyroscope.
- **Face and eyes.** For people who cannot move their hands at all (late ALS, locked-in, high spinal injury). Left blink, right blink, eyebrow raise, mouth open and smile fill the five channels; head direction and head-turn speed fill the motion channels. Each person teaches their own movements, so a slow double blink or a small nod can mean "yes".

Either way, the camera output is converted into exactly the same frame the glove sends over Bluetooth (5 channels in millivolts, accel, gyro) and resampled from ~30 fps to the glove's 50 Hz ([`app/lib/camera.ts`](app/lib/camera.ts)). Calibration, sign teaching, the segmenter and the DTW recognizer run unchanged, and so do the Translate screen, the boards and the emergency alarm. The sheet shows a small mirrored preview and whether a hand or face is in view.

### Signing with the camera, step by step

1. **Light and distance.** Face a window or a lamp. Hold the hand about an arm's length away, palm to the camera, so the whole hand fits. The light under the picture turns green when the hand is framed well, and says what to change when it isn't (too dark, too far, too close, near the edge).
2. **Calibrate with the camera on.** On **Signs**, press **Calibrate camera**: relax the hand (the faint open-hand guide shows how), then make a gentle fist.
3. **Teach each sign 4 times with the camera.** Signs taught with the glove don't carry over, because the camera reads bends differently; the app says so if the active person's signs were taught with another input. The record screen shows a faint guide of the shape for Yes (thumb up), No (open hand) and Help (fist).
4. **Sign on Talk.** Make the shape and hold it still until the bar fills. While you sign, the camera shows **Looks like "Yes" · 70%**, the live best match. When it is taken, it says **Got it. Relax your hand to sign again**: relax the hand (or drop it out of view) before the next sign.
5. **Practise.** Turn on **Practice** on Talk to try signs and see the score, without adding to the sentence or speaking.

Camera tracking jitters, and unfiltered it looks like constant movement, so a held sign never counts. The hand points are smoothed with a One Euro filter, slow palm turning below 45°/s is treated as none, the first moments after the hand comes into view are ignored, and the reader starts clean whenever the hand leaves the picture.

**Everything runs on the device.** The MediaPipe runtime and both models are served by the app itself (`public/models`, and `public/mediapipe`, copied from `node_modules` on `npm install`). No video, image or landmark ever leaves the browser, and nothing is recorded; only the taught signs are kept, as they are for the glove.

## Look to choose (eye pointing)

For people who can move their eyes but little else, the face camera can also act as a **pointer**. Turn on the camera in face mode, then tap **Look to choose** in the glove sheet (or in Settings). It works on every screen: phrase boards, pain scale, keyboard and tabs.

1. **Calibrate (about 15 s).** 9 dots (or 5, for someone who tires easily) appear one at a time. The person looks at each until it shrinks. The app reports the fit as good, fair or poor.
2. **Point.** MediaPipe's face mesh includes the iris centres (points 468 and 473). For each eye the app measures where the iris sits between the eye corners, averages both eyes, and adds head yaw and pitch. A ridge-regularised least-squares affine fit maps these to the screen, so head movement learned during calibration is part of the model, and someone who points with their head rather than their eyes is learned too.
3. **Smooth and snap.** A 3-frame median drops one-frame tracking glitches, then a One Euro filter keeps the pointer steady when the eyes rest and quick when they jump. The pointer then snaps to the nearest large button, with a little stickiness so the highlight doesn't flicker between neighbours. Webcam-grade accuracy is enough because the targets are big.
   Up/down is the weak axis for the iris, so calibration also learns how far to trust MediaPipe's eyeLook scores (eyeLookUp/Down/In/Out) and blends them in, per axis, by how noisy each reading was at the dots; scores that don't follow the eye are left out. When one eye looks smaller in the picture (head turned), it counts less. If the camera, screen or bed moves later, **Re-centre** on the pointer bar shows one dot for about 2 s and lines the pointer up again without a full calibration.
4. **Choose.** Either keep looking (a ring fills in 0.6–1.5 s, configurable) or close the eyes deliberately for at least 0.6 s. Normal blinks (0.1–0.4 s) and resting with the eyes shut are ignored. A chosen button must be looked away from before it can fire again, so staring doesn't repeat a phrase. Emergency buttons need 1.5× the dwell time.

The maths is dependency-free and unit-tested in [`app/lib/gaze.ts`](app/lib/gaze.ts); the overlay is [`app/components/GazeLayer.tsx`](app/components/GazeLayer.tsx). It runs on a phone's front camera with the same on-device model as the face channels, with no GPU or WebGPU needed.

> **Not yet tested on real devices or with patients.** The calibration, smoothing, snapping, dwell and blink logic are unit-tested with synthetic data. Accuracy depends on the camera, light and distance; expect to use it with the large phrase-board buttons rather than the letter keyboard.

## Languages and voices

The touch boards, pain scale, quick answers and starter signs are in **English, हिन्दी (Hindi) and தமிழ் (Tamil)**. Pick the language in **Settings**.

Speech uses the voices already on the phone or laptop (the browser's `speechSynthesis`), so it works offline when the voice is installed. The app picks, in order: the voice chosen in Settings, an Indian-locale voice (`en-IN`, `hi-IN`, `ta-IN`), any voice of that language, preferring on-device voices over online ones. Settings shows which voice will speak, whether it is on the device, and warns when the device has no voice for the language (for example how to add Tamil on Android: Settings → Text-to-speech → Speech Services by Google → install Tamil). The message is always shown in large text as well, so nothing depends on the voice alone.

> **Tamil wording needs a native speaker's check.** The Tamil phrases were written for this project and have not yet been reviewed by a native speaker or a Tamil-speaking clinician. Please open an issue with corrections. Some app chrome (settings, sign teaching) is still English in Tamil mode.

## Carer asks: suggested replies

Most bedside talk is the doctor or nurse asking and the patient answering. Turn on **Carer asks** in Settings and a panel appears on the Translate and Board screens. The carer taps **Hear the carer** and speaks (or types the question), and the patient gets **three large answers** to pick with one tap, a glance (Look to choose), a blink, a switch or a glove sign.

- **Offline and instant, on any phone.** [`app/lib/replies.ts`](app/lib/replies.ts) recognises what the question is about (pain, how bad, where, breathing, water, food, toilet, sleep, temperature, family, how they feel, what they need, any yes/no question) in English, Hindi and Tamil, in script or romanised, and answers from the board vocabulary in the patient's language. "How bad is the pain out of 10?" gives *A little pain (2/10) · Bad pain (6/10) · Very bad pain (8/10)* plus a link to the full pain board. Words the patient has used before come first.
- **Statements, not bare yes/no, where it matters.** "Is it hard to breathe?" gives *I'm breathing fine · A little hard to breathe · I can't breathe well*, because "yes" to a negatively worded question is easy to misread.
- **Speech-to-text is the browser's.** The app uses the Web Speech API and says, before listening, where the audio goes: on the device where the browser supports it (Chrome 139+ can download an on-device model per language, offered as a button), otherwise the browser's online speech service (Google, in Chrome). It is off by default, starts only when pressed, and typing the question always works offline.
- **Optional smart replies.** If the local Ollama server is set up (the same one as the keyboard's sentence suggestions), up to three extra AI-written replies are added under the offline ones when they arrive. They never delay or replace the offline replies.

> On-device Whisper (transformers.js) and a browser-side LLM (WebLLM) were considered but not added yet: both need a large model download from the internet on first use and WebGPU or a fast laptop for the LLM, which conflicts with "works offline on a phone". They remain on the roadmap as opt-in extras.

## How recognition works

```mermaid
flowchart TD
  A["Raw frame<br/>5 flex mV · accel · gyro"] --> B["Features (9)<br/>bend 0..1 per finger · gravity direction · rotation speed"]
  B --> C["Low-pass filter<br/>tremor ≠ movement"]
  C --> D{"Hand left<br/>its rest pose?"}
  D -- no --> C
  D -- yes --> E{"Held still<br/>or back at rest?"}
  E -- "still" --> F["Segment: shape sign"]
  E -- "rest" --> G["Segment: movement sign"]
  F --> H["Resample to 24 frames"]
  G --> H
  H --> I["DTW distance to every<br/>recorded example"]
  I --> J{"Within this sign's<br/>own limit?"}
  J -- yes --> K["✓ Recognised + confidence<br/>vibrate · speak / add word"]
  J -- no --> L["✗ Not recognised<br/>short tick · never guess"]
```

- **Personal calibration** maps each finger to 0 (relaxed) … 1 (fullest comfortable bend). This works whichever way the sensor voltage moves, and it ignores fingers whose range is under 120 mV.
- **Segmentation** waits for the hand to leave the rest pose. The sign ends when the hand holds still (~0.35 s) or returns to rest. One held sign fires exactly once.
- **Matching** uses [dynamic time warping](https://en.wikipedia.org/wiki/Dynamic_time_warping) with a Sakoe–Chiba band, weighting finger bend over orientation over motion. It handles signs made faster or slower than when they were taught.
- **Rejection limits** are set per sign from how consistent that person's own examples are. A person with tremor gets wider limits automatically, and the global strictness setting can shift them.
- **Self-test** runs leave-one-out on every example. It shows which signs need more practice and which ones get confused.
- **Ability drift.** With ALS, MS or after a stroke, movement changes over weeks. Each recognition (and each near miss) is logged as how close it came to the sign's own limit, kept only as daily counts and sums per sign for 60 days ([`app/lib/drift.ts`](app/lib/drift.ts)). The Signs screen shows a 14-day chart per sign, and when a sign is drifting towards being refused (a rising least-squares trend, most recent tries near the limit, or many recent refusals) it says *"Getting harder to make"* and offers to re-record it the way the person makes it now, before it starts failing.

The whole recognizer is under 300 lines of dependency-free TypeScript ([`app/lib/recognizer.ts`](app/lib/recognizer.ts)) and takes about 2 ms per sign.

## Performance

Measured with `npm run benchmark` ([`scripts/benchmark.bench.ts`](scripts/benchmark.bench.ts)). Setup: 7 taught signs, 4 training examples each, 15 test performances per sign. An 8th, untaught sign checks that unknown movements are rejected. Raw results: [`docs/benchmark.json`](docs/benchmark.json).

| Hand condition | Trials | Correct | **Wrong sign** | Not recognised (retry) | Untaught sign rejected | Time / sign |
|---|---:|---:|---:|---:|---:|---:|
| Steady | 105 | 100 % | **0 %** | 0 % | 100 % | 1.8 ms |
| Mild tremor | 105 | 90.5 % | **0 %** | 9.5 % | 100 % | 1.9 ms |
| Strong tremor | 100 | 97 % | **0 %** | 3 % | 100 % | 1.8 ms |

When it is unsure, GestureTalk asks for a retry rather than saying the wrong thing. In a hospital, a missed "yes" is an inconvenience, but a false "yes" can be harm.

> **These numbers come from the simulated demo glove** (realistic sensor noise and adjustable tremor), not from patients. They show the pipeline behaves as designed. Real-world accuracy has to be measured in supervised trials with real users. The tremor results vary a little between runs because the simulation is random.

### Team accuracy (real people)

Each teammate runs **Settings › Check accuracy** on a laptop webcam (about 5 minutes) and downloads the session file; **Team results** on the same screen, or `npm run pool:accuracy -- files...`, pools them into one result with 95% ranges, a per-person spread and a leave-one-person-out check of the false-yes limit. How to run it and what may be claimed: [`docs/TEAM_ACCURACY_TEST.md`](docs/TEAM_ACCURACY_TEST.md). No pooled numbers are published here until the team has run it; the result goes to `docs/accuracy-team.json`.

### Robustness on synthetic hands

> **SYNTHETIC hands, not people and not patients.** Public real-hand datasets could not be downloaded for this run, so these numbers come from a hand model. They compare rule versions and find weak spots; they are not clinical accuracy.

`npm run benchmark:synth` ([`scripts/benchmark-synth.bench.ts`](scripts/benchmark-synth.bench.ts), fixed seeds, raw results in [`docs/benchmark-synthetic.json`](docs/benchmark-synthetic.json)) checks the 11 built-in camera signs. [`app/lib/synthHand.ts`](app/lib/synthHand.ts) builds 21 MediaPipe-order hand points by forward kinematics, with a flexion angle at every joint and random hand proportions (fingers and thumb ±15%, palm width ±15%). Each hand is a left or right hand, in one of five picture shapes, at a random size and distance. The conditions add in-plane roll ±45°, yaw and pitch ±40°, landmark noise (sd 0.002, 0.005 and 0.010 of the picture height), weak fingers that reach only 50-100% of their bend, and 1-3 occluded points. Stream conditions add 4-6 Hz tremor and run 2.5 s of frames through the app's own hold-and-steady detector. Should-refuse hands are random resting hands, hands half-way between two signs, and slow changes from one sign to another.

There are 500 hands per sign and 500 per refusal kind in each condition, measured on the **TEST** people (seed B). Nine thresholds were each moved one step, chosen on separate **TUNE** people (seed A) only. A change was kept only if it raised no false accept or wrong sign and the drawn guide shapes still read right. Brackets are Wilson 95% intervals.

| Condition (TEST split) | Rules | Correct sign | **Wrong sign** | Resting hand given a sign | Half-way hand read as a third sign |
|---|---|---:|---:|---:|---:|
| Clean (random hands, front view) | hand-set (live) | 97.6% [97.2, 98.0] | 0.8% [0.6, 1.1] | 5.4% [3.7, 7.7] | 10.8% [8.4, 13.8] |
| | **tuned (candidate)** | **99.7% [99.5, 99.8]** | **0.0% [0.0, 0.1]** | **0.6% [0.2, 1.7]** | **2.8% [1.7, 4.6]** |
| Realistic + mild tremor, held 2.5 s (hardest) | hand-set (live) | 75.9% [74.8, 77.0] | 4.3% [3.8, 4.9] | 14.6% [11.8, 18.0] | 6.6% [4.7, 9.1] |
| | **tuned (candidate)** | **73.9% [72.7, 75.0]** | **3.3% [2.9, 3.8]** | **5.0% [3.4, 7.3]** | **2.4% [1.4, 4.1]** |

The realistic condition combines rotation, noise 0.004, weak fingers and 30% occluded hands. Its tuning traded about 2 points of correct signs for a quarter fewer wrong signs and two-thirds fewer resting hands given a sign. Weak spots that remain under rotation and weakness: a little-finger sign read as "call the nurse" (about 22%), a weak "food" sign (36% correct, mostly refused), and a turned fist that is now refused more often. Synthetic hands have no real skin, lighting, blur, tracker errors, contractures or spasticity, so real-world accuracy still has to be measured with real people. The app keeps the hand-set thresholds (`DEFAULT_RULES`) until the team accuracy test on real webcams confirms the tuned ones (`SYNTH_TUNED_RULES`).

## The glove (hardware)

<p align="center"><img src="hardware/glove/schematic.svg" width="820" alt="Schematic: five flex-sensor voltage dividers into ADC pins of a XIAO ESP32-S3, MPU-6050 on I2C, NPN-driven vibration motor, calibration button, Li-Po battery with switch and battery-sense divider" /></p>

| Part | Qty | Approx. ₹ |
|---|---:|---:|
| Seeed XIAO ESP32-S3 (BLE 5, Li-Po charger) | 1 | 900 |
| Flex sensor 2.2" | 5 | 1,750 |
| MPU-6050 (GY-521) | 1 | 150 |
| Coin vibration motor + 2N2222A + 1N4148 | 1 | 70 |
| 3.7 V 500 mAh Li-Po with protection | 1 | 350 |
| Resistors, capacitors, switch, button, wire, enclosure | — | 450 |
| Latex-free stretch gloves (2, so one can be washed) | 2 | 200 |
| **Total** | | **≈ ₹4,000 (≈ US$50)** |

```mermaid
flowchart LR
  subgraph Hand["Back of hand"]
    T["Thumb flex"] --- I["Index flex"] --- M["Middle flex"] --- R["Ring flex"] --- P["Pinky flex"]
    IMU2["MPU-6050<br/>(Y arrow → thumb)"]
  end
  Hand -- "7-pin detachable cable" --> Pod["Wrist pod<br/>XIAO · battery · motor · button<br/>on Velcro strap"]
```

The full guide is in **[hardware/glove/README.md](hardware/glove/README.md)**: wiring table, 6-step build workflow, firmware flashing, 3D-printable pod ([`enclosure.scad`](hardware/glove/enclosure.scad)), bedside checklist, safety and troubleshooting.

**BLE protocol:** service `6e7a0001-…`, with a frame characteristic (20 bytes at 50 Hz: `uint16[5]` flex mV · `int16[3]` accel milli-g · `int8[3]` gyro °/s÷8 · button + sequence), battery %, and a `BUZZ <ms>` command. Any hardware that streams this format works with the app.

## Getting started

```bash
git clone https://github.com/mahak867/gesture-communication-app.git
```
```bash
cd gesture-communication-app
```
```bash
npm install
```
```bash
npm run dev
```

Open http://localhost:3000, then tap **Guided tour** (or open http://localhost:3000/?tour=1) for the [guided demo (under 4 minutes)](#guided-demo-under-4-minutes-no-hardware), or do it yourself:

1. Tap **Connect glove → Try the demo glove**. (Use Chrome or Edge for a real glove: they support Web Bluetooth.)
2. Go to **Signs → Calibrate glove**, then **Teach a sign**. Use the demo hand-shape buttons to perform signs.
3. Go back to **Translate** and sign.

Optional: local AI sentence suggestions on the keyboard need [Ollama](https://ollama.com). Copy `.env.example` to `.env.local` and turn it on in **Settings**. When the server can't reach an Ollama instance (for example on a public host), the app hides the option and says why.

### Public demo deploy

The app needs no keys or database, so a demo deploy is a plain Next.js deploy (Vercel works as is). Set `NEXT_PUBLIC_DEMO_MODE=1` to show a banner that says the glove is simulated and to offer the guided demo from every visit. Leave `OLLAMA_URL` unset there; AI suggestions switch themselves off.

## Project structure

```
app/
├── lib/                    Pure, unit-tested logic
│   ├── translate.ts        What a recognised sign does (words, actions, navigation)
│   ├── sensors.ts          BLE frame format, calibration, feature extraction
│   ├── recognizer.ts       Segmenter, DTW, classification, self-test
│   ├── profiles.ts         People, signs, starter vocabulary, validation
│   ├── simulator.ts        Demo glove (hand shapes, noise, tremor)
│   ├── vocab.ts            Touch-board phrases (English / हिन्दी / தமிழ்), pain scale
│   ├── speech.ts           Voice choice (Indian-locale, on-device first), alarm
│   ├── replies.ts          Carer's question → intent → three replies (en / hi / ta)
│   ├── listen.ts           Web Speech API helpers: on-device check, results, errors
│   ├── drift.ts            Ability drift: per-sign daily closeness log and trend
│   ├── camera.ts           Camera hand/face landmarks → glove frames
│   ├── gaze.ts             Eye pointing: iris ratio, calibration fit, One Euro, snapping, dwell, blink
│   ├── tour.ts             Guided demo: steps, navigation, scripted glove / eye / drift data
│   ├── glove3d/            3D glove: bend/wrist mapping, spring, knit texture, mesh smoothing, scene
│   └── prediction.ts       Offline word prediction for the keyboard
├── hooks/
│   ├── useGlove.tsx        Web Bluetooth + demo glove, auto-reconnect
│   ├── useProfiles.tsx     Profiles, signs, backup/restore
│   ├── useTranslator.tsx   Recognition → sentence, actions, learn-from-use
│   └── useSegments.ts      Shared frame → segment pipeline
├── components/             Translate, Signs, RecordSign, Calibrate, Board, Tour, Icon, …
└── api/suggest/            Optional local-AI sentence suggestions
hardware/glove/             Build guide, schematic, firmware, enclosure
scripts/benchmark.bench.ts  Recognition benchmark → docs/benchmark.json
scripts/e2e.cjs             End-to-end browser test with the demo glove
hardware/glove/firmware/test/  Firmware host tests, stub headers, golden vectors
docs/images/                Screenshots
```

## Testing

```bash
npm test
```
```bash
npm run test:firmware
```
```bash
npm run e2e
```
```bash
npm run benchmark
```

| Suite | What it proves |
|---|---|
| **243 unit tests** (Vitest) | Hand-camera signing end to end (jittery landmarks through smoothing, calibration, teaching and recognition, and a clean restart when the hand leaves view), framing help states, which input signs were taught with, segmentation (one segment per sign, silence at rest), few-shot recognition of every taught sign, thumb up vs down by orientation, rejection of untaught signs (and naming the nearest sign so the screen can explain the refusal), leave-one-out accuracy, the guided demo (step navigation, scripted signs recognised or refused by the real recognizer, simulated gaze calibration, dwell and blink, carer replies, sample drift), eye pointing, carer replies in three languages, ability drift, voice choice, AI-suggestion availability detection, sentence and action logic, learn-from-use rules, calibration with paralysed or broken fingers, profile validation for imported files, word prediction (including Hindi), 3D glove pose mapping and camera framing (whole hand in frame and centred at every aspect, no zoom pumping), phrase tiles filling the message bar, re-recording a sign replacing its examples and restarting its drift trend, the camera video staying in the page |
| **Firmware host tests** (g++) | Frame packing, sensor unit conversions, battery %, `BUZZ` command parsing, sensor-fault detection. The full sketch is also compiled with `-Wall -Werror` against stand-in Arduino/BLE headers |
| **Firmware ↔ app compatibility** | Byte sequences produced by the firmware's own C++ packing code must decode identically in the app's TypeScript, and re-encode byte-for-byte |
| **84 end-to-end checks** (Chromium) | The guided demo (`?tour=1`) walked end to end in a fresh browser: all 8 steps play, Back / arrow keys / Esc work, no camera or microphone request, settings and person restored. Then the real app with the demo glove: calibrate → teach 5 signs → translate → reject an unknown sign → emergency alarm and acknowledge → phrase tile into the message bar, Speak, Show and Flip → History in Tamil → Help in one tap from all five screens, none wider than the phone → history → hands-free board navigation → axe accessibility scan (WCAG 2 A/AA, no serious or critical issues), with zero console errors. Last, with Chromium's fake camera: the hand camera keeps running after the glove sheet is closed, and disconnecting removes it |

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs all four on every push: type-check, lint, unit tests, build, firmware tests (including a check that the reference vectors are up to date), and the end-to-end run.

> The firmware has been compiled against stand-in headers, not yet with the real ESP32 toolchain. Build it once in the Arduino IDE before first use (see the hardware guide).

## Privacy and safety

- **On-device:** glove data, camera video, recordings and history never leave the device. There is no account, no analytics and no cloud. The one exception is opt-in: **Hear the carer** uses the browser's speech recognition, which on some browsers (Chrome without an on-device model) sends the carer's audio to the browser maker's service. The app says which applies before it listens, and typing the question avoids it.
- **Offline:** installable as an app (PWA). After the first load it works without internet.
- **Not a medical device:** use it alongside the hospital's nurse-call system, never instead of it. Remove the glove before MRI or defibrillation. The hardware guide has the full hygiene and safety checklist.

## For hospitals

Drafts by the team for a hospital's review before any use with patients. None of them claims approval, certification or clinical validity.

- [Risk file](docs/RISK_FILE.md): hazards (missed HELP, wrong "yes", wrong sign, battery or camera failure, privacy, over-reliance, false screen or pain cue), the controls built into the app, and what is left for the ward.
- [Regulatory path in India](docs/REGULATORY.md): CDSCO Medical Devices Rules 2017 and its medical device software guidance, the likely risk class, and the steps.
- [Pilot study protocol](docs/CLINICAL_STUDY.md): one ICU and one stroke ward, consent, outcomes and data handling.
- [Deployment](docs/DEPLOYMENT.md): devices, offline install, setup, training and support for a ward.

## Roadmap

- [ ] Supervised trials with ALS and stroke patients and their speech-language therapists
- [ ] Two-glove signing
- [ ] Fabric (Velostat) sensors to bring the glove under ₹1,000
- [x] Tamil touch boards and voice (wording awaits a native speaker's check)
- [ ] More languages for the touch boards (Bengali, Marathi, Telugu…)
- [ ] Opt-in on-device Whisper for carer speech where the browser has no on-device recogniser
- [ ] Opt-in, anonymised dataset of accessible signs to give new users a head start
- [ ] Custom PCB

## Acknowledgements

Eye pointing borrows ideas (no code) from [Project Iris](https://github.com/shawnsony07/iris) (MediaPipe iris ratio, least-squares affine calibration, snapping to buttons, a dwell ring) and [OptiKey](https://github.com/OptiKey/OptiKey) (dwell lock-on and re-arm). Smoothing is the [One Euro filter](https://gery.casiez.net/1euro/) (Casiez, Roussel & Vogel, CHI 2012); the eye-aspect-ratio blink fallback is from Soukupová & Čech (2016).

Prior work that shaped this project: [SignSpeak](https://arxiv.org/html/2407.12020v2) (open flex-glove dataset and time-series models), [Cboard](https://www.cboard.io/) and [AsTeRICS Grid](https://github.com/asterics/AsTeRICS-Grid) (open-source AAC), and the [Deaf community's critique](https://www.kqed.org/futureofyou/165394/invention-translates-sign-language-into-speech-some-in-deaf-community-unimpressed) of sign gloves built without their input. That critique is why GestureTalk is built around what each user can do, rather than a fixed language.

### Third-party assets

- **3D hand model:** the "generic-hand" glTF from [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles) (npm `@webxr-input-profiles/assets` 1.0.20), MIT licence, © 2019 Amazon. Copied unmodified to [`public/models/glove/`](public/models/glove/) with its licence; it is re-dressed as a glove at runtime.
- **three.js** (MIT) for rendering, including its `RoomEnvironment` studio lighting, `GLTFLoader` and `RoundedBoxGeometry`.
- The flex-to-finger mapping was checked against [OpenGloves](https://github.com/LucidVR/opengloves-driver) (LucidVR, MIT), which turns each finger's curl into joint rotations by blending between an open and a closed pose per joint and applies splay only at the knuckle, and against Gill003's [Smart Sign Language Translator Glove](https://github.com/Gill003/Smart-Sign-Language-Translator-Glove) (three.js hand driven by ESP32 flex and orientation data; no licence, so nothing was taken from it). GestureTalk's mapping already spreads each bend over the joints, calibrates per finger from the person's relaxed and bent hand and smooths with a spring, so no code was copied from either.
- **Fonts (SIL Open Font License 1.1), self-hosted through Fontsource so the app works offline:** [Anek Latin, Anek Tamil and Anek Devanagari](https://github.com/EkType/Anek) (Ek Type) for headings and phrases, [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk) (Alfredo Marco Pradil) for the interface, and [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) (JetBrains) for numbers. Packages: `@fontsource-variable/anek-latin`, `anek-tamil`, `anek-devanagari`, `hanken-grotesk` and `jetbrains-mono`.
- The knit textures are generated in code ([`app/lib/glove3d/knit.ts`](app/lib/glove3d/knit.ts)); there are no image files.

## License

[MIT](LICENSE) © mahak867
