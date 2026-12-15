// End-to-end test of the real app in Chromium, driven by the built-in demo glove.
//   npm run build && npm start &   then   npm run e2e   (E2E_URL defaults to http://localhost:3000)
// Covers: guided tour → demo glove → calibrate → teach signs → translate → reject unknown →
// emergency alarm → Help from every screen → hands-free board navigation → accessibility
// (axe, WCAG 2 A/AA, serious and critical issues) with zero console errors.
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

  const axe = async (where) => {
    await page.waitForTimeout(400); // let the 200 ms screen fade finish, or colours are measured half-faded
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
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

  await page.goto(URL);
  await axe('first screen');

  // Guided tour: starts from the first screen and moves on by itself as the app state changes.
  await btn('Guided tour').click();
  const tour = page.getByRole('region', { name: 'Guided tour' });
  check(await tour.getByText('Step 1 of 5').isVisible(), 'guided tour opens at step 1');
  await tour.getByRole('button', { name: 'Use demo glove' }).click();
  await tour.getByText('Step 2 of 5').waitFor({ timeout: 3000 });
  check(true, 'tour advances when the demo glove connects');
  await tour.getByRole('button', { name: 'End tour' }).click();
  check((await tour.count()) === 0, 'tour can be ended');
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

  await btn('Translate').click();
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

  // Help must be one tap away on every screen, not only where the quick answers are.
  for (const screen of ['Translate', 'Signs', 'Board', 'History', 'Settings']) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: screen }).click();
    await noOverflow(screen);
    if (screen === 'Settings') await axe('settings');
    await btn('Call for help now').click();
    const raised = await page.getByRole('alertdialog').isVisible();
    await page.getByText('I’m here').click();
    check(raised, `Help works in one tap from ${screen}`);
  }

  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Board' }).click();
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await perform('Wave');
  const focused = await page.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-scan'));
  check(focused, '"next" sign moves the highlight on the touch board');

  check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  if (failures.length) {
    console.error(`\n${failures.length} check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll end-to-end checks passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
