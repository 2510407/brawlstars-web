import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = path.resolve(process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker-super-charge');
const profileKey = 'brawlstars.dev.profile.v1';
const archiveKey = 'brawlstars.dev.mapmaker.v1';
const sourceEnvironment = 'MineEnvironment:GemGrab';
const report = {
  status: 'running', url,
  fixture: { profile: 'synthetic selected=max', sourceEnvironment, mapName: 'Charge Map' },
  viewports: [], bundles: [], pageErrors: [], consoleErrors: [], failedRequests: [], expectedMediaAborts: [], httpErrors: [],
  limits: [
    'Compiled UI-only smoke: all application navigation and input use visible controls, keyboard, or touch; there are no __brawl or app-internal reads.',
    'The complete 9.216666… second battle introduction is allowed to run naturally. No simulation clock or frame rate is accelerated.',
    'DOM meter values are captured as rendered UI observations. This test makes no 2x, FPS, or frame-timing claim; CPU tests establish the charge math.',
    'The unranked Map Maker practice run is checked for byte-identical profile and map archive storage after returning through Pause → Exit to Lobby.',
    'Native Android comparison is not performed here.',
  ],
};

await mkdir(output, { recursive: true });
await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
const browser = await chromium.launch({ headless: true });
let page = null;
try {
  for (const [width, height, touch] of [[1280, 720, false], [844, 390, true]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    await context.addInitScript((key) => {
      localStorage.setItem(key, JSON.stringify({
        version: 1, name: 'Super Charge Smoke', selected: 'max', mode: 'GemGrab',
        trophies: { max: 10 }, wins: 0, played: 0, history: [], sound: false, music: false,
      }));
    }, profileKey);
    page = await context.newPage();
    page.setDefaultTimeout(60000);
    page.on('pageerror', error => report.pageErrors.push(error.message));
    page.on('console', message => {
      if (message.type() !== 'error') return;
      const text = message.text();
      if (/\/assets\/audio\/(?:menu|battle|shot)\.ogg/.test(text) && /ERR_ABORTED/.test(text)) return;
      report.consoleErrors.push(text);
    });
    page.on('requestfailed', request => {
      const item = { url: request.url(), error: request.failure()?.errorText, resourceType: request.resourceType() };
      const pathname = new URL(request.url()).pathname;
      if (item.error === 'net::ERR_ABORTED' && item.resourceType === 'media' && /^\/assets\/audio\/(?:menu|battle|shot)\.ogg$/.test(pathname)) report.expectedMediaAborts.push(item);
      else report.failedRequests.push(item);
    });
    page.on('response', response => {
      if (response.status() >= 400) report.httpErrors.push({ url: response.url(), status: response.status() });
    });

    await page.goto(url);
    await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
    assert.ok(entry, 'compiled entry bundle script is missing');
    const servedBytes = await (await page.request.get(new URL(entry, url).href)).body();
    const servedSha256 = createHash('sha256').update(servedBytes).digest('hex');
    const distPath = path.resolve('dist', entry.slice(1));
    const distSha256 = createHash('sha256').update(await readFile(distPath)).digest('hex');
    assert.equal(servedSha256, distSha256, 'served JavaScript must match the current dist bundle');
    if (report.bundles.length) assert.equal(servedSha256, report.bundles[0].servedSha256, 'bundle changed between viewport runs');
    report.bundles.push({ path: entry, distPath, servedSha256, distSha256, matchesDist: true });

    const clickAction = async action => {
      const node = page.locator(`[data-action="${action}"]`).last();
      await node.waitFor({ state: 'visible' });
      assert.equal(await node.count(), 1, `visible UI action ${action} exists once`);
      if (touch) await node.tap(); else await node.click();
    };
    const readStorage = key => page.evaluate(storageKey => localStorage.getItem(storageKey), key);
    const waitForSavedMap = () => page.waitForFunction(key => JSON.parse(localStorage.getItem(key) ?? '{}').records?.length === 1, archiveKey);
    const profileBefore = await readStorage(profileKey);
    assert.ok(profileBefore, 'synthetic profile fixture was installed');
    assert.equal(await readStorage(archiveKey), null, 'each viewport starts with an empty local map archive');

    await clickAction('menu');
    await clickAction('mapmaker');
    await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await clickAction('mapmaker:new');
    await page.locator('#mapmaker-name').fill('Charge Map');
    await clickAction('mapmaker:confirm');
    await page.locator('canvas.mapmaker-canvas').waitFor();
    await clickAction('mapmaker:save');
    await waitForSavedMap();
    const baselineArchiveBytes = await readStorage(archiveKey);
    const baselineEnvelope = JSON.parse(baselineArchiveBytes);
    const baselineRecord = baselineEnvelope.records[0];
    assert.equal(baselineEnvelope.version, 2);
    assert.equal(baselineRecord.environment, sourceEnvironment, 'new map uses the source Gem Grab Map Maker environment');
    assert.deepEqual(baselineRecord.modifiers ?? [], [], 'new map has no selected modifiers before the UI toggle');
    const baselineRows = [...baselineRecord.rows];

    await clickAction('mapmaker:modifiers');
    const popup = page.locator('[data-mapmaker-modifiers]');
    await popup.waitFor({ state: 'visible' });
    const row13 = page.locator('[data-action="mapmaker:modifier-toggle:13"]');
    assert.equal(await row13.getAttribute('role'), 'switch');
    assert.equal(await row13.getAttribute('aria-checked'), 'false', 'row 13 starts off');
    if (touch) await row13.tap(); else await row13.click();
    assert.equal(await row13.getAttribute('aria-checked'), 'true', 'UI input turns row 13 on');
    await clickAction('mapmaker:cancel-modifiers');
    await popup.waitFor({ state: 'detached' });
    assert.equal(await readStorage(archiveKey), baselineArchiveBytes, 'modifier UI selection is not persisted before explicit Save');
    await clickAction('mapmaker:save');
    await page.waitForFunction(({ key, expected }) => JSON.parse(localStorage.getItem(key) ?? '{}').records?.[0]?.modifiers?.join(',') === expected.join(','), { key: archiveKey, expected: [13] });
    const savedArchiveBytes = await readStorage(archiveKey);
    const savedEnvelope = JSON.parse(savedArchiveBytes);
    const savedRecord = savedEnvelope.records[0];
    assert.equal(savedEnvelope.version, 2);
    assert.deepEqual(savedRecord.modifiers, [13]);
    assert.deepEqual(savedRecord.rows, baselineRows, 'saving row 13 leaves the map terrain rows unchanged');
    assert.equal(await readStorage(profileKey), profileBefore, 'Map Maker authoring leaves profile bytes unchanged');

    await clickAction('mapmaker:quit');
    await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    const menuAction = `mapmaker:record-menu:${savedRecord.id}`;
    const recordMenu = page.locator(`[data-action="${menuAction}"]`).last();
    await recordMenu.scrollIntoViewIfNeeded();
    if (touch) await recordMenu.tap(); else await recordMenu.click();
    const playAction = `mapmaker:play:${savedRecord.id}`;
    await page.locator(`[data-action="${playAction}"]`).waitFor({ state: 'visible' });
    await clickAction(playAction);

    await page.waitForSelector('.native-battle-intro');
    assert.equal(await page.locator('.match-screen').count(), 0, 'combat does not start before the introduction completes');
    await page.waitForFunction(() => {
      const actors = [...document.querySelectorAll('[data-intro-actor]')];
      return actors.length === 6 && actors.every(canvas => {
        if (!canvas.width || !canvas.height) return false;
        const context = canvas.getContext('2d');
        if (!context) return false;
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) return true;
        return false;
      });
    });
    const introActors = await page.locator('[data-intro-actor]').evaluateAll(canvases => canvases.map(canvas => {
      const context = canvas.getContext('2d');
      if (!context) return { visiblePixels: 0 };
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let visiblePixels = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) visiblePixels++;
      return { visiblePixels };
    }));
    assert.ok(introActors.every(actor => actor.visiblePixels > 0), 'introduction renders visible brawler actor surfaces');
    await page.screenshot({ path: path.join(output, `mapmaker-super-charge-${width}-intro.png`) });
    const introObservedAt = await page.evaluate(() => performance.now());
    await page.waitForSelector('.match-screen');
    const introRemainderMs = await page.evaluate(start => performance.now() - start, introObservedAt);
    const hud = page.locator('.native-match-hud svg').first();
    await hud.waitFor({ state: 'visible' });
    const gameCanvas = page.locator('#game');
    await gameCanvas.waitFor({ state: 'visible' });
    const gameCanvasBounds = await gameCanvas.boundingBox();
    assert.ok(gameCanvasBounds && gameCanvasBounds.width > 0 && gameCanvasBounds.height > 0, 'combat actor renderer canvas is visible');
    await page.waitForFunction(() => {
      const button = document.querySelector('[data-control="super"]');
      return button && button.getAttribute('data-charge-frame') !== null;
    });
    await page.waitForFunction(() => [...document.querySelectorAll('.native-fighter-label')].some(label => !label.hidden && !!label.getAttribute('aria-label')));
    const visibleFighterLabels = await page.locator('.native-fighter-label:not([hidden])').evaluateAll(labels => labels.map(label => label.getAttribute('aria-label')));
    assert.ok(visibleFighterLabels.length > 0, 'at least one in-combat fighter actor label is visible');
    const readSuperUi = () => page.evaluate(() => [...document.querySelectorAll('[data-control="super"], .super-button')].map(node => ({
      className: node.className?.baseVal ?? node.className,
      chargeCss: node.style.getPropertyValue('--charge') || getComputedStyle(node).getPropertyValue('--charge'),
      nativeState: node.getAttribute('data-native-state'),
      chargeFrame: node.getAttribute('data-charge-frame'),
      ariaValueNow: node.getAttribute('aria-valuenow'),
      svgProgress: [...node.querySelectorAll('svg path, svg circle, .super-fill')].map(shape => ({
        tag: shape.tagName.toLowerCase(), fill: shape.getAttribute('fill'), strokeDasharray: shape.getAttribute('stroke-dasharray'), strokeDashoffset: shape.getAttribute('stroke-dashoffset'), width: shape.style.width,
      })),
    })));
    const superUiBefore = await readSuperUi();

    let movement;
    if (touch) {
      const bounds = await gameCanvas.boundingBox();
      assert.ok(bounds && bounds.width > 0 && bounds.height > 0);
      const x = Math.round(bounds.x + bounds.width * 0.20), y = Math.round(bounds.y + bounds.height * 0.55);
      const session = await context.newCDPSession(page);
      const started = Date.now();
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x, y }] });
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: x + 38, y }] });
      await page.locator('[data-stick="move"].pressed').waitFor({ state: 'visible' });
      await page.waitForTimeout(2200);
      const heldMs = Date.now() - started;
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await session.detach();
      assert.ok(heldMs >= 2000, 'touch move gesture was held for at least two seconds');
      movement = { input: 'touch move stick', heldMs, stickPressedDuringGesture: true };
    } else {
      const started = Date.now();
      await page.keyboard.down('d');
      await page.waitForTimeout(2200);
      const heldMs = Date.now() - started;
      await page.keyboard.up('d');
      assert.ok(heldMs >= 2000, 'keyboard movement was held for at least two seconds');
      movement = { input: 'keyboard D', heldMs };
    }
    const superUiAfter = await readSuperUi();
    for (const snapshot of [superUiBefore, superUiAfter]) {
      assert.equal(snapshot.length, 1, 'the actual native Super meter is present');
      const frame = Number(snapshot[0].chargeFrame);
      assert.ok(snapshot[0].chargeFrame !== null && Number.isInteger(frame) && frame >= 0 && frame < 200,
        'the rendered Super meter exposes a valid source timeline frame');
    }
    await page.screenshot({ path: path.join(output, `mapmaker-super-charge-${width}-combat.png`) });

    await clickAction('pause');
    await page.locator('[data-action="exit"]').waitFor({ state: 'visible' });
    await clickAction('exit');
    await page.waitForSelector('dialog.native-mapmaker[data-phase="edit"]');
    assert.equal(await readStorage(archiveKey), savedArchiveBytes, 'unranked practice leaves the saved map archive byte-identical');
    assert.equal(await readStorage(profileKey), profileBefore, 'unranked practice leaves profile bytes byte-identical');
    await clickAction('mapmaker:quit');
    await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    assert.equal(await readStorage(archiveKey), savedArchiveBytes, 'normal return to the Map Maker list retains the same archive');
    assert.equal(await readStorage(profileKey), profileBefore, 'normal return retains the same synthetic profile');

    const viewportReport = {
      width, height, touch, sourceEnvironment, mapId: savedRecord.id,
      modifier13Saved: true, rowsUnchanged: true, fullIntroNaturallyCompleted: true,
      introRemainderMs, introActors, combatHudVisible: true, combatActorCanvasVisible: true,
      visibleFighterLabels,
      movement, superUiBefore, superUiAfter,
      archiveUnchangedAfterPractice: true, profileUnchangedAfterPractice: true,
      screenshots: [`mapmaker-super-charge-${width}-intro.png`, `mapmaker-super-charge-${width}-combat.png`],
      status: 'passed',
    };
    report.viewports.push(viewportReport);
    await context.close();
    page = null;
  }
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.consoleErrors, []);
  assert.deepEqual(report.failedRequests, []);
  assert.deepEqual(report.httpErrors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
