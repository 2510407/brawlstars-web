import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker-placement', profile: 'brawlstars.dev.profile.v1', archive: 'brawlstars.dev.mapmaker.v1', timeout: 60000 };
const source = JSON.parse(await readFile(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
const graph = JSON.parse(await readFile(new URL('../../../public/assets/native/mapmaker/ui.json', import.meta.url), 'utf8'));
const game = JSON.parse(await readFile(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const MODES = [{ label: 'NORMAL', frame: 0 }, { label: 'MIRROR_X', frame: 1 }, { label: 'MIRROR_Y', frame: 2 }, { label: 'MIRROR_DIAGONAL', frame: 4 }, { label: 'MIRROR_BOTH', frame: 3 }];
const report = { status: 'running', url: CONFIG.url, browserRun: true, nativeAndroidComparison: 'unrun', checks: [], errors: [], failedRequests: [], teardownAborts: [], unexpectedHttp: [], screenshots: [], bundle: null };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let active;
try {
  for (const [width, height, touch] of [[1280, 720, false], [844, 390, true]]) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch });
    await context.addInitScript(({ key, fixture }) => localStorage.setItem(key, JSON.stringify(fixture)), { key: CONFIG.profile, fixture: { version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', arena: game.maps.find(row => row.GameModeVariation === 'GemGrab').Name, trophies: { shelly: 10 }, wins: 0, played: 0, history: [], difficulty: 'Normal', sound: false, music: false, volume: 0.35 } });
    const page = await context.newPage(); active = page; page.setDefaultTimeout(CONFIG.timeout);
    let closing = false;
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) report.unexpectedHttp.push({ url: response.url(), status: response.status() }); });
    page.on('requestfailed', request => {
      const item = { url: request.url(), error: request.failure()?.errorText };
      if (closing && item.error === 'net::ERR_ABORTED') report.teardownAborts.push(item);
      else if (!(item.error === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(request.url()))) report.failedRequests.push(item);
    });
    await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
    const bundlePath = await page.locator('script[type="module"][src]:not([src="/@vite/client"])').getAttribute('src');
    if (bundlePath.startsWith('/assets/')) {
      assert.equal(await page.evaluate(() => typeof window.__brawl), 'undefined');
      const bytes = await (await page.request.get(new URL(bundlePath, CONFIG.url).href)).body();
      report.bundle = { path: bundlePath, sha256: createHash('sha256').update(bytes).digest('hex') };
    }
    const profileBefore = await page.evaluate(key => {
      const original = Storage.prototype.setItem; window.__placementProfileWrites = 0;
      Storage.prototype.setItem = function (name, value) { if (name === key) window.__placementProfileWrites++; return original.call(this, name, value); };
      return localStorage.getItem(key);
    }, CONFIG.profile);
    const click = async action => { const node = page.locator(`[data-action="${action}"]`); if (touch) await node.tap(); else await node.click(); };
    const savedRows = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null')?.records?.[0]?.rows ?? null, CONFIG.archive);
    const saveRows = async expected => {
      await click('mapmaker:save');
      await page.waitForFunction(({ key, rows }) => JSON.stringify(JSON.parse(localStorage.getItem(key) ?? 'null')?.records?.[0]?.rows) === JSON.stringify(rows), { key: CONFIG.archive, rows: expected });
      await page.waitForFunction(() => !document.querySelector('dialog.native-mapmaker')?.hasAttribute('aria-busy'));
      assert.deepEqual(await savedRows(), expected);
    };
    await click('menu'); await click('mapmaker'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await click('mapmaker:new'); await page.locator('#mapmaker-name').fill('Mirror modes'); await click('mapmaker:confirm');
    await page.waitForSelector('canvas.mapmaker-canvas');
    const environment = source.catalogue.environments[0], pristine = source.catalogue.templates[environment.template].rows;
    const columns = pristine[0].length, rows = pristine.length;
    await click('mapmaker:tile:M');
    await page.evaluate(() => { window.__placementCanvas = document.querySelector('canvas.mapmaker-canvas'); });
    for (let mode = 0; mode < MODES.length; mode++) {
      if (mode) await click('mapmaker:placement');
      const binding = MODES[mode], buttonPath = 'map_editor_mode/button_mode';
      const button = page.locator(`[data-native-path="${buttonPath}"]`);
      assert.ok((await button.textContent()).includes(source.catalogue.texts.EN[`TID_MAP_EDITOR_PLACEMENT_MODE_${binding.label}`]));
      const root = graph.clips[graph.exports.map_editor_mode], clip = graph.clips[root.children[root.names.indexOf('button_mode')]];
      const wantedPaths = clip.frames[binding.frame].map(([index]) => `${buttonPath}/${clip.names[index] || `@${index}`}`);
      const actualPaths = await page.locator('.mapmaker-hud svg [data-native-path]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-native-path')).filter(name => name.startsWith('map_editor_mode/button_mode/') && !name.slice('map_editor_mode/button_mode/'.length).includes('/')));
      assert.deepEqual(actualPaths.sort(), wantedPaths.sort(), `authored pose for raw mode ${mode}`);
      assert.equal(await page.evaluate(() => document.querySelector('canvas.mapmaker-canvas') === window.__placementCanvas), true, 'mode changes retain canvas');
      if (mode === 2 && !touch) { await page.setViewportSize({ width: 1180, height: 680 }); await page.waitForFunction(() => document.querySelector('.mapmaker-cell-grid')?.getAttribute('viewBox') === '0 0 1180 680'); }
      const x = Math.floor(columns / 2) - 3, y = Math.floor(rows / 2) - 3;
      const point = await page.locator('.mapmaker-cell-grid').evaluate((svg, { x, y, columns }) => {
        const numbers = [...svg.querySelector('path').getAttribute('d').matchAll(/M([^,]+),([^L]+)L([^,]+),([^M]+)/g)].map(match => match.slice(1).map(Number));
        const vertical = numbers[x], nextVertical = numbers[x + 1], horizontal = numbers[columns + 1 + y], nextHorizontal = numbers[columns + 2 + y];
        const box = svg.getBoundingClientRect();
        return { x: box.x + (vertical[0] + nextVertical[0]) / 2, y: box.y + (horizontal[1] + nextHorizontal[1]) / 2 };
      }, { x, y, columns });
      assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
      assert.equal(await page.evaluate(point => document.elementFromPoint(point.x, point.y)?.tagName, point), 'CANVAS');
      const expected = [...pristine], targets = [[x, y]];
      if (mode === 1 || mode === 4) targets.push([columns - 1 - x, y]);
      if (mode === 2 || mode === 4) targets.push([x, rows - 1 - y]);
      if (mode === 3 || mode === 4) targets.push([columns - 1 - x, rows - 1 - y]);
      for (const [tx, ty] of targets) { assert.doesNotMatch(pristine[ty][tx], /\d/); expected[ty] = expected[ty].slice(0, tx) + 'M' + expected[ty].slice(tx + 1); }
      if (touch) await page.touchscreen.tap(point.x, point.y); else await page.mouse.click(point.x, point.y);
      await saveRows(expected);
      await click('mapmaker:undo'); await click('mapmaker:redo'); await saveRows(expected);
      await click('mapmaker:undo'); await saveRows(pristine);
      const shot = `mode-${mode}-${touch ? 'touch' : 'desktop'}.png`; await page.screenshot({ path: path.join(CONFIG.output, shot) }); report.screenshots.push(shot);
      report.checks.push({ viewport: { width, height, touch }, rawMode: mode, frame: binding.frame, targetCells: targets, result: 'passed' });
    }
    await click('mapmaker:placement');
    assert.ok((await page.locator('[data-native-path="map_editor_mode/button_mode"]').textContent()).includes(source.catalogue.texts.EN.TID_MAP_EDITOR_PLACEMENT_MODE_NORMAL));
    await click('mapmaker:quit'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await page.keyboard.press('Escape'); await page.waitForSelector('dialog.native-mapmaker', { state: 'detached' });
    await page.waitForSelector('.native-home'); await page.waitForLoadState('networkidle');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), profileBefore);
    assert.equal(await page.evaluate(() => window.__placementProfileWrites), 0);
    closing = true; await context.close(); active = null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.unexpectedHttp, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  if (active && !active.isClosed()) await active.screenshot({ path: path.join(CONFIG.output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close(); await writeFile(path.join(CONFIG.output, 'verification.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
}
