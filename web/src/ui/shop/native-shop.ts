import type { ProfileStore } from '../../platform/profile/profile';
import { readProgression, type Currency } from '../../platform/progression/progression';
import { escape } from '../core/icons';
import { NativeAssets, viewport } from '../shell/native-assets';
import type { NativeState, NativeUI } from '../core/native';
import type { Row } from '../../game/core/types';
import type { CoinPackRow } from './shop-config';
import { resizeNativeWidth, screenHeaderTransforms } from '../core/native-screen-header-layout';
import { configureShopPassTimeline } from './shop-pass-animation';
import { renderShopBackground } from './shop-background';

export const SHOP_LAYOUT = { headerY: 0, headerHeight: 94, contentLeft: 220, contentTop: 108, contentBottom: 24, panelOriginY: 230, panelHeight: 510, panelGap: 18 } as const;
export type ShopTab = 'Featured' | 'Season' | 'TimeLimited1' | 'TimeLimited2' | 'TimeLimited3' | 'OdditiesShop' | 'Currencies';
export const SHOP_TABS: ShopTab[] = ['Featured', 'Season', 'TimeLimited1', 'TimeLimited2', 'TimeLimited3', 'OdditiesShop', 'Currencies'];

export const SHOP_OPENING_OBSERVATION = {
  kind: 'verified-target-session-opening',
  observedUtc: '2026-11-28T13:47:07.583040+00:00',
  apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
  screenshotSha256: '27bc71791147d3b413847f125798ab78fcf9f01727091d69b9b0e7410c259171',
  screenshot: 'research/native/android-target-observation/shop-opening-20261128-root.png',
  passSourceCsv: {
    path: 'research/native/pass-inputs/apk/csv_client/bp_purchase_popup.csv',
    sha256: '2f4e43dcb7418ff0e39c0edd1b54e45c686a770947e1bb3353cf982b48ef8182',
  },
  tabText: {
    Featured: 'FEATURED\nOFFERS!', Season: 'BRAWL\nVICE', TimeLimited1: 'BLACK\nFRIDAY!',
    TimeLimited2: 'CATALOG!', TimeLimited3: 'THUNDER\nFROGS!', OdditiesShop: 'ODDITIES\nSHOP', Currencies: 'RESOURCES',
  } satisfies Record<ShopTab, string>,
  seasonTid: 'TID_BRAWL_PASS_SEASON_55',
  seasonFrameLabel: '56',
  sourceSeasonRow: 'season56',
  skinSets: [
    { path: 'skin_set_2', titleValue: '2', nameTid: 'TID_MIAMI_VICE_BULL_SKIN' },
    { path: 'skin_set_1', titleValue: '1', nameTid: 'TID_MIAMI_VICE_POCO_SKIN' },
  ],
  passAnimationFrame: 400,
} as const;

export function shopPassBannerState(native: NativeUI, texts: Record<string, string>): NativeState {
  const getText = (tid: string) => {
    const value = texts[tid];
    if (value === undefined) throw new Error(`Shop pass localization is missing: ${tid}`);
    return value.replaceAll('\\n', '\n');
  };
  const root = 'panel_vault_pass', state: NativeState = {
    hidden: new Set([
      `${root}/panel_discount`, `${root}/bp_discount`, `${root}/inactive`, `${root}/processing_ani`, `${root}/panel_offer/price`,
      `${root}/bp_vault_anim/brawler_1`, `${root}/bp_vault_anim/brawler_2`,
      `${root}/bp_vault_anim/buddy_1`, `${root}/bp_vault_anim/buddy_2`, `${root}/bp_vault_anim/buddy_title`,
      `${root}/bp_vault_anim/skin_set_1/hero_area_1/hero_ph`, `${root}/bp_vault_anim/skin_set_2/hero_area_1/hero_ph`,
    ]),
    frames: new Map<string, number | string>([[`${root}/bp_illustration`, SHOP_OPENING_OBSERVATION.seasonFrameLabel]]),
    text: new Map([
      [`${root}/TID_BRAWL_PASS_POPUP_TITLE`, getText('TID_BRAWL_PASS_POPUP_TITLE')],
      [`${root}/TID_PURCHASE_BRAWL_PASS_INFO_SHOP`, getText('TID_PURCHASE_BRAWL_PASS_INFO_SHOP')],
      [`${root}/panel_offer/TID_PURCHASE_BRAWL_PASS_BUTTON_REDEEM`, getText('TID_PURCHASE_BRAWL_PASS_BUTTON_REDEEM')],
      ...SHOP_OPENING_OBSERVATION.skinSets.flatMap(slot => [
        [`${root}/bp_vault_anim/${slot.path}/skin_set_name/TID_VAULT_SKIN_SET_1`, getText('TID_VAULT_SKIN_SET_1').replace('<VALUE>', slot.titleValue)],
        [`${root}/bp_vault_anim/${slot.path}/skin_set_name/name_txt`, getText(slot.nameTid)],
      ] as [string, string][]),
    ]),
    actions: new Map([[`${root}/panel_offer`, 'shop-offer:pass']]),
  };
  const panel = native.data.clips[native.data.exports[root]], illustrationId = panel.children[panel.names.indexOf('bp_illustration')];
  if (native.data.clips[illustrationId]?.labels[SHOP_OPENING_OBSERVATION.seasonFrameLabel] === undefined) throw new Error('Observed Brawl Pass season frame is missing');
  configureShopPassTimeline(native, state);
  return state;
}

function sourceChild(native: NativeUI, root: string, name: string) {
  const clip = native.data.clips[native.data.exports[root]], index = clip.names.indexOf(name), element = clip.frames[0].find(entry => entry[0] === index);
  if (!element) throw new Error(`Shop source placement is missing: ${root}/${name}`);
  return { id: clip.children[index], matrix: [...native.data.matrices[element[1]]] as [number, number, number, number, number, number] };
}

const loaded = (assets: NativeAssets) => {
  if (!assets.shop) throw new Error('Shop assets have not loaded');
  return assets.shop;
};

function shopHeader(assets: NativeAssets, store: ProfileStore) {
  const { native, bindings } = loaded(assets), { width } = viewport(), root = 'shop_screen_header', state = assets.state(native, root);
  bindings.apply('bazaar_screen_header', root, state);
  state.text.set(root + '/title_txt', bindings.text('TID_SHOP_TITLE'));
  state.actions.set(root + '/button_back', 'close'); state.actions.set(root + '/button_home', 'lobby');
  for (const node of ['creator_name_txt', 'offer_title_txt']) state.hidden.add(root + '/' + node);
  for (const [key, ref] of Object.entries(bindings.resolve('bazaar_screen_header').bindings ?? {})) {
    if (['bling_txt', 'powerpoints_txt', 'coins_txt', 'gems_txt'].includes(key)) state.text.set(bindings.path(bindings.resolve('bazaar_screen_header'), root, ref), String(readProgression(store.value.progression)?.balances[({ bling_txt: 'Bling', powerpoints_txt: 'PowerPoints', coins_txt: 'Coins', gems_txt: 'Diamonds' } as Record<string, Currency>)[key]] ?? '?'));
    if (['button_bling', 'button_power_points', 'button_coins', 'button_gems'].includes(key)) state.actions.set(bindings.path(bindings.resolve('bazaar_screen_header'), root, ref), 'shop-tab:Currencies');
  }
  state.actions.set(root + '/button_value_list', 'shop-info:values');
  const half = Math.fround(Math.fround(width) * .5);
  for (const [path, transform] of screenHeaderTransforms(native, root, [-half, 0], [Math.fround(width - half), 0])) state.transforms.set(path, transform);
  const bg = sourceChild(native, root, 'header_bgr'), bounds = native.sourceBounds(bg.id);
  const measuredWidth = Math.fround(Math.fround(bounds[2] - bounds[0]) * Math.abs(bg.matrix[0]));
  state.transforms.set(root + '/header_bgr', resizeNativeWidth(bg.matrix, measuredWidth, width));
  return `<div class="native-header">${native.renderViewport(width, SHOP_LAYOUT.headerHeight, [{ name: root, x: width / 2, y: SHOP_LAYOUT.headerY }], state)}</div>`;
}

function tabs(assets: NativeAssets, selected: ShopTab) {
  const { native, bindings, data } = loaded(assets), { width, height } = viewport(), root = 'shop_screen_hud_left', state = assets.state(native, root);
  state.hidden.add(root + '/panel/scroll_area'); state.hidden.add(root + '/panel/tab_ph_1');
  const panel = sourceChild(native, root, 'panel'), panelClip = native.data.clips[panel.id], index = panelClip.names.indexOf('tab_ph_1'), element = panelClip.frames[0].find(e => e[0] === index);
  if (!element) throw new Error('Shop first-tab placeholder is missing');
  const origin = native.data.matrices[element[1]], step = data.configs.bazaar.custom?.vector2?.tab_step;
  if (!step) throw new Error('Shop source tab step is missing');
  const items = SHOP_TABS.map((name, i) => {
    const row = data.tabs.find(tab => tab.Name === name);
    if (!row) throw new Error(`Shop tab data is missing: ${name}`);
    const button = assets.shop!.tabButtons?.get(row.ButtonTomlConfig) ?? native;
    const item = assets.state(button, 'button_navi_shop');
    if (button === native) {
      const config = bindings.apply(row.ButtonTomlConfig, 'button_navi_shop', item);
      const animation = config.animation?.default_animation;
      if (typeof animation === 'object' && animation.end)
        item.frames.set(bindings.path(config, 'button_navi_shop', animation), animation.end);
    }
    item.frames.set('button_navi_shop', name === selected ? 'ready' : 'idle');
    item.text.set('button_navi_shop/txt', SHOP_OPENING_OBSERVATION.tabText[name]); item.actions.set('button_navi_shop', `shop-tab:${name}`);
    return button.renderViewport(width, height, [{ name: 'button_navi_shop', x: origin[4] + i * step[0], y: height / 2 + origin[5] + i * step[1] }], item);
  });
  return native.renderViewport(width, height, [{ name: root, x: 0, y: height / 2 }], state) + items.join('');
}

function gemState(assets: NativeAssets, pack: Row, root = 'shop_item_resourses_gems'): NativeState {
  const { native, bindings, icons } = loaded(assets), state: NativeState = assets.state(native, root);
  bindings.apply('bazaar_panel_resource_grid_gem_item', root, state);
  state.frames!.set(root + '/price_bgr', 0); state.frames!.set(root + '/image', Number(pack.FrameNumber));
  state.text!.set(root + '/amount_txt', pack.Diamonds);
  for (const node of ['price_free', 'price_purchased', 'price_icon_discount', 'price_icon', 'price_2_icons', 'price_2_icons_discount']) state.hidden!.add(root + '/price/' + node);
  state.text!.set(root + '/price/price_money/txt', `$${(Number(pack.USD) / 100).toFixed(2)}`);
  state.actions!.set(root, `shop-pack:${pack.Name}`);
  const label = pack.TagLabelTID;
  state.hidden!.add(root + '/label_recomended');
  if (label) {
    state.hidden!.delete(root + '/label_recomended');
    state.text!.set(root + '/label_recomended/txt', bindings.text(label).replace('<VALUE>', pack.LabelValue));
  }
  if (pack.LabelTID === 'TID_SHOP_LABEL_BREAKDOWN' && Number(pack.LabelValue) > 0) {
    state.hidden!.delete(root + '/panel_value_breakdown');
    state.text!.set(root + '/panel_value_breakdown/value/amount/txt', bindings.text(pack.LabelTID).replace('<BASE>', String(Number(pack.Diamonds) - Number(pack.LabelValue))).replace('<EXTRA>', pack.LabelValue));
    state.fragments = new Map([[root + '/panel_value_breakdown/value/icon', icons.fragment('icon_resource_gem')]]);
  }
  return state;
}

function gemPanel(assets: NativeAssets) {
  const { native, bindings, data } = loaded(assets), { scale } = viewport(), root = 'panel_resourses_gems', state: NativeState = assets.state(native, root), config = bindings.apply('bazaar_panel_resource_grid_gems', root, state);
  const values = config.custom?.float;
  if (!values?.width || !values.step_x || !values.bg_scale || !values.title_width) throw new Error('Shop gem grid layout is incomplete');
  const bg = sourceChild(native, root, 'bg').matrix; bg[0] = values.bg_scale;
  state.transforms!.set(root + '/bg', bg); state.textWidths = new Map([[root + '/title_txt', values.title_width]]);
  state.hidden!.add(root + '/shop_item_top'); state.hidden!.add(root + '/shop_item_bottom');
  const first = sourceChild(native, root, 'shop_item_top').matrix, second = sourceChild(native, root, 'shop_item_bottom').matrix;
  const columns = config.custom?.int?.columns ?? 3;
  const width = values.width, height = SHOP_LAYOUT.panelHeight;
  const packs = data.gemPacks.map((pack, index) => {
    const origin = index < columns ? first : second;
    return native.render(width, height, [{ name: 'shop_item_resourses_gems', x: origin[4] + index % columns * values.step_x, y: SHOP_LAYOUT.panelOriginY + origin[5] }], gemState(assets, pack));
  }).join('');
  return `<section class="native-shop-panel native-shop-gems" aria-label="${escape(bindings.text('TID_SHOP_GEM_PACKS'))}" style="width:${width * scale}px;height:${height * scale}px">${native.render(width, height, [{ name: root, x: 0, y: SHOP_LAYOUT.panelOriginY }], state)}${packs}</section>`;
}

function coinState(assets: NativeAssets, pack: CoinPackRow, index: number): NativeState {
  const { native, bindings, icons } = loaded(assets), root = 'shop_item_resourses_coins', state: NativeState = assets.state(native, root);
  const config = bindings.apply('bazaar_panel_resource_grid_coin_item', root, state);
  state.fragments ??= new Map();
  state.frames!.set(root + '/price_bgr', 0);
  state.frames!.set(root + '/image', index);
  state.text!.set(root + '/amount_txt', String(pack.coins));
  state.actions!.set(root, `shop-pack:coin:${index}`);
  state.hidden!.add(root + '/label_recomended');

  for (const node of ['price_free', 'price_purchased', 'price_money', 'price_icon_discount', 'price_2_icons', 'price_2_icons_discount']) {
    state.hidden!.add(root + '/price/' + node);
  }
  const priceWrapper = bindings.path(config, root, config.bindings!.price_wrapper!);
  const priceText = bindings.path(config, root, config.bindings!.price_txt!);
  const priceIcon = bindings.path(config, root, config.bindings!.price_icon!);
  state.hidden!.delete(priceWrapper);
  state.text!.set(priceText, String(pack.gems));
  state.fragments!.set(priceIcon, icons.fragment('icon_resource_gem'));

  const rows = loaded(assets).data.coinPacks ?? [], base = rows[0];
  if (base && index > 0) {
    const product = Math.fround(Math.fround(base.coins) * Math.fround(pack.gems));
    const baseAmount = Math.trunc(Math.fround(product / Math.fround(base.gems)));
    const extra = pack.coins - baseAmount;
    if (baseAmount > 0 && extra > 0) {
      state.hidden!.delete(root + '/panel_value_breakdown');
      state.text!.set(root + '/panel_value_breakdown/value/amount/txt', bindings.text('TID_SHOP_LABEL_BREAKDOWN')
        .replace('<BASE>', String(baseAmount)).replace('<EXTRA>', String(extra)));
      state.fragments!.set(root + '/panel_value_breakdown/value/icon', icons.fragment('icon_resource_coin'));
    }
  }
  return state;
}

function coinPanel(assets: NativeAssets) {
  const { native, bindings, data } = loaded(assets), { scale } = viewport(), root = 'panel_resourses_coins', state: NativeState = assets.state(native, root), config = bindings.apply('bazaar_panel_resource_grid_coins', root, state);
  const values = config.custom?.float;
  if (!values?.width || !values.step_x || !values.bg_scale || !values.title_width) throw new Error('Shop coin grid layout is incomplete');
  const bg = sourceChild(native, root, 'bg').matrix; bg[0] = values.bg_scale;
  state.transforms!.set(root + '/bg', bg); state.textWidths = new Map([[root + '/title_txt', values.title_width]]);
  state.hidden!.add(root + '/shop_item_top'); state.hidden!.add(root + '/shop_item_bottom');
  const first = sourceChild(native, root, 'shop_item_top').matrix, second = sourceChild(native, root, 'shop_item_bottom').matrix;
  const columns = config.custom?.int?.columns ?? 2;
  const packs = data.coinPacks ?? [];
  if (packs.length > 4 || packs.length !== native.data.clips[native.data.clips[native.data.exports.shop_item_resourses_coins].children[native.data.clips[native.data.exports.shop_item_resourses_coins].names.indexOf('image')]].frames.length)
    throw new Error('Shop coin rows do not match the verified source image tiers');
  const width = values.width, height = SHOP_LAYOUT.panelHeight;
  const items = packs.map((pack, index) => {
    const origin = index < columns ? first : second;
    return native.render(width, height, [{ name: 'shop_item_resourses_coins', x: origin[4] + index % columns * values.step_x, y: SHOP_LAYOUT.panelOriginY + origin[5] }], coinState(assets, pack, index));
  }).join('');
  return `<section class="native-shop-panel native-shop-coins" aria-label="${escape(bindings.text('TID_SHOP_HERO_LVL_UP_MATERIAL_PACKS'))}" style="width:${width * scale}px;height:${height * scale}px">${native.render(width, height, [{ name: root, x: 0, y: SHOP_LAYOUT.panelOriginY }], state)}${items}</section>`;
}

export function nativeShop(assets: NativeAssets, selected: ShopTab, store: ProfileStore, passState?: NativeState) {
  const { native, oddities, bindings } = loaded(assets), { width, height, scale } = viewport();
  const background = renderShopBackground(selected, assets.shopBackgroundUI, oddities, width, height, native, assets.shop!.season);
  let content = '';
  if (selected === 'Currencies') content = `<div class="native-shop-scroll" style="left:${SHOP_LAYOUT.contentLeft * scale}px;top:${SHOP_LAYOUT.contentTop * scale}px;bottom:${SHOP_LAYOUT.contentBottom * scale}px;gap:${SHOP_LAYOUT.panelGap * scale}px">${gemPanel(assets)}${coinPanel(assets)}</div>`;
  else if (selected === 'OdditiesShop') {
    const state = assets.state(native, 'oddities_shop_character'); state.hidden.add('oddities_shop_character/message');
    content = native.renderViewport(width, height, [{ name: 'oddities_shop_character', x: SHOP_LAYOUT.contentLeft + 250, y: height / 2, scale: 0.65 }], state) + `<p class="native-shop-empty">${escape('No offers available.')}</p>`;
  } else if (selected === 'Season') {
    content = nativeShopPassBanner(assets, passState);
  } else {
    const category = bindings.text(assets.shop!.data.tabs.find(tab => tab.Name === selected)!.TID);
    content = `<div class="native-shop-empty"><p>${escape(category)} offers are unavailable.</p></div>`;
  }
  return `<div class="native-backdrop">${background}</div>${content}${tabs(assets, selected)}${shopHeader(assets, store)}`;
}

export function nativeShopPassBanner(assets: NativeAssets, passState?: NativeState) {
  const { bindings } = loaded(assets), { width, height } = viewport();
  const panel = assets.shop!.passBanner, state = passState ?? shopPassBannerState(panel, assets.texts);
  const markup = panel.renderViewport(width, height, [{ name: 'panel_vault_pass', x: width / 2 - 120, y: height / 2 - 20, scale: 1 }], state);
  return `<div class="native-shop-pass-banner" aria-label="${escape(bindings.text('TID_BRAWL_PASS_POPUP_TITLE'))}" style="position:absolute;inset:0">${markup}</div>`;
}

export function nativeShopNotice(assets: NativeAssets, title: string, message: string) {
  const { width, height } = viewport(), root = 'popup_generic', state = assets.state(assets.ui, root);
  for (const name of ['button_no', 'button_yes', 'button_negative']) state.hidden.add(root + '/' + name);
  state.text.set(root + '/title_txt', title); state.text.set(root + '/txt', message); state.text.set(root + '/button_ok/txt', 'OK');
  state.actions.set(root + '/button_ok', 'close'); state.actions.set(root + '/button_close', 'close');
  return assets.ui.renderViewport(width, height, [{ name: root, x: width / 2, y: height / 2 }], state);
}
