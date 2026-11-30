import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { ShopBindings, validateShopPassBanner, type ShopData } from '../../../src/ui/shop/shop-config';
import { SHOP_OPENING_OBSERVATION, SHOP_TABS, shopPassBannerState } from '../../../src/ui/shop/native-shop';
import { SHOP_DATA_BUILD } from '../../../src/ui/shop/shop-data-build';
import { renderShopBackground, shopBackgroundForTab, shopBackgroundPlacement, SHOP_THEME_BACKGROUND_EVIDENCE } from '../../../src/ui/shop/shop-background';
import { createHash } from 'node:crypto';

const load = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8')) as T;
const graph = load<NativeData>('../public/assets/native/shop/ui.json');
const data = load<ShopData>('../public/assets/native/shop/data.json');
const texts = load<Record<string, string>>('../public/assets/native/texts.json');

test('shop background uses only the observed tab-2 export-name match and keeps source defaults elsewhere', () => {
  const base = new NativeUI(load<NativeData>('../public/assets/native/main_ui_partition/shop-route-ui/ui.json'));
  const oddities = new NativeUI(load<NativeData>('../public/assets/native/shop_oddities_background/ui.json'));
  const theme = new NativeUI(load<NativeData>('../public/assets/native/shop_theme_miami/60ee9caaf1cda41f9786feaace491be858864f00a20f7f98f4528ec93bbd18df/ui.json'));
  const season = shopBackgroundForTab('Season', base, oddities, theme);
  assert.equal(season.exportName, 'theme_popup_bg');
  assert.equal(season.native.data.source.sourceSha256, SHOP_THEME_BACKGROUND_EVIDENCE.packageSourceSha256);
  assert.equal(season.native.data.exports.theme_popup_bg, 212);
  const scene = new NativeUI(graph);
  const observed = load<{slot: {object: {affineValues: number[]}}; selectedContext: {affineValues: number[]}; parentChain: {status: string}}>(
    '../../research/native/android-target-observation/root-shop-controller-20261129/geometry-complete.json');
  assert.equal(observed.parentChain.status, 'nullParentReached');
  assert.deepEqual(shopBackgroundPlacement(scene, 1024, 576), {
    x: observed.selectedContext.affineValues[4] + observed.slot.object.affineValues[4],
    y: observed.selectedContext.affineValues[5] + observed.slot.object.affineValues[5], scale: 1,
  });
  const priorWidth = Object.getOwnPropertyDescriptor(globalThis, 'innerWidth');
  const priorHeight = Object.getOwnPropertyDescriptor(globalThis, 'innerHeight');
  Object.defineProperty(globalThis, 'innerWidth', { value: 1600, configurable: true });
  Object.defineProperty(globalThis, 'innerHeight', { value: 900, configurable: true });
  let seasonSvg: string;
  try { seasonSvg = renderShopBackground('Season', base, oddities, 1024, 576, scene, theme); }
  finally {
    if (priorWidth) Object.defineProperty(globalThis, 'innerWidth', priorWidth); else Reflect.deleteProperty(globalThis, 'innerWidth');
    if (priorHeight) Object.defineProperty(globalThis, 'innerHeight', priorHeight); else Reflect.deleteProperty(globalThis, 'innerHeight');
  }
  assert.match(seasonSvg, /<svg/);
  assert.match(seasonSvg, /shop_theme_miami\/60ee9caaf1cda41f9786feaace491be858864f00a20f7f98f4528ec93bbd18df\/atlas-0\.webp/);
  assert.doesNotMatch(seasonSvg, /NaN|Infinity/);
  assert.equal(SHOP_THEME_BACKGROUND_EVIDENCE.tabId, 2);
  assert.equal(SHOP_THEME_BACKGROUND_EVIDENCE.apkSha256, '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88');
  for (const [path, expected] of [
    ['../public/assets/native/shop_theme_miami/60ee9caaf1cda41f9786feaace491be858864f00a20f7f98f4528ec93bbd18df/ui.json', SHOP_THEME_BACKGROUND_EVIDENCE.packageGraphSha256],
    ['../../research/native/android-target-observation/root-shop-identity-final-20261129/export-name.json', SHOP_THEME_BACKGROUND_EVIDENCE.identityReceiptSha256],
    ['../../research/native/android-target-observation/root-shop-identity-final-20261129/shop.png', SHOP_THEME_BACKGROUND_EVIDENCE.screenshotSha256],
  ] as const) {
    const actual = createHash('sha256').update(readFileSync(new URL(path, new URL("../../", import.meta.url)))).digest('hex');
    assert.equal(actual, expected, `${path} evidence hash`);
  }

  for (const tab of ['Featured', 'TimeLimited1', 'TimeLimited2', 'TimeLimited3', 'Currencies'] as const) {
    const fallback = shopBackgroundForTab(tab, base, oddities);
    assert.equal(fallback.native, base, `${tab} must retain the generic fallback`);
    assert.equal(fallback.exportName, 'bg_anim_skulls');
  }
  const odditiesBackground = shopBackgroundForTab('OdditiesShop', base, oddities);
  assert.equal(odditiesBackground.native, oddities);
  assert.equal(odditiesBackground.exportName, 'bgr_shop_oddities');
});

test('shop data is acquired from an immutable content-addressed URL', () => {
  const urlPath = SHOP_DATA_BUILD.path.replace(/^\/assets\//, '../public/assets/');
  const bytes = readFileSync(new URL(urlPath, new URL("../../", import.meta.url)));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha256, SHOP_DATA_BUILD.sha256);
  assert.equal(SHOP_DATA_BUILD.path, `/assets/native/shop/data/${sha256}.json`);
  assert.deepEqual(bytes, readFileSync(new URL('../../../public/assets/native/shop/data.json', import.meta.url)));
});

test('Bazaar configs resolve inherited tab icons and current generic prices', () => {
  const bindings = new ShopBindings(data, new NativeUI(graph), texts);
  bindings.validateCatalog();
  const tab = bindings.resolve('bazaar_tab_button_resources');
  assert.equal(tab.export_name, 'button_navi_shop');
  assert.equal(bindings.path(tab, 'button_navi_shop', { binding: 'icon' }), 'button_navi_shop/icon_ph');
  assert.deepEqual(tab.animation?.default_animation, { binding: 'icon', end: 'gems' });
  const state = {};
  bindings.apply('bazaar_panel_resource_grid_gem_item', 'shop_item_resourses_gems', state);
  assert.equal((state as { symbols: Map<string, string> }).symbols.get('shop_item_resourses_gems/price'), 'offer_price');
  const bad = structuredClone(data); bad.configs.bazaar.copy_configs = ['bazaar'];
  assert.throws(() => new ShopBindings(bad, new NativeUI(graph), texts).resolve('bazaar'), /Cyclic/);
});

test('shop catalog rejects partial values, duplicate SKUs and out-of-range source frames', () => {
  assert.equal(data.gemPacks.length, 6);
  assert.deepEqual(data.gemPacks.map(row => row.Diamonds), ['30', '80', '170', '360', '950', '2000']);
  for (const edit of [(d: ShopData) => { d.gemPacks[0].USD = '1.9broken'; }, (d: ShopData) => { d.gemPacks[1].Name = d.gemPacks[0].Name; }, (d: ShopData) => { d.gemPacks[0].FrameNumber = '999'; }]) {
    const bad = structuredClone(data); edit(bad);
    assert.throws(() => new ShopBindings(bad, new NativeUI(graph), texts).validateCatalog(), /invalid|duplicated/);
  }
  assert.match(data.unresolved.coinPacks, /not recovered/);
});

test('coin packs use the verified source-identified global runtime snapshot', () => {
  const bindings = new ShopBindings(data, new NativeUI(graph), texts);
  bindings.validateCatalog();
  assert.deepEqual(data.coinPacks, [
    { gems: 30, coins: 300 }, { gems: 80, coins: 880 }, { gems: 170, coins: 2040 }, { gems: 360, coins: 4680 },
  ]);
  assert.equal(data.coinPackObservation?.kind, 'verified-global-runtime-snapshot');
  assert.equal(data.coinPackObservation?.apkSha256, '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88');
  assert.equal(data.coinPackObservation?.source.countOffset, 92);
  assert.match(data.coinPackObservation?.scope ?? '', /no account balances or purchase state were read/);
  assert.match(data.coinPackObservation?.imageFramePolicy ?? '', /adapter/);

  const coin = {};
  bindings.apply('bazaar_panel_resource_grid_coin_item', 'shop_item_resourses_coins', coin);
  assert.equal((coin as { symbols: Map<string, string> }).symbols.get('shop_item_resourses_coins/price'), 'offer_price');
  for (const edit of [
    (d: ShopData) => { d.coinPacks![0].coins = 0; },
    (d: ShopData) => { d.coinPacks!.pop(); },
    (d: ShopData) => { d.coinPackObservation!.source.countOffset = 88; },
  ]) {
    const bad = structuredClone(data); edit(bad);
    assert.throws(() => new ShopBindings(bad, new NativeUI(graph), texts).validateCatalog(), /coin/i);
  }
});

test('cross-scene shop icon fragments retain unique SVG references and source text widths', () => {
  const icons = new NativeUI(load<NativeData>('../public/assets/native/shop_icons/ui.json'));
  const native = new NativeUI(graph), root = 'shop_item_resourses_gems';
  const svg = native.render(531, 510, [{ name: root, x: 0, y: 230 }], { fragments: new Map([[root + '/panel_value_breakdown/value/icon', icons.fragment('icon_resource_gem')]]), textWidths: new Map([[root + '/amount_txt', 200]]), text: new Map([[root + '/amount_txt', '2000']]) });
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const match of svg.matchAll(/(?:href="#|url\(#)([^"\)]+)/g)) assert.ok(ids.includes(match[1]), match[1]);
  assert.ok(svg.includes('/assets/native/shop_icons/shapes/'));
  assert.ok(!/NaN|Infinity/.test(svg));
});

test('opening shop tabs and Brawl Pass banner use the captured target session and pinned source graph', () => {
  const passData = load<NativeData>('../public/assets/native/vault_pass_screen/ui.json');
  const pass = validateShopPassBanner(passData);
  assert.deepEqual(SHOP_TABS, ['Featured', 'Season', 'TimeLimited1', 'TimeLimited2', 'TimeLimited3', 'OdditiesShop', 'Currencies']);
  assert.equal(SHOP_OPENING_OBSERVATION.apkSha256, '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88');
  assert.deepEqual(SHOP_OPENING_OBSERVATION.skinSets.map(row => row.nameTid), ['TID_MIAMI_VICE_BULL_SKIN', 'TID_MIAMI_VICE_POCO_SKIN']);
  const passCsv = readFileSync(new URL('../../' + SHOP_OPENING_OBSERVATION.passSourceCsv.path, new URL("../../", import.meta.url)));
  assert.equal(createHash('sha256').update(passCsv).digest('hex'), SHOP_OPENING_OBSERVATION.passSourceCsv.sha256);
  const csvLines = passCsv.toString('utf8').trimEnd().split(/\r?\n/);
  const fields = (line: string) => line.split(',').map(value => value.replace(/^"|"$/g, ''));
  const header = fields(csvLines[0]), seasonRow = csvLines.find(line => fields(line)[0] === SHOP_OPENING_OBSERVATION.sourceSeasonRow);
  assert.ok(seasonRow);
  const seasonFields = fields(seasonRow), bullHighlight = fields(csvLines[csvLines.indexOf(seasonRow) + 1]);
  assert.equal(seasonFields[header.indexOf('Season')], '55');
  assert.equal(seasonFields[header.indexOf('FrameName')], SHOP_OPENING_OBSERVATION.seasonFrameLabel);
  assert.equal(seasonFields[header.indexOf('Skin')], 'DeadMariachiMiamiVice');
  assert.equal(bullHighlight[header.indexOf('VaultHighlightSkins')], 'BullDudeMiamiVice');
  const state = shopPassBannerState(pass, texts);
  assert.equal(state.frames?.get('panel_vault_pass/bp_illustration'), '56');
  assert.equal(state.frames?.has('panel_vault_pass/bp_vault_anim'), false);
    assert.deepEqual(state.loops?.get('panel_vault_pass/bp_vault_anim'), { first: 0, last: 1259, once: false, reconcileChildren: true });
  const animation = passData.clips[pass.findPath('panel_vault_pass/bp_vault_anim')!];
  assert.equal(animation.frames.length, 1260);
  assert.equal(animation.fps, 60);
  assert.equal(animation.labels.anim_start, 0);
  assert.equal(animation.labels.out_animation, 1259);
  for (const name of ['skin_set_1', 'skin_set_2']) {
    const slot = animation.names.indexOf(name);
    const visible = animation.frames[400].find(([child]) => child === slot)!;
    const hidden = animation.frames[800].find(([child]) => child === slot)!;
    assert.equal(passData.colors[visible[2]][3], 255, `${name} must be visible in the sampled source phase`);
    assert.equal(passData.colors[hidden[2]][3], 0, `${name} is hidden in the earlier incorrect source phase`);
  }
  assert.equal(state.actions?.get('panel_vault_pass/panel_offer'), 'shop-offer:pass');
  assert.ok(state.hidden?.has('panel_vault_pass/panel_offer/price'));
  assert.ok(state.hidden?.has('panel_vault_pass/bp_vault_anim/brawler_1'));
  assert.equal(state.text?.get('panel_vault_pass/bp_vault_anim/skin_set_2/skin_set_name/name_txt'), 'BRAWL VICE BULL');
  assert.equal(state.text?.get('panel_vault_pass/bp_vault_anim/skin_set_1/skin_set_name/name_txt'), 'CRIME PAYS POCO');
  const svg = pass.render(1024, 576, [{ name: 'panel_vault_pass', x: 392, y: 268, scale: 0.84 }], state);
  assert.ok(svg.includes('data-action="shop-offer:pass"'));
  assert.match(svg, /data-native-motion="motion-/);
  assert.ok(svg.includes('BRAWL VICE BULL'));
  assert.ok(!/NaN|Infinity/.test(svg));
  const wrong = structuredClone(passData); wrong.clips[3261].names.pop();
  assert.throws(() => validateShopPassBanner(wrong), /binding is missing/);
});
