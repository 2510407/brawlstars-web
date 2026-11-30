import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173',
  output: process.env.BRAWL_OUTPUT ?? 'test-results/trophy-marker',
  timeout: 60000,
  profileKey: 'brawlstars.dev.profile.v1',
};
const ROOT = fileURLToPath(new URL('../../../public/assets/native/', import.meta.url));
const WORLD_DATA_PATH = path.join(ROOT, 'trophy_world_common', 'data.json');
const worldData = JSON.parse(await readFile(WORLD_DATA_PATH, 'utf8'));
const graphFiles = new Map();
for (const source of new Set(['trophy_world_1', 'trophy_world_3'])) {
  const file = path.join(ROOT, source, 'ui.json');
  const graph = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(graph.source.sourceSha256, worldData.sceneHashes[source], `${source} graph must match the checked-in Trophy World source manifest`);
  graphFiles.set(source, graph);
}

const report = {
  status: 'running',
  url: CONFIG.url,
  nativeAndroidComparison: 'unrun',
  fixture: { version: 1, trophies: { shelly: 10 }, wins: 0, peakUnderTest: 75 },
  checks: [], errors: [], requestFailures: [], expectedAudioAborts: [], unexpectedHttp: [], expectedHttp: [], screenshots: [],
};
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let activePage = null;
const expected503 = new Set();
const touchPages = new WeakSet();

function profileFixture(highestTrophies) {
  return {
    version: 1,
    trophies: { shelly: highestTrophies === null ? 10 : Math.min(10,highestTrophies) }, wins: 0,
    statistics: { highestTrophies, wins3v3: 0, winsShowdown: 0 },
  };
}

function selectSourceSegment(peak) {
  if (peak === null) return null;
  let selected = null;
  for (const part of worldData.parts) for (const slot of part.milestones) {
    const row = worldData.milestones[slot.index];
    const previous = slot.index ? worldData.milestones[slot.index - 1] : row;
    assert.ok(row && previous, `source milestone ${slot.index} is complete`);
    const start = Number(previous.TrophyCount), end = Number(row.TrophyCount);
    assert.ok(Number.isSafeInteger(start) && Number.isSafeInteger(end) && end >= start, `source interval ${slot.index} is valid`);
    if (!selected || peak > start) selected = { part, slot, start, end, peak };
  }
  return selected;
}

const f = Math.fround;
function sourcePlacement(graph, parentId, name, frame = 0) {
  const clip = graph.clips[parentId];
  assert.ok(clip, `source clip ${parentId} exists`);
  const index = clip.names.indexOf(name);
  if (index < 0) return null;
  const element = clip.frames[frame]?.find(item => item[0] === index);
  if (!element) return null;
  const matrix = graph.matrices[element[1]];
  assert.ok(matrix && matrix.every(Number.isFinite), `source matrix for ${name} is finite`);
  return { id: clip.children[index], matrix };
}

function sourcePoint(matrix, x, y) {
  return [f(matrix[0] * x + matrix[2] * y + matrix[4]), f(matrix[1] * x + matrix[3] * y + matrix[5])];
}

function sourceFrame(peak, start, end, count) {
  let progress = 0;
  if (peak > start) {
    progress = 1;
    if (end > peak) progress = f(f(peak - start) / f(end - start));
  }
  const last = count - 1;
  return Math.min(last, Math.max(0, Math.trunc(f(progress * f(last)))));
}

function sourceProjection(peak) {
  const segment = selectSourceSegment(peak);
  if (!segment) return null;
  const graph = graphFiles.get(segment.part.source);
  assert.ok(graph, `checked-in graph for ${segment.part.source} was loaded`);
  const root = graph.exports[segment.part.export];
  const slot = sourcePlacement(graph, root, segment.slot.name);
  assert.ok(slot, `source graph places ${segment.slot.name}`);
  const slotClip = graph.clips[slot.id];
  const maxIndex = slotClip.names.indexOf('max');
  const max = maxIndex < 0 ? null : sourcePlacement(graph, slot.id, 'max');
  if (maxIndex >= 0 && !max) return { segment, graph, resolved: false, reason: 'max-frame-placement-unresolved' };

  let frame = null, local = [0, 0];
  if (max) {
    const maxClip = graph.clips[max.id];
    const indicatorIndex = maxClip.names.indexOf('trophy_indicator_position');
    if (indicatorIndex >= 0) {
      frame = sourceFrame(peak, segment.start, segment.end, maxClip.frames.length);
      const indicator = sourcePlacement(graph, max.id, 'trophy_indicator_position', frame);
      if (!indicator) return { segment, graph, resolved: false, reason: 'indicator-frame-placement-unresolved', frame };
      local = sourcePoint(max.matrix, indicator.matrix[4], indicator.matrix[5]);
    }
  }
  const [x, y] = sourcePoint(slot.matrix, ...local);
  return {
    segment, graph, resolved: true, frame,
    local, x: f(segment.part.originX + x), y,
    worldX: f(segment.part.left + f(segment.part.originX + x)),
  };
}

async function createPage({ width = 1280, height = 720, touch = false, peak = 75 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
  });
  await context.addInitScript(({ key, fixture }) => localStorage.setItem(key, JSON.stringify(fixture)), {
    key: CONFIG.profileKey,
    fixture: profileFixture(peak),
  });
  const page = await context.newPage();
  if(touch)touchPages.add(page);
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push({ message: error.message, url: page.url() }));
  page.on('requestfailed', request => {
    const item = { url: request.url(), error: request.failure()?.errorText ?? 'unknown' };
    const legacyAudioAbort = item.error === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(item.url);
    (legacyAudioAbort ? report.expectedAudioAborts : report.requestFailures).push(item);
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const item = { url: response.url(), status: response.status() };
    const pathname = new URL(response.url()).pathname;
    (response.status() === 503 && expected503.has(pathname) ? report.expectedHttp : report.unexpectedHttp).push(item);
  });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  return { context, page };
}

async function storedProfile(page) {
  return page.evaluate(key => localStorage.getItem(key), CONFIG.profileKey);
}

async function openRoad(page) {
  const button=page.locator('.native-home [data-action="trophies"]');
  if(touchPages.has(page))await button.tap();else await button.click();
  await page.waitForSelector('.native-trophies .native-trophy-scroll');
}

async function projectedDomPoint(page) {
  return page.evaluate(() => {
    const host = document.querySelector('.native-trophy-peak');
    const root = host?.querySelector('[data-native-path="rankup_progress_pointer"]');
    const wrapper = root?.parentElement;
    const scroll = document.querySelector('.native-trophy-scroll');
    const scale = Number(getComputedStyle(document.querySelector('.native-trophies')).getPropertyValue('--ui-scale'));
    const transform = wrapper?.getAttribute('transform') ?? '';
    const match = transform.match(/^translate\(([-\d.e+]+) ([-\d.e+]+)\) scale\(1\)$/);
    return {
      state: host?.dataset.markerState,
      text: host?.querySelector('[data-native-path="rankup_progress_pointer/txt"]')?.textContent,
      transform,
      x: match ? Number(match[1]) : null,
      y: match ? Number(match[2]) : null,
      scroll: scroll && scale ? scroll.scrollLeft / scale : null,
      scale,
      actions: host?.querySelectorAll('[data-action]').length,
      pointerEvents: host ? getComputedStyle(host).pointerEvents : null,
    };
  });
}

async function verifyNativeFrameMarkup(page, projection) {
  if (projection.frame === null) return;
  const { segment, graph, frame } = projection;
  await scrollToSource(page, segment.part.left);
  const root = graph.exports[segment.part.export];
  const slot = sourcePlacement(graph, root, segment.slot.name);
  const max = sourcePlacement(graph, slot.id, 'max');
  assert.ok(max, `selected source segment ${segment.slot.index} has a max placement`);
  const clip = graph.clips[max.id];
  const expectedNames = clip.frames[frame]
    .filter(item => graph.modifiers[clip.children[item[0]]] === undefined)
    .map(item => clip.names[item[0]] || `@${item[0]}`)
    .filter(name => name !== 'trophy_indicator_position');
  assert.ok(expectedNames.length > 0, `source max frame ${frame} has visible authored placements`);
  const maxPath = `${segment.part.export}/${segment.slot.name}/max`;
  await page.waitForSelector(`[data-part="${segment.part.name}"] svg`);
  const renderedNames = await page.evaluate(pathName => {
    const node = document.querySelector(`[data-native-path="${pathName}"]`);
    const prefix = `${pathName}/`;
    return node ? [...node.closest('svg').querySelectorAll('[data-native-path]')]
      .map(child => child.getAttribute('data-native-path'))
      .filter(childPath => childPath.startsWith(prefix) && !childPath.slice(prefix.length).includes('/')) : null;
  }, maxPath);
  assert.ok(renderedNames, `rendered Trophy Road contains ${maxPath}`);
  for (const name of expectedNames) {
    assert.ok(renderedNames.includes(`${maxPath}/${name}`),
      `rendered source max frame ${frame} contains authored child ${name}`);
  }
  const dom = await projectedDomPoint(page);
  assert.ok(Math.abs(dom.x - (projection.worldX - dom.scroll)) < 0.02,
    'the marker keeps its world point after scrolling the source milestone into view');
}

async function verifyPeak(page, peak) {
  const expected = sourceProjection(peak);
  assert.ok(expected, 'numeric peak resolves from the checked-in Trophy World table');
  if (!expected.resolved) {
    await page.waitForFunction(() => ['indicator-frame-placement-unresolved', 'max-frame-placement-unresolved'].includes(document.querySelector('.native-trophy-peak')?.dataset.markerState));
    assert.equal((await projectedDomPoint(page)).state, expected.reason);
    return expected;
  }

  await page.waitForFunction(() => document.querySelector('.native-trophy-peak')?.dataset.markerState === 'ready');
  const actual = await projectedDomPoint(page);
  assert.equal(actual.state, 'ready');
  assert.equal(actual.text, String(peak), 'marker text comes from highest trophies');
  assert.equal(actual.actions, 0, 'the marker adds no action or focusable control');
  assert.equal(actual.pointerEvents, 'none', 'marker overlay does not catch input');

  assert.equal(Number(await page.locator('.native-trophy-peak').getAttribute('data-marker-milestone')), expected.segment.slot.index);
  assert.equal(Number(await page.locator('.native-trophy-peak').getAttribute('data-marker-world-x')), expected.worldX);
  await verifyNativeFrameMarkup(page, expected);
  assert.ok(Math.abs(actual.x - (expected.worldX - actual.scroll)) < 0.02,
    `rendered SVG x projects graph world point ${expected.worldX} through scroll ${actual.scroll}: ${actual.transform}`);
  assert.ok(Math.abs(actual.y - (120 + expected.y)) < 0.02,
    `rendered SVG y projects graph point ${expected.y}: ${actual.transform}`);
  if ([30, 75, 105].includes(peak)) {
    assert.equal(expected.frame, 99, `peak ${peak} reaches the authored final frame`);
    assert.ok(Math.abs(expected.local[0] - 78.95) < 0.15, `peak ${peak} local graph x is approximately 78.95: ${expected.local[0]}`);
    assert.ok(Math.abs(expected.local[1] - 21) < 0.15, `peak ${peak} local graph y is approximately 21: ${expected.local[1]}`);
  }
  return expected;
}

async function scrollToSource(page, sourceX) {
  await page.locator('.native-trophy-scroll').evaluate((element, x) => {
    const scale = Number(getComputedStyle(element.closest('.native-trophies')).getPropertyValue('--ui-scale'));
    element.scrollLeft = x * scale;
  }, sourceX);
  await page.waitForFunction(x => {
    const element = document.querySelector('.native-trophy-scroll');
    const scale = Number(getComputedStyle(element.closest('.native-trophies')).getPropertyValue('--ui-scale'));
    return Math.abs(element.scrollLeft / scale - x) < 1;
  }, sourceX);
}

async function unchanged(page, before, message) {
  assert.equal(await storedProfile(page), before, message);
}

async function closeClean(context, page) {
  await page.waitForLoadState('networkidle');
  await context.close();
}

try {
  const desktop = await createPage({ peak: 75 });
  activePage = desktop.page;
  const baseline = await storedProfile(desktop.page);
  await openRoad(desktop.page);
  const geometry75 = await verifyPeak(desktop.page, 75);
  assert.equal(await desktop.page.locator('[data-native-path="trophy_track_screen_header/header_trophy/value_txt"]').textContent(), '10');
  assert.equal(await desktop.page.locator('.native-trophy-peak').getAttribute('data-marker-milestone'), '10');
  assert.equal(await desktop.page.locator('.native-trophy-peak').getAttribute('data-marker-peak'), '75');

  await desktop.page.evaluate(() => document.fonts.ready);
  const iconAtOrigin = await desktop.page.locator('[data-native-path="rankup_progress_pointer/icon"]')
    .evaluate(element => element.parentElement?.getAttribute('transform'));
  assert.ok(iconAtOrigin, 'marker icon is placed by its source graph parent');
  const atOrigin = await projectedDomPoint(desktop.page);
  await scrollToSource(desktop.page, 4000);
  const forward = await projectedDomPoint(desktop.page);
  assert.ok(Math.abs(forward.x - (geometry75.worldX - forward.scroll)) < 0.02, 'forward horizontal scroll synchronizes the world-space marker');
  await scrollToSource(desktop.page, 0);
  const reverse = await projectedDomPoint(desktop.page);
  assert.ok(Math.abs(reverse.x - (geometry75.worldX - reverse.scroll)) < 0.02, 'reverse horizontal scroll synchronizes the marker');

  const overlay = await desktop.page.evaluate(() => {
    const marker = document.querySelector('.native-trophy-peak');
    return { actions: marker.querySelectorAll('[data-action]').length, pointerEvents: getComputedStyle(marker).pointerEvents };
  });
  assert.deepEqual(overlay, { actions: 0, pointerEvents: 'none' });
  await desktop.page.setViewportSize({ width: 844, height: 390 });
  await desktop.page.waitForFunction(() => document.querySelector('.native-trophy-peak')?.dataset.markerState === 'ready');
  await desktop.page.evaluate(() => document.fonts.ready);
  const iconAfterResize = await desktop.page.locator('[data-native-path="rankup_progress_pointer/icon"]')
    .evaluate(element => element.parentElement?.getAttribute('transform'));
  assert.equal(iconAfterResize, iconAtOrigin, 'font metrics and viewport resize preserve the icon graph placement');
  const resized = await projectedDomPoint(desktop.page);
  assert.ok(Math.abs(resized.x - (geometry75.worldX - resized.scroll)) < 0.02, 'resize preserves the projected graph point');
  assert.ok(Math.abs(resized.y - atOrigin.y) < 0.02, 'resize preserves the native marker y position');
  await desktop.page.setViewportSize({ width: 1280, height: 720 });
  await desktop.page.waitForFunction(() => document.querySelector('.native-trophy-peak')?.dataset.markerState === 'ready');
  await desktop.page.evaluate(() => document.fonts.ready);
  const iconAfterFonts = await desktop.page.locator('[data-native-path="rankup_progress_pointer/icon"]')
    .evaluate(element => element.parentElement?.getAttribute('transform'));
  assert.equal(iconAfterFonts, iconAtOrigin, 'graph-authored icon placement remains stable after resize and document.fonts.ready');
  await unchanged(desktop.page, baseline, 'navigation, horizontal scroll, resize, and fonts must not alter the profile bytes');
  await desktop.page.screenshot({ path: path.join(CONFIG.output, 'trophy-1280x720.png') });
  report.screenshots.push('trophy-1280x720.png');
  await closeClean(desktop.context, desktop.page);

  for (const peak of [0, 30, 105]) {
    const run = await createPage({ peak });
    activePage = run.page;
    const before = await storedProfile(run.page);
    await openRoad(run.page);
    const projection = await verifyPeak(run.page, peak);
    if (peak === 0) {
      assert.equal(projection.segment.part.source, 'trophy_world_1');
      assert.equal(projection.segment.slot.index, 0);
      const slot = sourcePlacement(projection.graph, projection.graph.exports[projection.segment.part.export], projection.segment.slot.name);
      assert.equal(projection.graph.clips[slot.id].names.includes('max'), false, 'peak zero uses source part_0 with no max placement');
      assert.equal(projection.frame, null);
    }
    await unchanged(run.page, before, `peak ${peak} remains a read-only local fixture`);
    await closeClean(run.context, run.page);
  }
  report.checks.push('Peak 0 uses a consistent zero-current fixture; peaks 30/75/105 select source frames and points while the header uses current trophies');

  const noPeak = await createPage({ peak: null });
  activePage = noPeak.page;
  const noPeakProfile = await storedProfile(noPeak.page);
  await openRoad(noPeak.page);
  await noPeak.page.waitForFunction(() => document.querySelector('.native-trophy-peak')?.dataset.markerState === 'unavailable');
  assert.equal(await noPeak.page.locator('.native-trophy-peak [data-native-path="rankup_progress_pointer"]').count(), 0);
  assert.equal(await noPeak.page.locator('.native-trophy-peak').getAttribute('data-marker-peak'), null);
  assert.equal(await noPeak.page.locator('[data-native-path="trophy_track_screen_header/header_trophy/value_txt"]').textContent(), '10');
  await unchanged(noPeak.page, noPeakProfile, 'null peak remains unavailable without writing the profile');
  await closeClean(noPeak.context, noPeak.page);
  report.checks.push('Null highest-trophy statistic stays unavailable and does not invent a marker from current trophies');

  const touch = await createPage({ width: 844, height: 390, touch: true, peak: 75 });
  activePage = touch.page;
  const touchProfile = await storedProfile(touch.page);
  await openRoad(touch.page);
  await verifyPeak(touch.page, 75);
  assert.equal(await touch.page.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
  await touch.page.screenshot({ path: path.join(CONFIG.output, 'trophy-touch-844x390.png') });
  report.screenshots.push('trophy-touch-844x390.png');
  await touch.page.keyboard.press('Escape');
  await touch.page.waitForSelector('.native-trophies', { state: 'detached' });
  await unchanged(touch.page, touchProfile, 'touch navigation must not change the fixture');
  await touch.page.reload();
  await touch.page.waitForSelector('.native-home');
  await unchanged(touch.page, touchProfile, 'reload must preserve byte-identical fixture data');
  await closeClean(touch.context, touch.page);
  report.checks.push('1280x720 desktop and 844x390 touch layouts capture screenshots; touch markup remains non-interactive');

  const world3Part = worldData.parts.find(part => part.world === 3);
  assert.ok(world3Part, 'World 3 source part exists in static data');
  const world3Peak = Number(worldData.milestones[world3Part.milestones[0].index].TrophyCount);
  const world3Path = `/assets/native/${world3Part.source}/ui.json`;
  const delayed = await createPage({ peak: world3Peak });
  activePage = delayed.page;
  const delayedProfile = await storedProfile(delayed.page);
  let reachedRoute;
  const routeReached = new Promise(resolve => { reachedRoute = resolve; });
  let releaseRoute;
  const routeGate = new Promise(resolve => { releaseRoute = resolve; });
  await delayed.page.route(`**${world3Path}`, async route => {
    reachedRoute();
    await routeGate;
    await route.continue();
  }, { times: 1 });
  await openRoad(delayed.page);
  await routeReached;
  await delayed.page.setViewportSize({ width: 844, height: 390 });
  await delayed.page.keyboard.press('Escape');
  await delayed.page.waitForSelector('.native-trophies', { state: 'detached' });
  releaseRoute();
  await delayed.page.waitForLoadState('networkidle');
  assert.equal(await delayed.page.locator('.native-trophies,.native-trophy-peak').count(), 0, 'late graph resolution cannot recreate a dismissed Trophy Road');
  await unchanged(delayed.page, delayedProfile, 'resize and Escape during graph loading preserve the fixture');
  await closeClean(delayed.context, delayed.page);
  report.checks.push('World 3 graph delayed after boot; resize plus Escape cancels ownership and prevents late marker DOM');

  const retry = await createPage({ peak: world3Peak });
  activePage = retry.page;
  const retryProfile = await storedProfile(retry.page);
  expected503.add(world3Path);
  await retry.page.route(`**${world3Path}`, route => route.fulfill({
    status: 503,
    body: 'Injected World 3 graph failure for Trophy marker retry',
    headers: { 'cache-control': 'no-store' },
  }), { times: 1 });
  await openRoad(retry.page);
  await retry.page.waitForSelector('.native-trophy-peak [role="alert"]');
  assert.match(await retry.page.locator('.native-trophy-peak [role="alert"]').textContent(), /Progress marker unavailable/i);
  await retry.page.locator('.native-trophy-peak [data-peak-retry]').click();
  await retry.page.waitForFunction(() => document.querySelector('.native-trophy-peak')?.dataset.markerState === 'ready');
  await verifyPeak(retry.page, world3Peak);
  await unchanged(retry.page, retryProfile, 'marker acquisition failure and retry must not change the fixture');
  await closeClean(retry.context, retry.page);
  assert.equal(report.expectedHttp.length, 1, 'only the deliberate marker graph response is an expected HTTP error');
  report.checks.push('Scoped World 3 graph 503 displays the marker retry state; a fresh graph load recovers without a global asset failure');

  assert.deepEqual(report.errors, [], 'no browser page errors');
  assert.deepEqual(report.requestFailures, [], 'no failed requests beyond the narrowly classified legacy audio aborts');
  assert.deepEqual(report.unexpectedHttp, [], 'no unexpected HTTP responses');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = error.stack ?? String(error);
  process.exitCode = 1;
  if (activePage && !activePage.isClosed()) await activePage.screenshot({ path: path.join(CONFIG.output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close();
  await writeFile(path.join(CONFIG.output, 'verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
