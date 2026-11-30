import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const repoRoot = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const webRoot = path.join(repoRoot, 'web');
const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = path.resolve(webRoot, process.env.COMBAT_PROFILE_OUTPUT ?? 'test-results/combat-runtime-cost');
const authoringPath = path.join(repoRoot, 'research/performance/current/combat-runtime-cost-authoring.json');
const viewport = { width: 1280, height: 720 };
const profileKey = 'brawlstars.dev.profile.v1';
const archiveKey = 'brawlstars.dev.mapmaker.v1';
const profile = {
  version: 1, name: 'Isolated combat cost profile', selected: 'shelly', mode: 'GemGrab',
  difficulty: 'Normal', trophies: { shelly: 10 }, wins: 0, played: 0, history: [], sound: false, music: false,
};
const sourceHtml = await readFile(path.join(webRoot, 'dist/index.html'));
const expectedEntryPath = /src="(\/assets\/index-[\w-]+\.js)"/.exec(sourceHtml.toString('utf8'))?.[1];
assert.ok(expectedEntryPath, 'web/dist/index.html has a compiled app entry');

const report = {
  schemaVersion: 1,
  status: 'running',
  purpose: 'Compare sampled JavaScript CPU stacks during UI-driven active combat and a paused menu on the compiled local app.',
  appUrl: url,
  viewport,
  fixture: { profileKey, archiveKey, selected: 'shelly', mode: 'GemGrab', sound: false, music: false, route: 'Map Maker practice created through rendered UI' },
  method: {
    browser: { launcher: 'Playwright Chromium', headless: true, args: ['--use-angle=default'], isolated: 'Playwright-managed temporary browser profile and fresh context; no existing browser user profile was opened.' },
    phases: [
      { name: 'active-combat-input', durationMs: 25000, input: 'Held left mouse attack and Space auto-aim with alternating WASD movement.' },
      { name: 'paused-menu', durationMs: 20000, input: 'No input; pause dialog remained open over the match.' },
    ],
    sampling: { protocol: 'Chrome DevTools Profiler.start/stop', intervalUs: 1000, rawProfiles: true },
    instrumentation: {
      appHooks: 'None. No window.__brawl/game access or runtime app hooks.',
      drawCalls: 'No WebGL draw-call wrapper installed; no draw-call counters.',
      overhead: 'CDP sampling at 1,000 microseconds adds unmeasured sampling overhead. UI input is part of the active workload. Screenshots, route setup, and bundle identity reads occur outside profiled phases.',
    },
    limits: [
      'CPU profiles report sampled JavaScript stacks, not total system CPU, GPU time, draw-call counts, or frame rate.',
      'The result applies to this app build, machine, Chromium run, and fixture; it does not establish gameplay speed or FPS on other devices.',
    ],
  },
  environment: { platform: process.platform, architecture: process.arch, release: os.release(), cpu: os.cpus()[0]?.model ?? null, logicalCpuCount: os.cpus().length },
  browser: null,
  gpu: { systemInfo: null, gameCanvasWebgl2: null },
  appIdentity: { expectedDistPath: expectedEntryPath, before: null, after: null, unchanged: null },
  setup: { actions: [], mapEnvironment: null, profilePreserved: null },
  phases: [],
  diagnostics: { pageErrors: [], consoleErrors: [], failedRequests: [], expectedAudioAborts: [], httpErrors: [] },
  screenshots: [],
};

await mkdir(output, { recursive: true });
await mkdir(path.dirname(authoringPath), { recursive: true });
const saveReport = async () => {
  await writeFile(path.join(output, 'summary.json'), `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(authoringPath, `${JSON.stringify(report, null, 2)}\n`);
};
await saveReport();

const browser = await chromium.launch({ headless: true, args: ['--use-angle=default'] });
let context;
let page;
let profileBefore;
let failure = null;

function pagePath(value) {
  try { return new URL(value).pathname; } catch { return value; }
}

function summarizeProfile(profileData) {
  const nodes = new Map(profileData.nodes.map(item => [item.id, item]));
  const selfSamples = new Map();
  const sampledFrames = new Map();
  let sampledDurationUs = 0;
  let scriptUrlSamples = 0;
  let unattributedSamples = 0;
  for (let index = 0; index < profileData.samples.length; index++) {
    const delta = profileData.timeDeltas[index] ?? 0;
    sampledDurationUs += delta;
    const node = nodes.get(profileData.samples[index]);
    if (!node) continue;
    const frame = node.callFrame;
    const functionName = frame.functionName || '(anonymous)';
    const frameUrl = frame.url || null;
    const frameKey = `${frameUrl ?? '(unattributed)'}|${functionName}|${frame.lineNumber ?? -1}:${frame.columnNumber ?? -1}`;
    const sampledFrame = sampledFrames.get(frameKey) ?? {
      url: frameUrl,
      functionName,
      lineNumber: frame.lineNumber ?? null,
      columnNumber: frame.columnNumber ?? null,
      sampledMs: 0,
      samples: 0,
    };
    sampledFrame.sampledMs += delta / 1000;
    sampledFrame.samples++;
    sampledFrames.set(frameKey, sampledFrame);
    if (!frame.url) unattributedSamples++;
    else scriptUrlSamples++;
    if (!frame.url || frame.url.startsWith('node:') || frame.url.startsWith('native ')) continue;
    const item = selfSamples.get(frameKey) ?? {
      url: frame.url,
      functionName,
      lineNumber: frame.lineNumber ?? null,
      columnNumber: frame.columnNumber ?? null,
      selfSampledMs: 0,
      samples: 0,
    };
    item.selfSampledMs += delta / 1000;
    item.samples++;
    selfSamples.set(frameKey, item);
  }
  return {
    sampleCount: profileData.samples.length,
    sampledDurationMs: sampledDurationUs / 1000,
    scriptUrlSamples,
    unattributedSamples,
    topSampledFrames: [...sampledFrames.values()].sort((a, b) => b.sampledMs - a.sampledMs).slice(0, 20),
    topJavaScriptSelfSamples: [...selfSamples.values()].sort((a, b) => b.selfSampledMs - a.selfSampledMs).slice(0, 25),
  };
}

async function clickAction(action, root = page) {
  const target = root.locator(`[data-action="${action}"]`).last();
  await target.waitFor({ state: 'visible' });
  await target.click();
  report.setup.actions.push(`click ${action}`);
}

async function publicDomSnapshot() {
  return page.evaluate(() => {
    const visible = element => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const game = document.querySelector('#game');
    const gameRect = game?.getBoundingClientRect();
    const dialogs = [...document.querySelectorAll('dialog[open]')].map(element => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return {
        text: element.innerText?.trim().slice(0, 240) ?? '',
        visible: visible(element),
        backgroundColor: style.backgroundColor,
        opacity: style.opacity,
        rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
      };
    });
    return {
      screen: document.body.dataset.screen ?? null,
      title: document.title,
      elementCount: document.getElementsByTagName('*').length,
      canvasCount: document.querySelectorAll('canvas').length,
      dialogCount: dialogs.length,
      dialogs,
      visibleButtons: [...document.querySelectorAll('button,[role="button"]')].filter(visible).slice(0, 40).map(element => ({
        action: element.getAttribute('data-action'),
        text: element.textContent?.trim().slice(0, 80) ?? '',
        disabled: element.matches(':disabled'),
      })),
      gameCanvas: game ? {
        id: game.id,
        width: game.width,
        height: game.height,
        visible: visible(game),
        rect: gameRect ? { x: Math.round(gameRect.x), y: Math.round(gameRect.y), width: Math.round(gameRect.width), height: Math.round(gameRect.height) } : null,
      } : null,
    };
  });
}

async function profilePhase(name, durationMs, workload) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
  await cdp.send('Profiler.start');
  const startedAt = new Date().toISOString();
  const wallStartedAt = performance.now();
  let actionError = null;
  try {
    await workload();
  } catch (error) {
    actionError = error;
  } finally {
    const wallDurationMs = performance.now() - wallStartedAt;
    const { profile: profileData } = await cdp.send('Profiler.stop');
    const profileFile = `${name}.cpuprofile`;
    await writeFile(path.join(output, profileFile), `${JSON.stringify(profileData)}\n`);
    const item = {
      name,
      status: actionError ? 'partial' : 'completed',
      startedAt,
      requestedDurationMs: durationMs,
      wallDurationMs,
      profileFile,
      publicDom: await publicDomSnapshot().catch(error => ({ error: error.message })),
      ...summarizeProfile(profileData),
      ...(actionError ? { error: actionError.stack ?? actionError.message } : {}),
    };
    report.phases.push(item);
    await saveReport();
    await cdp.detach();
  }
  if (actionError) throw actionError;
}

try {
  const sourceBytes = await readFile(fileURLToPath(import.meta.url));
  report.runnerSha256 = createHash('sha256').update(sourceBytes).digest('hex');
  report.browser = {
    version: browser.version(),
    executablePath: chromium.executablePath(),
    headless: true,
    angle: 'default',
  };

  try {
    const browserSession = await browser.newBrowserCDPSession();
    const info = await browserSession.send('SystemInfo.getInfo');
    report.gpu.systemInfo = {
      devices: info.gpu?.devices ?? [],
      featureStatus: info.gpu?.featureStatus ?? null,
      note: 'Adapter list is supporting context only; the #game WebGL2 unmasked renderer below is the hardware proof.',
    };
    await browserSession.detach();
  } catch (error) {
    report.gpu.systemInfo = { error: error.message };
  }

  context = await browser.newContext({ viewport, hasTouch: false });
  await context.addInitScript(({ key, value }) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {  }
  }, { key: profileKey, value: profile });
  page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => report.diagnostics.pageErrors.push(error.stack ?? error.message));
  page.on('console', message => {
    if (message.type() === 'error') report.diagnostics.consoleErrors.push({ message: message.text(), path: pagePath(message.location().url) });
  });
  page.on('requestfailed', request => {
    const item = { path: pagePath(request.url()), error: request.failure()?.errorText ?? 'unknown', type: request.resourceType() };
    if (/^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(item.path) && item.error === 'net::ERR_ABORTED') report.diagnostics.expectedAudioAborts.push(item);
    else report.diagnostics.failedRequests.push(item);
  });
  page.on('response', response => {
    if (response.status() >= 400) report.diagnostics.httpErrors.push({ path: pagePath(response.url()), status: response.status() });
  });

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('.native-home').waitFor({ state: 'visible' });
  profileBefore = await page.evaluate(key => localStorage.getItem(key), profileKey);
  const bootProfile = JSON.parse(profileBefore);
  assert.equal(bootProfile.selected, profile.selected, 'isolated context starts with Shelly selected');
  assert.equal(bootProfile.mode, profile.mode, 'isolated context starts in Gem Grab');
  assert.equal(bootProfile.sound, false, 'isolated context starts with sound disabled');
  assert.equal(bootProfile.music, false, 'isolated context starts with music disabled');
  report.setup.normalizedProfile = { name: bootProfile.name, selected: bootProfile.selected, mode: bootProfile.mode, sound: bootProfile.sound, music: bootProfile.music };
  report.setup.profileBytesBefore = createHash('sha256').update(profileBefore).digest('hex');
  report.appIdentity.before = await assertCompiledEntry(page);
  assert.equal(report.appIdentity.before.mode, 'compiled', 'served page loads a compiled entry');
  assert.equal(report.appIdentity.before.path, expectedEntryPath, 'served page uses the latest dist entry');
  assert.equal(report.appIdentity.before.matchesDist, true, 'served compiled bytes match web/dist');

  report.gpu.gameCanvasWebgl2 = await page.locator('#game').evaluate(canvas => {
    const gl = canvas.getContext('webgl2');
    if (!gl) return { available: false, reason: 'canvas.getContext(webgl2) returned null' };
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      available: true,
      contextVersion: gl.getParameter(gl.VERSION),
      unmaskedVendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : null,
      unmaskedRenderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
      debugExtensionAvailable: Boolean(debug),
      canvas: { width: canvas.width, height: canvas.height },
    };
  });
  assert.equal(report.gpu.gameCanvasWebgl2.available, true, '#game exposes WebGL2');
  assert.ok(report.gpu.gameCanvasWebgl2.unmaskedRenderer, 'WebGL_debug_renderer_info exposes the unmasked renderer');
  assert.match(report.gpu.gameCanvasWebgl2.unmaskedRenderer, /AMD|ATI|Radeon/i, 'the actual #game WebGL2 context identifies AMD hardware');

  await clickAction('menu');
  await clickAction('mapmaker');
  await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
  await clickAction('mapmaker:new');
  await page.locator('#mapmaker-name').fill('Combat runtime cost');
  await clickAction('mapmaker:confirm');
  await page.locator('canvas.mapmaker-canvas').waitFor({ state: 'visible' });
  await clickAction('mapmaker:save');
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) ?? '{}').records?.length === 1, archiveKey);
  const archiveBefore = await page.evaluate(key => localStorage.getItem(key), archiveKey);
  const record = JSON.parse(archiveBefore).records[0];
  report.setup.mapEnvironment = record.environment;
  await clickAction('mapmaker:quit');
  await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
  await clickAction(`mapmaker:record-menu:${record.id}`);
  await clickAction(`mapmaker:play:${record.id}`);
  await page.locator('.match-screen').waitFor({ state: 'visible', timeout: 90000 });
  const intro = page.locator('.native-battle-intro');
  if (await intro.isVisible().catch(() => false)) await intro.waitFor({ state: 'detached', timeout: 90000 });
  await page.waitForTimeout(1500);
  report.setup.actions.push('started local Map Maker practice through its record menu; waited for the battle intro to finish');
  report.screenshots.push('active-combat-before.png');
  await page.screenshot({ path: path.join(output, 'active-combat-before.png') });

  await profilePhase('active-combat-input', 25000, async () => {
    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    await page.mouse.down();
    await page.keyboard.down('Space');
    for (const direction of ['w', 'd', 's', 'a', 'w']) {
      await page.keyboard.down(direction);
      await page.waitForTimeout(5000);
      await page.keyboard.up(direction);
    }
    await page.keyboard.up('Space');
    await page.mouse.up();
  });
  report.appIdentity.afterActive = await assertCompiledEntry(page);
  assert.deepEqual(report.appIdentity.afterActive, report.appIdentity.before, 'compiled entry remains unchanged after active combat');

  await clickAction('pause');
  await page.locator('dialog[open]').waitFor({ state: 'visible' });
  report.screenshots.push('paused-menu-before.png');
  await page.screenshot({ path: path.join(output, 'paused-menu-before.png') });
  await profilePhase('paused-menu', 20000, async () => {
    await page.waitForTimeout(20000);
  });
  report.appIdentity.after = await assertCompiledEntry(page);
  assert.deepEqual(report.appIdentity.after, report.appIdentity.before, 'compiled entry remains unchanged after paused phase');
  report.appIdentity.unchanged = true;

  report.setup.profilePreserved = await page.evaluate(key => localStorage.getItem(key), profileKey) === profileBefore;
  assert.equal(report.setup.profilePreserved, true, 'isolated profile bytes remain unchanged by practice');
  report.setup.archiveBytesBeforeExit = createHash('sha256').update(archiveBefore).digest('hex');
  report.diagnostics.status = {
    pageErrors: report.diagnostics.pageErrors.length,
    consoleErrors: report.diagnostics.consoleErrors.length,
    failedRequests: report.diagnostics.failedRequests.length,
    expectedAudioAborts: report.diagnostics.expectedAudioAborts.length,
    httpErrors: report.diagnostics.httpErrors.length,
  };
  assert.deepEqual(report.diagnostics.pageErrors, [], 'no uncaught browser page errors');
  assert.deepEqual(report.diagnostics.failedRequests, [], 'no unexpected failed requests');
  assert.deepEqual(report.diagnostics.httpErrors, [], 'no HTTP errors');
  report.status = 'passed';
} catch (error) {
  failure = error.stack ?? error.message;
  report.status = 'failed';
  report.failure = failure;
  process.exitCode = 1;
  if (page && !page.isClosed()) {
    report.failureDom = await publicDomSnapshot().catch(snapshotError => ({ error: snapshotError.message }));
    if (!report.screenshots.includes('failure.png')) {
      report.screenshots.push('failure.png');
      await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
    }
  }
} finally {
  report.completedAt = new Date().toISOString();
  if (!report.diagnostics.status) report.diagnostics.status = {
    pageErrors: report.diagnostics.pageErrors.length,
    consoleErrors: report.diagnostics.consoleErrors.length,
    failedRequests: report.diagnostics.failedRequests.length,
    expectedAudioAborts: report.diagnostics.expectedAudioAborts.length,
    httpErrors: report.diagnostics.httpErrors.length,
  };
  await saveReport();
  await context?.close().catch(() => {});
  await browser.close();
  console.log(JSON.stringify({ status: report.status, renderer: report.gpu.gameCanvasWebgl2, phases: report.phases.map(({ name, sampleCount, sampledDurationMs }) => ({ name, sampleCount, sampledDurationMs })), output, authoringPath, failure }, null, 2));
}
