import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { waitForNativeArtwork } from '../../support/native-artwork-ready.mjs';

const WEB_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5174',
  output: process.env.BRAWL_OUTPUT ?? resolve(WEB_DIR, 'test-results/home-trophy-rewards'),
  timeout: 60000,
};
const PROFILE_KEY = 'brawlstars.dev.profile.v1';
const ROAD_PATH = 'mainscreen_hud_top_left/button_trophy_road';
const FUTURE_PATH = `${ROAD_PATH}/icon_league_reward`;
const READY_PATH = `${ROAD_PATH}/trophy_container/icon_league_reward_big`;
const READY_NOTIFICATION_PATH = `${ROAD_PATH}/trophy_container/notification`;
const BAR_PATH = `${ROAD_PATH}/trophy_container/progress_bar`;
const READY_ART = { exportName: 'reward_profilebutton_12', index: 1, frame: 'default' };
const VIEWPORTS = [
  { width: 1280, height: 720, touch: false },
  { width: 844, height: 390, touch: true },
];
const ROOT_TYPES = [
  ['coins', 'Coins', 'reward_profilebutton_1'],
  ['power-points', 'PowerPoints', 'reward_profilebutton_12'],
  ['event-slot', 'EventSlot', 'reward_profilebutton_13'],
  ['daily-quests', 'DailyQuestsFeature', 'reward_profilebutton_18'],
  ['credits', 'Credits', 'reward_profilebutton_38'],
  ['bling', 'Bling', 'reward_profilebutton_45'],
  ['starr-drop', 'RandomStarrDrop', 'reward_profilebutton_50'],
];
const FRAME_FOR_TYPE = {
  RandomStarrDrop: 'wild',
  RandomSplittingStar: 'splitting_star',
  OverchargeStarrDrop: 'hypercharge',
};
const RARITY_FRAME = { '1': 'rare', '2': 'super_rare', '3': 'epic', '4': 'mythic', '5': 'legendary' };
const report = {
  status: 'running',
  artworkReadinessHelperSha256: createHash('sha256').update(await readFile(new URL('../../support/native-artwork-ready.mjs', import.meta.url))).digest('hex'),
  appUrl: CONFIG.url,
  sourceFixtures: {},
  bundles: [],
  viewports: [],
  cases: [],
  checks: [],
  errors: [],
  consoleErrors: [],
  failures: [],
  expectedAudioAborts: [],
  firstClaim: 'unrun',
  firstClaimGap: 'Optional first-claim route deferred; this runner verifies read-only home selection and navigation only.',
};
let activePage;
let activeCase = null;

function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex'); }

function rowIndex(row) {
  const value = Number(row?.Index);
  assert.ok(Number.isSafeInteger(value) && value >= 1, `Invalid milestone index: ${row?.Index}`);
  return value;
}

function expectedFrame(row) {
  if (row.RewardType === 'StarrDropContainer') {
    const container = publisher.containers.find(item =>
      item.IsRarityOfferContainer?.toLowerCase() === 'true' && item.Rarity === row.RewardExtraData);
    assert.ok(container, `No rarity container row for milestone ${row.Index}`);
    const frame = RARITY_FRAME[container.Rarity];
    assert.ok(frame, `Unsupported container rarity ${container.Rarity}`);
    return frame;
  }
  return FRAME_FOR_TYPE[row.RewardType] ?? 'default';
}

function makeCase(id, row) {
  const art = publisher.artByRewardType[row.RewardType];
  assert.ok(art, `No published art mapping for ${row.RewardType}`);
  const index = rowIndex(row);
  const previous = publisher.milestones[index - 1];
  assert.ok(previous, `No preceding trophy row for milestone ${index}`);
  return {
    id,
    index,
    rewardType: row.RewardType,
    threshold: Number(row.TrophyCount),
    peak: Number(previous.TrophyCount),
    exportName: art.exportName,
    offerType: art.offerType,
    frame: expectedFrame(row),
    readyExpected: index > 1,
  };
}

function createCases() {
  const cases = ROOT_TYPES.map(([id, rewardType, exportName]) => {
    const row = publisher.milestones.find(item => item.RewardType === rewardType);
    assert.ok(row, `No fixture row for ${rewardType}`);
    const fixture = makeCase(id, row);
    assert.equal(fixture.exportName, exportName, `${rewardType} export root changed`);
    return fixture;
  });
  assert.equal(new Set(cases.map(item => item.exportName)).size, 7, 'Expected seven distinct art roots');

  for (const [total, peak, barFrame] of [[5, 5, 44], [13, 13, 59], [25, 25, 50], [10, 10, 0], [25, 40, 0]]) {
    const row = publisher.milestones.find(row => Number(row.TrophyCount) > peak);
    assert.ok(row, `No next source milestone for peak${peak}`);
    cases.push({...makeCase(`bar-${total}-${peak}`, row), total, peak, barFrame});
  }
  return cases;
}

function profileFixture(peak, total = 0) {
  return {
    version: 1,
    name: 'Reward Preview Audit',
    selected: 'shelly',
    mode: 'GemGrab',
    arena: '',
    difficulty: 'Normal',
    trophies: total ? {shelly: total} : {},
    wins: 0,
    played: 0,
    sound: true,
    music: true,
    volume: 0.35,
    history: [],
    favorite: 'shelly',
    statistics: { highestTrophies: peak, wins3v3: 0, winsShowdown: 0 },
    progression: {
      version: 1,
      build: publisher.build.sha,
      balances: { Coins: 0, PowerPoints: 0, Credits: 0, Bling: 0, Diamonds: 0 },
      claimed: [],
    },
  };
}

function fixtureUrl(fixture) {
  const url = new URL(CONFIG.url);
  url.searchParams.set('__homeTrophyFixture', JSON.stringify(fixture));
  return url.href;
}

function graphPath(exportName) {
  const graph = build.graphs?.[exportName];
  assert.ok(graph?.path, `No built graph source for ${exportName}`);
  return graph.path;
}

async function verifyBundle(page, viewport) {
  const entry = await page.locator('script[type="module"][src]').first().getAttribute('src');
  assert.ok(entry, 'Compiled entry script is missing');
  const entryUrl = new URL(entry, CONFIG.url);
  const response = await page.request.get(entryUrl.href);
  assert.equal(response.status(), 200, `Compiled bundle returned ${response.status()}`);
  const served = await response.body();
  const relative = decodeURIComponent(entryUrl.pathname).replace(/^\/+/, '');
  const distRoot = resolve(WEB_DIR, 'dist');
  const distPath = resolve(distRoot, relative);
  assert.ok(distPath.startsWith(distRoot + sep), `Compiled bundle path escaped dist: ${entryUrl.pathname}`);
  const local = await readFile(distPath);
  const servedSha = sha256(served), localSha = sha256(local);
  assert.equal(servedSha, localSha, 'Served compiled bundle differs from the local dist entry');
  return { path: entryUrl.pathname, sha256: servedSha, bytes: served.length, localPath: distPath, viewport };
}

async function activate(locator, touch) {
  await locator.focus();
  if (touch) await locator.tap();
  else await locator.click();
}

async function settleResize(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function checkInjectedDescriptor(page, fixture) {
  const future = page.locator(`.native-home [data-native-path="${FUTURE_PATH}"] [data-home-trophy-reward]`);
  await future.waitFor({ state: 'visible' });
  assert.equal(await future.getAttribute('data-home-trophy-reward'), fixture.exportName, `${fixture.id}: future export`);
  assert.equal(await future.getAttribute('data-home-trophy-index'), String(fixture.index), `${fixture.id}: future milestone`);
  assert.equal(await future.getAttribute('data-home-trophy-frame'), fixture.frame, `${fixture.id}: future frame`);
  const artCount = await future.locator('path, polygon, image, text, use').count();
  assert.ok(artCount > 0, `${fixture.id}: exported art group is empty`);

  const ready = page.locator(`.native-home [data-native-path="${READY_PATH}"] [data-home-trophy-reward]`);
  const notification = page.locator(`.native-home [data-native-path="${READY_NOTIFICATION_PATH}"]`);
  if (fixture.readyExpected) {
    await ready.waitFor({ state: 'visible' });
    assert.equal(await ready.getAttribute('data-home-trophy-reward'), READY_ART.exportName, `${fixture.id}: claimed export`);
    assert.equal(await ready.getAttribute('data-home-trophy-index'), String(READY_ART.index), `${fixture.id}: claimed milestone`);
    assert.equal(await ready.getAttribute('data-home-trophy-frame'), READY_ART.frame, `${fixture.id}: claimed frame`);
    assert.ok(await ready.locator('path, polygon, image, text, use').count() > 0, `${fixture.id}: claimed art group is empty`);
    assert.equal(await notification.count(), 1, `${fixture.id}: ready trophy-road notification was hidden`);
  } else {
    assert.equal(await ready.count(), 0, `${fixture.id}: unexpected ready claimed art`);
    assert.equal(await notification.count(), 0, `${fixture.id}: in-progress trophy road showed a ready notification`);
  }
  let barGeometry;
  if (fixture.barFrame !== undefined) {
    const fill = page.locator(`[data-native-path="${BAR_PATH}/@3"]`);
    const frame = homeGraph.clips[28910].frames[fixture.barFrame];
    const entry = frame.find(entry => entry[0] === 3);
    assert.equal(await fill.count(), entry ? 1 : 0, `${fixture.id}: source fill presence`);
    for (const name of ['bar_highlight_01', 'bar_highlight_02']) assert.equal(await page.locator(`[data-native-path="${BAR_PATH}/${name}"]`).count(), 0, 'Static native constructor hides highlights');
    if (entry) {
      const matrix = homeGraph.matrices[entry[1]], points = homeGraph.shapes[2669].flatMap(shape => shape.vertices);
      const sourceWidth = Math.max(...points.map(point => point[0])) - Math.min(...points.map(point => point[0]));
      barGeometry = await fill.evaluate(element => {
        const box = element.getBBox(), matrix = element.parentElement.transform.baseVal.consolidate().matrix;
        return {width:box.width,x:matrix.e,y:matrix.f};
      });
      assert.ok(Math.abs(barGeometry.width - sourceWidth * matrix[0]) < 0.001, `${fixture.id}: source fill width`);
      assert.ok(Math.abs(barGeometry.x - matrix[4]) < 0.001 && Math.abs(barGeometry.y - matrix[5]) < 0.001, `${fixture.id}: source fill translation`);
    }
    assert.equal(await page.locator(`[data-native-path="${ROAD_PATH}/trophy_container/progress_txt"]`).textContent(), String(fixture.total), 'The numeric counter uses current trophies, not peak');
  }
  return { futureArtNodes: artCount, readyClaimed: fixture.readyExpected, ...(fixture.barFrame !== undefined ? {barFrame:fixture.barFrame,barGeometry} : {}) };
}

async function assertHomeGraphRequests(requests, fixture) {
  const expected = new Set([graphPath(fixture.exportName)]);
  if (fixture.readyExpected) expected.add(graphPath(READY_ART.exportName));
  const actual = [...requests].sort();
  assert.deepEqual(actual, [...expected].sort(), `${fixture.id}: requested only future and ready-claimed export graphs`);
  assert.ok(actual.every(path => path.includes('/home_trophy_rewards/graphs/')), `${fixture.id}: aggregate graph was requested`);
  return actual;
}

async function exerciseHomeControls(page, viewport, baselineProfile) {
  const touch = viewport.touch;
  const road = page.locator(`.native-home [data-native-path="${ROAD_PATH}"]`);
  assert.equal(await road.getAttribute('data-action'), 'trophies');
  const competitive = page.locator('.native-home [data-action="ranked"]');
  assert.equal(await competitive.count(), 1, 'Competitive home button is missing or duplicated');
  assert.equal(await competitive.locator('[data-native-path$="/rank_icon/@1"]').count(), 1, 'Bronze competitive icon was not retained');

  await activate(road, touch);
  await page.waitForSelector('.native-trophies');
  await waitForNativeArtwork(page);
  const resizeTo = { width: viewport.width + 13, height: viewport.height + 9 };
  await page.setViewportSize(resizeTo);
  await settleResize(page);
  assert.equal(await page.locator('.native-trophies').count(), 1, 'Trophy Road closed during resize');
  assert.equal(await page.locator(`.native-home [data-native-path="${ROAD_PATH}"]`).count(), 1, 'Underlying home road button disappeared');
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  await settleResize(page);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.native-trophies', { state: 'detached' });
  await waitForNativeArtwork(page);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-native-path')), ROAD_PATH, 'Trophy Road did not return focus to its home button');
  assert.equal(await page.evaluate(key => localStorage.getItem(key), PROFILE_KEY), baselineProfile, 'Trophy Road changed the local profile');

  await activate(competitive, touch);
  await page.waitForSelector('.native-ranked');
  await waitForNativeArtwork(page);
  await page.setViewportSize(resizeTo);
  await settleResize(page);
  assert.equal(await page.locator('.native-ranked').count(), 1, 'Ranked screen closed during resize');
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  await settleResize(page);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.native-ranked', { state: 'detached' });
  await waitForNativeArtwork(page);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'ranked', 'Ranked screen did not return focus to its home button');
  assert.equal(await page.evaluate(key => localStorage.getItem(key), PROFILE_KEY), baselineProfile, 'Ranked navigation changed the local profile');
  return { trophyRoad: true, ranked: true, resize: true, focusReturn: true, profilePreserved: true, bronzeIcon: true };
}

const publisherBytes = await readFile(resolve(WEB_DIR, 'public/assets/native/home_trophy_rewards/data.json'));
const worldBytes = await readFile(resolve(WEB_DIR, 'public/assets/native/trophy_world_common/data.json'));
const publisher = JSON.parse(publisherBytes.toString('utf8'));
const world = JSON.parse(worldBytes.toString('utf8'));
const homeGraph = JSON.parse(await readFile(resolve(WEB_DIR, 'public/assets/native/ui.json'), 'utf8'));
const buildSource = await readFile(resolve(WEB_DIR, 'src/ui/lobby/home-trophy-reward-build.ts'), 'utf8');
const build = JSON.parse(buildSource.slice(buildSource.indexOf('{'), buildSource.lastIndexOf('}') + 1));
assert.equal(publisher.milestones.length, 771, 'Publisher fixture does not contain 771 rows');
assert.equal(world.milestones.length, publisher.milestones.length, 'Public world and home reward row counts differ');
assert.deepEqual(publisher.milestones, world.milestones, 'Publisher milestones differ from public trophy-world source rows');
assert.equal(publisher.build.sha, build.sha, 'Publisher data and compiled build declaration have different identities');
assert.equal(publisher.build.version, build.version, 'Publisher data and compiled build declaration have different versions');
assert.ok(build.data?.sha256, 'Compiled build declaration has no publisher-data digest');
assert.equal(sha256(publisherBytes), build.data.sha256, 'Publisher data bytes differ from the compiled build digest');
report.sourceFixtures = {
  publisherPath: 'public/assets/native/home_trophy_rewards/data.json',
  publisherSha256: sha256(publisherBytes),
  worldPath: 'public/assets/native/trophy_world_common/data.json',
  worldSha256: sha256(worldBytes),
  build: publisher.build,
  milestoneRows: publisher.milestones.length,
  standardRootCount: 7,
  specialRoot50Frames: ['wild'],
};

await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const cases = createCases();
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      hasTouch: viewport.touch,
    });
    const page = activePage = await context.newPage();
    page.setDefaultTimeout(CONFIG.timeout);
    let graphRequests = [];
    await page.addInitScript(({ key }) => {
      const fixture = new URL(location.href).searchParams.get('__homeTrophyFixture');
      if (fixture) localStorage.setItem(key, fixture);
    }, { key: PROFILE_KEY });
    await page.route('**/assets/native/home_trophy_rewards/graphs/*.json', async route => {
      graphRequests.push(new URL(route.request().url()).pathname);
      await route.continue();
    });
    page.on('pageerror', error => report.errors.push(`${viewport.width}: ${error.message}`));
    page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(`${viewport.width}: ${message.text()}`); });
    page.on('response', response => {
      if (response.status() >= 400) report.failures.push(`${viewport.width}: ${response.status()} ${response.url()}`);
    });
    page.on('requestfailed', request => {
      const failure = {url: request.url(), error: request.failure()?.errorText};
      const expectedMusic = /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(failure.url)
        || new URL(failure.url).pathname === '/assets/native/background_thunderfrogs/frog_stars_menu_music_01.ogg';
      if (failure.error === 'net::ERR_ABORTED' && request.resourceType() === 'media' && expectedMusic) report.expectedAudioAborts.push(failure);
      else report.failures.push(failure);
    });

    for (const fixture of cases) {
      activeCase = { viewport: viewport.width, id: fixture.id };
      graphRequests = [];
      const profile = profileFixture(fixture.peak, fixture.total ?? 0);
      await page.goto(fixtureUrl(profile));
      await page.waitForSelector('.native-home');
      const artwork = await waitForNativeArtwork(page);
      assert.ok(artwork.decodedImages > 0, 'The scene must expose decoded native artwork');
      if (!report.bundles.some(item => item.viewport.width === viewport.width)) {
        const bundle = await verifyBundle(page, viewport);
        report.bundles.push(bundle);
      }
      const descriptor = await checkInjectedDescriptor(page, fixture);
      const expectedGraphs = await assertHomeGraphRequests(graphRequests, fixture);
      const persisted = await page.evaluate(key => localStorage.getItem(key), PROFILE_KEY);
      assert.ok(persisted, 'The local profile fixture was not persisted');
      const loadedProfile = JSON.parse(persisted);
      assert.equal(loadedProfile.statistics.highestTrophies, fixture.peak, `${fixture.id}: fixture peak changed`);
      assert.deepEqual(loadedProfile.progression.claimed, [], `${fixture.id}: fixture unexpectedly has claims`);
      assert.deepEqual(loadedProfile.progression.balances, profile.progression.balances, `${fixture.id}: fixture unexpectedly has balances`);
      const result = {
        viewport: { width: viewport.width, height: viewport.height },
        id: fixture.id,
        rewardType: fixture.rewardType,
        milestone: fixture.index,
        threshold: fixture.threshold,
        seededPeak: fixture.peak,
        expected: { exportName: fixture.exportName, offerType: fixture.offerType, frame: fixture.frame, readyClaimed: fixture.readyExpected ? READY_ART : null },
        descriptor,
        artwork,
        requestedGraphs: expectedGraphs,
      };

      if ((viewport.width === 1280 && fixture.id === 'coins') || (viewport.width === 844 && fixture.id === 'power-points')) {
        await page.screenshot({ path: resolve(CONFIG.output, `${viewport.width}-${fixture.id}-home.png`) });
        result.controls = await exerciseHomeControls(page, viewport, persisted);
      }
      report.cases.push(result);
    }
    report.viewports.push({ width: viewport.width, height: viewport.height, cases: report.cases.filter(item => item.viewport.width === viewport.width).length });
    await context.close();
    activePage = null;
  }
  assert.equal(report.cases.length, 24, 'Expected seven export roots plus five bar fixtures at each viewport');
  assert.ok(report.cases.some(item => item.expected.frame === 'wild'));
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.consoleErrors, []);
  assert.deepEqual(report.failures, []);
  report.checks.push('Seven mapped artwork roots resolve from trophy-world rows at both authored viewports, including the root-50 wild frame.');
  report.checks.push('Only the future and ready-claimed per-export graph(s) are requested for each local fixture; no aggregate reward graph request is accepted.');
  report.checks.push('Ready notification visibility, Trophy Road and Ranked buttons, resize, focus return, and local profile preservation are checked at both viewport sizes.');
  report.checks.push('First-claim UI route is explicitly unrun; this suite covers read-only local preview and navigation only.');
  report.checks.push('Five bar fixtures per viewport check actual source fill geometry, threshold reset, hidden highlights, and current-value versus peak selection.');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = String(error?.stack ?? error);
  report.failedCase = activeCase;
  if (activePage) await activePage.screenshot({ path: resolve(CONFIG.output, 'failure.png'), fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await writeFile(resolve(CONFIG.output, 'verification.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify({ status: report.status, cases: report.cases.length, failedCase: report.failedCase, failure: report.failure }));
}
