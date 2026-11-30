import {
  buildCataloguePortraitEntries,
  filterCataloguePortraitEntries,
  loadCataloguePortraitIndex,
  type CataloguePortraitEntry,
  type CatalogueSkinMetadata,
} from '../../platform/shop/shop-catalogue-data';
import { escape } from '../core/icons';
import type { NativeUI } from '../core/native';
import { viewport } from '../shell/native-assets';

export const CATALOGUE_LOCAL_DATA_POLICY = {
  kind: 'fictional-local-catalogue',
  sourceApk: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
  portraitCount: 1283,
  offerCount: 8,
  note: 'Portraits and source metadata are pinned to the target APK. The displayed offer rotation and gem prices are fictional local game data, not account/service offers.',
} as const;

export const CATALOGUE_UI_SOURCE = {
  sourceMapPath: 'research/native/shop-catalogue-current/source-map.json',
  shopScene: {
    path: 'assets/sc/shop.sc',
    sha256: '32cfc8ddf13b032c259267edaf6bfa81c18d7efd0f7b8cadf1005a4ae05d4b41',
    tab: 'TimeLimited2',
    tabType: '4',
    tabLabelTid: 'TID_SHOP_TAB_TIME_LIMITED_2',
    buttonConfig: 'bazaar_tab_button_time_limited_2',
    boothConfig: 'bazaar_booth_default',
    boothExport: 'sc/shop.sc#shop_screen_center',
    scrollAreaBinding: 'scroll_area',
  },
  sourceCardCandidates: [
    { config: 'shop_item_skins', export: 'sc/shop.sc#offer_panel_small', provenForTimeLimited2: false },
    { config: 'skin_item', export: 'sc/ui.sc#gatcha_summary_skin_3d', provenForTimeLimited2: false },
  ],
  rendering: 'Pinned portrait PNGs are used by this local directory; exact TimeLimited2 card/controller binding remains unproven.',
} as const;

export type CatalogueView = 'offers' | 'collection';
export interface NativeShopCatalogueState {
  view: CatalogueView;
  query: string;
  selectedSkinName?: string;
  offset?: number;
}
export interface NativeShopCatalogueOptions {
  native?: NativeUI;
  price?: NativeUI;
  texts?: Record<string, string>;
  entries: readonly CataloguePortraitEntry[];
  state?: Partial<NativeShopCatalogueState>;
  metadataBySkin?: Readonly<Record<string, CatalogueSkinMetadata>>;
}
export interface NativeShopCatalogueSelection {
  skinName: string;
  title: string;
  portraitPath: string;
  localUnlocked: true;
  dataPolicy: typeof CATALOGUE_LOCAL_DATA_POLICY.kind;
}
export interface NativeShopCatalogueHandlers {
  onStateChange?: (state: NativeShopCatalogueState) => void;
  onSelect?: (selection: NativeShopCatalogueSelection) => void;
  onEquip?: (selection: NativeShopCatalogueSelection) => void;
}

export async function loadNativeShopCatalogue(
  metadataBySkin: Readonly<Record<string, CatalogueSkinMetadata>> = {},
  fetcher: typeof fetch = fetch,
) {
  const index = await loadCataloguePortraitIndex(fetcher);
  return buildCataloguePortraitEntries(index, metadataBySkin);
}

export function createNativeShopCatalogueState(
  state: Partial<NativeShopCatalogueState> = {},
): NativeShopCatalogueState {
  return {
    offset: Number.isFinite(state.offset) ? Math.max(0, Math.floor(state.offset!)) : 0,
    view: state.view === 'collection' ? 'collection' : 'offers',
    query: state.query ?? '',
    ...(state.selectedSkinName ? { selectedSkinName: state.selectedSkinName } : {}),
  };
}

function titleOf(entry: CataloguePortraitEntry) {
  return entry.metadata.localizedTitle || entry.skinName;
}

export function nativeShopCatalogueOffers(entries: readonly CataloguePortraitEntry[]) {
  if (!entries.length) return [] as { entry: CataloguePortraitEntry; fictionalGemPrice: number }[];
  const count = Math.min(CATALOGUE_LOCAL_DATA_POLICY.offerCount, entries.length);
  return Array.from({ length: count }, (_, slot) => {
    const index = Math.floor(slot * entries.length / count);
    const priceBand = [79, 149, 199, 299][slot % 4];
    return { entry: entries[index], fictionalGemPrice: priceBand };
  });
}

export function getNativeShopCatalogueSelection(
  entries: readonly CataloguePortraitEntry[], skinName: string,
): NativeShopCatalogueSelection | undefined {
  const entry = entries.find(candidate => candidate.skinName === skinName);
  return entry ? {
    skinName: entry.skinName,
    title: titleOf(entry),
    portraitPath: entry.portrait.path,
    localUnlocked: true,
    dataPolicy: CATALOGUE_LOCAL_DATA_POLICY.kind,
  } : undefined;
}

export function renderNativeShopCatalogue(options: NativeShopCatalogueOptions) {
  const { native, price, entries, texts = {} } = options;
  if (!native) throw new Error('Native catalogue card resources are not prepared');
  const state = createNativeShopCatalogueState(options.state);
  const base = state.view === 'offers' ? nativeShopCatalogueOffers(entries).map(offer => offer.entry) : [...entries];
  const filtered = filterCataloguePortraitEntries(base, { query: state.query });
  const root = 'offer_panel_small', bounds = native.sourceBounds(native.data.exports[root]);
  const width = bounds[2] - bounds[0], height = bounds[3] - bounds[1], gap = 18;
  const scale = viewport().scale, start = Math.max(0, (state.offset ?? 0) - 2);
  const cards = filtered.slice(start, start + 20).map((entry, index) => {
    const selected = entry.skinName === state.selectedSkinName;
    const card = { text: new Map([[`${root}/title_txt`, titleOf(entry)]]), hidden: new Set<string>(), images: new Map(), fragments: new Map<string, string>() };
    for (const name of ['timer_bgr', 'time_txt', 'panel_best_value', 'panel_discount_2', 'panel_discount_1', 'inactive', 'processing_ani', 'notification', 'skin_label', 'lock', 'item_1_ph', 'item_2_ph', 'item_grid_ph']) card.hidden.add(`${root}/${name}`);
    const background = native.findPath(`${root}/bg_ph`)!;
    const imageWidth = (native.sourceBounds(background)[2] - native.sourceBounds(background)[0]) * .9;
    const imageHeight = imageWidth * 409 / 444;
    card.images.set(`${root}/item_ph`, { href: entry.portrait.path, x: -imageWidth / 2, y: -imageHeight / 2, width: imageWidth, height: imageHeight });
    if (price) {
      const name = 'offer_price';
      const control = { hidden: new Set(price.describe(name, 1).filter(node => node.path !== name && node.path !== `${name}/price_purchased`).map(node => node.path)), text: new Map([[`${name}/price_purchased/txt`, texts.TID_BUTTON_SELECT ?? 'SELECT']]) };
      card.fragments.set(`${root}/price_ph`, price.fragment(name, control));
    } else card.hidden.add(`${root}/price_ph`);
    const svg = native.render(width, height, [{ name: root, x: -bounds[0], y: -bounds[1] }], card);
    return `<div role="button" tabindex="0" aria-label="${escape(titleOf(entry))}" ${selected ? 'data-catalogue-equip' : 'data-catalogue-select'}="${escape(entry.skinName)}" style="position:absolute;left:${(start + index) * (width + gap) * scale}px;top:0;width:${width * scale}px;height:${height * scale}px;cursor:pointer">${svg}</div>`;
  }).join('');
  return `<section class="native-shop-catalogue" data-catalogue-root aria-label="Skin catalogue" style="position:absolute;left:${220 * scale}px;right:${20 * scale}px;top:${108 * scale}px;bottom:${24 * scale}px"><div data-catalogue-scroll data-card-width="${(width + gap) * scale}" style="height:100%;width:100%;overflow:auto;scrollbar-width:none"><div style="position:relative;width:${filtered.length * (width + gap) * scale}px;height:${height * scale}px">${cards}</div></div></section>`;
}

export function bindNativeShopCatalogue(
  root: HTMLElement,
  entries: readonly CataloguePortraitEntry[],
  initialState: Partial<NativeShopCatalogueState> = {},
  handlers: NativeShopCatalogueHandlers = {},
) {
  let state = createNativeShopCatalogueState(initialState);
  const emitState = (next: NativeShopCatalogueState) => { state = next; handlers.onStateChange?.(state); };
  const onScroll = (event: Event) => {
    const element = event.target;
    if (!(element instanceof HTMLElement) || !element.matches('[data-catalogue-scroll]')) return;
    const offset = Math.floor(element.scrollLeft / Number(element.dataset.cardWidth));
    if (Math.abs(offset - (state.offset ?? 0)) >= 8) emitState({ ...state, offset });
  };
  const onInput = (event: Event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.matches('[data-catalogue-search]')) return;
    emitState({ ...state, query: target.value });
  };
  const onClick = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const view = target.closest<HTMLElement>('[data-catalogue-view]');
    if (view) { emitState({ ...state, view: view.dataset.catalogueView === 'collection' ? 'collection' : 'offers' }); return; }
    const select = target.closest<HTMLElement>('[data-catalogue-select]');
    if (select?.dataset.catalogueSelect) {
      const skinName = select.dataset.catalogueSelect;
      const selection = getNativeShopCatalogueSelection(entries, skinName);
      if (selection) { emitState({ ...state, selectedSkinName: skinName }); handlers.onSelect?.(selection); }
      return;
    }
    const equip = target.closest<HTMLElement>('[data-catalogue-equip]');
    if (equip?.dataset.catalogueEquip) {
      const selection = getNativeShopCatalogueSelection(entries, equip.dataset.catalogueEquip);
      if (selection) handlers.onEquip?.(selection);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (!(event.target instanceof HTMLElement) || !event.target.matches('[data-catalogue-select], [data-catalogue-equip]')) return;
    event.preventDefault();
    event.target.click();
  };
  root.addEventListener('keydown', onKeyDown);
  root.addEventListener('input', onInput);
  root.addEventListener('scroll', onScroll, true); root.addEventListener('click', onClick);
  return () => { root.removeEventListener('keydown', onKeyDown); root.removeEventListener('input', onInput);
    root.removeEventListener('scroll', onScroll, true); root.removeEventListener('click', onClick); };
}
