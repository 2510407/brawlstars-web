import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/navigation', timeout: 60000 };
const VIEWPORT = JSON.parse(await readFile(new URL('../../../../research/native/viewport/fixtures.json', import.meta.url), 'utf8'));
const report = { status: 'running', nativeAndroidComparison: 'unrun', checks: [], expectedHttpFailures: [], failures: [], errors: [] };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(CONFIG.timeout);
  await page.addInitScript(() => {
    window.__navigationSounds = [];
    window.__navigationFrames = [];
    new MutationObserver(records => {
      for (const record of records) if (record.type === 'attributes' && record.attributeName === 'data-native-frame') {
        window.__navigationFrames.push({ kind: record.target.className, frame: Number(record.target.dataset.nativeFrame) });
      }
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-native-frame'] });
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { window.__navigationSounds.push(this.src); return play.call(this); };
  });
  page.on('pageerror', e => report.errors.push(e.message));
  let induced = true;
  page.on('response', r => { if (r.status() >= 400) { const record = `${r.status()} ${r.url()}`; if (induced && r.status() === 500 && r.url().endsWith('/navigation/ui.json')) report.expectedHttpFailures.push(record); else report.failures.push(record); } });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  await page.locator('[data-action=menu]').click(); await page.waitForSelector('.native-nav-menu');
  await page.waitForSelector('.native-nav-menu[data-animation=idle]');
  assert.equal(await page.locator('.native-nav-menu [data-action]').count(), 10);
  await page.screenshot({ path: `${CONFIG.output}/menu.png` });
  await page.locator('.native-nav-menu [data-action=settings]').click(); await page.waitForSelector('.native-settings');
  await page.locator('[data-action=close]').click();
  await page.locator('[data-action=menu]').click(); await page.waitForSelector('.native-nav-menu[data-animation=idle]'); await page.keyboard.press('Escape'); await page.waitForSelector('.native-nav-menu', { state: 'detached' });
  await page.locator('[data-action=menu]').click(); await page.waitForSelector('.native-nav-menu[data-animation=idle]'); await page.mouse.click(150, 400); await page.waitForSelector('.native-nav-menu', { state: 'detached' });
  const menuFrames = await page.evaluate(() => [...new Set(window.__navigationFrames.filter(f => f.kind.includes('native-nav-menu')).map(f => f.frame))]);
  assert.ok(menuFrames.length > 5); assert.ok(menuFrames.includes(0) && menuFrames.includes(21) && menuFrames.includes(35));
  await page.locator('[data-action=menu]').click(); await page.keyboard.press('Escape');
  await page.waitForSelector('.native-nav-menu', { state: 'detached' });
  report.checks.push('Original lobby menu, settings routing, Escape and outside dismissal');
  let release; const gate = new Promise(resolve => { release = resolve; });
  let navigationAttempts = 0;
  const navigationResponse = page.waitForResponse(response => response.url().endsWith('/assets/native/navigation/ui.json') && response.status() === 200);
  await page.route('**/assets/native/navigation/ui.json', async route => {
    navigationAttempts++;
    if (navigationAttempts === 1) { await route.fulfill({ status: 500, body: 'Induced navigation failure' }); return; }
    if (navigationAttempts === 2) await gate;
    await route.continue();
  });
  await page.locator('[data-action=friends]').click(); await page.waitForSelector('.native-notice');
  assert.match(await page.locator('.native-notice').textContent(), /COULD NOT LOAD/);
  assert.equal(await page.locator('.native-friends').count(), 0);
  induced = false; await page.locator('.native-notice [data-action=close]').first().click();
  await page.locator('[data-action=friends]').click(); await page.waitForSelector('.asset-loading');
  await page.locator('[data-action=cancel-load]').click(); release();
  await (await navigationResponse).finished();
  assert.equal(await page.locator('.native-friends').count(), 0);
  report.checks.push('Navigation HTTP failure/cancellation does not commit a stale page; resources remain retryable');
  await page.locator('[data-action=friends]').click(); await page.waitForSelector('.native-friends');
  for (const n of [1, 2, 3]) {
    await page.locator(`[data-action="friends-tab:${n}"]`).click();
    assert.equal(await page.locator('[data-native-path="friends_info/no_friends_txt"]').textContent(), '');
    assert.ok(await page.locator('.native-friends [data-native-path="leaderboard_friend_item"], .native-friends [data-native-path="friend_online_entry"]').count() > 0);
    await page.screenshot({ path: `${CONFIG.output}/friends-${n}.png` });
  }
  report.checks.push('All three native friend tabs show their seeded local rows instead of stale empty states');
  await page.locator('[data-action=friend-add]').click(); await page.waitForSelector('.native-friend-input');
  await page.locator('[data-action=friend-submit]').click(); assert.match(await page.locator('[data-native-path="friends_add_with_id/error"]').textContent(), /Invalid player id/);
  await page.locator('#friend-id').fill('#LOCALTEST'); await page.locator('#friend-id').press('Enter');
  assert.match(await page.locator('[data-native-path="friends_add_with_id/error"]').textContent(), /Could not send Friend Invite/);
  await page.setViewportSize({ width: 844, height: 390 });
  const resizedScale = VIEWPORT.cases.find(c => c.device.width === 844 && c.device.height === 390 && !c.device.left && !c.device.right).result.scale;
  await page.waitForFunction(scale => {
    const scene = document.querySelector('.native-home .native-scene');
    return Math.abs(scene.viewBox.baseVal.width - innerWidth / scale) < 0.01;
  }, resizedScale);
  assert.equal(await page.locator('#friend-id').inputValue(), '#LOCALTEST');
  await page.screenshot({ path: `${CONFIG.output}/friend-input.png` });
  await page.keyboard.press('Escape'); assert.equal(await page.locator('.native-friend-input').count(), 0);
  assert.ok((await page.locator('.native-friends').innerText()).includes('StuntDouble'));
  await page.locator('.native-friends [data-action=close]').click(); await page.setViewportSize({ width: 1440, height: 900 });
  report.checks.push('Native friend ID input, errors without fabricated invites, resize, Escape and parent-tab restoration');
  await page.locator('[data-action=team]').first().click(); await page.waitForSelector('.native-team[data-animation=idle]');
  await page.screenshot({ path: `${CONFIG.output}/team.png` });
  await page.locator('[data-action=social-settings]').click();
  await page.locator('[data-action="social-toggle:muteChat"]').click();
  await page.locator('[data-action="social-choice:muteFriends:0"]').click();
  await page.keyboard.press('Escape');
  assert.ok(!await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).social?.muteChat));
  await page.locator('[data-action=social-settings]').click();
  await page.locator('[data-action="social-toggle:muteChat"]').click();
  await page.locator('[data-action="social-toggle:blockFriendRequests"]').click();
  await page.locator('[data-action="social-choice:muteFriends:0"]').click();
  await page.locator('[data-action="social-choice:muteRecent:2"]').click();
  await page.screenshot({ path: `${CONFIG.output}/social-settings.png` });
  await page.locator('[data-action=social-confirm]').click();
  const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).social);
  assert.equal(prefs.muteChat, true); assert.equal(prefs.blockFriendRequests, true);
  assert.equal(prefs.muteFriends, 0); assert.equal(prefs.muteRecent, 2);
  assert.ok(prefs.friendsMutedUntil > Date.now()); assert.ok(prefs.recentMutedUntil > prefs.friendsMutedUntil);
  await page.locator('[data-action=team-join-options]').click();
  await page.locator('[data-action=team-code]').click();
  assert.equal(await page.locator('#team-code').getAttribute('maxlength'), '15');
  await page.locator('#team-code').fill('LOCAL-ONLY'); await page.locator('#team-code').press('Enter');
  assert.match(await page.locator('.native-code-status').textContent(), /online team service/);
  await page.setViewportSize({ width: 844, height: 390 });
  assert.equal(await page.locator('#team-code').inputValue(), 'LOCAL-ONLY');
  await page.screenshot({ path: `${CONFIG.output}/team-code.png` });
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.native-team [data-action=close]').last().click();
  await page.waitForSelector('.native-team', { state: 'detached' });
  const teamFrames = await page.evaluate(() => [...new Set(window.__navigationFrames.filter(f => f.kind.includes('native-team')).map(f => f.frame))]);
  assert.ok(teamFrames.length > 5); assert.ok(teamFrames.includes(0) && teamFrames.includes(12) && teamFrames.includes(25));
  const audio = JSON.parse(await readFile('public/assets/audio/native/manifest.json', 'utf8'));
  const sounds = await page.evaluate(() => window.__navigationSounds);
  for (const name of ['Menu_Slide_In', 'Menu_Slide_Out']) assert.ok(sounds.some(path => path.endsWith(audio.sounds[name].path)), name);
  report.checks.push('Source slide-in/slide-out sounds dispatched during animated menu/drawer transitions');
  await page.reload(); await page.waitForSelector('.native-home');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).social), prefs);
  await page.locator('[data-action=team]').last().click(); await page.waitForSelector('.native-team[data-animation=idle]');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.screenshot({ path: `${CONFIG.output}/team-mobile.png` });
  await page.locator('.native-team [data-action=close]').last().click();
  await page.waitForSelector('.native-team', { state: 'detached' });
  report.checks.push('Current native team drawer, social draft cancellation/confirmation, local mute deadlines, reload, join bubble/code input and mobile close');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []);
  report.status = 'passed';
} catch (e) {
  report.status = 'failed'; report.error = String(e);
  if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
  throw e;
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close(); console.log(JSON.stringify(report));
}
