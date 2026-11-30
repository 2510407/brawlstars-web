import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/settings-source';
await mkdir(output, { recursive: true });
const report = { status: 'running', android: 'unrun', cases: [], pageErrors: [] };
const browser = await chromium.launch({ headless: true });
let activePage;
try {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 844, height: 390 }]) {
    const context = await browser.newContext({ viewport, hasTouch: viewport.width === 844 });
    await context.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({
      version: 1, name: 'Settings Audit', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal',
      trophies: { shelly: 23 }, wins: 4, played: 6, sound: true, music: true, volume: 0.35, history: []
    })));
    const page = await context.newPage();
    activePage = page;
    page.on('pageerror', error => report.pageErrors.push(String(error)));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
    assert.ok(entry);
    const bundle = { path: entry, sha256: createHash('sha256').update(await (await page.request.get(new URL(entry, url).href)).body()).digest('hex') };
    const open = async () => {
      await page.locator('.native-home [data-action="menu"]').click();
      await page.waitForSelector('.native-nav-menu[data-animation="idle"]');
      await page.locator('.native-nav-menu [data-action="settings"]').click();
      await page.waitForSelector('.native-settings');
    };
    await open();
    const scope = page.locator('.native-settings');
    assert.equal(await scope.locator('.native-settings-options').count(), 0);
    assert.equal(await scope.locator('[data-native-path="settings_popup/button_sfx"]').count(), 0);
    assert.equal(await scope.locator('[data-native-path="settings_popup/button_music"]').count(), 0);
    const sound = scope.locator('[data-setting="soundVolume"]'), music = scope.locator('[data-setting="musicVolume"]');
    await sound.focus(); await sound.press('Home'); await sound.press('ArrowRight');
    assert.equal(await sound.inputValue(), '1');
    assert.equal(await music.inputValue(), '35');
    assert.equal(await sound.evaluate(el => document.activeElement === el), true);
    await music.focus(); await music.press('End');
    assert.equal(await music.inputValue(), '100'); assert.equal(await sound.inputValue(), '1');
    const soundOn = scope.locator('[data-action="settings-audio:sound:100"]');
    await soundOn.click(); assert.equal(await sound.inputValue(), '100');
    await scope.locator('[data-action="settings-audio:music:0"]').click();
    assert.equal(await music.inputValue(), '0'); assert.equal(await sound.inputValue(), '100');
    const sliderBox = await sound.boundingBox();
    if (viewport.width === 844) {
      const cdp = await context.newCDPSession(page), y = sliderBox.y + sliderBox.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sliderBox.x + sliderBox.width * 0.7, y }] });
      for (const fraction of [0.65, 0.6, 0.55, 0.5, 0.45]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sliderBox.x + sliderBox.width * fraction, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else {
      await page.mouse.move(sliderBox.x + sliderBox.width * 0.7, sliderBox.y + sliderBox.height / 2);
      await page.mouse.down(); await page.mouse.move(sliderBox.x + sliderBox.width * 0.45, sliderBox.y + sliderBox.height / 2, { steps: 5 }); await page.mouse.up();
    }
    assert.ok(Number(await sound.inputValue()) > 0 && Number(await sound.inputValue()) < 100);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')));
    assert.equal(saved.soundVolume, Number(await sound.inputValue()) / 100); assert.equal(saved.musicVolume, 0);
    assert.deepEqual(saved.trophies, { shelly: 23 }); assert.equal(saved.name, 'Settings Audit');
    await sound.focus(); await page.setViewportSize({ width: viewport.width + 37, height: viewport.height });
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-setting') === 'soundVolume');
    assert.equal(await sound.inputValue(), String(Math.round(saved.soundVolume * 100)));
    await page.setViewportSize(viewport);
    await page.waitForTimeout(150);
    await scope.locator('[data-action="settings-haptics"]').focus();
    await page.setViewportSize({ width: viewport.width + 37, height: viewport.height });
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-action') === 'settings-haptics');
    await scope.locator('.native-header [data-action="close"]').focus();
    await page.setViewportSize(viewport);
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-native-path') === 'screen_header/button_back');
    let socialRequests = 0;
    await page.route('**/assets/native/navigation/ui.json', async route => {
      socialRequests++;
      if (socialRequests === 1) await route.fulfill({ status: 503, body: 'Unavailable' });
      else await route.continue();
    });
    await scope.locator('[data-action="social-settings"]').click();
    await page.waitForSelector('.native-trophy-notice');
    assert.equal(await page.locator('.native-trophy-notice [data-action="close"]').first().evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.native-trophy-notice', { state: 'detached' });
    await scope.locator('[data-action="social-settings"]').click();
    await page.waitForSelector('.native-social-settings');
    await page.locator('.native-social-settings [data-action="social-toggle:muteChat"]').focus();
    await page.setViewportSize({ width: viewport.width + 37, height: viewport.height });
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-action') === 'social-toggle:muteChat');
    await page.setViewportSize(viewport);
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-action') === 'social-toggle:muteChat');
    await page.keyboard.press('Escape'); await page.waitForSelector('.native-social-settings', { state: 'detached' });
    assert.equal(await scope.locator('[data-setting="soundVolume"]').count(), 1);
    await page.screenshot({ path: `${output}/${viewport.width}-settings.png` });
    await scope.locator('.native-header [data-action="close"]').click();
    await page.waitForSelector('.native-settings', { state: 'detached' });
    await open(); assert.equal(await sound.inputValue(), String(Math.round(saved.soundVolume * 100)));
    assert.equal(await music.inputValue(), '0');
    assert.equal(socialRequests, 2);
    report.cases.push({ ...viewport, bundle, keyboard: true, independentValues: true, drag: true, resizeFocus: true, persistence: true, socialRetry503: true, socialReturn: true, status: 'passed' });
    await context.close();
  }
  assert.deepEqual(report.pageErrors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; await activePage?.screenshot({ path: `${output}/failure.png` }).catch(() => {}); }
finally { await browser.close(); await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2)); }
console.log(JSON.stringify(report, null, 2));
