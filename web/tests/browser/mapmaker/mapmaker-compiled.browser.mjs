import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';
import { nativeViewport } from '../../../src/ui/core/native-viewport.ts';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5174', output: process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker-compiled', timeout: 60000, profile: 'brawlstars.dev.profile.v1', archive: 'brawlstars.dev.mapmaker.v1' };
const game = JSON.parse(await readFile(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const source = JSON.parse(await readFile(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
const report = { status: 'running', url: CONFIG.url, browserRun: true, nativeAndroidComparison: 'unrun', checks: [], errors: [], failedRequests: [], unexpectedHttp: [], screenshots: [], bundle: null };
const browser = await chromium.launch({ headless: true });
await mkdir(CONFIG.output, { recursive: true });
let active;
try {
  for (const [width, height, touch] of [[1280, 720, false], [844, 390, true]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    await context.addInitScript(({ key, fixture }) => { if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(fixture)); }, { key: CONFIG.profile, fixture: { version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', arena: game.maps.find(row => row.GameModeVariation === 'GemGrab').Name, trophies: { shelly: 10 }, wins: 0, played: 0, history: [], difficulty: 'Normal', sound: true, music: true, volume: 0.35 } });
    const page = await context.newPage(); active = page; page.setDefaultTimeout(CONFIG.timeout);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('requestfailed', request => { if (!(request.failure()?.errorText === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(request.url()))) report.failedRequests.push({ url: request.url(), error: request.failure()?.errorText }); });
    page.on('response', response => { if (response.status() >= 400) report.unexpectedHttp.push({ url: response.url(), status: response.status() }); });
    await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
    assert.equal(await page.evaluate(() => typeof window.__brawl), 'undefined', 'production run does not rely on DEV probes');
    const bundlePath = await page.locator('script[type="module"][src]').getAttribute('src');
    const bundleBytes = await (await page.request.get(new URL(bundlePath, CONFIG.url).href)).body();
    report.bundle = { path: bundlePath, sha256: createHash('sha256').update(bundleBytes).digest('hex') };
    const before = await page.evaluate(key => {
      const original = Storage.prototype.setItem; window.__profileWrites = 0;
      Storage.prototype.setItem = function (name, value) { if (name === key) window.__profileWrites++; return original.call(this, name, value); };
      return localStorage.getItem(key);
    }, CONFIG.profile);
    const click = async action => { const node = page.locator(`dialog [data-action="${action}"]`).count().then(count => count ? page.locator(`dialog [data-action="${action}"]`) : page.locator(`[data-action="${action}"]`)); const target = await node; if (touch) await target.tap(); else await target.click(); };
    await click('menu'); await click('mapmaker'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    for (let index = 0; index < source.catalogue.environments.length; index++) {
      const environment = source.catalogue.environments[index];
      await click('mapmaker:new');
      if (index) await click('mapmaker:mode-next');
      await page.locator('#mapmaker-name').fill(`Compiled ${index}`); await click('mapmaker:confirm');
      await page.waitForSelector('dialog.native-mapmaker[data-phase="edit"]');
      assert.equal(await page.locator('canvas.mapmaker-canvas').count(), 1);
      const paletteGeometry = await page.locator('.mapmaker-palette-host').evaluate(host => {
        const remove = host.querySelector('.mapmaker-remove'), nav = host.querySelector('.mapmaker-palette');
        const item = nav.querySelector('.mapmaker-palette-item'), box = item.getBoundingClientRect(), fixed = remove.getBoundingClientRect();
        const scale = parseFloat(host.closest('dialog').style.getPropertyValue('--ui-scale'));
        const outside = document.elementFromPoint(Math.min(innerWidth - 1, fixed.right + 1), fixed.y + fixed.height / 2);
        return { scale, width: box.width, itemHeight: box.height, itemTop: box.y, removeX: fixed.x, removeWidth: fixed.width, removeHeight: fixed.height,
          navX: nav.getBoundingClientRect().x, navTop: nav.getBoundingClientRect().y,
          fixedOutsideScroll: !nav.contains(remove), pressed: remove.getAttribute('aria-pressed'), removeTop: fixed.y,
          svgPointerEvents: getComputedStyle(remove.querySelector('svg')).pointerEvents, outsideAction: outside?.closest('[data-action]')?.getAttribute('data-action') };
      });
      assert.equal(paletteGeometry.fixedOutsideScroll, true, 'Remove remains outside the ordinary tile scroll manager');
      assert.equal(paletteGeometry.pressed, 'true', 'Remove is initially selected');
      assert.ok(Math.abs(paletteGeometry.width - 100 * paletteGeometry.scale) < 0.1, 'source graph constructor slot follows uniform UI scale');
      assert.ok(Math.abs(paletteGeometry.removeWidth - 100 * paletteGeometry.scale) < 0.1);
      assert.ok(Math.abs(paletteGeometry.removeX) < 0.1);
      assert.ok(Math.abs(paletteGeometry.navX - 100 * paletteGeometry.scale) < 0.1);
      const logical = nativeViewport(width, height);
      assert.ok(Math.abs(paletteGeometry.navTop - (logical.height - 136) * logical.scale) < 0.1);
      assert.ok(Math.abs(paletteGeometry.removeTop - (logical.height - 116) * logical.scale) < 0.1);
      assert.ok(Math.abs(paletteGeometry.itemTop - (logical.height - 116) * logical.scale) < 0.1);
      assert.ok(Math.abs(paletteGeometry.itemHeight - 94 * logical.scale) < 0.1);
      assert.ok(Math.abs(paletteGeometry.removeHeight - 90 * logical.scale) < 0.1);
      assert.equal(paletteGeometry.svgPointerEvents, 'none');
      assert.notEqual(paletteGeometry.outsideAction, 'mapmaker:tile:.', 'selected artwork outside the Remove slot does not expand its hitbox');
      const scroller = page.locator('.mapmaker-palette');
      await scroller.evaluate(node => { node.scrollLeft = node.scrollWidth; });
      const scrollBeforeSelection = await scroller.evaluate(node => node.scrollLeft);
      const lastTile = scroller.locator('.mapmaker-palette-item').last();
      const lastAction = await lastTile.getAttribute('data-action');
      await click(lastAction);
      assert.equal(await page.locator(`[data-action="${lastAction}"]`).getAttribute('aria-pressed'), 'true');
      const scrollAfterSelection = await scroller.evaluate(node => ({ left: node.scrollLeft, max: Math.max(0, node.scrollWidth - node.clientWidth) }));
      assert.ok(Math.abs(scrollAfterSelection.left - Math.min(scrollBeforeSelection, scrollAfterSelection.max)) <= 1, 'selection redraw preserves the available palette region, including viewports where all tiles fit');
      const fixedAfter = await page.locator('.mapmaker-remove').boundingBox();
      assert.ok(Math.abs(fixedAfter.x - paletteGeometry.removeX) < 0.1, 'scrolling does not move Remove');
      await click('mapmaker:tile:.');
      const duplicatesWall1 = environment.theme === 'Default' || environment.theme === 'DefaultShowdown';
      assert.equal(await page.locator('.mapmaker-palette image[href^="data:image/png"]').count(), duplicatesWall1 ? 16 : 17, 'source terrain plus five prepared special models; duplicate wall2 stays hidden in Default');
      assert.equal(await page.locator('[data-action="mapmaker:tile:X"]').count(), duplicatesWall1 ? 0 : 1, 'wall2 follows its source model/submesh eligibility');
      const pixels = await page.locator('.mapmaker-palette image[href^="data:image/png"]').evaluateAll(async nodes => Promise.all(nodes.map(async node => {
        const image = new Image(); image.src = node.getAttribute('href'); await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
        const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let visible = 0; for (let offset = 3; offset < data.length; offset += 4) if (data[offset]) visible++;
        return { action: node.closest('[data-action]')?.getAttribute('data-action'), visible };
      })));
      assert.ok(pixels.every(item => item.visible > 0), `each palette icon contains visible source geometry: ${JSON.stringify(pixels)}`);
      assert.ok((await page.locator('dialog.native-mapmaker').innerText()).includes(source.catalogue.texts.EN[source.catalogue.modes[environment.mode].TID]));
      const bounds = await page.locator('canvas.mapmaker-canvas').boundingBox(); assert.ok(bounds);
      if (!index) {
        await click('mapmaker:tile:M');
        if (touch) await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
        else await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
        await click('mapmaker:undo'); await click('mapmaker:redo');
      }
      await click('mapmaker:save');
      await page.waitForFunction(({ key, count }) => JSON.parse(localStorage.getItem(key) ?? 'null')?.records.length === count, { key: CONFIG.archive, count: index + 1 });
      const records = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).records, CONFIG.archive), saved = records.at(-1);
      assert.equal(saved.environment, environment.key);
      if (!index) {
        const rows = source.catalogue.templates[environment.template].rows;
        assert.equal(saved.rows[Math.floor(rows.length / 2)][Math.floor(rows[0].length / 2)], 'M', 'real pointer painting reaches the centered source template cell');
      }
      await page.waitForSelector('.mapmaker-cell-grid'); await click('mapmaker:grid');
      assert.equal(await page.locator('.mapmaker-cell-grid').count(), 0, 'grid toggle changes rendered geometry'); await click('mapmaker:grid');
      const shot = `mapmaker-${width}-${environment.mode}.png`; await page.screenshot({ path: path.join(CONFIG.output, shot) }); report.screenshots.push(shot);
      await click('mapmaker:quit'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
      if (!index) {
        await click(`mapmaker:record-menu:${saved.id}`); await click(`mapmaker:play:${saved.id}`);
        await page.waitForSelector('[data-action="pause"]'); await click('pause'); await click('exit');
        await page.waitForSelector('dialog.native-mapmaker[data-phase="edit"]'); await click('mapmaker:quit');
      }
      report.checks.push({ viewport: { width, height, touch }, mode: environment.mode, savedRows: saved.rows.length, savedColumns: saved.rows[0].length, result: 'passed', fixedRemove: true, graphPaletteSlots: true, paletteScrollRetained: true, paletteYAndHeights: true, boundedPaletteHitbox: true });
    }
    await page.keyboard.press('Escape'); await page.waitForSelector('dialog.native-mapmaker', { state: 'detached' });
    assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), before);
    assert.equal(await page.evaluate(() => window.__profileWrites), 0, 'Map Maker and its local test never write the profile');
    await context.close(); active = null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.unexpectedHttp, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  if (active && !active.isClosed()) await active.screenshot({ path: path.join(CONFIG.output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close(); await writeFile(path.join(CONFIG.output, 'verification.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
}
