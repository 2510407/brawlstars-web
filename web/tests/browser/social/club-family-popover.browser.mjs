import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173',
  output: process.env.BRAWL_OUTPUT ?? 'test-results/club-family-popover',
  timeout: 60000,
  profile: 'brawlstars.dev.profile.v1',
};
const texts = JSON.parse(await readFile(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8'));
const graph = JSON.parse(await readFile(new URL('../../../public/assets/native/buffies_common/ui.json', import.meta.url), 'utf8'));
const audio = JSON.parse(await readFile(new URL('../../../public/assets/audio/native/manifest.json', import.meta.url), 'utf8'));
const rasterPath = Object.values(graph.sprites).flatMap(sprite => sprite.tiles ?? [sprite])[0].path;
const expected = `${texts.TID_CLAN_INFO_FF_INFO}\n\n${texts.TID_CLAN_INFO_FF_NOTICE_ON_OFF}`.replaceAll('\\n', '\n');
const report = {
  status: 'running', checks: [], errors: [], consoleErrors: [], expectedConsoleErrors: [], httpErrors: [], nativeAndroidComparison: 'unrun',
};
const browser = await chromium.launch({ headless: true });
await mkdir(CONFIG.output, { recursive: true });
let page;

const profileSnapshot = p => p.evaluate(() => JSON.stringify(Object.fromEntries(
  Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).sort().map(key => [key, localStorage.getItem(key)]),
)));
const familyButton = p => p.locator('[data-action="club-family-info"]');
const popover = p => p.locator('.native-club-family-popover[role="tooltip"]');
const assertInside = (rect, width, height, label) => {
  assert.ok(rect && rect.width > 0 && rect.height > 0, `${label} has no visible bounds: ${JSON.stringify(rect)}`);
  assert.ok(rect.x >= -0.5 && rect.y >= -0.5 && rect.x + rect.width <= width + 0.5 && rect.y + rect.height <= height + 0.5,
    `${label} is cropped by the viewport: ${JSON.stringify(rect)} in ${width}x${height}`);
};
const logicalText = lines => {
  const paragraphs = []; let lineGroup = [];
  for (const line of lines) {
    if (line.trim()) lineGroup.push(line.trim());
    else if (lineGroup.length) { paragraphs.push(lineGroup.join(' ')); lineGroup = []; }
  }
  if (lineGroup.length) paragraphs.push(lineGroup.join(' '));
  return paragraphs.map(paragraph => paragraph.replace(/\s+/g, ' ').trim()).join('\n\n');
};
async function enterCreateForm(p) {
  await p.goto(CONFIG.url); await p.waitForSelector('.native-home');
  await p.locator('[data-action="club"]').click(); await p.waitForSelector('.native-club');
  await p.locator('[data-action="club-create"]').click(); await p.waitForSelector('#club-name');
  await p.locator('#club-name').fill('Family draft');
  await p.locator('#club-description').fill('Keep this description intact.');
}
async function assertBubbleLayout(p, width, height) {
  const buttonRect = await familyButton(p).boundingBox();
  assertInside(buttonRect, width, height, 'Family info button');
  const bubble = await popover(p).locator('[data-native-path="popover_9slice"]').boundingBox();
  assertInside(bubble, width, height, 'Source nine-slice bubble');
  const textBox = await popover(p).locator('svg text').last().boundingBox();
  assertInside(textBox, width, height, 'Source bubble text');
  assert.ok(textBox.x >= bubble.x - 1 && textBox.y >= bubble.y - 1
    && textBox.x + textBox.width <= bubble.x + bubble.width + 1
    && textBox.y + textBox.height <= bubble.y + bubble.height + 1,
  `Text field escapes the bubble crop: text=${JSON.stringify(textBox)}, bubble=${JSON.stringify(bubble)}`);
  const lines = await popover(p).locator('svg text > tspan').allTextContents();
  assert.ok(lines.length > 0, 'The source text field has no rendered lines');
  assert.equal(logicalText(lines), expected, 'The family tooltip must use both exact source localization strings, separated by a blank line');
}
function observe(p) {
  p.on('pageerror', error => report.errors.push(error.message));
  p.on('console', message => {
    if (message.type() !== 'error') return;
    if (/503/.test(message.text())) report.expectedConsoleErrors.push(message.text());
    else report.consoleErrors.push(message.text());
  });
  p.on('response', response => { if (response.status() >= 400) report.httpErrors.push({ status: response.status(), url: response.url() }); });
}
async function freshPage(context) {
  const p = await context.newPage(); p.setDefaultTimeout(CONFIG.timeout); observe(p);
  await p.addInitScript(() => {
    window.__playedAudioSources = [];
    HTMLMediaElement.prototype.play = function () {
      window.__playedAudioSources.push(this.currentSrc || this.src); return Promise.resolve();
    };
  });
  return p;
}

try {
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  page = await freshPage(desktop);
  await enterCreateForm(page);
  const baseline = await profileSnapshot(page);

  await page.route('**/assets/native/buffies_common/ui.json', route => route.fulfill({ status: 503, body: 'injected family graph failure' }), { times: 1 });
  await familyButton(page).click(); await page.waitForSelector('.native-club-notice');
  assert.equal((await page.locator('.native-club-notice [data-native-path="popup_generic/txt"] tspan').allTextContents()).join(' '),
    'The explanation could not load. Close this message and try INFO again.');
  assert.equal(await popover(page).count(), 0);
  assert.equal(await profileSnapshot(page), baseline);
  await page.locator('[data-action="club-notice-close"]').first().click();
  report.checks.push('Graph HTTP 503 displays the generic retryable message and leaves the draft/profile unchanged');

  await familyButton(page).click(); await page.waitForSelector('.native-club-family-popover[role="tooltip"]');
  await assertBubbleLayout(page, 1280, 720);
  await page.screenshot({ path: `${CONFIG.output}/desktop-1280x720.png` });
  assert.equal(await page.locator('#club-name').inputValue(), 'Family draft');
  assert.equal(await page.locator('#club-description').inputValue(), 'Keep this description intact.');
  assert.equal(await profileSnapshot(page), baseline);
  const openSound = audio.sounds.Bubble_Popup_Menu_In.path;
  const closeSound = audio.sounds.Bubble_Popup_Menu_Out.path;
  assert.ok(await page.evaluate(path => window.__playedAudioSources.includes(new URL(path, location.href).href), openSound), 'Bubble_Popup_Menu_In did not play');
  await page.keyboard.press('Escape');
  assert.equal(await popover(page).count(), 0, 'Escape closes the tooltip');
  assert.equal(await familyButton(page).evaluate(element => document.activeElement === element), true, 'Escape restores focus to the info button');
  assert.equal(await page.locator('#club-name').inputValue(), 'Family draft');
  assert.equal(await page.locator('#club-description').inputValue(), 'Keep this description intact.');
  assert.ok(await page.evaluate(path => window.__playedAudioSources.includes(new URL(path, location.href).href), closeSound), 'Bubble_Popup_Menu_Out did not play');
  assert.equal(await profileSnapshot(page), baseline);

  await familyButton(page).click(); await page.waitForSelector('.native-club-family-popover');
  await familyButton(page).click(); assert.equal(await popover(page).count(), 0, 'A second click toggles the tooltip closed');
  await familyButton(page).click(); await page.waitForSelector('.native-club-family-popover');
  await page.mouse.click(1270, 710); assert.equal(await popover(page).count(), 0, 'An outside click closes the tooltip');
  await familyButton(page).click(); await page.waitForSelector('.native-club-family-popover');
  await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(150);
  assert.equal(await popover(page).count(), 1, 'Resize keeps the tooltip open');
  assert.equal(await familyButton(page).evaluate(element => document.activeElement === element), true, 'Resize keeps focus on the info button');
  await assertBubbleLayout(page, 844, 390);
  await page.screenshot({ path: `${CONFIG.output}/landscape-844x390.png` });
  assert.equal(await profileSnapshot(page), baseline);
  await page.locator('#club-name').evaluate(input => { input.focus(); input.setSelectionRange(2, 7); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForFunction(() => document.activeElement?.id === 'club-name'
    && document.querySelector('#club-name')?.selectionStart === 2);
  assert.equal(await popover(page).count(), 1);
  assert.deepEqual(await page.locator('#club-name').evaluate(input => [input.selectionStart, input.selectionEnd]), [2, 7]);
  assert.equal(await page.locator('#club-name').inputValue(), 'Family draft');
  await assertBubbleLayout(page, 1280, 720);
  report.checks.push('Resize while a draft input owns focus preserves that input and its selection, without closing the non-modal tooltip.');
  report.checks.push('Exact source tooltip, nine-slice/text crop, desktop and narrow landscape bounds, keyboard focus, Escape/toggle/outside close, resize and sound cues');
  await page.close(); await desktop.close();

  const corruptContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  page = await freshPage(corruptContext); await enterCreateForm(page);
  const corruptBaseline = await profileSnapshot(page);
  await page.route('**/assets/native/buffies_common/ui.json', route => {
    const corrupted = structuredClone(graph); corrupted.source.sourceSha256 = '0'.repeat(64);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(corrupted) });
  }, { times: 1 });
  await familyButton(page).click(); await page.waitForSelector('.native-club-notice');
  assert.equal(await popover(page).count(), 0);
  assert.equal((await page.locator('.native-club-notice [data-native-path="popup_generic/txt"] tspan').allTextContents()).join(' '),
    'The explanation could not load. Close this message and try INFO again.');
  assert.equal(await profileSnapshot(page), corruptBaseline);
  report.checks.push('Corrupted source graph hash is rejected without displaying a tooltip');
  await page.locator('[data-action="club-notice-close"]').first().click();
  await familyButton(page).click(); await popover(page).waitFor();
  await assertBubbleLayout(page, 1280, 720);
  assert.equal(await profileSnapshot(page), corruptBaseline);
  report.checks.push('A new request after the rejected graph hash recovers the complete source tooltip.');
  await page.close(); await corruptContext.close();

  const rasterContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  page = await freshPage(rasterContext); await enterCreateForm(page);
  const rasterBaseline = await profileSnapshot(page);
  await page.route(new URL(rasterPath, CONFIG.url).href,
    route => route.fulfill({ status: 503, contentType: 'image/webp', body: '' }), { times: 1 });
  await familyButton(page).click(); await page.locator('.native-club-notice').waitFor();
  assert.equal(await popover(page).count(), 0, 'A missing raster cannot display a partial tooltip');
  assert.equal(await profileSnapshot(page), rasterBaseline);
  await page.locator('[data-action="club-notice-close"]').first().click();
  await familyButton(page).click(); await popover(page).waitFor();
  await assertBubbleLayout(page, 1280, 720);
  assert.equal(await profileSnapshot(page), rasterBaseline);
  report.checks.push('Raster HTTP failure discards the whole acquisition; retry paints a complete source tooltip without changing the draft or profile.');
  await page.close(); await rasterContext.close();

  const delayedContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  page = await freshPage(delayedContext); await enterCreateForm(page);
  const delayedBaseline = await profileSnapshot(page);
  let release, acquired;
  const gate = new Promise(resolve => { release = resolve; });
  const requested = new Promise(resolve => { acquired = resolve; });
  await page.route('**/assets/native/buffies_common/ui.json', async route => { acquired(); await gate; await route.continue(); }, { times: 1 });
  await familyButton(page).click(); await requested;
  await page.keyboard.press('Escape');
  assert.equal(await popover(page).count(), 0);
  const delayedResponse = page.waitForResponse(response => response.url().endsWith('/assets/native/buffies_common/ui.json') && response.status() === 200);
  release(); await delayedResponse;
  await page.unroute('**/assets/native/buffies_common/ui.json', { behavior: 'wait' });
  await page.waitForTimeout(200);
  assert.equal(await popover(page).count(), 0, 'A delayed graph response cannot resurrect a cancelled tooltip');
  assert.equal(await page.locator('#club-name').inputValue(), 'Family draft');
  assert.equal(await profileSnapshot(page), delayedBaseline);
  report.checks.push('Escape cancels delayed graph acquisition and a later response does not resurrect the popover');
  await page.close(); await delayedContext.close();

  const touchContext = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  page = await freshPage(touchContext); await enterCreateForm(page);
  const touchBaseline = await profileSnapshot(page);
  await familyButton(page).tap(); await page.waitForSelector('.native-club-family-popover[role="tooltip"]');
  await assertBubbleLayout(page, 844, 390);
  await page.locator('#club-name').tap();
  assert.equal(await popover(page).count(), 0, 'Touching outside closes the tooltip');
  assert.equal(await profileSnapshot(page), touchBaseline);
  report.checks.push('Touch opens and dismisses the tooltip at 844x390 without changing profile storage');
  await page.close(); await touchContext.close();

  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.httpErrors, [
    { status: 503, url: new URL('/assets/native/buffies_common/ui.json', CONFIG.url).href },
    { status: 503, url: new URL(rasterPath, CONFIG.url).href },
  ]);
  assert.deepEqual(report.consoleErrors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png`, timeout: 15000 }).catch(() => {});
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close(); console.log(JSON.stringify(report, null, 2));
}
