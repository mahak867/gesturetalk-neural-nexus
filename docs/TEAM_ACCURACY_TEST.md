# Team accuracy test

One page for the five of us: each person runs the in-app accuracy test twice on a laptop webcam, sends the two files, and one person pools them into a single, measured, multi-person result. Everything quoted afterwards must come from the pooled file.

## Before you start (once, 5 minutes)

- Open GestureTalk in Chrome or Edge on your laptop. Use the same build for everyone (the file records the app version).
- On the **Talk** screen, connect the **hand camera**.
- Teach the **same signs with the same words** as everyone else, so they pool as one sign: **Water, Pain, Yes, No, Help**, 3 examples each (Signs screen). The built-in hand signs are tested too and pool automatically.

## Run the test (about 5 minutes each time)

1. **Settings › Check accuracy.**
2. **Tester label:** your team label, e.g. `Tester 2`. Keep the same label for both runs. Never a patient's name, and not your own full name.
3. **Condition:** pick one.
4. Keep all signs selected, choose **3 tries per sign** (everyone the same), and keep the **non-sign turns** (3 "do nothing", 3 "random movement") switched on. The screen shows the number of turns and about how many minutes.
5. Press **Start test** and follow the prompts. Use **Skip** only when something went wrong that was not the app's fault (you looked away, someone walked in); skips are counted and reported.
6. At the end press **Download JSON**.

Do it twice:

| Run | Condition | How |
|---|---|---|
| 1 | **Good light** | Face a window or lamp, hand 40–70 cm from the webcam, whole hand in frame. |
| 2 | **One harder condition** | **Dim light** (room lights off, screen only) **or** **Weaker hand** (your non-dominant hand). Pick one and say which. |

The file name already carries your label and condition, e.g. `gesturetalk-accuracy-tester-2-dim-light-2026-12-20-10-30.json`. Don't rename it. Send both files to the team folder or chat.

What is in a file: each turn's prompt, the app's answer, the top-3 candidates, the time to answer, and numeric match scores for the false-yes check; your tester label, condition, input type, a coarse device label (e.g. "Chrome 131 on Windows"), the app version and the date. **No video, no images and no hand movement data** leave the device.

## Pool the results

Either in the app: **Settings › Check accuracy › Team results › Choose test files**, select all files, then **Download pooled JSON**.

Or on the command line:

```
npm run pool:accuracy -- path/to/gesturetalk-accuracy-*.json
```

This writes `docs/accuracy-team.json` and prints a markdown summary. Both ways use the same code (`app/lib/pooled.ts`).

Files are checked first. These are **left out, with the reason printed**: malformed files, simulated (demo glove) runs, sessions with more than one person, files without a tester label, and duplicates (the same session sent twice). Runs with the same tester label (any letter case) count as one person.

**Pool every real run you did.** Don't drop a run because it looks bad; if a run was broken, say so next to the result instead.

## What the pooled result gives

- Overall **top-1** and **top-3** accuracy, **false accepts** on "do nothing" and on "random movement" turns, the **median time** to a correct answer, and a pooled **confusion table**. Each rate has a 95% Wilson range.
- **Per person**, **per sign**, **per condition** and **per input** rows, and the **person spread** (lowest, median, highest person), so one good tester cannot hide the others.
- **False-yes limit, leave one person out:** for each person, the limit is calibrated on everyone else's turns and tested on that person's turns. It reports how often the right sign was in the set (target at least 1 − α) and how often a wrong sign or a non-sign would have been added (target at most α). This is the honest cross-person check of the guarantee. It covers taught signs only, and a person is skipped when the others' turns are too few to calibrate (19 sign turns are needed for the 5% limit).

## What we may claim

Quote the pooled summary as it is, or with fewer words, keeping all of: number of **people**, **sessions** and **tries**, the **95% range**, the **lowest-to-highest person**, the input (laptop webcam, hand camera) and the conditions. For example, filled in from the file only:

> Tested on N healthy team members (M sessions, laptop webcams, good light and one harder condition): K of T sign tries recognised correctly (X%; 95% range L–H); per person from A% to B%. Non-signs wrongly accepted: F of G.

Do **not** claim:

- accuracy **for patients**, clinical accuracy or validation: these are healthy teammates, not patients;
- a number that is **not in the pooled file**, or a rate without its sample size;
- the false-yes guarantee **across people** unless the leave-one-person-out rows meet the target; otherwise report what they show;
- results from the **simulated demo glove** as people's results.

The 95% ranges treat every try as independent. Tries from the same person are not, so with five people the person spread is the more honest picture of how it will vary between users.
