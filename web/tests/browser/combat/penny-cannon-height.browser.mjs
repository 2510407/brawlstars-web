import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const repoRoot = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const selected = 'penny';
const output = path.join(repoRoot, `web/test-results/${selected}-cannon-height`);
const notesPath = path.join(repoRoot, 'research/native/combat-summons/penny-projectile-flight-native/runtime-integration/ui-match.json');
const archiveKey = 'brawlstars.dev.mapmaker.v1';
const profileKey = 'brawlstars.dev.profile.v1';
const profile = {
  version: 1, name: `${selected} Super UI`, selected, mode: 'GemGrab',
  trophies: { poco: 10 }, wins: 0, played: 0, history: [], sound: false, music: false,
};
const expectedEntry = /src="(\/assets\/index-[\w-]+\.js)"/.exec(await readFile(path.join(repoRoot,'web/dist/index.html'),'utf8'))?.[1];
assert.ok(expectedEntry, 'current dist has a compiled entry');
const sourcePins = {};
for (const relative of [
  'web/src/game/combat/projectile-flight.ts', 'web/src/render/combat/projectiles.ts', 'web/src/game/core/match.ts',
  'web/src/game/combat/combat-source.ts', 'web/src/game/combat/cannon-source.ts', 'web/src/game/core/config.ts',
]) sourcePins[relative] = createHash('sha256').update(await readFile(path.join(repoRoot, relative))).digest('hex');
const report = {
  status: 'running', url, viewport: { width: 1280, height: 720 },
  fixture: { profileKey, selected, sound: false, music: false, mapmakerPractice: true, modifiers: [13] },
  runnerSha256: createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex'),
  sourcePins,
  bundle: null, map: null, observedActions: [], chargeDurationMs: null,
  readyObserved: false, castObserved: false, profilePreserved: null,
  pageErrors: [], consoleErrors: [], failedRequests: [], expectedAudioAborts: [], httpErrors: [],
  screenshots: [], limits: [
    'UI-only Playwright smoke on the served compiled entry; no __brawl or private runtime probes and no app-state mutations after boot.',
    'Observed readiness, consumption and the new cannon health label through rendered UI. No app-internal health/damage/projectile instrumentation or Android comparison.',
    'A missed charge is reported at the exact failed step; the test never writes or simulates a ready state.',
  ],
};

await mkdir(output, { recursive: true });
await mkdir(path.dirname(notesPath), { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=default'] });
let context;
let page;
let profileBefore;
let archiveBefore;
let failure = null;
let chargeStartedAt = null;

async function writeNotes() {
  await writeFile(notesPath, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(path.join(output,'verification.json'), `${JSON.stringify(report, null, 2)}\n`);
}

async function clickAction(action) {
  const target = page.locator(`[data-action="${action}"]`).last();
  await target.waitFor({ state: 'visible' });
  await target.click();
  report.observedActions.push(`click ${action}`);
}

try {
  context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await context.addInitScript(({ key, fixture }) => localStorage.setItem(key, JSON.stringify(fixture)), { key: profileKey, fixture: profile });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => report.pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); });
  page.on('requestfailed', request => {
    const item = { url: request.url(), error: request.failure()?.errorText, type: request.resourceType() };
    if (item.type === 'media' && /^\/assets\/audio\/(?:(?:menu|battle|shot)|native\/[a-f0-9]{16})\.ogg$/.test(new URL(item.url).pathname) && item.error === 'net::ERR_ABORTED') report.expectedAudioAborts.push(item);
    else report.failedRequests.push(item);
  });
  const acquired = new Set();
  page.on('response', response => { if (response.ok()) acquired.add(new URL(response.url()).pathname); });
  page.on('response', response => { if (response.status() >= 400) report.httpErrors.push({ url: response.url(), status: response.status() }); });

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('.native-home');
  report.cannonAssetsAtBoot = [...acquired].filter(path => /penny_(?:cannon|atlas_windows)/.test(path));
  assert.deepEqual(report.cannonAssetsAtBoot, [], 'cannon resources remain deferred at lobby boot');
  profileBefore = await page.evaluate(key => localStorage.getItem(key), profileKey);
  const bootProfile = JSON.parse(profileBefore);
  assert.equal(bootProfile.selected, selected, 'requested brawler is selected after app startup');
  assert.equal(bootProfile.sound, false, 'sound is disabled in the startup profile');
  assert.equal(bootProfile.music, false, 'music is disabled in the startup profile');
  report.fixture.bootProfile = { selected: bootProfile.selected, sound: bootProfile.sound, music: bootProfile.music, name: bootProfile.name };
  const bundle = await assertCompiledEntry(page);
  assert.equal(bundle.path, expectedEntry, 'served page uses the requested candidate bundle');
  report.bundle = bundle;

  await clickAction('menu');
  await clickAction('mapmaker');
  await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
  await clickAction('mapmaker:new');
  await page.locator('#mapmaker-name').fill(`${selected} cast`);
  await clickAction('mapmaker:confirm');
  await page.locator('canvas.mapmaker-canvas').waitFor();
  await clickAction('mapmaker:save');
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) ?? '{}').records?.length === 1, archiveKey);
  await clickAction('mapmaker:modifiers');
  const row13 = page.locator('[data-action="mapmaker:modifier-toggle:13"]');
  await row13.click();
  assert.equal(await row13.getAttribute('aria-checked'), 'true');
  await clickAction('mapmaker:cancel-modifiers');
  await clickAction('mapmaker:save');
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) ?? '{}').records?.[0]?.modifiers?.join(',') === '13', archiveKey);
  archiveBefore = await page.evaluate(key => localStorage.getItem(key), archiveKey);
  const record = JSON.parse(archiveBefore).records[0];
  assert.equal(record.environment, 'MineEnvironment:GemGrab');
  report.map = record.environment;
  await clickAction('mapmaker:quit');
  await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
  await clickAction(`mapmaker:record-menu:${record.id}`);
  await clickAction(`mapmaker:play:${record.id}`);
  const intro = page.locator('.native-battle-intro');
  await page.locator('.super-button').waitFor({ state: 'visible', timeout: 90000 });
  if (await intro.isVisible().catch(() => false)) await intro.waitFor({ state: 'detached', timeout: 90000 });
  report.observedActions.push('started Map Maker Gem Grab practice and waited for battle introduction to finish');

  chargeStartedAt = Date.now();
  const attackPoint = { x: 640, y: 360 };
  await page.mouse.move(attackPoint.x, attackPoint.y);
  await page.mouse.down();
  await page.keyboard.down('Space');
  report.observedActions.push('held left mouse attack and keyboard Space auto-aim');
  const directions = ['w', 'd', 's', 'a', 'w', 'd'];
  for (const direction of directions) {
    await page.keyboard.down(direction);
    const segmentStarted = Date.now();
    while (Date.now() - segmentStarted < 9000 && Date.now() - chargeStartedAt < 60000) {
      await page.waitForTimeout(750);
      if (await page.locator('.super-button.ready').isVisible().catch(() => false)) break;
    }
    await page.keyboard.up(direction);
    report.observedActions.push(`moved with ${direction.toUpperCase()} while attacking and auto-aiming`);
    if (await page.locator('.super-button.ready').isVisible().catch(() => false)) break;
  }
  await page.keyboard.up('Space');
  await page.mouse.up();
  report.chargeDurationMs = Date.now() - chargeStartedAt;
  const readyButton = page.locator('.super-button.ready');
  if (!(await readyButton.isVisible().catch(() => false))) {
    report.failedStep = 'Super did not become visibly ready after up to 60 seconds of held Space auto-aim, held attack, and WASD movement toward bots.';
    report.status = 'failed';
    report.screenshots.push('charge-timeout.png');
    await page.screenshot({ path: path.join(output, 'charge-timeout.png') });
    throw new Error(report.failedStep);
  }

  report.readyObserved = true;
  report.observedActions.push('observed visible .super-button.ready after gameplay charge');
  report.screenshots.push('near-cast.png');
  await page.screenshot({ path: path.join(output, 'near-cast.png') });
  const previousSummonIds = await page.locator('.native-summon-label').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-summon-id')));
  await readyButton.click();
  report.observedActions.push('clicked the visible ready Super button to arm');
  await page.mouse.click(attackPoint.x,attackPoint.y);
  report.observedActions.push('clicked the game canvas to cast the armed Super');
  await readyButton.waitFor({ state: 'detached', timeout: 5000 });
  report.castObserved = true;
  await page.waitForTimeout(100);
  await page.screenshot({path:path.join(output,'cast.png')});report.screenshots.push('cast.png');
  if (selected !== 'poco') {
    const kind = 'cannon';
    await page.waitForFunction(({kind,previous}) => [...document.querySelectorAll('.native-summon-label')].some(node =>
      !node.hidden && node.dataset.kind === kind && node.dataset.role === 'ally' && !previous.includes(node.dataset.summonId)),
      {kind,previous:previousSummonIds},{timeout:15000});
    const observed = await page.locator(`.native-summon-label[data-kind="${kind}"][data-role="ally"]:not([hidden])`).evaluateAll(nodes => nodes.map(node => ({id:node.getAttribute('data-summon-id'),label:node.getAttribute('aria-label')})));
    const newSummon = observed.find(row => !previousSummonIds.includes(row.id));
    assert.ok(newSummon, 'a new ally summon label appeared after cast');
    report.summonObserved = {kind, ...newSummon, previousSummonIds};
    assert.match(report.summonObserved.label, /^ArtilleryDudeTurret:/);
    await page.screenshot({path:path.join(output,'landed.png')});report.screenshots.push('landed.png');
    await page.waitForTimeout(3500);
    report.cannonAssets = [...acquired].filter(path => /penny_(?:cannon|atlas_windows)/.test(path));
    assert.ok(report.cannonAssets.includes('/assets/native/penny_cannon/model/penny-cannon.glb'));
    assert.ok(report.cannonAssets.some(path => path.startsWith('/assets/native/penny_cannon_combat/combat.')));
    assert.equal(report.cannonAssets.filter(path => path.startsWith('/assets/native/penny_atlas_windows/graph.')).length, 4);
    assert.equal(report.cannonAssets.filter(path => path.startsWith('/assets/native/penny_atlas_windows/atlas.')).length, 4);
    assert.equal(report.cannonAssets.filter(path => /\/audio\/.*\.ogg$/.test(path)).length, 2);
    await page.screenshot({path:path.join(output,'cannon-active.png')});report.screenshots.push('cannon-active.png');
  }
  assert.deepEqual(await assertCompiledEntry(page),report.bundle,'compiled identity stays unchanged during gameplay');
  report.observedActions.push('confirmed the ready button state was consumed after cast');

  await clickAction('pause');
  await clickAction('exit');
  await page.waitForSelector('dialog.native-mapmaker[data-phase="edit"]');
  report.archivePreserved = await page.evaluate(key => localStorage.getItem(key), archiveKey) === archiveBefore;
  assert.equal(report.archivePreserved, true, 'practice preserves saved map bytes');
  await clickAction('mapmaker:quit');
  await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
  report.observedActions.push('aborted practice and returned to the Map Maker list');

  const profileAfter = await page.evaluate(key => localStorage.getItem(key), profileKey);
  report.profilePreserved = profileAfter === profileBefore;
  assert.equal(profileAfter, profileBefore, 'Map Maker practice preserves the seeded profile bytes');
  assert.deepEqual(report.pageErrors, [], 'no uncaught page errors');
  assert.deepEqual(report.consoleErrors, [], 'no browser console errors');
  for (const aborted of report.expectedAudioAborts) {
    const pathname = new URL(aborted.url).pathname;
    const response = await fetch(new URL(pathname, url));
    assert.equal(response.status, 200, 'aborted media resource is available');
    const actual = Buffer.from(await response.arrayBuffer());
    const expected = await readFile(path.join(repoRoot, 'web/public', pathname));
    const hash = bytes => createHash('sha256').update(bytes).digest('hex');
    assert.equal(hash(actual), hash(expected), 'aborted media matches the source public resource');
    aborted.verifiedSha256 = hash(actual);
  }
  assert.deepEqual(report.failedRequests, [], 'no failed asset or network requests');
  assert.deepEqual(report.httpErrors, [], 'no HTTP errors');
  report.status = 'passed';
} catch (error) {
  failure = String(error.stack ?? error);
  report.failure = failure;
  if (page && !page.isClosed()) {
    try {
      const profileAfter = await page.evaluate(key => localStorage.getItem(key), profileKey);
      if (profileBefore !== undefined) report.profilePreserved = profileAfter === profileBefore;
    } catch {}
    try {
      report.visibleUiDiagnostics = await page.evaluate(() => ({
        screen: document.body.dataset.screen,
        match: [...document.querySelectorAll('.match-screen, .native-battle-intro, .super-button, [data-control="super"], dialog')].map(node => {
          const style = getComputedStyle(node), rect = node.getBoundingClientRect();
          return { selector: node.matches('.match-screen') ? '.match-screen' : node.matches('.native-battle-intro') ? '.native-battle-intro' : node.matches('.super-button') ? '.super-button' : node.matches('[data-control="super"]') ? '[data-control="super"]' : 'dialog', className: node.className?.baseVal ?? node.className, visible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0, disabled: node.disabled ?? null, text: node.textContent?.trim().slice(0, 100), rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
        }),
      }));
    } catch {}
    if (!report.screenshots.includes('failure.png')) {
      report.screenshots.push('failure.png');
      await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
    }
  }
  if (report.status === 'running') report.status = 'failed';
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await writeNotes();
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

