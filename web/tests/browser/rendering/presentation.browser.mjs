import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/presentation', timeout: 60000 };
const report = { status: 'running', checks: [], errors: [], failures: [], nativeAndroidComparison: 'unrun' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch();
let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home', { timeout: CONFIG.timeout });
  const first = await page.locator('[data-native-motion]').first().getAttribute('transform');
  await page.waitForTimeout(300);
  assert.notEqual(await page.locator('[data-native-motion]').first().getAttribute('transform'), first);
  assert.equal(await page.evaluate(() => window.__brawl.nativeMotion.diagnostics.bindings), 432);
  const exact = await page.evaluate(async () => {
    window.__brawl.nativeMotion.setPaused(true);
    const data = await fetch('/assets/native/background_basic/ui.json').then(response => response.json());
    const { elapsed } = window.__brawl.nativeMotion.diagnostics;
    const clip = Object.values(data.clips).find(clip => clip.frames.length === 600);
    const frame = Math.floor(elapsed * clip.fps / 1000) % clip.frames.length;
    return { actual: document.querySelector('[data-native-motion]').getAttribute('transform'), expected: `matrix(${data.matrices[clip.frames[frame][0][1]].join(' ')})` };
  });
  assert.equal(exact.actual, exact.expected);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(80);
  assert.equal(await page.evaluate(() => window.__brawl.nativeMotion.diagnostics.running), false);
  const paused = await page.locator('[data-native-motion]').first().getAttribute('transform');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('[data-native-motion]').first().getAttribute('transform'), paused);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.__brawl.nativeMotion.diagnostics.running), true);
  report.checks.push('432 source instances advance; exact sampled matrix matches the authored frame; reduced motion stops and resumes playback');

  for (let cycle = 0; cycle < 3; cycle++) {
    await page.locator('[data-action=brawlers]').click(); await page.waitForSelector('.native-collection');
    const cardWidth = await page.locator('.native-brawler-card[data-value=shelly]').evaluate(node => node.getBoundingClientRect().width);
    const input = page.locator('#brawler-search'); await input.focus(); await input.fill('shelly');
    await page.waitForTimeout(150);
    assert.equal(await input.evaluate(node => document.activeElement === node), true);
    assert.ok(Math.abs(await page.locator('.native-brawler-card:visible').evaluate(node => node.getBoundingClientRect().width) - cardWidth) < 1);
    assert.equal(await page.locator('[data-native-loop] > g').evaluateAll(nodes => nodes.filter(node => node.style.display !== 'none').length), 1);
    assert.equal(await page.evaluate(() => window.__brawl.nativeMotion.diagnostics.bindings), 901);
    if (!cycle) await page.screenshot({ path: `${CONFIG.output}/collection.png` });
    if (!cycle) {
      await page.setViewportSize({ width: 844, height: 390 });
      assert.equal(await page.locator('#brawler-search').inputValue(), 'shelly');
      assert.equal(await page.locator('.native-brawler-card:visible').count(), 1);
      assert.equal(await page.locator('#brawler-search').evaluate(node => document.activeElement === node), true);
      await page.locator('[data-action=reset-brawler-search]').click();
      assert.equal(await page.locator('.native-brawler-card:visible').count(), 111);
      await page.locator('[data-action=sort-brawlers]').click();
      assert.ok((await page.locator('[data-native-path="screen_header/header_brawlers/button_sorting/txt"]').textContent()).includes('Least Trophies'));
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await page.locator('[data-action=close]').click();
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(() => window.__brawl.nativeMotion.diagnostics.bindings), 432);
  }
  report.checks.push('37 native nine-slice selection frames: exactly one visible; stable filtered card width; source search/reset/sort; query and focus survive resize; three open/close cycles return to 432 bindings');

  await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen', { timeout: CONFIG.timeout });
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.__brawl.nativeMotion.diagnostics.running), false);
  await page.evaluate(() => {
    window.__presentationTimer = document.querySelector('[data-native-path="ingame_hud_top/countdown_cont/countdown_text"] tspan');
    window.__brawl.match.score[0] += 1;
  });
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.__presentationTimer.isConnected && window.__presentationTimer === document.querySelector('[data-native-path="ingame_hud_top/countdown_cont/countdown_text"] tspan')), true);
  await page.keyboard.press('Escape'); await page.locator('[data-action=exit]').click();
  await page.waitForSelector('.native-home'); await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.__brawl.nativeMotion.diagnostics.running), true);
  report.checks.push('UI animation suspends during combat and resumes on returning to the lobby; score updates retain the same attached timer element');

  for (const [width, height] of [[1440, 900], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const progress of [0, 50, 100]) {
      const bounds = await page.evaluate(async progress => {
        const [{ NativeUI }, { NativeAssets }, { nativeLoading }] = await Promise.all([import('/src/ui/core/native.ts'), import('/src/ui/shell/native-assets.ts'), import('/src/ui/loading/native-loading.ts')]);
        document.querySelector('#loading-fixture')?.remove();
        const fixture = document.createElement('section'); fixture.id = 'loading-fixture'; fixture.className = 'loading-screen native-loading'; fixture.style.cssText = 'position:fixed;inset:0;z-index:100';
        const assets = { loading: await NativeUI.load('loading'), state: NativeAssets.prototype.state };
        fixture.innerHTML = nativeLoading(assets, progress, innerWidth, innerHeight); document.body.append(fixture);
        const text = fixture.querySelector('.native-loading-widget text').getBoundingClientRect();
        const logos = fixture.querySelectorAll('[data-native-path="loading_screen/logo_EN"]').length;
        const wrong = fixture.querySelector('[data-native-path="loading_screen/logo_KR"], [data-native-path="loading_screen/buttons_tencent"], .loading-track');
        return { left: text.left, top: text.top, right: text.right, bottom: text.bottom, logos, wrong: !!wrong };
      }, progress);
      assert.equal(bounds.logos, 1); assert.equal(bounds.wrong, false);
      assert.ok(bounds.left >= 0 && bounds.top >= 0 && bounds.right <= width && bounds.bottom <= height, JSON.stringify(bounds));
      await page.screenshot({ path: `${CONFIG.output}/loading-${width}-${height}-${progress}.png` });
    }
  }
  await page.evaluate(() => document.querySelector('#loading-fixture')?.remove());
  report.checks.push('Source loading bar at 0/50/100%, one English logo, no regional login controls; progress remains inside desktop, mobile landscape and portrait viewports');
  const disposed = await page.evaluate(() => { window.__brawl.nativeMotion.dispose(); return window.__brawl.nativeMotion.diagnostics; });
  assert.equal(disposed.bindings, 0); assert.equal(disposed.running, false);
  report.checks.push('Disposal releases all animation DOM bindings and cancels its frame callback');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack ?? error); process.exitCode = 1;
  if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close(); console.log(JSON.stringify(report));
}
