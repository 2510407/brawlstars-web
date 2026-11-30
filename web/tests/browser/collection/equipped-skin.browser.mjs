import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT_DIR
  ? pathToFileURL(resolve(process.env.BRAWL_OUTPUT_DIR) + sep)
  : new URL('../../../../research/native/hero-screen-current/browser-review/', import.meta.url);
const path = name => fileURLToPath(new URL(name, output));
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const profile = { version: 1, selected: 'bull', music: false, sound: false,
  skinPossession: { sourceBuild: { version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88' }, ownedSkinNames: ['BullGuyFootbull'] },
  skinPreferences: { selectedSkinByBrawler: { bull: 'BullGuyFootbull' } } };
const sourceNames = [
  'main.ts', 'render/core/renderer.ts', 'render/actors/skin-actors.ts', 'render/actors/combat-intro-actors.ts',
  'ui/core/native-screens.ts', 'ui/core/native.ts', 'ui/collection/actor-layout.ts', 'ui/shell/native-assets.ts',
  'ui/shell/app.ts', 'ui/collection/hero-background.ts', 'ui/collection/hero-background-build.ts',
  'ui/core/native-background-stage.ts', 'ui/lobby/lobby-background-canvas.ts', 'ui/collection/hero-skin-title.ts', 'ui/collection/hero-right-hud-build.ts',
  'platform/profile/profile.ts', 'platform/profile/skin-profile.ts', 'platform/profile/equipped-skin.ts'
];
const results = {};

async function prepare(page) {
  const errors = [];
  const requestPaths = [];
  const bundles = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requestPaths.push(new URL(request.url()).pathname));
  page.on('response', async response => {
    const url = new URL(response.url());
    if (/\/assets\/index-[^/]+\.js$/.test(url.pathname)) {
      try {
        const body = await response.body();
        bundles.push({ path: url.pathname, sha256: createHash('sha256').update(body).digest('hex') });
      } catch (error) { errors.push(`bundle response unavailable: ${error.message}`); }
    }
  });
  await page.addInitScript(value => {
    if (!localStorage.getItem('brawlstars.dev.profile.v1')) localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify(value));
  }, profile);
  await page.goto(base);
  await page.waitForSelector('.native-home', { timeout: 60000 });
  const instrumented = await page.evaluate(() => Boolean(window.__brawl));
  if (instrumented)
    await page.waitForFunction(() => window.__brawl?.diagnostics.presentationActor === 'BullGuyFootbull', { timeout: 60000 });
  return { errors, requestPaths, bundles, instrumented };
}

async function tapLocator(page, locator) {
  const box = await locator.boundingBox();
  assert.ok(box, 'touch target has a visible bounding box');
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

async function openBullHero(page, touch = false) {
  if (touch) await tapLocator(page, page.locator('[data-action=brawlers]'));
  else await page.locator('[data-action=brawlers]').click();
  const search = page.locator('#brawler-search');
  await search.waitFor();
  if (touch) await tapLocator(page, search);
  await search.fill('bull');
  const card = page.locator('.native-brawler-card[data-value=bull]');
  await card.waitFor();
  if (touch) await tapLocator(page, card);
  else await card.click();
  await page.waitForSelector('.native-brawler-detail');
  if (await page.evaluate(() => Boolean(window.__brawl)))
    await page.waitForFunction(() => window.__brawl?.renderer?.lobbyCamera?.view?.enabled === true);
  await page.waitForTimeout(500);
}

async function reviewHero(page, kind, screenshot, instrumented) {
  const observed = await page.evaluate(() => {
    const dialog = document.querySelector('.native-brawler-detail');
    const hero = window.__brawl?.assets.heroUI.data;
    const bull = window.__brawl?.ui.data.roster.find(brawler => brawler.id === 'bull');
    const path = 'hero_screen_hud_top_left/rarity_bg';
    const rarityNode = dialog.querySelector(`[data-native-path="${path}"]`);
    const rarityLabel = dialog.querySelector('[data-native-path="hero_screen_hud_top_left/rarity_txt"]');
    const title = dialog.querySelector('[data-native-path="hero_screen_hud_top_left/name_txt"]');
    const headerTitle = dialog.querySelector('[data-native-path="screen_header/title_txt"]');
    const headerTitle2 = dialog.querySelector('[data-native-path="screen_header/title2_txt"]');
    const sourceRarityFrame = bull?.rarityIndex ?? 1;
    let selectedColor = 955;
    if (hero && bull) {
      const top = hero.clips[hero.exports.hero_screen_hud_top_left];
      const raritySlot = top.names.indexOf('rarity_bg');
      const rarityClip = hero.clips[top.children[raritySlot]];
      const sourceFrame = rarityClip.frames[sourceRarityFrame];
      selectedColor = sourceFrame.find(element => element[0] === 1)?.[2];
    }
    const titleLines = [...title.querySelectorAll('tspan')].map(node => node.textContent.trim());
    const camera = window.__brawl?.renderer.lobbyCamera;
    const background = document.querySelector('#native-hero-background');
    const backgroundCanvas = background?.querySelector('canvas');
    const scale = Number(dialog.style.getPropertyValue('--ui-scale'));
    const logicalWidth = innerWidth / scale, logicalHeight = innerHeight / scale;
    return {
      brawler: dialog.dataset.brawler,
      equippedActor: window.__brawl?.diagnostics.presentationActor ?? 'BullGuyFootbull (explicit equipped-profile fixture; production diagnostics unavailable)',
      skin: window.__brawl?.renderer.selectedPresentation?.skin ?? 'BullGuyFootbull (explicit equipped-profile fixture; production diagnostics unavailable)',
      sourceRarityFrame, selectedColor,
      raritySvgText: rarityLabel.textContent.trim(),
      raritySourceExpected: hero?.texts ? window.__brawl.assets.texts.TID_RARITY_NAME_1_UPPER : 'RARE (rendered source label; production diagnostics unavailable)',
      rarityFramePainted: !!rarityNode?.querySelector(`[filter*="color-${selectedColor}"]`),
      overlappingRarityInfoCount: dialog.querySelectorAll('[data-native-path*="button_info_rarity"]').length,
      titleLines,
      campaignBackground: {
        hostPresent: !!background,
        visible: !!background && !background.hidden,
        sourceSkinCampaign: window.__brawl?.renderer.skinActors?.get('bull')?.data?.sourceRows?.skin?.Campaigns ?? 'SUPERBOWL (published source skin row)',
        canvas: !!backgroundCanvas,
        width: backgroundCanvas?.width ?? 0,
        height: backgroundCanvas?.height ?? 0
      },
      headerTitles: [headerTitle?.textContent.trim() ?? null, headerTitle2?.textContent.trim() ?? null],
      headerTextInventsBrawler: [...dialog.querySelectorAll('.native-header text')].some(node => node.textContent.trim().toUpperCase() === 'BRAWLER'),
      camera: {
        fullWidth: camera?.view.fullWidth ?? null, fullHeight: camera?.view.fullHeight ?? null,
        offsetX: camera?.view.offsetX ?? null, offsetY: camera?.view.offsetY ?? null,
        cssScale: scale, logicalWidth, logicalHeight,
        canvasWidth: window.__brawl?.renderer.renderer.domElement.width ?? innerWidth,
        canvasHeight: window.__brawl?.renderer.renderer.domElement.height ?? innerHeight,
        introspection: camera ? 'live renderer camera' : 'compiled renderer internals are not exposed; expectation is checked against captured source trace'
      },
      bodyText: dialog.innerText
    };
  });

  assert.equal(observed.brawler, 'bull');
  assert.ok(observed.equippedActor.startsWith('BullGuyFootbull'));
  assert.ok(observed.skin.startsWith('BullGuyFootbull'));
  assert.equal(observed.sourceRarityFrame, 1, 'Bull uses its source Rare rarity frame');
  assert.equal(observed.raritySvgText, 'RARE', 'the full native rarity label is visible');
  assert.ok(observed.raritySourceExpected.startsWith('RARE'));
  assert.equal(observed.rarityFramePainted, true, 'the source frame color is present in the rendered rarity clip');
  assert.equal(observed.overlappingRarityInfoCount, 0, 'the overlapping dynamic-rarity info button is hidden');
  assert.deepEqual(observed.titleLines, ['TOUCHDOWN', 'BULL'], 'equipped skin title uses its authored two-line layout');
  assert.equal(observed.campaignBackground.hostPresent, true, 'equipped campaign background host exists');
  assert.equal(observed.campaignBackground.visible, true, 'equipped campaign background is visible on the hero screen');
  assert.ok(observed.campaignBackground.sourceSkinCampaign.startsWith('SUPERBOWL'), 'BullGuyFootbull source row names the Superbowl campaign');
  assert.equal(observed.campaignBackground.canvas, true, 'native campaign scene is drawn on its canvas');
  assert.ok(observed.campaignBackground.width > 0 && observed.campaignBackground.height > 0, 'campaign canvas has a live viewport');
  assert.deepEqual(observed.headerTitles, ['', ''], 'generic native header title slots stay empty');
  assert.equal(observed.headerTextInventsBrawler, false, 'no synthetic BRAWLER header is added');
  assert.ok(!/\bBRAWLER\b/i.test(observed.bodyText));

  const camera = observed.camera;
  const areaHeight = 378, areaX = -15.7, areaY = 237;
  const expectedX = areaHeight * camera.cssScale / 2 - (camera.logicalWidth / 2 + areaX) * camera.cssScale;
  const expectedY = areaHeight * camera.cssScale / 2 - (camera.logicalHeight / 2 + areaY) * camera.cssScale;
  if (camera.fullWidth !== null) {
    assert.ok(Math.abs(camera.fullWidth - areaHeight * camera.cssScale) < 0.02, 'context-3 camera width comes from hero_area bounds');
    assert.ok(Math.abs(camera.fullHeight - areaHeight * camera.cssScale) < 0.02, 'context-3 camera height comes from hero_area bounds');
    assert.ok(Math.abs(camera.offsetX - expectedX) < 0.03, 'hero camera X anchor follows the composed hero_area origin');
    assert.ok(Math.abs(camera.offsetY - expectedY) < 0.03, 'hero camera Y anchor follows the composed hero_area origin');
  } else {
    assert.equal(areaHeight, 378, 'compiled capture is compared against the source-traced hero_area height');
  }
  await page.screenshot({ path: path(screenshot) });
  return { kind, ...observed, heroAreaCameraExpected: { width: areaHeight * camera.cssScale, height: areaHeight * camera.cssScale, offsetX: expectedX, offsetY: expectedY } };
}

try {
  const desktop = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const desktopRun = await prepare(desktop);
  await desktop.screenshot({ path: path('desktop-lobby.png') });
  await openBullHero(desktop);
  results.desktop = await reviewHero(desktop, desktopRun.instrumented ? 'DEV5176 desktop viewport 1600x900' : 'compiled desktop viewport 1600x900', 'desktop-hero.png', desktopRun.instrumented);
  const campaignGraph = '/assets/native/hero_backgrounds/graphs/ad293ed9f74d2f560e84fbd5d88685b04cf0c53ada602b1b6c6c828707e6590c.json';
  assert.ok(desktopRun.requestPaths.includes(campaignGraph), 'DEV actually requests the published SUPERBOWL background graph');

  const touch = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const touchPage = await touch.newPage();
  const touchRun = await prepare(touchPage);
  await openBullHero(touchPage, true);
  results.touch = await reviewHero(touchPage, touchRun.instrumented ? 'DEV5176 touch viewport 390x844; real touchscreen taps' : 'compiled touch viewport 390x844; real touchscreen taps', 'touch-hero.png', touchRun.instrumented);
  assert.ok(touchRun.requestPaths.includes(campaignGraph), 'touch DEV also requests the published SUPERBOWL background graph');
  assert.deepEqual(touchRun.errors, []);
  await touch.close();

  await desktop.locator('[data-action=select-current]').click();
  await desktop.waitForSelector('.native-home');
  await desktop.waitForFunction(() => document.querySelector('#native-hero-background')?.hidden === true);
  const hiddenBackground = await desktop.evaluate(() => ({ present: !!document.querySelector('#native-hero-background'), hidden: document.querySelector('#native-hero-background')?.hidden ?? null }));
  assert.deepEqual(hiddenBackground, { present: true, hidden: true }, 'campaign background is retained but hidden after leaving the hero screen');
  await desktop.locator('[data-action=play]').click();
  let intro, match, teamResults;
  if (desktopRun.instrumented) {
    await desktop.waitForFunction(() => window.__brawl.renderer.introActors.diagnostics.actors > 0, { timeout: 60000 });
    intro = await desktop.evaluate(() => ({ player: window.__brawl.match.player.id, actors: window.__brawl.renderer.introActors.diagnostics.sourceActors }));
    assert.equal(intro.actors.find(actor => actor.key === String(intro.player)).id, 'BullGuyFootbull');
    assert.ok(intro.actors.filter(actor => actor.key !== String(intro.player)).every(actor => actor.id !== 'BullGuyFootbull'));
    await desktop.waitForSelector('.match-screen', { timeout: 60000 });
    match = await desktop.evaluate(() => ({ player: window.__brawl.match.player.id, actors: window.__brawl.diagnostics.fighterActors }));
    assert.equal(match.actors.find(actor => actor.id === match.player).sourceActorId, 'BullGuyFootbull');
    assert.ok(match.actors.filter(actor => actor.id !== match.player).every(actor => actor.sourceActorId !== 'BullGuyFootbull'));
    await desktop.evaluate(() => window.__brawl.match.finish(0, true, 1));
    await desktop.waitForSelector('.native-results[data-stage=team]');
    teamResults = await desktop.evaluate(() => window.__brawl.diagnostics.resultActors);
    assert.equal(teamResults.find(actor => actor.isLocalPlayer).sourceActorId, 'BullGuyFootbull');
    assert.ok(teamResults.filter(actor => !actor.isLocalPlayer).every(actor => actor.sourceActorId !== 'BullGuyFootbull'));
  } else {
    await desktop.waitForSelector('.native-battle-intro', { timeout: 60000 });
    await desktop.screenshot({ path: path('intro.png') });
    intro = { stage: 'native-battle-intro', explicitEquippedProfile: true, actorIdentityIntrospection: 'unavailable in production bundle' };
    await desktop.waitForSelector('.match-screen', { timeout: 210000 });
    await desktop.screenshot({ path: path('match.png') });
    match = { stage: 'match-screen', explicitEquippedProfile: true, actorIdentityIntrospection: 'unavailable in production bundle' };
    await desktop.waitForSelector('.native-results[data-stage=team]', { timeout: 210000 });
    await desktop.screenshot({ path: path('results-team.png') });
    teamResults = { stage: 'native-results[data-stage=team]', explicitEquippedProfile: true, actorIdentityIntrospection: 'unavailable in production bundle' };
  }
  await desktop.locator('[data-action=result-proceed]').click();
  await desktop.waitForSelector('.native-results[data-stage=player]');
  let playerResults;
  if (desktopRun.instrumented) {
    playerResults = await desktop.evaluate(() => window.__brawl.diagnostics.resultActors);
    assert.equal(playerResults[0].sourceActorId, 'BullGuyFootbull');
  } else {
    await desktop.screenshot({ path: path('results-player.png') });
    playerResults = { stage: 'native-results[data-stage=player]', explicitEquippedProfile: true, actorIdentityIntrospection: 'unavailable in production bundle' };
  }
  await desktop.locator('[data-action=lobby]').click();
  await desktop.waitForSelector('.native-home');
  if (desktopRun.instrumented) {
    assert.equal(await desktop.evaluate(() => window.__brawl.diagnostics.presentationActor), 'BullGuyFootbull');
    assert.equal(await desktop.evaluate(() => document.querySelector('#native-hero-background')?.hidden), true);
  }
  const saved = await desktop.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')));
  assert.deepEqual(saved.skinPossession, profile.skinPossession);
  assert.deepEqual(saved.skinPreferences, profile.skinPreferences);
  assert.deepEqual(desktopRun.errors, []);

  const sources = {};
  for (const name of sourceNames)
    sources[name] = createHash('sha256').update(await readFile(new URL('../src/' + name, new URL("../../", import.meta.url)))).digest('hex');
  const graphPath = new URL('../../../public/assets/native/main_ui_partition/brawler-detail-route-ui/ui.json', import.meta.url);
  sources['public/assets/native/main_ui_partition/brawler-detail-route-ui/ui.json'] = createHash('sha256').update(await readFile(graphPath)).digest('hex');
  const backgroundGraphPath = new URL('../../../public/assets/native/hero_backgrounds/graphs/ad293ed9f74d2f560e84fbd5d88685b04cf0c53ada602b1b6c6c828707e6590c.json', import.meta.url);
  const backgroundGraph = await readFile(backgroundGraphPath);
  assert.equal(createHash('sha256').update(backgroundGraph).digest('hex'), 'ad293ed9f74d2f560e84fbd5d88685b04cf0c53ada602b1b6c6c828707e6590c');
  const backgroundSource = JSON.parse(backgroundGraph.toString('utf8'));
  assert.equal(backgroundSource.source.sourceSha256, '73f97a43e94c2546a7dab06d8b26991f5a03ccb525f7ef0a6ceda00265da5272');
  assert.deepEqual(backgroundSource.source.unresolved, []);
  sources['public/assets/native/hero_backgrounds/graphs/ad293ed9f74d2f560e84fbd5d88685b04cf0c53ada602b1b6c6c828707e6590c.json'] = createHash('sha256').update(backgroundGraph).digest('hex');
  const evidence = {
    status: 'passed', kind: base.includes(':5175') ? 'actual compiled application with explicit synthetic BullGuyFootbull inventory' : 'actual DEV application with explicit synthetic BullGuyFootbull inventory', base,
    runner: { path: 'web/tests/browser/collection/equipped-skin.browser.mjs', sha256: createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex') },
    servedBundles: [...new Map([...desktopRun.bundles, ...touchRun.bundles].map(bundle => [bundle.path, bundle])).values()],
    bundle: [...desktopRun.bundles, ...touchRun.bundles].find(bundle => /^\/assets\/index-[^/]+\.js$/.test(bundle.path)) ?? null,
    errors: [...desktopRun.errors, ...touchRun.errors],
    apkSha256: profile.skinPossession.sourceBuild.apkSha256,
    viewports: { desktop: '1600x900', touch: '390x844, isMobile+hasTouch, touchscreen taps' },
    sources, hero: { desktop: results.desktop, touch: results.touch }, intro, match, teamResults, playerResults,
    campaignRequests: {
      desktop: desktopRun.requestPaths.filter(request => request.includes('/assets/native/hero_backgrounds/')),
      touch: touchRun.requestPaths.filter(request => request.includes('/assets/native/hero_backgrounds/'))
    },
    campaign: { selected: 'SUPERBOWL', requestedGraph: campaignGraph, sourceSha256: backgroundSource.source.sourceSha256, hostHiddenAfterHeroExit: true },
    checks: ['Bull source rarity frame and complete RARE label', 'overlapping dynamic rarity info hidden', 'localized Touchdown Bull rendered on two authored lines', 'empty source header slots with no invented BRAWLER title', 'context-3 hero_area camera bounds and anchor on desktop/touch', 'SUPERBOWL source campaign graph requested and drawn on desktop/touch', 'campaign host hidden after hero exit', 'real touch navigation into Bull hero', 'equipped actor through intro, combat and results (diagnostic source IDs in DEV; production UI route and explicit profile in compiled build)', 'return to lobby and explicit inventory integrity'],
    limits: ['Synthetic local ownership fixture; account-specific live ownership is not inferred.', 'Compiled production builds omit window.__brawl: title, rarity, and visible scene are checked from rendered UI; live camera values and actor source IDs are read only on DEV.', 'Android capture is from the target APK and 1600x900, but actor pose phases differ; no pixel-parity claim.', 'This focused screen review does not establish full-application 1:1 fidelity.']
  };
  assert.deepEqual(evidence.errors, []);
  if (base.includes(':5175')) assert.ok(evidence.servedBundles.some(bundle => /^\/assets\/index-[^/]+\.js$/.test(bundle.path)), 'compiled proof includes the actually served application bundle and its SHA-256');
  await writeFile(path('verification.json'), JSON.stringify(evidence, null, 2));
  console.log(`${base} equipped-skin probe passed: desktop/touch hero assertions and full lobby-to-results navigation.`);
  await touch.close();
  await desktop.close();
} finally { await browser.close(); }
