import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/brawler-selector-source';
const key = 'brawlstars.dev.profile.v1';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const report = { status: 'running', android: 'unrun', cases: [], pageErrors: [] };
let active;
function phase(name) { report.phase = name; console.log(JSON.stringify({ phase: name })); }
try {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 844, height: 390 }]) {
    const context = await browser.newContext({ viewport, hasTouch: viewport.width === 844 });
    context.setDefaultTimeout(20000);
    phase(`${viewport.width}: loading`);
    await context.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, name: 'Brawler Audit', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal', trophies: { shelly: 23 }, wins: 4, played: 6, sound: false, music: false, volume: .35, history: [] })));
    const page = await context.newPage(); active = page;
    page.on('pageerror', error => report.pageErrors.push(String(error)));
    let fail = true;
    await page.route('**/assets/native/current_collection/ui.json', async route => {
      if (fail) { fail = false; await route.fulfill({ status: 503, body: 'synthetic source failure' }); }
      else await route.continue();
    });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.native-home');
    const profile = () => page.evaluate(k => localStorage.getItem(k), key);
    const before = await profile();
    const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
    const bundle = { path: entry, sha256: createHash('sha256').update(await (await page.request.get(new URL(entry, url).href)).body()).digest('hex') };
    await page.locator('.native-home [data-action="brawlers"]').click();
    await page.locator('.native-notice [data-action="brawlers"]').click();
    await page.waitForSelector('.native-collection');
    assert.equal(await page.locator('.source-collection').count(), 111);
    assert.ok(await page.locator('.source-collection [data-native-path="brawler_list"]').count() > 0);
    assert.ok(await page.locator('.source-collection [data-native-path="brawler_list"]').count() < 40, 'only the visible artwork window is attached');
    assert.equal(await page.locator('.source-collection [data-native-path="brawler_list/selected_frame"]:visible').count(), 1);
    const geometry = await page.locator('.native-collection-scroll').evaluate(area => {
      const grid = area.querySelector('.native-collection-grid');
      const cards = [...grid.children];
      return { source: area.dataset.collectionSource, rows: Number(area.dataset.collectionRows),
        flow: getComputedStyle(grid).gridAutoFlow, scrollsX: area.scrollWidth > area.clientWidth,
        scrollsY: area.scrollHeight > area.clientHeight + 1,
        positions: cards.slice(0, 4).map(card => { const r = card.getBoundingClientRect(); return [r.x, r.y]; }) };
    });
    assert.equal(geometry.source, 'brawler_collection');
    assert.equal(geometry.rows, 3);
    assert.equal(geometry.flow, 'column');
    assert.equal(geometry.scrollsX, true);
    assert.equal(geometry.scrollsY, false);
    assert.equal(geometry.positions[0][0], geometry.positions[1][0]);
    assert.ok(geometry.positions[1][1] > geometry.positions[0][1]);
    assert.ok(geometry.positions[3][0] > geometry.positions[0][0]);
    const area = page.locator('.native-collection-scroll');
    await area.evaluate(node => { node.scrollLeft = node.scrollWidth; });
    await page.waitForFunction(() => document.querySelector('.source-collection:last-child [data-native-path="brawler_list"]'));
    assert.equal(await page.locator('.source-collection').count(), 111, 'windowing retains all semantic cards');
    await area.evaluate(node => { node.scrollLeft = 0; });
    await page.waitForFunction(() => document.querySelector('.source-collection:first-child [data-native-path="brawler_list"]'));
    phase(`${viewport.width}: horizontal input`);
    await area.hover({ position: { x: 400, y: 250 } });
    await page.mouse.wheel(0, 400);
    await page.waitForFunction(() => document.querySelector('.native-collection-scroll').scrollLeft > 200);
    await area.evaluate(node => { node.scrollLeft = 0; });
    if (viewport.width === 1280) {
      const box = await page.locator('.source-collection').nth(3).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 - 250, box.y + box.height / 2, { steps: 12 });
      await page.mouse.up();
    } else {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 650, y: 220 }] });
      for (let x = 610; x >= 250; x -= 40) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 220 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    }
    await page.waitForFunction(() => document.querySelector('.native-collection-scroll')?.scrollLeft > 100);
    assert.equal(await page.locator('.native-brawler-detail').count(), 0, 'scroll gesture does not inspect a card');
    await area.evaluate(node => { node.scrollLeft = 0; });
    if (viewport.width === 1280) {
      for (const [height, rows] of [[1000, 4], [1500, 6]]) {
        await page.setViewportSize({ width: viewport.width, height });
        await page.waitForFunction(rows => Number(document.querySelector('.native-collection-scroll').dataset.collectionRows) === rows, rows);
        const positions = await page.locator('.source-collection').evaluateAll((cards, rows) => {
          const a = cards[0].getBoundingClientRect(), b = cards[rows - 1].getBoundingClientRect(), c = cards[rows].getBoundingClientRect();
          return { firstX: a.x, lastRowX: b.x, nextColumnX: c.x, firstY: a.y, lastRowY: b.y };
        }, rows);
        assert.equal(positions.firstX, positions.lastRowX);
        assert.ok(positions.nextColumnX > positions.firstX);
        assert.ok(positions.lastRowY > positions.firstY);
      }
      await page.setViewportSize(viewport);
      await page.waitForFunction(() => document.querySelector('.native-collection-scroll').dataset.collectionRows === '3');
      report.responsiveRows = [3, 4, 6];
    }
    const orderedIds = () => page.locator('.source-collection').evaluateAll(cards => cards.map(card => card.dataset.value));
    assert.deepEqual((await orderedIds()).slice(0, 5), ['shelly', 'nita', 'colt', 'bull', 'brock']);
    const sorting = page.locator('.native-collection [data-action="sort-brawlers"]');
    const sortValues = ['0', '1', '2', '3', '4', '5', '10', '7', '8', '9'];
    const sortOverlay = page.locator('.collection-sort-overlay');
    const openSortMenu = async () => {
      await sorting.click();
      await page.waitForSelector('.collection-sort-overlay');
      assert.deepEqual(await sortOverlay.locator('[data-action="collection-sort-choice"]').evaluateAll(rows => rows.map(row => row.dataset.value)), sortValues);
    };
    const sortLabel = () => sorting.evaluate(node => node.textContent?.replace(/\s+/g, ' ').trim());
    await openSortMenu();
    await sortOverlay.locator('[data-action="collection-sort-choice"][data-value="3"]').click();
    assert.deepEqual((await orderedIds()).slice(0, 5), ['nita', 'colt', 'bull', 'brock', 'elprimo']);
    assert.equal((await orderedIds()).at(-1), 'shelly', 'ascending score moves the nonzero local score last');
    assert.equal(await sorting.evaluate(node => document.activeElement === node), true);
    assert.equal(await sortLabel(), 'Least Trophies');
    await openSortMenu();
    await sortOverlay.locator('[data-action="collection-sort-choice"][data-value="2"]').click();
    assert.deepEqual((await orderedIds()).slice(0, 5), ['shelly', 'nita', 'colt', 'bull', 'brock']);
    assert.equal(await sortLabel(), 'Most Trophies');
    await openSortMenu();
    await page.keyboard.press('Escape');
    await page.waitForSelector('.collection-sort-overlay', { state: 'detached' });
    assert.equal(await page.locator('.native-collection').count(), 1, 'Escape closes only the sort popup');
    assert.equal(await sorting.getAttribute('aria-expanded'), 'false');
    assert.equal(await sorting.evaluate(node => document.activeElement === node), true, 'Escape restores focus to the sort control');
    assert.equal(await sortLabel(), 'Most Trophies', 'Escape preserves the selected sort label');
    const portrait = page.locator('.source-collection [data-native-path="brawler_list/image_ph/image_ph"] image').first();
    assert.equal(await portrait.getAttribute('width'), '369');
    assert.equal(await portrait.getAttribute('x'), '-200');
    assert.equal(await profile(), before);
    await page.screenshot({ path: `${output}/${viewport.width}-collection.png` });
    phase(`${viewport.width}: filters and detail`);
    assert.equal(await page.locator('.native-collection-categories').count(), 0, 'class HUD is hidden outside native sort 9');
    assert.equal(await page.locator('.native-brawler-card:visible').count(), 111);
    const search = page.locator('#brawler-search');
    const searchStyle = await search.evaluate(input => ({
      fontSize: getComputedStyle(input).fontSize,
      placeholderFontSize: getComputedStyle(input, '::placeholder').fontSize,
      color: getComputedStyle(input).color,
      align: getComputedStyle(input).textAlign,
    }));
    assert.equal(searchStyle.fontSize, '22px', 'search uses field 31096 source size');
    assert.equal(searchStyle.placeholderFontSize, searchStyle.fontSize, 'placeholder has the same authored text size');
    assert.equal(searchStyle.color, 'rgb(255, 255, 255)');
    assert.equal(searchStyle.align, 'left');
    await search.fill('shelly');
    assert.equal(await page.locator('.native-brawler-card:visible').count(), 1);
    const oldScale = await page.locator('.native-collection').evaluate(node => Number(node.style.getPropertyValue('--ui-scale')));
    await page.setViewportSize({ width: viewport.width + 1, height: viewport.height + 1 });
    await page.waitForFunction(old => Number(document.querySelector('.native-collection').style.getPropertyValue('--ui-scale')) !== old, oldScale);
    assert.equal(await search.inputValue(), 'shelly');
    assert.equal(await search.evaluate(node => document.activeElement === node), true);
    const filteredCard = page.locator('.source-collection:visible').first();
    await filteredCard.focus(); await filteredCard.press('Enter');
    await page.waitForSelector('.native-brawler-detail');
    assert.equal(await page.locator('.native-collection[open]').count(), 0);
    assert.equal(await page.locator('.native-collection').count(), 1);
    await page.screenshot({ path: `${output}/${viewport.width}-detail.png` });
    const detailBack = page.locator('.native-brawler-detail [data-action="close"]');
    await detailBack.focus();
    const detailScale = await page.locator('.native-brawler-detail').evaluate(node => Number(node.style.getPropertyValue('--ui-scale')));
    await page.setViewportSize({ width: viewport.width + 4, height: viewport.height + 4 });
    await page.waitForFunction(scale => Number(document.querySelector('.native-brawler-detail').style.getPropertyValue('--ui-scale')) !== scale, detailScale);
    assert.equal(await detailBack.evaluate(node => document.activeElement === node), true);
    const stats = page.locator('.native-brawler-detail [data-action="brawler-stats"]').first();
    const statsPath = await stats.getAttribute('data-native-path');
    await stats.click(); await page.waitForSelector('.native-brawler-info');
    await page.locator('.native-brawler-info [data-action="close"]').first().focus();
    const statsFocus = await page.evaluate(() => document.activeElement?.dataset.nativePath);
    assert.ok(statsFocus, 'Statistics has a focused source control before resize');
    const infoScale = await page.locator('.native-brawler-info').evaluate(node => Number(node.style.getPropertyValue('--ui-scale')));
    await page.setViewportSize({ width: viewport.width + 3, height: viewport.height + 3 });
    await page.waitForFunction(scale => Number(document.querySelector('.native-brawler-info').style.getPropertyValue('--ui-scale')) !== scale, infoScale);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.nativePath), statsFocus);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.native-brawler-info', { state: 'detached' });
    assert.equal(await page.locator('.native-brawler-detail').evaluate((node, path) => document.activeElement?.dataset.nativePath === path, statsPath), true);
    await page.locator('.native-brawler-detail [data-action="close"]').click();
    await page.waitForSelector('.native-brawler-detail', { state: 'detached' });
    assert.equal(await search.inputValue(), 'shelly');
    assert.equal(await page.locator('.source-collection:visible').count(), 1);
    assert.equal(await page.locator('.source-collection:visible').evaluate(node => document.activeElement === node), true);
    assert.equal(await profile(), before);
    await page.locator('[data-action="reset-brawler-search"]').click();
    phase(`${viewport.width}: scroll and return`);
    const card = page.locator('.source-collection').nth(20);
    await card.focus();
    const value = await card.getAttribute('data-value');
    const beforeResize = await page.evaluate(() => {
      const dialog = document.querySelector('.native-collection');
      return { scale: Number(dialog.style.getPropertyValue('--ui-scale')), offset: dialog.querySelector('.native-collection-scroll').scrollLeft / Number(dialog.style.getPropertyValue('--ui-scale')) };
    });
    await page.setViewportSize({ width: viewport.width + 2, height: viewport.height + 2 });
    await page.waitForFunction(({ value, scale }) => document.activeElement?.dataset.value === value
      && Number(document.querySelector('.native-collection').style.getPropertyValue('--ui-scale')) !== scale, { value, scale: beforeResize.scale });
    const afterOffset = await page.evaluate(() => { const dialog = document.querySelector('.native-collection'); return dialog.querySelector('.native-collection-scroll').scrollLeft / Number(dialog.style.getPropertyValue('--ui-scale')); });
    assert.ok(Math.abs(afterOffset - beforeResize.offset) < 3);
    await card.press('Enter'); await page.waitForSelector('.native-brawler-detail');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.native-brawler-detail', { state: 'detached' });
    assert.equal(await card.evaluate(node => document.activeElement === node), true);
    const returnedOffset = await page.evaluate(() => { const dialog = document.querySelector('.native-collection'); return dialog.querySelector('.native-collection-scroll').scrollLeft / Number(dialog.style.getPropertyValue('--ui-scale')); });
    assert.ok(Math.abs(returnedOffset - afterOffset) < 3);
    await card.press('Enter'); await page.waitForSelector('.native-brawler-detail');
    await page.locator('.native-brawler-detail [data-action="lobby"]').click();
    await page.waitForSelector('.native-brawler-detail', { state: 'detached' });
    assert.equal(await page.locator('.native-collection').count(), 0);
    assert.equal(await profile(), before);
    await page.locator('.native-home [data-action="menu"]').click();
    phase(`${viewport.width}: friendly selection`);
    await page.waitForSelector('.native-nav-menu[data-animation="idle"]');
    await page.locator('.native-nav-menu [data-action="friendly"]').click();
    await page.waitForSelector('section.native-friendly');
    assert.equal(await page.locator('.native-collection').count(), 0);
    await page.locator('section.native-friendly [data-native-path="mainscreen_hud_left/button_navi_brawlers"]').click();
    await page.waitForSelector('.native-collection');
    const alternate = page.locator('.source-collection').nth(1);
    const alternateId = await alternate.getAttribute('data-value');
    if (viewport.width === 844) await alternate.tap(); else { await alternate.focus(); await alternate.press('Enter'); }
    await page.waitForSelector('.native-brawler-detail');
    assert.equal(await page.locator('.native-brawler-detail').getAttribute('data-brawler'), alternateId);
    await page.locator('.native-brawler-detail [data-action="select-current"]').click();
    await page.waitForSelector('section.native-friendly');
    assert.equal(await profile(), before);
    await page.locator('section.native-friendly [data-native-path="mainscreen_hud_left/button_navi_brawlers"]').click();
    await page.waitForSelector('.native-collection');
    const chosen = page.locator('.source-collection').filter({ has: page.locator('[data-native-path="brawler_list/selected_frame"]') });
    assert.equal(await chosen.getAttribute('data-value'), alternateId);
    await page.keyboard.press('Escape');
    assert.equal(await profile(), before);
    report.cases.push({ ...viewport, bundle, cards: 111, source: 'brawler_collection.sc', horizontalRows: 3, horizontalWheel: true, dragOrTouchPan: true, retry503: true, selectedFramePlayback: true, categories: true, search: true, resizeFocusAndScroll: true, nestedStatsReturn: true, detailReturnPreservesSearchAndScroll: true, homeClosesRetainedCollection: true, friendlySelectionPreservesProfile: true });
    await context.close();
  }
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  context.setDefaultTimeout(20000);
  phase('pending cancellation');
  const page = await context.newPage(); active = page;
  page.on('pageerror', error => report.pageErrors.push(String(error)));
  let release; const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/assets/native/current_collection/ui.json', async route => { await gate; await route.continue(); });
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('.native-home');
  const trigger = page.locator('.native-home [data-action="brawlers"]');
  const before = await page.evaluate(k => localStorage.getItem(k), key);
  await trigger.click(); await page.locator('.asset-loading [data-action="cancel-load"]').click();
  assert.equal(await trigger.evaluate(node => document.activeElement === node), true);
  const response = page.waitForResponse(response => response.url().endsWith('/assets/native/current_collection/ui.json'));
  release(); await response; await page.waitForLoadState('networkidle');
  assert.equal(await page.locator('.native-collection').count(), 0);
  assert.equal(await page.evaluate(k => localStorage.getItem(k), key), before);
  report.pendingCancellation = true;
  await context.close();
  assert.deepEqual(report.pageErrors, []); report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if (active && !active.isClosed()) await active.screenshot({ path: `${output}/failure.png` }).catch(() => {});
} finally {
  await browser.close(); await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ status: report.status, cases: report.cases.length, failure: report.failure }));
