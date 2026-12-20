// End-to-end test of the real app in Chromium, driven by the built-in demo glove.
//   npm run build && npm start &   then   npm run e2e   (E2E_URL defaults to http://localhost:3000)
// Covers: the 9-step guided demo (?tour=1) end to end, with no camera or microphone request →
// demo glove → calibrate → teach signs → translate → reject unknown →
// emergency alarm → phrase board → message bar → Speak / Show / Flip → History in Tamil →
// Help from every screen → hands-free board navigation → accessibility
// (axe, WCAG 2 A/AA, serious and critical issues) with zero console errors → the camera keeps
// running after the glove sheet closes (fake camera).
// CommonJS on purpose: resolves a globally installed Playwright as well as a local one.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { chromium, devices } = require('playwright');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { default: AxeBuilder } = require('@axe-core/playwright');

const URL = process.env.E2E_URL || 'http://localhost:3000';
const failures = [];
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failures.push(msg); };

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const btn = (name) => page.getByRole('button', { name });
  const perform = async (shape, wait = 2100) => { await btn(`Perform ${shape}`).click(); await page.waitForTimeout(wait); };
  const lastStatus = () => page.locator('[role=status]').first().innerText().catch(() => '');

  const axe = async (where, p = page) => {
    await p.waitForTimeout(400); // let the 200 ms screen fade finish, or colours are measured half-faded
    const r = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    check(bad.length === 0, `accessibility (${where})${bad.length ? ': ' + bad.map((v) => `${v.id} ×${v.nodes.length}`).join(', ') : ''}`);
    for (const v of bad) for (const n of v.nodes) console.log(`    ${v.id}: ${n.target.join(' ')} — ${n.failureSummary.replace(/\s+/g, ' ')}`);
  };
  // The page must never be wider than the phone: sideways overflow breaks the fixed tab bar.
  const noOverflow = async (where) => {
    const r = await page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      const wide = [...document.querySelectorAll('body *')]
        .filter((el) => el.getBoundingClientRect().right > w + 1)
        .slice(0, 5)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 3).join('.')} (${Math.round(el.getBoundingClientRect().right)}px)`);
      return { w, sw: document.documentElement.scrollWidth, wide };
    });
    check(r.sw <= r.w, `no sideways overflow on ${where}${r.sw > r.w ? `: ${r.sw}px > ${r.w}px; ${r.wide.join(', ')}` : ''}`);
  };

  await walkGuidedDemo(browser, axe);

  await page.goto(URL);
  await axe('first screen');
  check(await btn('Guided tour').isVisible(), 'the guided demo can be started from the first screen');
  await btn('Use demo glove').first().click();
  check(await page.getByText('Demo glove').first().isVisible(), 'demo glove connects');

  await btn('Go to Signs').click();
  await btn('① Calibrate glove').click();
  await btn('Start').click();
  await btn('Save').waitFor({ timeout: 15000 });
  check(await page.getByText('All five fingers move well.').isVisible(), 'calibration detects all five fingers');
  await btn('Save').click();

  const teach = async (choose, shape, custom) => {
    await btn('＋ Teach a sign').click();
    if (custom) {
      await page.getByRole('combobox').selectOption(custom);
      await page.getByRole('button', { name: 'Next: record it' }).click();
    } else {
      await btn(new RegExp(`^${choose}`)).first().click();
    }
    for (let i = 0; i < 4; i++) await perform(shape);
    const label = await page.locator('[aria-label$="recorded"]').getAttribute('aria-label');
    check(label === '4 of 4 recorded', `teach ${choose}: ${label}`);
    await btn('Save').click();
  };
  await teach('Yes', 'Thumb up');
  await teach('No', 'Thumb down');
  await teach('Help', 'Fist');
  await teach('water', 'Point');
  await teach('next', 'Wave', 'next');

  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Talk', exact: true }).click();
  await perform('Thumb up');
  check((await lastStatus()).includes('Yes'), 'thumb up → "Yes"');
  await perform('Thumb down');
  check((await lastStatus()).includes('No'), 'thumb down → "No"');
  await perform('Point');
  check((await page.locator('section[aria-label=Translation] p').first().innerText()) === 'Water', 'point → "water" added to sentence');
  await perform('I-L-Y');
  check((await lastStatus()).includes('not recognised'), 'untaught sign is rejected, not guessed');

  await perform('Fist');
  check(await page.getByRole('alertdialog').isVisible(), 'help sign raises the full-screen alarm');
  await page.getByText('I’m here').click();
  check((await page.getByRole('alertdialog').count()) === 0, 'carer can stop the alarm');

  const history = JSON.parse(await page.evaluate(() => localStorage.getItem('gt.history') || '[]'));
  check(history.map((h) => h.text).join('|').includes('Yes'), 'spoken messages are kept in history');

  // A tapped phrase tile is spoken and shown in the message bar, so Speak and Show act on it.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Boards', exact: true }).click();
  await btn('I want water').click();
  const bar = page.locator('section[aria-label=Message] output');
  check((await bar.innerText()) === 'I want water', 'a tapped phrase appears in the message bar');
  await page.waitForTimeout(500);
  const spokenBefore = JSON.parse(await page.evaluate(() => localStorage.getItem('gt.history') || '[]')).length;
  await btn('Speak message').click();
  await page.waitForTimeout(500); // presses closer than 0.35 s are ignored as tremor
  const spokenAfter = JSON.parse(await page.evaluate(() => localStorage.getItem('gt.history') || '[]'));
  check(spokenAfter.length === spokenBefore + 1 && spokenAfter[0].text === 'I want water', 'Speak says the message bar again');
  await btn('Show message to the other person').click();
  const shown = page.getByRole('dialog', { name: 'Message for the other person' });
  check((await shown.locator('p').innerText()) === 'I want water', 'Show puts the message in big letters');
  await shown.getByRole('button', { name: 'Flip' }).click();
  check((await shown.locator('p').getAttribute('class')).includes('rotate-180'), 'Flip turns the big text round for the person opposite');
  await shown.getByRole('button', { name: 'Close' }).click();

  // History follows the language (Tamil too).
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Language', { exact: true }).selectOption('ta');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'வரலாறு' }).click();
  check(await page.getByText('மீண்டும் சொல்ல ஒரு வரியைத் தொடுங்கள்.').isVisible(), 'History is in Tamil when the app is');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'அமைப்புகள்' }).click();
  await page.getByLabel('Language', { exact: true }).selectOption('en');

  // Help must be one tap away on every screen, not only where the quick answers are.
  for (const screen of ['Talk', 'Signs', 'Boards', 'History', 'Settings']) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: screen, exact: true }).click();
    await noOverflow(screen);
    if (screen === 'Settings') await axe('settings');
    // A pointer has to hold Help for a second, so a brushed screen doesn't call the nurse.
    await btn('Call for help now').click({ delay: 1200 });
    const raised = await page.getByRole('alertdialog').isVisible();
    await page.getByText('I’m here').click();
    check(raised, `Help works in one tap from ${screen}`);
  }

  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Boards', exact: true }).click();
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await perform('Wave');
  const focused = await page.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-scan'));
  check(focused, '"next" sign moves the highlight on the touch board');

  check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  await cameraKeepsRunning();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

// The guided judge demo, in its own fresh browser context: every step plays to the end,
// Back / Next / arrow keys / Esc work, nothing asks for the camera or microphone, and
// ending the tour puts the person, glove and language back as they were.
async function walkGuidedDemo(browser, axeFor) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  await ctx.addInitScript(() => {
    window.__mediaAsks = 0;
    const md = navigator.mediaDevices;
    if (md) md.getUserMedia = () => { window.__mediaAsks++; return Promise.reject(new DOMException('blocked in test', 'NotAllowedError')); };
    for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) {
      const C = window[k];
      if (!C || !C.prototype) continue;
      C.prototype.start = function () { window.__mediaAsks++; };
      // Headless Chromium has no speech engines, and its tab crashed in the Carer asks step,
      // which checks for on-device recognition and speaks Tamil. Answer as a browser without either.
      if (C.available) C.available = async () => 'unavailable';
      if (C.install) C.install = async () => false;
    }
    if (window.speechSynthesis) {
      window.__spoken = [];
      window.speechSynthesis.speak = (u) => { window.__spoken.push(u.text); };
    }
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('crash', () => console.log('    the page crashed'));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const tour = page.getByRole('region', { name: 'Guided tour' });
  const log = () => tour.getByRole('status', { name: 'What the demo did' }).innerText();
  const said = async () => JSON.parse(await page.evaluate(() => localStorage.getItem('gt.history') || '[]')).map((h) => h.text);
  const played = async (n, id, timeout = 45000) => {
    await page.locator(`section[data-step="${id}"] [data-state="done"]`).waitFor({ timeout });
    check(await tour.getByText(`Step ${n} of 9`).isVisible(), `guided demo step ${n} (${id}) plays to the end`);
    const text = await log();
    check(!text.includes('stopped early'), `step ${id} ran without stopping early${text.includes('stopped early') ? ': ' + text : ''}`);
    return text;
  };
  const next = () => tour.getByRole('button', { name: 'Next' }).click();

  await page.goto(URL + '/?tour=1');
  await tour.waitFor({ timeout: 10000 });
  let text = await played(1, 'why');
  check(text.includes('Demo glove connected'), 'step 1 connects the demo glove');
  check(await page.getByRole('button', { name: /^Person: Demo patient/ }).isVisible(), 'step 1 loads the demo patient');
  check(await tour.getByRole('button', { name: 'Back' }).isDisabled(), 'Back is disabled on the first step');
  await axeFor('guided demo', page);

  await next();
  text = await played(2, 'teach');
  check(text.includes('Try 3 of 3 recorded'), 'step 2 records 3 tries of the new sign');
  const selfTest = Number((text.match(/recognised \((\d+)%\)/) || [])[1]);
  check(selfTest >= 66, `step 2 shows the self-test result (${selfTest}%)`);

  await next();
  text = await played(3, 'recognise');
  check(text.includes('Point → “I need water”'), 'step 3 recognises the taught sign');
  check(text.includes('Thumb up → “Yes”'), 'step 3 recognises the pre-taught sign');
  check(text.includes('In-between movement → refused'), 'step 3 refuses the in-between movement instead of guessing');
  check((await said()).includes('I need water'), 'step 3 speaks the recognised phrase');

  await next();
  text = await played(4, 'gaze');
  check(text.includes('Kept looking for 1 s: “I want water” chosen'), 'step 4 chooses by dwell with the scripted gaze');
  check(text.includes('normal 0.2 s blink on “Please move me”: ignored'), 'step 4 ignores a normal blink');
  check(text.includes('0.8 s: “Please move me” chosen'), 'step 4 chooses by a long blink');

  await next();
  text = await played(5, 'carer');
  check(text.includes('Carer typed “Are you in pain?” → “Yes, it hurts” · “No, no pain” · “A little”'), 'step 5 gives three replies to an English question');
  check(text.includes('Carer typed “உங்களுக்கு வலிக்கிறதா?”'), 'step 5 answers a Tamil question');
  const spoken = await said();
  check(spoken.includes('A little') && spoken.includes('ஆம், வலிக்கிறது'), 'step 5 speaks the picked replies');

  await next();
  text = await played(6, 'languages');
  const spoken6 = await said();
  check(spoken6.includes('எனக்குத் தண்ணீர் வேண்டும்') && spoken6.includes('मुझे पानी चाहिए'), 'step 6 speaks from the Tamil and Hindi boards');
  check(await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'बोर्ड' }).isVisible(), 'step 6 switches the app to Hindi');

  await next();
  await played(7, 'drift');
  check(await page.getByText('Getting harder to make').first().isVisible(), 'step 7 flags the drifting sign');
  check(await page.getByRole('button', { name: 'Re-record' }).first().isVisible(), 'step 7 offers Re-record');
  check(await page.getByText('Drift charts show sample data from the guided demo').isVisible(), 'step 7 labels the chart as sample data');

  await page.keyboard.press('ArrowLeft');
  await page.locator('section[data-step="languages"]').waitFor({ timeout: 3000 });
  check(true, 'the left arrow goes back a step');
  await page.keyboard.press('ArrowRight');
  await played(7, 'drift');

  await next();
  text = await played(8, 'nurse', 70000);
  check(/Screen result: “/.test(text), 'step 8 runs the attention check demo to a result');
  check(text.includes('so it asked “Are you in pain?”'), 'step 8 runs the pain cue demo until it asks');
  check(text.includes('pain confirmed'), 'step 8 confirms pain with the scripted long blink');
  check(await page.getByRole('img', { name: 'QR code of the handoff text' }).isVisible(), 'step 8 shows the handoff summary as a QR code');
  check(text.includes('nothing from this demo was saved'), 'step 8 saves nothing to the bedside log');

  await next();
  text = await played(9, 'privacy');
  check(text.includes('never turned on'), 'step 9 reports the camera and microphone stayed off');
  check(await tour.getByRole('button', { name: 'Finish' }).isVisible(), 'the last step offers Finish');

  await page.keyboard.press('Escape');
  check((await tour.count()) === 0, 'Esc ends the guided demo');
  check(await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Boards', exact: true }).isVisible(), 'ending the demo restores English');
  check(!(await page.getByRole('button', { name: /^Person: Demo patient/ }).count()), 'ending the demo removes the demo patient');
  const asks = await page.evaluate(() => window.__mediaAsks);
  check(asks === 0, `the guided demo never asks for the camera or microphone (${asks} requests)`);
  const voiced = await page.evaluate(() => window.__spoken || []);
  check(voiced.includes('A little') && voiced.includes('मुझे पानी चाहिए'), `the guided demo sends its phrases to the voice (${voiced.length} spoken)`);
  check(errors.length === 0, `no console errors in the guided demo${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

// The camera keeps running after the glove sheet closes. Browsers pause a <video> that leaves
// the page, and the preview used to take the tracker's video with it: hand, face and eye
// tracking all stopped the moment the sheet was closed. Uses Chromium's fake camera.
async function cameraKeepsRunning() {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, permissions: ['camera'] });
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.getByRole('button', { name: /^Glove:/ }).click();
  await page.getByRole('button', { name: 'Use camera: hand shapes' }).click();
  await page.getByRole('button', { name: 'Glove: Camera · hand' }).waitFor({ timeout: 60000 });
  await page.getByRole('dialog', { name: 'Glove connection' }).getByRole('button', { name: 'Close' }).click();
  const video = () => page.evaluate(() => {
    const v = document.querySelector('#gt-camera-holder video');
    return v ? { t: v.currentTime, paused: v.paused, inPage: v.isConnected } : null;
  });
  const a = await video();
  await page.waitForTimeout(1500);
  const b = await video();
  check(!!a && !!b && b.inPage && !b.paused && b.t > a.t, `the camera keeps running after the glove sheet closes (${JSON.stringify(b)})`);
  await page.getByRole('button', { name: /^Glove:/ }).click();
  await page.getByRole('button', { name: 'Disconnect' }).click();
  check(!(await video()), 'disconnecting the camera takes its video out of the page');
  await browser.close();
  if (failures.length) {
    console.error(`\n${failures.length} check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll end-to-end checks passed');
}
