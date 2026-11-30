import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173',
  output: process.env.BRAWL_OUTPUT ?? 'test-results/pass-information-playback',
  timeout: 60000,
  profile: 'brawlstars.dev.profile.v1'
};
const graph = JSON.parse(await readFile(new URL('../../../public/assets/native/vault_information/ui.json', import.meta.url), 'utf8'));
const texts = JSON.parse(await readFile(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(await readFile(new URL('../../../public/assets/audio/native/manifest.json', import.meta.url), 'utf8'));
const clip = graph.clips[graph.exports.vault_pass_info_screen_center];
const sound = manifest.sounds.Vault_Season_Open;
const report = {
  status: 'running', url: CONFIG.url,
  fixture: 'Real served application; browser requestAnimationFrame observations of checked-in Vault source matrices; physical audio output is not exercised.',
  source: { root: 'vault_pass_info_screen_center', clip: 3584, frames: 200, fps: 60, tracks: 11, sound: 'Vault_Season_Open', audioPath: sound?.path, audioSourceSha256: '36ae4544593780e1bda2943448f6ba206a6dc17999f7c231fc452028f3f2a253' },
  checks: [], errors: [], networkErrors: [], expectedAudioAborts: [], screenshots: []
};
const TIDS = [
  'TID_INFO_BUTTON_GOTIT', 'TID_VAULT_INFO_POPUP_INFO1', 'TID_VAULT_INFO_POPUP_INFO2',
  'TID_VAULT_INFO_POPUP_INFO3', 'TID_VAULT_INFO_POPUP_INFO4', 'TID_VAULT_INFO_POPUP_SUBTITLE',
  'TID_VAULT_INFO_POPUP_TITLE', 'TID_VAULT_PLUS_EXCLUSIVE', 'TID_VAULT_TYPE_BRAWLER',
  'TID_VAULT_TYPE_BUDDY', 'TID_VAULT_TYPE_CURRENCY', 'TID_VAULT_TYPE_SKIN'
];

function expectedMatrix(frame, index) {
  const [, matrixIndex] = clip.frames[frame][index];
  return `matrix(${graph.matrices[matrixIndex].join(' ')})`;
}
function frameSignature(frame) { return clip.frames[frame].map((_, index) => expectedMatrix(frame, index)).join('|'); }
const sourceSignatures = new Map();
for (let frame = 0; frame < clip.frames.length; frame++) {
  const signature = frameSignature(frame);
  if (!sourceSignatures.has(signature)) sourceSignatures.set(signature, []);
  sourceSignatures.get(signature).push(frame);
}
const sourceFramesForSignature = signature => sourceSignatures.get(signature) ?? [];
const sourceAudioCalls = calls => calls.filter(call => {
  try { return new URL(call.src, CONFIG.url).pathname === sound.path; }
  catch { return false; }
});

await mkdir(CONFIG.output, { recursive: true });
let browser;
let context;
const pages = [];
function attachDiagnostics(page) {
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('requestfailed', request => {
    const reason = request.failure()?.errorText ?? 'unknown failure';
    const expected = /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(request.url()) && reason === 'net::ERR_ABORTED';
    (expected ? report.expectedAudioAborts : report.networkErrors).push(`${reason} ${request.url()}`);
  });
  page.on('response', response => {
    if (response.status() >= 400) report.networkErrors.push(`${response.status()} ${response.url()}`);
  });
}
async function openInformation(page) {
  const pass = page.locator('.native-pass-screen');
  if (!await pass.count()) {
    await page.locator('.native-home [data-action="pass"]').click();
    await pass.waitFor();
  }
  if (await pass.getAttribute('data-pass-tab') !== 'vault') {
    assert.equal(await pass.getAttribute('data-pass-tab'), 'track');
    assert.equal(await pass.getAttribute('data-pass-status'), 'unavailable');
    assert.match(await pass.textContent(), /Season and account data unavailable\./);
    await pass.locator('[data-action="pass-vault-toggle"]').click();
    await page.waitForFunction(() => document.querySelector('.native-pass-screen')?.getAttribute('data-pass-tab') === 'vault');
    await page.evaluate(() => new Promise(resolve => { let frames = 8; const next = () => --frames ? requestAnimationFrame(next) : resolve(); requestAnimationFrame(next); }));
  }
  await pass.locator('[data-action="pass-information"]').waitFor();
  await pass.locator('[data-action="pass-information"]').click();
  const screen = page.locator('.native-pass-information');
  await screen.waitFor();
  return screen;
}
async function waitProbeFrames(page, count, after = 0) {
  await page.waitForFunction(({ count, after }) => {
    const probe = window.__passPlaybackProbe;
    return probe && probe.frames.length >= after + count;
  }, { count, after }, { timeout: CONFIG.timeout });
}
async function observedFrames(page) {
  return page.evaluate(() => window.__passPlaybackProbe?.frames ?? []);
}
async function verifyScreenSource(screen) {
  assert.equal(await screen.getAttribute('aria-label'), texts.TID_VAULT_INFO_POPUP_TITLE);
  assert.equal(await screen.locator('.native-pass-information-stage[data-native-motion-root]').count(), 1, 'the source player owns an isolated motion scope');
  assert.equal(await screen.locator('[data-action]').count(), 1, 'only the authored Got It action is exposed');
  assert.equal(await screen.locator('[data-native-path="vault_pass_info_screen_center/ok_button"][data-action="vault-pass-info-got-it"]').count(), 1);
  const content = await screen.textContent();
  assert.ok(!/\b\d+\s*(?:coins?|gems?|bling|power points?|xp)\b/i.test(content), 'source information must not invent wallet, season, or XP values');
  for (const tid of TIDS) assert.equal(await screen.locator(`[data-native-path$="/${tid}"]`).count(), 1, `source localization ${tid}`);
}

try {
  assert.ok(clip && clip.frames.length === 200 && clip.fps === 60 && clip.children.length === 11, 'source clip 3584 metadata');
  assert.equal(graph.exports.vault_pass_info_screen_center, 3584);
  assert.equal(sound?.path, '/assets/audio/native/282c40b1ff3eca79.ogg');
  assert.equal(sound?.volume, 0.7);
  const audioBytes = await readFile(new URL(`../public${sound.path}`, new URL("../../", import.meta.url)));
  assert.equal(createHash('sha256').update(audioBytes).digest('hex'), report.source.audioSourceSha256, 'manifest asset matches the authored source audio hash');
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage(); pages.push(page); page.setDefaultTimeout(CONFIG.timeout); attachDiagnostics(page);
  await page.addInitScript(() => {
    const original = HTMLMediaElement.prototype.play;
    window.__passAudioCalls = [];
    HTMLMediaElement.prototype.play = function() {
      window.__passAudioCalls.push({ src: this.currentSrc || this.src, volume: this.volume });
      return Promise.resolve();
    };
    window.__passAudioOriginalPlay = original;
  });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  await page.waitForLoadState('networkidle');
  const beforeProfile = await page.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  assert.ok(beforeProfile, 'profile exists before opening the source information');
  const profile = JSON.parse(beforeProfile);
  const effectiveAudioVolume = profile.volume * sound.volume;

  await page.evaluate(() => {
    const probe = window.__passPlaybackProbe = { frames: [], openCount: 0, lastRoot: null };
    let running = true;
    const inspect = () => {
      if (!running) return;
      const root = document.querySelector('.native-pass-information');
      if (root) {
        if (probe.lastRoot !== root) probe.openCount++;
        probe.lastRoot = root;
        const nodes = [...root.querySelectorAll('[data-native-motion]')];
        probe.frames.push({
          count: probe.frames.length,
          at: performance.now(),
          signature: nodes.map(node => node.getAttribute('transform') ?? '').join('|'),
          nodeCount: nodes.length,
          focusedAction: document.activeElement?.getAttribute('data-action') ?? null
        });
      } else probe.lastRoot = null;
      requestAnimationFrame(inspect);
    };
    requestAnimationFrame(inspect);
    probe.stop = () => { running = false; };
  });

  const screen = await openInformation(page);
  await verifyScreenSource(screen);
  const gotIt = screen.locator('[data-action="vault-pass-info-got-it"]');
  await gotIt.focus();
  const gotItIdentity = await gotIt.evaluate(node => { window.__passOriginalGotIt = node; return node.dataset.nativePath; });
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.nativePath), gotItIdentity);
  const profileAfterOpen = await page.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  assert.equal(profileAfterOpen, beforeProfile, 'opening the information screen leaves the profile byte-for-byte unchanged');

  await waitProbeFrames(page, 20);
  let probe = await observedFrames(page);
  assert.ok(probe.some(frame => frame.nodeCount === 11), 'all eleven source tracks are observed from the real screen');
  const changedBeforeResize = new Set(probe.filter(frame => frame.nodeCount === 11).map(frame => frame.signature)).size;
  assert.ok(changedBeforeResize > 1, 'source matrices advance before resizing');
  assert.equal(await gotIt.evaluate(node => node === window.__passOriginalGotIt), true, 'ordinary frame updates preserve the focused Got It node identity');
  assert.equal(await page.evaluate(() => document.activeElement === window.__passOriginalGotIt), true);
  const rAFCountBeforeResize = probe.length;
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => {
    const svg = document.querySelector('.native-pass-information svg');
    return svg && Math.abs(svg.getBoundingClientRect().width - innerWidth) < 0.01;
  });
  await waitProbeFrames(page, 20, rAFCountBeforeResize);
  probe = await observedFrames(page);
  const afterResize = probe.slice(rAFCountBeforeResize).filter(frame => frame.nodeCount === 11);
  assert.ok(afterResize.some(frame => sourceFramesForSignature(frame.signature).length > 0), 'painted post-resize matrices remain source samples');
  assert.notEqual(afterResize[0]?.signature, frameSignature(0), 'resize reconciliation paints the current playback pose instead of rewinding to frame zero');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.nativePath), gotItIdentity, 'resize restores focus to the same source action path');
  await page.waitForFunction(() => {
    const svg = document.querySelector('.native-pass-information svg');
    return svg && Math.abs(svg.getBoundingClientRect().width - innerWidth) < 0.01;
  });
  await page.screenshot({ path: `${CONFIG.output}/touch-844x390.png` }); report.screenshots.push('touch-844x390.png');

  await page.waitForFunction(duration => {
    const frames = window.__passPlaybackProbe?.frames;
    return frames?.length > 1 && frames.at(-1).at - frames[0].at >= duration;
  }, Math.ceil(clip.frames.length * 1000 / clip.fps) + 1000);
  probe = await observedFrames(page);
  const playbackFrames = probe.slice(rAFCountBeforeResize).filter(frame => frame.nodeCount === 11);
  assert.ok(playbackFrames.length >= 40, 'multiple painted samples span longer than the source clip period');
  for (const frame of playbackFrames) assert.ok(sourceFramesForSignature(frame.signature).length > 0, 'each painted matrix set corresponds to a checked-in source sample');
  const finalSignature = frameSignature(199);
  assert.equal(frameSignature(34), finalSignature, 'source frame 34 and final frame share a pose; completion is judged after a frame budget');
  assert.ok(playbackFrames.slice(-12).every(frame => frame.signature === finalSignature), 'once playback holds the final source pose without looping');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.nativePath), gotItIdentity, 'focus remains on the Got It source action after resize and playback');
  const firstOpenAudio = await page.evaluate(() => window.__passAudioCalls);
  const firstSourceCalls = sourceAudioCalls(firstOpenAudio);
  assert.equal(firstSourceCalls.length, 1, 'opening INFO schedules the source sound exactly once');
  assert.ok(Math.abs(firstSourceCalls[0].volume - effectiveAudioVolume) < 1e-9, 'source volume is multiplied by the stored profile volume');
  assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), beforeProfile);
  report.checks.push({ name: 'Pass track → Vault → INFO → authored Vault information once playback', observedBrowserFrames: playbackFrames.length, distinctPoses: new Set(playbackFrames.map(frame => frame.signature)).size, finalPoseFrames: [34, 199], audio: { name: 'Vault_Season_Open', path: sound.path, manifestVolume: sound.volume, profileVolume: profile.volume, scheduledVolume: firstSourceCalls[0].volume } });

  await gotIt.click();
  await screen.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'pass-information');
  const reopened = await openInformation(page);
  await reopened.waitFor();
  const reopenStart = (await observedFrames(page)).length;
  await waitProbeFrames(page, 12, reopenStart);
  await page.keyboard.press('Escape');
  await reopened.waitFor({ state: 'detached' });
  const opensAtClose = await page.evaluate(() => window.__passPlaybackProbe.openCount);
  await page.evaluate(async () => { for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame); });
  assert.equal(await page.locator('.native-pass-information').count(), 0, 'closing during playback does not resurrect the child');
  assert.equal(await page.evaluate(() => window.__passPlaybackProbe.openCount), opensAtClose);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'pass-information');
  const audioAfterReopen = await page.evaluate(() => window.__passAudioCalls);
  const reopenSourceCalls = sourceAudioCalls(audioAfterReopen);
  assert.equal(reopenSourceCalls.length, 2, 'reopening starts the source sound once more, not multiple times');
  assert.ok(Math.abs(reopenSourceCalls[1].volume - effectiveAudioVolume) < 1e-9);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), beforeProfile);
  report.checks.push('Closing while playback is active disposes the scene; reopening starts a fresh playback and schedules one sound call.');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reducedScreen = await openInformation(page);
  await reducedScreen.waitFor();
  await page.evaluate(matrices => { window.__passExpectedMatrices = matrices; }, clip.frames[199].map((_, index) => expectedMatrix(199, index)));
  await page.waitForFunction(() => {
    const nodes = [...(document.querySelector('.native-pass-information')?.querySelectorAll('[data-native-motion]') ?? [])];
    return nodes.length === 11 && nodes.every((node, index) => node.getAttribute('transform') === window.__passExpectedMatrices[index]);
  });
  const beforePreferenceChange = (await observedFrames(page)).length;
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await waitProbeFrames(page, 12, beforePreferenceChange);
  const afterPreferenceChange = (await observedFrames(page)).slice(beforePreferenceChange).filter(frame => frame.nodeCount === 11);
  assert.ok(afterPreferenceChange.length >= 12 && afterPreferenceChange.every(frame => frame.signature === finalSignature), 'preference change keeps the settled pose and does not rewind');
  const allCalls = await page.evaluate(() => window.__passAudioCalls);
  const allSourceCalls = sourceAudioCalls(allCalls);
  assert.equal(allSourceCalls.length, 3, 'reduced-motion reopen also schedules exactly one sound');
  assert.ok(Math.abs(allSourceCalls[2].volume - effectiveAudioVolume) < 1e-9);
  await reducedScreen.locator('[data-action="vault-pass-info-got-it"]').click();
  await reducedScreen.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), beforeProfile);
  report.checks.push('Reduced motion paints the final source pose immediately; changing the preference while open does not rewind it.');

  await page.keyboard.press('Escape'); await page.waitForFunction(() => document.querySelector('.native-pass-screen')?.getAttribute('data-pass-tab') === 'track');
  await page.keyboard.press('Escape'); await page.waitForSelector('.native-pass-screen', { state: 'detached' });
  const toggleSound = async () => {
    await page.locator('.native-home [data-action="menu"]').click();
    await page.waitForSelector('.native-nav-menu[data-animation="idle"]');
    await page.locator('.native-nav-menu [data-action="settings"]').click();
    await page.locator('.native-settings [data-action="toggle:sound"]').click();
    await page.keyboard.press('Escape'); await page.waitForSelector('.native-settings', { state: 'detached' });
  };
  await toggleSound();
  const mutedProfile = await page.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  assert.equal(JSON.parse(mutedProfile).sound, false);
  const mutedScreen = await openInformation(page); await verifyScreenSource(mutedScreen);
  assert.equal(sourceAudioCalls(await page.evaluate(() => window.__passAudioCalls)).length, 3, 'the real Sound OFF setting suppresses the new source effect');
  await mutedScreen.locator('[data-action="vault-pass-info-got-it"]').click(); await mutedScreen.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), mutedProfile);
  await page.keyboard.press('Escape'); await page.waitForFunction(() => document.querySelector('.native-pass-screen')?.getAttribute('data-pass-tab') === 'track');
  await page.keyboard.press('Escape'); await page.waitForSelector('.native-pass-screen', { state: 'detached' });
  await toggleSound();
  assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), beforeProfile, 'restoring Sound ON preserves all unrelated profile fields');
  report.checks.push('The actual settings Sound OFF control suppresses Vault audio while retaining the view; restoring Sound ON restores the original profile.');

  const touchContext = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const touch = await touchContext.newPage();
  pages.push(touch); touch.setDefaultTimeout(CONFIG.timeout); attachDiagnostics(touch);
  await touch.addInitScript(() => {
    window.__passAudioCalls = [];
    HTMLMediaElement.prototype.play = function() { window.__passAudioCalls.push({ src: this.currentSrc || this.src, volume: this.volume }); return Promise.resolve(); };
  });
  await touch.goto(CONFIG.url); await touch.waitForSelector('.native-home'); await touch.waitForLoadState('networkidle');
  const touchBefore = await touch.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  const touchPass = touch.locator('.native-pass-screen');
  await touch.locator('.native-home [data-action="pass"]').tap();
  await touchPass.waitFor();
  assert.equal(await touchPass.getAttribute('data-pass-tab'), 'track');
  assert.equal(await touchPass.getAttribute('data-pass-status'), 'unavailable');
  assert.match(await touchPass.textContent(), /Season and account data unavailable\./);
  await touchPass.locator('[data-action="pass-vault-toggle"]').tap();
  await touch.waitForFunction(() => document.querySelector('.native-pass-screen')?.getAttribute('data-pass-tab') === 'vault');
  await touch.evaluate(() => new Promise(resolve => { let frames = 8; const next = () => --frames ? requestAnimationFrame(next) : resolve(); requestAnimationFrame(next); }));
  await touchPass.locator('[data-action="pass-information"]').tap();
  const touchScreen = touch.locator('.native-pass-information'); await touchScreen.waitFor();
  await verifyScreenSource(touchScreen);
  await touch.screenshot({ path: `${CONFIG.output}/touch-device.png` }); report.screenshots.push('touch-device.png');
  await touchScreen.locator('[data-action="vault-pass-info-got-it"]').tap();
  await touchScreen.waitFor({ state: 'detached' });
  await touch.keyboard.press('Escape');
  await touch.waitForFunction(() => document.querySelector('.native-pass-screen')?.getAttribute('data-pass-tab') === 'track');
  await touch.keyboard.press('Escape');
  await touch.waitForSelector('.native-pass-screen', { state: 'detached' });
  assert.equal(await touch.evaluate(key => localStorage.getItem(key), CONFIG.profile), touchBefore);
  report.checks.push('Touch-enabled 844×390 Pass notice and INFO actions open and dismiss the source screen without profile changes.');

  for (const page of pages) if (!page.isClosed()) await page.waitForLoadState('networkidle');
  assert.deepEqual(report.errors, [], 'browser page errors');
  assert.deepEqual(report.networkErrors, [], 'unexpected failed requests and HTTP errors');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error?.stack ?? String(error); process.exitCode = 1;
  for (const page of pages) if (!page.isClosed()) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
} finally {
  if (context) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
