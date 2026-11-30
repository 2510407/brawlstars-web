import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = 'test-results/lobby-background';
const root = 'bgr_thunderfrogs';
const graphPath = '/assets/native/background_thunderfrogs/ui.json';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
await mkdir(output, { recursive: true });
const report = { status: 'running', url, runnerSha256: sha(await readFile('tests/browser/shell/lobby-background.browser.mjs')), cases: [], integrityCases: [], bundleChecks: [], errors: [], scope: 'Source background acquisition, nested playback, resize, collection return, music preferences and integrity failure recovery in compiled Chrome; Android full-scene parity and native theme selector remain unverified.' };
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=default'] });
try {
  for (const viewport of [{ width: 1600, height: 900 }, { width: 1280, height: 720 }, { width: 844, height: 390 }]) {
    console.log(`Opening ${viewport.width}x${viewport.height}`);
    const page = await browser.newPage({ viewport, hasTouch: viewport.width === 844 });
    page.setDefaultTimeout(60000);
    page.on('pageerror', e => report.errors.push(e.message));
    const requests = [];
    page.on('request', request => requests.push(new URL(request.url()).pathname));
    await page.addInitScript(() => {
      window.__lobbyAudioTest = [];
      window.Audio = new Proxy(window.Audio, { construct(target, args) { const audio = Reflect.construct(target, args); window.__lobbyAudioTest.push(audio); return audio; } });
    });
    await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, name: 'Background verification', selected: 'colt', mode: 'GemGrab', arena: '', difficulty: 'Normal', trophies: {}, wins: 0, played: 0, sound: false, music: false, volume: .35, history: [] })));
    await page.goto(url);
    await page.waitForSelector('.native-home');
    console.log('Home ready');
    report.bundleChecks.push({ ...await assertCompiledEntry(page), viewport });
    const background = page.locator('#native-background');
    assert.equal(await background.locator(`[data-native-path="${root}"]`).count(), 1);
    assert.equal(await background.locator('[data-native-motion]').count(), 436);
    for (const index of [98, 207, 316, 425]) {
      assert.equal(await background.locator(`[data-native-path="bgr_thunderfrogs/@8/@${index}"]`).count(), 0);
    }
    assert.equal(requests.filter(path => path === graphPath).length, 1);
    assert.equal(requests.filter(path => path === '/assets/native/background_basic/ui.json').length, 1);
    assert.deepEqual(await page.evaluate(() => [getComputedStyle(document.body, '::before').content, getComputedStyle(document.body, '::after').content]), ['none', 'none']);
    const music = await page.evaluate(() => {
      const audio = window.__lobbyAudioTest.find(audio => audio.src.endsWith('/frog_stars_menu_music_01.ogg'));
      return audio && { loop: audio.loop, volume: audio.volume, paused: audio.paused };
    });
    assert.deepEqual(music, { loop: true, volume: 0.35 * 0.6, paused: true });
    assert.ok(requests.includes('/assets/native/background_thunderfrogs/atlas-0-straight.webp'));
    const response = await page.request.get(new URL(graphPath, url).href);
    assert.equal(sha(await response.body()), sha(await readFile(`public${graphPath}`)));
    const props = background.locator(`[data-native-path^="${root}/@10/"] [data-native-motion]`);
    assert.equal(await props.count(), 4);
    const before = await props.evaluateAll(nodes => nodes.map(node => node.getAttribute('transform')));
    await page.waitForFunction(({ root, before }) => {
      const nodes = [...document.querySelectorAll(`#native-background [data-native-path^="${root}/@10/"] [data-native-motion]`)];
      return nodes.every((node, i) => node.getAttribute('transform') !== before[i]);
    }, { root, before });
    console.log('All props animating');
    await page.screenshot({ path: `${output}/${viewport.width}-lobby.png` });
    const hidden = await page.addStyleTag({ content: '#app,#game,#labels{visibility:hidden!important}' });
    await page.screenshot({ path: `${output}/${viewport.width}-background.png` });
    console.log('Screenshots captured');
    await hidden.evaluate(node => node.remove());
    const profile = await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1'));
    await page.locator('[data-action="brawlers"]').click();
    await page.waitForSelector('.native-collection');
    assert.equal(await page.locator('.native-collection [data-native-path="bgr"]').count(), 1);
    assert.equal(await page.locator('.native-collection [data-native-path="bgr_thunderfrogs"]').count(), 0);
    await page.screenshot({ path: `${output}/${viewport.width}-collection.png` });
    await page.locator('[data-action="close"]').click();
    await page.waitForSelector('.native-home');
    await page.setViewportSize({ width: viewport.width + 1, height: viewport.height + 1 });
    assert.equal(await background.locator('[data-native-motion]').count(), 436);
    assert.equal(await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1')), profile);
    assert.equal(requests.filter(path => path === graphPath).length, 1);
    report.cases.push({ viewport, graphAcquiredOnce: true, sourceGraphSha256: sha(await response.body()), motionBindings: 436, authoredHiddenSkulls: 4, allFourPropsAnimate: true, resizeAndCollectionReturn: true, sourceMenuMusic: music, profilePreserved: true });
    await page.close();
    console.log('Case passed');
  }
  for (const fault of ['http', 'hash']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.setDefaultTimeout(60000);
    await page.route(`**${graphPath}`, route => route.fulfill(fault === 'http' ? { status: 503, body: 'injected unavailable artwork' } : { status: 200, contentType: 'application/json', body: '{}' }));
    await page.goto(url);
    await page.locator('.error-screen').waitFor();
    assert.match(await page.locator('.error-screen').innerText(), /lobby artwork could not be loaded/);
    assert.equal(await page.locator('.native-home').count(), 0);
    await page.unroute(`**${graphPath}`);
    await page.locator('[data-action="reload"]').click();
    await page.waitForSelector('.native-home');
    report.bundleChecks.push({ ...await assertCompiledEntry(page), caseLabel: `recover-${fault}` });
    report.integrityCases.push({ fault, failedClosed: true, ordinaryReloadRecovered: true });
    await page.close();
  }
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
} finally {
  await browser.close();
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
