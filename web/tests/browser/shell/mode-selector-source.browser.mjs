import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/mode-selector-source';
const key = 'brawlstars.dev.profile.v1';
await mkdir(output, { recursive: true });
const report = { status: 'running', android: 'unrun', cases: [], pageErrors: [] };
const browser = await chromium.launch({ headless: true });
let active;
try {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 844, height: 390 }]) {
    const context = await browser.newContext({ viewport, hasTouch: viewport.width === 844 });
    await context.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, name: 'Mode Audit', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal', trophies: { shelly: 23 }, wins: 4, played: 6, sound: false, music: false, volume: .35, history: [] })));
    const page = await context.newPage(); active = page;
    page.on('pageerror', error => report.pageErrors.push(String(error)));
    let fail = true;
    await page.route('**/assets/native/mode_room_icons/ui.json', async route => {
      if (fail) { fail = false; await route.fulfill({ status: 503, body: 'synthetic source failure' }); }
      else await route.continue();
    });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.native-home');
    const profile = () => page.evaluate(k => localStorage.getItem(k), key);
    const before = await profile();
    const bundle = await assertCompiledEntry(page);
    assert.equal(bundle.mode, 'compiled');
    await page.locator('.native-home [data-action="modes"]').click();
    await page.locator('[data-action="modes"]').filter({ visible: true }).last().click();
    await page.waitForSelector('.native-events');
    assert.equal(await page.locator('.mode-selector-card').count(), 40);
    assert.equal(await page.locator('.mode-selector-card [data-native-path="event_info"]').count(), 40);
    assert.equal(await page.locator('.mode-selector-card [data-native-path="event_info/event_mode/@0"]').count(), 0, 'authored Gem Grab background is replaced');
    assert.equal(await page.locator('.mode-selector-card [data-native-path="event_info/event_mode/@2"]').count(), 0, 'authored gem child is replaced');
    const replacementGeometry = await page.locator('.mode-selector-card').evaluateAll(cards => cards.map(card => {
      const root = card.querySelector('[data-native-path="event_info/event_mode"]');
      const icon = root?.querySelector('[data-native-path^="event_gameroom_"]');
      const box = icon?.getBoundingClientRect(), owner = card.getBoundingClientRect();
      return { label: card.getAttribute('aria-label'), icon: icon?.getAttribute('data-native-path'), contained: !!box && box.left >= owner.left - 1 && box.top >= owner.top - 1 && box.right <= owner.right + 1 && box.bottom <= owner.bottom + 1 };
    }));
    for (const item of replacementGeometry) {
      const expected = item.label.startsWith('GEM GRAB:') ? 'event_gameroom_gemgrab' : item.label.startsWith('SOLO SHOWDOWN:') ? 'event_gameroom_survival' : item.label.startsWith('BOUNTY:') ? 'event_gameroom_wanted' : 'event_gameroom_brawlball';
      assert.equal(item.icon, expected, item.label);
      assert.equal(item.contained, true, `replacement art lies inside its own card: ${item.label}`);
    }
    assert.equal(await page.locator('.native-events [data-native-path="event_list_screen_header"]').count(), 1);
    assert.equal(await page.locator('.native-events [data-native-path="screen_header/button_back"]').count(), 0);
    assert.equal(await page.locator('.native-events [data-native-path="screen_header/title_txt"]').textContent(), 'CHOOSE EVENT');
    const bottomBounds = await page.locator('.native-events [data-native-path="shop_page_hor/bottom_hud/bottom_darkening"]').boundingBox();
    assert.ok(bottomBounds.x <= 1 && bottomBounds.x + bottomBounds.width >= viewport.width - 1);
    assert.equal(await profile(), before);
    const positions = await page.locator('.mode-selector-card').evaluateAll(nodes => nodes.slice(0, 3).map(node => ({ x: node.offsetLeft, y: node.offsetTop })));
    assert.equal(positions[0].x, positions[1].x);
    assert.ok(positions[1].y > positions[0].y && positions[2].x > positions[0].x);
    await page.screenshot({ path: `${output}/${viewport.width}-modes.png` });
    const scroll = page.locator('.mode-selector-scroll');
    await scroll.hover(); await page.mouse.wheel(0, 700);
    await page.waitForFunction(() => document.querySelector('.mode-selector-scroll').scrollLeft > 100);
    const card = page.locator('.mode-selector-card').nth(8);
    await card.focus();
    const value = await card.getAttribute('data-value');
    const oldScale = await page.locator('.native-events').evaluate(node => Number(node.style.getPropertyValue('--ui-scale')));
    const oldLogicalOffset = await scroll.evaluate(node => node.scrollLeft / Number(node.closest('dialog').style.getPropertyValue('--ui-scale')));
    await page.setViewportSize({ width: viewport.width + 1, height: viewport.height + 1 });
    await page.waitForFunction(({ value, oldScale }) => document.activeElement?.dataset.value === value
      && Number(document.querySelector('.native-events').style.getPropertyValue('--ui-scale')) !== oldScale, { value, oldScale });
    const newLogicalOffset = await page.evaluate(() => {
      const dialog = document.querySelector('.native-events');
      return dialog.querySelector('.mode-selector-scroll').scrollLeft / Number(dialog.style.getPropertyValue('--ui-scale'));
    });
    assert.ok(Math.abs(newLogicalOffset - oldLogicalOffset) < 3);
    await page.locator('.native-events [data-action="leaderboards"]').click();
    await page.waitForSelector('.native-leaderboards');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.native-leaderboards', { state: 'detached' });
    assert.equal(await page.locator('.native-events [data-action="leaderboards"]').evaluate(node => document.activeElement === node), true);
    assert.equal(await profile(), before);
    const back = page.locator('.native-events [data-action="close"]');
    await back.focus(); await back.press('Enter');
    await page.waitForSelector('.native-events', { state: 'detached' });
    assert.equal(await profile(), before);
    await page.locator('.native-home [data-action="modes"]').click();
    await page.waitForSelector('.native-events');
    const choose = page.locator('.mode-selector-card').nth(2);
    const arena = await choose.getAttribute('data-value');
    if (viewport.width === 844) await choose.tap(); else { await choose.focus(); await choose.press('Enter'); }
    await page.waitForSelector('.native-events', { state: 'detached' });
    const saved = JSON.parse(await profile()), previous = JSON.parse(before);
    assert.equal(saved.arena, arena);
    assert.deepEqual(saved.trophies, previous.trophies);
    assert.equal(saved.wins, previous.wins); assert.equal(saved.played, previous.played);
    const beforeFriendly = await profile();
    await page.locator('.native-home [data-action="menu"]').click();
    await page.waitForSelector('.native-nav-menu[data-animation="idle"]');
    await page.locator('.native-nav-menu [data-action="friendly"]').click();
    await page.waitForSelector('section.native-friendly');
    await page.locator('section.native-friendly [data-action="friendly-maps"]').click();
    await page.waitForSelector('.native-events');
    assert.equal(await page.locator('.native-events [data-native-path="screen_header/title_txt"]').textContent(), 'CHOOSE MAP');
    const ball = page.locator('.mode-selector-card[aria-label^="BRAWL BALL:"]').first();
    assert.equal(await ball.getAttribute('data-locked'), 'false');
    const friendlyArena = await ball.getAttribute('data-value');
    await ball.click();
    await page.waitForSelector('.native-events', { state: 'detached' });
    assert.equal(await profile(), beforeFriendly);
    await page.locator('section.native-friendly [data-action="friendly-maps"]').click();
    await page.waitForSelector('.native-events');
    assert.equal(await page.locator('.mode-selector-card').filter({ has: page.locator('[data-native-path="event_info"]') }).count(), 40);
    assert.equal(await page.locator('.mode-selector-card').evaluateAll((nodes, value) => nodes.find(node => node.dataset.value === value)?.getAttribute('aria-pressed'), friendlyArena), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await profile(), beforeFriendly);
    report.cases.push({ ...viewport, bundle, cards: 40, iconColumn: 'GameModeRoomIconName', replacementGeometry, sourceShell: true, retry503: true, horizontalScroll: true, resizeFocus: true, leaderboardReturn: true, backPreservesProfile: true, selection: true, friendlySelectionPreservesProfile: true });
    await context.close();
  }
  const pendingContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const pendingPage = await pendingContext.newPage(); active = pendingPage;
  pendingPage.on('pageerror', error => report.pageErrors.push(String(error)));
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await pendingPage.route('**/assets/native/mode_room_icons/ui.json', async route => { await gate; await route.continue(); });
  await pendingPage.goto(url, { waitUntil: 'domcontentloaded' });
  await pendingPage.waitForSelector('.native-home');
  const trigger = pendingPage.locator('.native-home [data-action="modes"]');
  const original = await pendingPage.evaluate(k => localStorage.getItem(k), key);
  await trigger.click();
  await pendingPage.locator('.asset-loading [data-action="cancel-load"]').click();
  assert.equal(await trigger.evaluate(node => document.activeElement === node), true);
  const response = pendingPage.waitForResponse(response => response.url().endsWith('/assets/native/mode_room_icons/ui.json'));
  release(); await response; await pendingPage.waitForLoadState('networkidle');
  assert.equal(await pendingPage.locator('.native-events').count(), 0);
  assert.equal(await pendingPage.evaluate(k => localStorage.getItem(k), key), original);
  report.pendingCancellation = { bundle: await assertCompiledEntry(pendingPage), lateResponseIgnored: true, profileUnchanged: true, focusRestored: true };
  await pendingContext.close();
  assert.deepEqual(report.pageErrors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if (active && !active.isClosed()) await active.screenshot({ path: `${output}/failure.png` }).catch(() => {});
} finally {
  await browser.close();
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ status: report.status, cases: report.cases.length, failure: report.failure }));
