import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5174',
  output: process.env.BRAWL_OUTPUT ?? '../research/native/shop-background-current/native-tab-buttons/browser-review-final-fc8482',
  timeout: 45000,
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const tabs = [
  { name: 'Featured', text: 'FEATURED\nOFFERS!', content: 'empty' },
  { name: 'Season', text: 'BRAWL\nVICE', content: 'season', config: 'bazaar_tab_button_season', package: 'shop_tab_buttons/miami/9698e67b5fb054c6444c818a3a934b855d75981c5888b78c5802b6c2bcd43daa' },
  { name: 'TimeLimited1', text: 'BLACK\nFRIDAY!', content: 'empty', config: 'bazaar_tab_button_time_limited_1', package: 'shop_tab_buttons/cybermonday/b278c6914670f60a64480ec8b64a540682822e7850c04f8505c8cee0eeda6a8a' },
  { name: 'TimeLimited2', text: 'CATALOG!', content: 'empty', config: 'bazaar_tab_button_time_limited_2', package: 'shop_tab_buttons/blackfriday/bbbc6158c6fb9491ecc9a1c3b1ec4f976bfafbd1fa2467834ef7c435de12809d' },
  { name: 'TimeLimited3', text: 'THUNDER\nFROGS!', content: 'empty', config: 'bazaar_tab_button_time_limited_3', package: 'shop_tab_buttons/frogs/8545360c89389e38e1b46ccc49c888c0bd3c77e02fce5d4a1c65c91b6029764a' },
  { name: 'OdditiesShop', text: 'ODDITIES\nSHOP', content: 'oddities' },
  { name: 'Currencies', text: 'RESOURCES', content: 'currencies' },
];
const sourceFiles = [
  'src/ui/shop/shop-tab-button-packages.ts', 'src/ui/shell/native-assets.ts',
  'src/ui/shop/native-shop.ts', 'src/ui/core/native.ts',
];
const report = {
  status: 'running', url: CONFIG.url, viewport: { width: 1600, height: 900 },
  runnerSha256: hash(await readFile(fileURLToPath(import.meta.url))),
  sourceHashes: Object.fromEntries(await Promise.all(sourceFiles.map(async path => [path, hash(await readFile(path))]))),
  entry: null, entrySha256: null, browserModules: {}, errors: [], failedResponses: [],
  packageGraphChecks: [], spriteChecks: [], spriteAssetResponses: [], tabs: [], selectedFrameHashes: {}, checks: [],
  limits: ['The capture uses the compiled local candidate at 5182. Source graph geometry and state are retained in the sprite derivative, but browser pixels are not claimed as native Android parity. Offer/account state is outside this check.'],
};
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;
const moduleReads = [];

function registryPin(sourceText, configId) {
  const match = new RegExp(`${configId}:\\s*\\{\\s*package:\\s*"([^"]+)"\\s*,\\s*runtimePackage:\\s*"([^"]+)"\\s*,\\s*runtimeGraphSha256:\\s*"([a-f0-9]{64})"[\\s\\S]*?sourceScSha256:\\s*"([a-f0-9]{64})"\\s*,\\s*graphSha256:\\s*"([a-f0-9]{64})"`).exec(sourceText);
  assert.ok(match, `source package pin exists for ${configId}`);
  return { package: match[1], runtimePackage: match[2], runtimeGraphSha256: match[3], sourceScSha256: match[4], graphSha256: match[5] };
}

async function packageMetadata(tab) {
  const sourceText = await readFile('src/ui/shop/shop-tab-button-packages.ts', 'utf8');
  const pin = registryPin(sourceText, tab.config);
  assert.equal(pin.package, tab.package, `${tab.name} maps by exact config ID`);
  const sourceBase = `public/assets/native/${pin.package}`;
  const runtimeBase = `public/assets/native/${pin.runtimePackage}`;
  const [packageBytes, graphBytes, runtimePackageBytes, runtimeGraphBytes] = await Promise.all([
    readFile(`${sourceBase}/package.json`), readFile(`${sourceBase}/ui.json`),
    readFile(`${runtimeBase}/package.json`), readFile(`${runtimeBase}/ui.json`),
  ]);
  const packageManifest = JSON.parse(packageBytes.toString('utf8'));
  const graph = JSON.parse(graphBytes.toString('utf8'));
  assert.equal(packageManifest.contentHash, pin.package.split('/').at(-1));
  assert.equal(hash(graphBytes), pin.graphSha256, `${tab.name} raw UI graph hash`);
  assert.equal(graph.source.sourceSha256, pin.sourceScSha256, `${tab.name} captured source SC hash`);
  assert.equal(graph.source.version, 5);
  assert.deepEqual(Object.keys(graph.exports), ['button_navi_shop']);
  assert.deepEqual(graph.clips[graph.exports.button_navi_shop].labels, { idle: 0, ready: 1 });
  const runtimePackageManifest = JSON.parse(runtimePackageBytes.toString('utf8'));
  const runtimeGraph = JSON.parse(runtimeGraphBytes.toString('utf8'));
  assert.equal(runtimePackageManifest.contentHash, pin.runtimePackage.split('/').at(-1));
  assert.equal(hash(runtimeGraphBytes), pin.runtimeGraphSha256, `${tab.name} runtime graph hash`);
  const sprites = runtimeGraph.sprites;
  assert.ok(sprites && Object.keys(sprites).length === Object.keys(graph.shapes).length, `${tab.name} rasterizes every source shape`);
  const sourcePreservingView = structuredClone(runtimeGraph); delete sourcePreservingView.sprites;
  assert.deepEqual(sourcePreservingView, graph, `${tab.name} derivative preserves all graph data outside sprites`);
  const spriteAssets = [];
  for (const [shapeId, sprite] of Object.entries(sprites)) {
    assert.equal(sprite.rasterScale, 2);
    assert.ok(sprite.path.startsWith(`/assets/native/${pin.runtimePackage}/shapes/`));
    const rel = sprite.path.slice(`/assets/native/${pin.runtimePackage}/`.length);
    const actual = await readFile(`${runtimeBase}/${rel}`);
    const expected = runtimePackageManifest.output.assetFiles[rel];
    assert.ok(expected, `${tab.name}/${shapeId} sprite is listed in package inventory`);
    assert.equal(hash(actual), expected.sha256, `${tab.name}/${shapeId} sprite digest`);
    spriteAssets.push({ shapeId, path: sprite.path, sha256: expected.sha256, width: sprite.width, height: sprite.height });
  }
  return { ...pin, packageContentHash: packageManifest.contentHash, runtimeContentHash: runtimePackageManifest.contentHash,
    shapeCount: Object.keys(sprites).length, scalingGridCount: Object.values(graph.clips).filter(clip => clip.scalingGrid).length, spriteAssets };
}

async function buttonDiagnostics(button) {
  return button.evaluate(element => {
    const svg = element.closest('svg');
    if (!svg) throw new Error('Tab action is outside its source SVG');
    const labelNode = svg.querySelector('[data-native-path="button_navi_shop/txt"]');
    const label = labelNode ? [...labelNode.querySelectorAll('tspan')].map(node => node.textContent ?? '').join('\n') : '';
    const ids = new Set([...svg.querySelectorAll('[id]')].map(node => node.id));
    const unresolved = [];
    for (const node of svg.querySelectorAll('*')) {
      for (const attribute of ['href', 'fill', 'filter', 'clip-path', 'mask']) {
        const value = node.getAttribute(attribute);
        if (!value) continue;
        const regex = attribute === 'href' ? /^#(.+)$/ : /url\(#([^)]+)\)/g;
        if (attribute === 'href') {
          const match = regex.exec(value);
          if (match && !ids.has(match[1])) unresolved.push({ attribute, value });
        } else {
          for (const match of value.matchAll(regex)) if (!ids.has(match[1])) unresolved.push({ attribute, value: match[0] });
        }
      }
    }
    const atlasHrefs = [...svg.querySelectorAll('pattern image')].map(image => image.getAttribute('href'));
    const spriteHrefs = [...svg.querySelectorAll('image')].map(image => image.getAttribute('href'));
    const notifications = [...svg.querySelectorAll('[data-native-path^="button_navi_shop/notification"]')].map(node => node.getAttribute('data-native-path'));
    return { label, unresolved, atlasHrefs, spriteHrefs, notifications, root: element.getAttribute('data-native-path') };
  });
}

async function pngHash(locator) { return hash(await locator.screenshot({ animations: 'disabled' })); }
const tabButtonSelector = name => `.native-shop [data-native-path="button_navi_shop"][data-action="shop-tab:${name}"]`;

try {
  page = await browser.newPage({ viewport: report.viewport, deviceScaleFactor: 1 });
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push({ type: 'page', message: error.message }));
  page.on('response', response => {
    if (response.status() >= 400) report.failedResponses.push({ url: response.url(), status: response.status() });
    if (new URL(response.url()).pathname.includes('/shop_tab_button_sprites/')) {
      report.spriteAssetResponses.push({ path: new URL(response.url()).pathname, status: response.status() });
    }
    if (response.request().resourceType() !== 'script') return;
    const url = new URL(response.url());
    if (url.pathname === '/@vite/client' || url.pathname.startsWith('/@vite/client/')) return;
    moduleReads.push(response.body().then(bytes => { report.browserModules[url.pathname] = hash(bytes); }).catch(() => {}));
  });
  page.on('requestfailed', request => {
    const message = request.failure()?.errorText ?? 'unknown';
    if (message === 'net::ERR_ABORTED' && /^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(new URL(request.url()).pathname)) return;
    report.errors.push({ type: 'request', url: request.url(), error: message });
  });

  const entryElement = page.locator('script[type=module][src^="/assets/index-"]').first();
  await page.goto(CONFIG.url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.native-home');
  report.entry = await entryElement.getAttribute('src');
  assert.ok(report.entry, 'compiled application entry is present');
  const entryResponse = await page.request.get(new URL(report.entry, CONFIG.url).href);
  assert.equal(entryResponse.status(), 200);
  const entryBytes = await entryResponse.body();
  report.entrySha256 = hash(entryBytes);
  assert.equal(report.entry, '/assets/index-Cm8IkOXC.js', 'the frozen tab-sprite candidate entry is served');
  assert.equal(report.entrySha256, 'fc84822456a0a635b93e1ae4634c8498d61b436e74237e2cb46f2746638c21fb', 'the frozen tab-sprite candidate bytes are served');
  try { assert.equal(report.entrySha256, hash(await readFile(`dist${report.entry}`)), 'served entry matches the archived dist file'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }

  const shopData = JSON.parse((await readFile('public/assets/native/shop/data.json')).toString('utf8'));
  const buttonPins = {};
  for (const tab of tabs.filter(tab => tab.config)) {
    const row = shopData.tabs.find(value => value.Name === tab.name);
    assert.ok(row, `${tab.name} is a current shop data tab`);
    assert.equal(row.ButtonTomlConfig, tab.config, `${tab.name} is mapped by its exact config ID`);
    buttonPins[tab.name] = await packageMetadata(tab);
  }

  const launchShop = page.locator('.native-home [data-action="shop"]');
  assert.equal(await launchShop.count(), 1);
  await launchShop.click();
  await page.waitForSelector('.native-shop');
  await page.waitForFunction(() => document.fonts.status === 'loaded');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.native-shop [data-native-path="button_navi_shop"][data-action^="shop-tab:"]').count(), 7);
  await page.waitForSelector('.native-shop-pass-banner');

  const checkedRuntimeHrefs = new Set();
  const checkButtonPackage = (tab, diagnostic) => {
    if (!buttonPins[tab.name]) return;
    const expected = new Set(buttonPins[tab.name].spriteAssets.map(sprite => sprite.path));
    assert.deepEqual(diagnostic.atlasHrefs, [], `${tab.name} has no SVG atlas pattern triangles`);
    assert.ok(diagnostic.spriteHrefs.length > 0, `${tab.name} paints its source-derived sprites`);
    assert.ok(diagnostic.spriteHrefs.every(href => expected.has(href)), `${tab.name} only uses pinned sprite URLs`);
    diagnostic.spriteHrefs.forEach(href => checkedRuntimeHrefs.add(href));
  };

  for (const tab of tabs) {
    const button = page.locator(tabButtonSelector(tab.name));
    assert.equal(await button.count(), 1, `${tab.name} has exactly one shop action`);
    const diagnostic = await buttonDiagnostics(button);
    assert.equal(diagnostic.root, 'button_navi_shop');
    assert.deepEqual(diagnostic.label, tab.text, `${tab.name} source label`);
    assert.deepEqual(diagnostic.notifications, [], `${tab.name} does not invent notification state`);
    assert.deepEqual(diagnostic.unresolved, [], `${tab.name} SVG fragment references resolve in the current SVG`);
    if (buttonPins[tab.name]) {
      checkButtonPackage(tab, diagnostic);
      report.spriteChecks.push({ tab: tab.name, runtimePackage: buttonPins[tab.name].runtimePackage,
        graphSha256: buttonPins[tab.name].runtimeGraphSha256, spriteCount: buttonPins[tab.name].shapeCount,
        displayedSpriteHrefs: diagnostic.spriteHrefs });
    } else {
      assert.ok(diagnostic.atlasHrefs.every(href => !href?.includes('/shop_tab_buttons/')), `${tab.name} remains on the APK tab art`);
    }
    const box = await button.boundingBox();
    assert.ok(box && box.width > 0 && box.height > 0, `${tab.name} action has a visible hit area`);
    report.tabs.push({ name: tab.name, label: diagnostic.label, action: `shop-tab:${tab.name}`, box,
      sourcePackage: buttonPins[tab.name]?.package ?? 'APK shop UI',
      runtimePackage: buttonPins[tab.name]?.runtimePackage ?? 'APK shop UI', spriteHrefs: diagnostic.spriteHrefs });
  }

  const initialSelected = 'Season';
  const frameHashes = Object.fromEntries(tabs.map(tab => [tab.name, { selected: null, unselected: null }]));
  frameHashes.Season.selected = await pngHash(page.locator(tabButtonSelector('Season')));
  for (const tab of tabs.filter(tab => tab.name !== initialSelected)) {
    frameHashes[tab.name].unselected = await pngHash(page.locator(tabButtonSelector(tab.name)));
  }
  await page.screenshot({ path: `${CONFIG.output}/season-selected.png` });

  for (const tab of tabs.filter(tab => tab.name !== initialSelected)) {
    await page.locator(tabButtonSelector(tab.name)).click();
    if (tab.content === 'season') await page.waitForSelector('.native-shop-pass-banner');
    else if (tab.content === 'currencies') await page.waitForSelector('.native-shop-gems');
    else if (tab.content === 'oddities') await page.waitForSelector('[data-native-path="oddities_shop_character"]');
    else await page.waitForSelector('.native-shop-empty');
    await page.waitForTimeout(100);
    const selectedButton = page.locator(tabButtonSelector(tab.name));
    frameHashes[tab.name].selected = await pngHash(selectedButton);
    checkButtonPackage(tab, await buttonDiagnostics(selectedButton));
    const previous = tab.name === 'Featured' ? 'Season' : tabs[tabs.findIndex(item => item.name === tab.name) - 1].name;
    if (!frameHashes[previous].unselected) {
      frameHashes[previous].unselected = await pngHash(page.locator(tabButtonSelector(previous)));
    }
    await page.screenshot({ path: `${CONFIG.output}/${tab.name}.png` });
    report.checks.push(`${tab.name} action opens its matching shop content`);
  }

  for (const tab of tabs) {
    assert.ok(frameHashes[tab.name].selected && frameHashes[tab.name].unselected, `${tab.name} has both root frame samples`);
    assert.notEqual(frameHashes[tab.name].selected, frameHashes[tab.name].unselected,
      `${tab.name} selected and unselected frames render different pixels`);
  }
  report.selectedFrameHashes = frameHashes;
  const respondedSprites = new Map(report.spriteAssetResponses.map(item => [item.path, item.status]));
  for (const href of checkedRuntimeHrefs) {
    assert.equal(respondedSprites.get(href), 200, `browser fetched the checked sprite asset ${href}`);
  }
  report.packageGraphChecks = Object.entries(buttonPins).map(([tab, pin]) => ({ tab, sourcePackage: pin.package,
    sourceScSha256: pin.sourceScSha256, sourceGraphSha256: pin.graphSha256,
    runtimePackage: pin.runtimePackage, runtimeGraphSha256: pin.runtimeGraphSha256,
    runtimeContentHash: pin.runtimeContentHash, spriteCount: pin.shapeCount, scalingGridCount: pin.scalingGridCount }));
  report.checks.push('Seven tab actions and matching content routes', 'Selected and unselected root frames differ for all seven tabs',
    'All four derived packages preserve their original graph and draw pinned shape sprites',
    'No native notification or FREE/NEW account state was injected');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedResponses, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = String(error);
  if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
  throw error;
} finally {
  await Promise.all(moduleReads);
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify(report));
}
