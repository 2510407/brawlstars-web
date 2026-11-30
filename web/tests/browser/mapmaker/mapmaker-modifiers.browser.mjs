import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker-modifiers';
const profileKey = 'brawlstars.dev.profile.v1', archiveKey = 'brawlstars.dev.mapmaker.v1';
const rowIndices = [1, 11, 13, 14, 21, 26, 27, 28, 31, 34, 38, 45, 48, 50, 51, 52, 66, 68];
const report = {
  status: 'running', url,
  fixture: 'Synthetic local profile and one saved source-template map; real browser click/touch and keyboard input.',
  cases: [], errors: [], consoleErrors: [], failedRequests: [], expectedMediaAborts: [], httpErrors: [], bundles: [], android: 'unrun',
  limits: [
    'Verifies editor UI selection and local profile/map archive byte stability only. It makes no gameplay-effect claim.',
    'Checks explicit local Save and archive reopen; full native serializer/parser and Android persistence remain outside this browser test.',
    'Does not use __brawl or other application internals. Terrain undo isolation is covered separately by session tests.',
  ],
};
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true }); let page;
try {
  for (const [width, height, touch] of [[1280, 720, false], [844, 390, true]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    await context.addInitScript(key => localStorage.setItem(key, JSON.stringify({ version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', trophies: { shelly: 10 }, wins: 0, played: 0, history: [], sound: false, music: false })), profileKey);
    page = await context.newPage(); page.setDefaultTimeout(60000);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); });
    page.on('requestfailed', request => {
      const item = { url: request.url(), error: request.failure()?.errorText };
      const expectedMusic = /\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(item.url)
        || new URL(item.url).pathname === '/assets/native/background_thunderfrogs/frog_stars_menu_music_01.ogg';
      (item.error === 'net::ERR_ABORTED' && request.resourceType() === 'media' && expectedMusic ? report.expectedMediaAborts : report.failedRequests).push(item);
    });
    page.on('response', response => { if (response.status() >= 400) report.httpErrors.push({ url: response.url(), status: response.status() }); });
    await page.goto(url); await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
    assert.ok(entry, 'compiled bundle script is missing');
    const servedBytes = await (await page.request.get(new URL(entry, url).href)).body();
    const servedSha256 = createHash('sha256').update(servedBytes).digest('hex');
    const distSha256 = createHash('sha256').update(await readFile(new URL(`../dist${entry}`, new URL("../../", import.meta.url)))).digest('hex');
    assert.equal(servedSha256, distSha256, 'served JavaScript must match current dist');
    if (report.bundles.length) assert.equal(servedSha256, report.bundles[0].servedSha256, 'build changed between viewports');
    report.bundles.push({ path: entry, servedSha256, distSha256, matchesDist: true });

    const profileBefore = await page.evaluate(key => localStorage.getItem(key), profileKey);
    const click = async action => { const node = page.locator(`[data-action="${action}"]`).last(); if (touch) await node.tap(); else await node.click(); };
    const archiveBytes = () => page.evaluate(key => localStorage.getItem(key), archiveKey);
    await click('menu'); await click('mapmaker'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await click('mapmaker:new'); await page.locator('#mapmaker-name').fill('Modifier view'); await click('mapmaker:confirm');
    const canvas = page.locator('canvas.mapmaker-canvas'); await canvas.waitFor(); await click('mapmaker:save');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) ?? '{}').records?.length === 1, archiveKey);
    const archiveBefore = await archiveBytes(); assert.ok(archiveBefore, 'saved map archive is missing');
    const originalCanvas = await canvas.elementHandle();
    const undo = page.locator('[data-action="mapmaker:undo"]');
    const undoState = async () => await undo.count() ? await undo.evaluate(node => ({ disabled: node.disabled, ariaDisabled: node.getAttribute('aria-disabled') })) : null;
    const undoBefore = await undoState();
    const editor = page.locator('dialog.native-mapmaker[data-phase="edit"]');
    const modifiersButton = page.locator('[data-action="mapmaker:modifiers"]').last();
    const popup = page.locator('[data-mapmaker-modifiers]');
    const rowAction = index => page.locator(`[data-action="mapmaker:modifier-toggle:${index}"]`);
    const rowSwitch = index => rowAction(index);
    const isOn = async index => {
      const control = rowSwitch(index); assert.equal(await control.count(), 1, `modifier ${index} exposes one switch`);
      assert.equal(await control.getAttribute('role'), 'switch');
      const value = await control.getAttribute('aria-checked'); assert.ok(value === 'true' || value === 'false', `modifier ${index} has boolean aria-checked`);
      return value === 'true';
    };
    const clickModifier = async index => { const action = rowAction(index); if (touch) await action.tap(); else await action.click(); };
    const switchState = async () => Object.fromEntries(await Promise.all(rowIndices.map(async index => [index, await isOn(index)])));
    const archiveAtOpen = archiveBefore, profileAtOpen = profileBefore;

    await click('mapmaker:modifiers'); await popup.waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(output, `modifiers-${width}-open.png`) });
    assert.equal(await page.locator('[data-action^="mapmaker:modifier-toggle:"]').count(), 18, 'popup shows exactly the 18 captured source filter rows');
    const visibleIndices = await page.locator('[data-action^="mapmaker:modifier-toggle:"]').evaluateAll(nodes => nodes.map(node => Number(node.getAttribute('data-action').split(':').at(-1))).sort((a, b) => a - b));
    assert.deepEqual(visibleIndices, rowIndices);
    const initialState = await switchState();
    await clickModifier(1); await clickModifier(14);
    assert.equal(await isOn(1), !initialState[1], 'pointer input flips modifier 1');
    assert.equal(await isOn(14), !initialState[14], 'pointer input flips modifier 14');

    const switch1 = rowSwitch(1), switch14 = rowSwitch(14);
    await switch1.focus(); await page.keyboard.press('x'); assert.equal(await isOn(1), !initialState[1], 'typing does not toggle the focused switch');
    await page.keyboard.press('Enter'); assert.equal(await isOn(1), initialState[1]);
    await page.keyboard.press('Space'); assert.equal(await isOn(1), !initialState[1]);
    await switch14.focus(); await page.keyboard.press('Space'); assert.equal(await isOn(14), initialState[14]);
    await page.keyboard.press('Enter'); assert.equal(await isOn(14), !initialState[14]);
    assert.deepEqual(await switchState(), Object.fromEntries(rowIndices.map(index => [index, index === 1 || index === 14 ? !initialState[index] : initialState[index]])));
    assert.equal(await archiveBytes(), archiveAtOpen, 'modifier toggles do not write map archive bytes');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), profileAtOpen, 'modifier toggles do not write profile bytes');
    if (undoBefore !== null) assert.deepEqual(await undoState(), undoBefore, 'pure modifier UI toggles do not change normal undo availability');

    const row68 = rowAction(68); await row68.scrollIntoViewIfNeeded(); await row68.waitFor({ state: 'visible' });
    const row68Container = popup.locator('[data-modifier-index="68"]');
    assert.match(await row68Container.textContent(), /Unused/);
    assert.equal(await row68Container.locator('.mapmaker-modifiers-row-icon').count(), 0, 'missing icon stays absent');
    assert.equal(await popup.locator('[data-native-path^="modifier_item_bo3"],[data-native-path^="modifier_item_timers"],[data-native-path^="modifier_item_first_pick"]').count(), 0, 'state-6 popup excludes null-context extra rows');
    await rowSwitch(68).focus();
    const row68VisibleBeforeResize = await row68.evaluate(node => { const rect = node.getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= innerHeight; });
    assert.ok(row68VisibleBeforeResize, 'scrolled row 68 is visible before resize');
    const beforeResize = await switchState();
    const oldStageStyle = await popup.locator(':scope > div').evaluate(node => node.style.cssText);
    await page.setViewportSize({ width: width - 10, height });
    await page.waitForFunction(old => document.querySelector('[data-mapmaker-modifiers] > div')?.style.cssText !== old, oldStageStyle);
    await popup.waitFor({ state: 'visible' });
    assert.deepEqual(await switchState(), beforeResize, 'resize preserves selection');
    await row68.waitFor({ state: 'visible' });
    assert.ok(await row68.evaluate(node => node.getBoundingClientRect().height > 0), 'row 68 remains rendered after resize');
    const row68VisibleAfterResize = await row68.evaluate(node => { const rect = node.getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= innerHeight; });
    assert.ok(row68VisibleAfterResize, 'resize preserves the scroll position near row 68');
    const focusAction = await page.evaluate(() => document.activeElement?.closest('[data-action]')?.getAttribute('data-action'));
    assert.equal(focusAction, 'mapmaker:modifier-toggle:68', 'resize restores the exact switch focus');
    await page.screenshot({ path: path.join(output, `modifiers-${width}-last-row.png`) });

    await click('mapmaker:cancel-modifiers'); await popup.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'mapmaker:modifiers', 'close restores focus to Modifiers');
    await click('mapmaker:modifiers'); await popup.waitFor({ state: 'visible' });
    assert.equal(await isOn(1), !initialState[1], 'selection survives close and reopen'); assert.equal(await isOn(14), !initialState[14], 'selection survives close and reopen');
    await page.keyboard.press('Escape'); await popup.waitFor({ state: 'detached' });
    assert.equal(await editor.count(), 1, 'Escape closes the popup while retaining the map editor');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'mapmaker:modifiers', 'Escape restores focus to Modifiers');
    assert.equal(await originalCanvas.evaluate(node => node.isConnected), true, 'modifier UI retains the original editor canvas');
    assert.equal(await archiveBytes(), archiveBefore); assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), profileBefore);
    await click('mapmaker:save');
    const expectedSelection = rowIndices.filter(index => index === 1 || index === 14 ? !initialState[index] : initialState[index]);
    await page.waitForFunction(({ key, expected }) => JSON.stringify(JSON.parse(localStorage.getItem(key) ?? '{}').records?.[0]?.modifiers) === JSON.stringify(expected), { key: archiveKey, expected: expectedSelection });
    const persisted = JSON.parse(await archiveBytes());
    assert.deepEqual(persisted.records[0].rows, JSON.parse(archiveBefore).records[0].rows, 'keyboard modifier input did not change terrain');
    assert.equal(persisted.version, 2);
    await click('mapmaker:quit'); await page.locator('dialog.native-mapmaker[data-phase="list"]').waitFor();
    const savedCard = page.locator(`[data-action="mapmaker:open:${persisted.records[0].id}"]`);
    await savedCard.focus(); await page.keyboard.press('Enter'); await editor.waitFor();
    await click('mapmaker:modifiers'); await popup.waitFor();
    assert.deepEqual(await switchState(), Object.fromEntries(rowIndices.map(index => [index, expectedSelection.includes(index)])), 'saved selection is restored when reopening the map');
    await page.keyboard.press('Escape'); await popup.waitFor({ state: 'detached' });
    const screenshot = `modifiers-${width}.png`; await page.screenshot({ path: path.join(output, screenshot) });
    report.cases.push({ width, height, touch, sourceRows: rowIndices, row68Unused: true, pointerToggle: true, enterSpaceToggle: true, typingDoesNotToggle: true, terrainUnchangedAfterSave: true, archiveUnchangedBeforeExplicitSave: true, savedSelectionRestored: true, profileUnchanged: true, selectionSurvivesReopen: true, escapeRetainsEditor: true, closeRestoresFocus: true, resizePreservesSelection: true, screenshot, status: 'passed' });
    await page.waitForLoadState('networkidle'); await context.close(); page = null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.consoleErrors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.httpErrors, []); report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close(); await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report, null, 2));
}
