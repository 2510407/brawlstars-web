import { bindActorRotationArea } from '../collection/actor-rotation-area';
import type { BrawlerData, GameData } from '../../game/core/types';
import type { ProfileStore } from '../../platform/profile/profile';
import { escape } from './icons';
import { NativeAssets, viewport } from '../shell/native-assets';
import { collectionTrophyFrame, collectionTrophyPresentation } from '../progression/native-trophy-tier';
import { nativeHeaderTransforms } from './native-header-layout';
import { settingsPanelArt, settingsPanelInputs } from '../settings/settings-panel';
import { buddyPortraitRect as sourcePortraitRect } from '../collection/brawler-selector-card';
import { CURRENT_COLLECTION_BUILD } from '../collection/current-collection-build';
import { COLLECTION_LAYOUT, currentCollectionRows, currentCollectionClassHudVisible } from '../collection/current-collection-layout';
import { nativeArgb } from './native';
import { nativeDefinitionStore, type NativeDefinitionPool } from './native-definitions';
import { compareCatalogueCollection, CURRENT_COLLECTION_SORT_LABELS, type CatalogueCollectionSort } from '../collection/current-collection-sort';
import { applyCollectionPriorityPasses, deriveNativeQuestPriorityCounts } from '../collection/collection-priority';
import { collectionSectionHeader, collectionSectionHeaderSafeLeftOrigin } from '../collection/collection-section-header';

const CARD = { width: COLLECTION_LAYOUT.tile_width, height: COLLECTION_LAYOUT.tile_height, x: 99, y: 68.25 } as const;
const HEADER = { sourceWidth: 1136, y: 0 } as const;

export function nativeHeader(assets: NativeAssets, title: string, subtitle = '', options: { rootY?: number; hideBackground?: boolean } = {}) {
  const { width } = viewport();
  const state = assets.state(assets.ui, 'screen_header');
  for (const name of ['header_brawlers', 'tabs', 'fame_tier_ph', 'button_trophy_road', 'button_season_box', 'title_shop_txt', 'shop_txt']) state.hidden.add(`screen_header/${name}`);
  state.text.set('screen_header/title_txt', title);
  state.text.set('screen_header/title2_txt', subtitle);
  if (options.hideBackground) state.hidden.add('screen_header/header_bgr');
  state.actions.set('screen_header/button_back', 'close');
  state.actions.set('screen_header/button_home', 'lobby');
  const sourceTransforms = nativeHeaderTransforms(assets.ui, 'screen_header', width);
  for (const name of ['button_back', 'button_home']) {
    const path = `screen_header/${name}`;
    state.transforms.set(path, sourceTransforms.get(path)!);
  }
  state.transforms.set('screen_header/header_bgr', [width / HEADER.sourceWidth, 0, 0, 1, 0, 5.95]);
  return `<div class="native-header">${assets.ui.renderViewport(width, 94, [{ name: 'screen_header', x: width / 2, y: options.rootY ?? HEADER.y }], state)}</div>`;
}

export function collectionHeader(assets: NativeAssets, descending = true, sort: CatalogueCollectionSort = descending ? 2 : 3, priorities = { questsEnabled: false, favoritesEnabled: false }, showPriorityControls = true) {
  const { width } = viewport(), root = 'screen_header', p = root + '/header_brawlers/';
  const state = { ...assets.state(assets.ui, root), fragments: new Map<string, string>() };
  for (const leaf of ['title_txt', 'title2_txt', 'title_shop_txt', 'shop_txt', 'tabs', 'fame_tier_ph', 'button_trophy_road', 'button_season_box']) state.hidden.add(`${root}/${leaf}`);
  state.hidden.add(p + 'title_brawlers_txt');
  for (const leaf of ['button_search/search_help', 'button_search/debug_menu_input_button']) state.hidden.add(p + leaf);
  if (!showPriorityControls) for (const leaf of ['button_quests', 'button_fav_brawler']) state.hidden.add(p + leaf);
  state.text.set(p + 'button_sorting/txt', assets.texts[CURRENT_COLLECTION_SORT_LABELS[sort]]);
  state.actions.set(root + '/button_back', 'close'); state.actions.set(root + '/button_home', 'lobby');
  state.actions.set(p + 'button_sorting', 'sort-brawlers'); state.actions.set(p + 'button_cancel', 'reset-brawler-search');
  if (showPriorityControls) {
    state.actions.set(p + 'button_quests', 'toggle-collection-quests');
    state.actions.set(p + 'button_fav_brawler', 'toggle-collection-favorites');
    state.frames.set(p + 'button_quests/state', priorities.questsEnabled ? 'enable' : 'disable');
    state.frames.set(p + 'button_fav_brawler/state', priorities.favoritesEnabled ? 'enable' : 'disable');
  }
  const sourceTransforms = nativeHeaderTransforms(assets.ui, root, width);
  for (const name of ['button_back', 'button_home']) {
    const path = `${root}/${name}`;
    state.transforms.set(path, sourceTransforms.get(path)!);
  }
  state.transforms.set(root + '/header_bgr', [width / HEADER.sourceWidth, 0, 0, 1, 0, 5.95]);
  const path = p + 'button_search/input_field', id = assets.ui.describe(root, 3).find(entry => entry.path === path)?.id;
  const field = id === undefined ? undefined : assets.ui.data.texts[id];
  if (!field) throw new Error('Native collection search input is unresolved');
  const searchAlign = (field.align & 3) === 2 ? 'center' : (field.align & 3) === 1 ? 'right' : 'left';
  state.fragments = new Map([[path, `<foreignObject x="${field.left}" y="${field.top}" width="${field.right - field.left}" height="${field.bottom - field.top}"><input xmlns="http://www.w3.org/1999/xhtml" id="brawler-search" class="native-collection-input" type="search" autocomplete="off" placeholder="${escape(assets.texts.TID_HERO_LIST_SEARCH)}" aria-label="Search brawlers" style="font-size:${field.font_size}px;color:${nativeArgb(field.font_color)};text-align:${searchAlign}"/></foreignObject>`]]);
  return `<div class="native-header">${assets.ui.renderViewport(width, 94, [{ name: root, x: width / 2, y: HEADER.y }], state)}</div>`;
}

export function nativeBrawlerCard(assets: NativeAssets, brawler: BrawlerData, store: ProfileStore, portrait: string, selected = store.value.selected, definitions?: NativeDefinitionPool) {
  const native = assets.brawlerSelector ?? assets.collection;
  if (native.data.source.sourceSha256 !== CURRENT_COLLECTION_BUILD.sourceSha256) throw new Error('Current collection card source changed');
  const state = assets.state(native, 'brawler_list');
  const p = 'brawler_list/';
  for (const name of ['mutant_vfx_back_ph', 'mutant_rarity_bg_ph', 'mutant_vfx_front_ph', 'mutant_icon_ph', 'notification', 'quest_icon', 'button_winstreak', 'collab_item_lobby']) state.hidden.add(p + name);
  if (!store.value.collectionPreferences.favoriteBrawlerIds.includes(brawler.id)) state.hidden.add(p + 'icon_fav_brawler');
  if (selected !== brawler.id) state.hidden.add(p + 'selected_frame');
  else state.loops.set(p + 'selected_frame', { bake: true });
  state.frames.set('brawler_list', 'unlocked');
  state.frames.set(p + 'rarity_bg', brawler.rarityIndex ?? 0);
  state.frames.set(p + 'buddy', 'base');
  state.frames.set(p + 'buddy/level', 'power_level');
  for (const slot of ['gadget', 'sp', 'oc']) state.frames.set(p + `buddy/${slot}`, 'basic_locked');
  const trophies = store.value.trophies[brawler.id] ?? 0;
  const entries = native.describe('brawler_list', 3);
  const emblem = entries.find(entry => entry.path === p + 'score_container');
  if (!emblem) throw new Error('Native collection trophy emblem is missing');
  const trophyPresentation = collectionTrophyPresentation(trophies, native.data.clips[emblem.id].frames.length);
  state.frames.set(emblem.path, trophyPresentation.emblemFrame);
  for (const entry of entries) if (entry.path === p + 'score_container/progress_bar' || entry.path === p + 'score_container/progress_bar_prestige') {
    state.frames.set(entry.path, collectionTrophyFrame(trophies, native.data.clips[entry.id].frames.length));
  }
  state.text.set(p + 'name_level_group/name_txt', brawler.name.toUpperCase());
  state.text.set(p + 'score_container/tropycount/progress_txt', String(trophyPresentation.progress));
  state.text.set(p + 'score_container/tier/txt', String(trophyPresentation.prestigeCount));
  state.text.set(p + 'buddy/level/txt', '1');
  state.images.set(p + 'image_ph/image_ph', { href: portrait, ...sourcePortraitRect(native, 'brawler_list') });
  return native.render(CARD.width, CARD.height, [{ name: 'brawler_list', x: CARD.x, y: CARD.y }], { ...state, definitions });
}

export function collectionCategories(assets: NativeAssets, selected = '') {
  const state = assets.state(assets.collection, 'brawler_list_screen_hud_right');
  for (const entry of assets.collection.describe('brawler_list_screen_hud_right', 1)) {
    const name = entry.path.split('/').at(-1)!;
    if (['tank', 'assassin', 'support', 'controller', 'damage', 'marksman', 'artillery'].includes(name)) {
      state.actions.set(entry.path, `class:${name === 'damage' ? 'damage_dealer' : name}`);
      state.frames.set(entry.path, (selected === 'damage_dealer' ? 'damage' : selected) === name ? 'selected' : 'idle');
    }
  }
  return assets.collection.render(95, 560, [{ name: 'brawler_list_screen_hud_right', x: 95, y: 250 }], state);
}

export function collectionScreen(assets: NativeAssets, data: GameData, store: ProfileStore, portraits: Map<string, string>, selectedClass = '', selected = store.value.selected, descending = true, lazyArtwork = false, sort: CatalogueCollectionSort = descending ? 2 : 3, definitions?: NativeDefinitionPool, showPriorityControls = true) {
  const sortKey = (b: BrawlerData) => ({ trophies: store.value.trophies[b.id] ?? 0, rarity: b.rarityIndex ?? 0, sortOrder: b.order ?? 0, name: b.name });
  const baseSorted = [...data.roster].sort((a, b) => compareCatalogueCollection(sortKey(a), sortKey(b), sort));
  const questCounts = deriveNativeQuestPriorityCounts(null);
  const roster = showPriorityControls ? applyCollectionPriorityPasses(baseSorted, store.value.collectionPreferences, questCounts) : baseSorted;
  const currentViewport = viewport();
  const { rows, top } = currentCollectionRows(currentViewport.height);
  const firstArtworkCount = lazyArtwork
    ? rows * (Math.ceil(viewport().width / (CARD.width + COLLECTION_LAYOUT.tile_gap_x)) + 1)
    : roster.length;
  const classHud = currentCollectionClassHudVisible(sort, 0)
    ? `<div class="native-collection-categories">${collectionCategories(assets, selectedClass)}</div>` : '';
  const sectionX = collectionSectionHeaderSafeLeftOrigin(0, currentViewport.scale);
  const sectionHeader = collectionSectionHeader(assets, sectionX, roster.length, data.roster.length, roster.length);
  const layout = `--collection-rows:${rows};--collection-top:${top + COLLECTION_LAYOUT.tile_offset_y - COLLECTION_LAYOUT.tile_gap_y}px;--collection-left:${COLLECTION_LAYOUT.tile_left + COLLECTION_LAYOUT.tile_offset_x}px;--collection-card-width:${CARD.width}px;--collection-card-height:${CARD.height}px;--collection-gap-x:${COLLECTION_LAYOUT.tile_gap_x}px;--collection-gap-y:${COLLECTION_LAYOUT.tile_gap_y}px`;
  return `${assets.backdrop()}${collectionHeader(assets, descending, sort, store.value.collectionPreferences, showPriorityControls)}
    <div class="native-collection-scroll" style="${layout}" data-collection-source="brawler_collection" data-collection-rows="${rows}"><div class="native-collection-content" style="position:relative;width:max-content;min-height:100%">${sectionHeader}<div class="native-collection-grid">${roster.map((b, index) => `<button data-card-hydrated="${index < firstArtworkCount}" class="native-brawler-card source-collection" data-brawler-name="${escape(b.name.toLowerCase())}" data-brawler-class="${escape(b.character.ClassArchetype)}" data-trophies="${store.value.trophies[b.id] ?? 0}" data-rarity="${b.rarityIndex ?? 0}" data-sort-order="${b.order ?? 0}" data-action="inspect-brawler" data-value="${b.id}" aria-label="${escape(b.name)}">${index < firstArtworkCount ? nativeBrawlerCard(assets, b, store, portraits.get(b.id)!, selected, definitions) : ''}</button>`).join('')}</div></div><p class="collection-empty" hidden>No brawlers found</p></div>${classHud}${definitions ? nativeDefinitionStore(definitions) : ''}`;
}

export function settingsScreen(assets: NativeAssets, store: ProfileStore) {
  const { width, height } = viewport();
  return `${assets.backdrop()}<div class="native-settings-art" data-settings-art>${settingsPanelArt(assets, store.value, width, height)}</div>${settingsPanelInputs(assets, store.value, width, height)}${nativeHeader(assets, assets.texts.TID_SETTINGS_TITLE)}`;
}

export function brawlerScreen(assets: NativeAssets, brawler: BrawlerData, store: ProfileStore, tryPopoverOpen = false, tryMenuEnabled = false) {
  const { width, height } = viewport();
  const layers = [
    { name: 'hero_screen_hud_top_left', x: 0, y: 0 },
    { name: 'hero_screen_hud_bottom_left', x: 0, y: height }
  ];
  const mainState = assets.state(assets.heroUI, layers[0].name);
  const rightLayers = [{ name: 'hero_screen_buddy_hud_right', x: width, y: Math.floor(height / 2) }];
  const rightState = assets.state(assets.heroRightUI, rightLayers[0].name);
  const summary = assets.info.summary(brawler);
  const hidden = new Set(['locked', 'rank_bar_season', 'skin_info_small', 'ultra_button', 'button_brawler_quest', 'battle_intro_card_button', 'catalogue_button', 'records_button', 'button_winstreak', 'rarity_chromatic_txt', 'button_emote_counter', 'button_skin_selector', 'button_emote', 'try_bubble', 'important_notice', 'chromatic_purhase', 'recruit_token_progress_bar', 'old_price_container', 'buy_button', 'level_up_button', 'hero_upgrade', 'notification', 'hit_area', 'hit_area2', 'hitbox']);
  const showTryPopover = tryMenuEnabled && tryPopoverOpen;
  if (showTryPopover) hidden.delete('try_bubble');
  const classes: Record<string, string> = { damage_dealer: 'damage', tank: 'tank', marksman: 'marksman', support: 'support', assassin: 'assassin', controller: 'controller', artillery: 'artillery' };
  for (const [native, sceneLayers, state] of [[assets.heroUI, layers, mainState], [assets.heroRightUI, rightLayers, rightState]] as const)
  for (const layer of sceneLayers) for (const entry of native.describe(layer.name, 14)) {
    const parts = entry.path.split('/'), leaf = parts.at(-1)!;
    if (hidden.has(leaf)) state.hidden.add(entry.path);
    if (showTryPopover && parts.includes('try_bubble')) {
      if (leaf === 'try_bubble') state.frames.set(entry.path, 'ani_idle');
      if (leaf === 'title_txt') state.text.set(entry.path, assets.texts.TID_TRY_BRAWLER_TITLE ?? 'Try Brawler');
      if (leaf === 'button_practice_match') state.actions.set(entry.path, 'practice-brawler');
      if (leaf === 'button_training_grounds') state.actions.set(entry.path, 'training-brawler');
      if (leaf === 'txt' && parts.includes('button_practice_match'))
        state.text.set(entry.path, assets.texts.TID_TRY_BRAWLER_BUTTON_PRACTICE_MATCH ?? 'PRACTICE MATCH');
      if (leaf === 'txt' && parts.includes('button_training_grounds'))
        state.text.set(entry.path, assets.texts.TID_TRY_BRAWLER_BUTTON_TRAINING_GROUNDS ?? 'TRAINING GROUNDS');
    }
    if (leaf === 'button_skin_selector' && parts.includes('hero_screen_hud_bottom_left')) {
      state.hidden.delete(entry.path); state.actions.set(entry.path, 'skin-selector');
    }
    if (leaf === 'random_active_indicator' && store.value.skinPreferences?.randomSkinByBrawler?.[brawler.id] !== true) state.hidden.add(entry.path);
    if (leaf === 'credits_info_button') state.hidden.add(entry.path);
    if (parts.includes('equipment_buttons')) {
      if (leaf === 'highlight' || leaf === 'buddy') state.hidden.add(entry.path);
    }
    if (leaf === 'name_txt') state.text.set(entry.path, (assets.equippedSkinTitle(brawler.id) ?? brawler.name).toUpperCase());
    if (leaf === 'rarity_bg') state.frames.set(entry.path, brawler.rarityIndex ?? 0);
    if (leaf === 'button_info_rarity') state.hidden.add(entry.path);
    if (leaf === 'description_txt') state.text.set(entry.path, assets.texts[brawler.character.TID + '_DESC'] ?? '');
    if (leaf === 'rarity_txt') state.text.set(entry.path, brawler.id === 'shelly' ? assets.texts.TID_HERO_INFO_STARTING_HERO
      : assets.texts.TID_HERO_INFO_RARITY.replace('<COLOR>', assets.texts[`TID_RARITY_COLOR_${brawler.rarityIndex}`]).replace('<NAME>', assets.texts[`TID_RARITY_NAME_${brawler.rarityIndex}_UPPER`]));
    if (leaf === 'type_txt') state.text.set(entry.path, assets.texts[`TID_CLASS_ARCHETYPE_${brawler.character.ClassArchetype.toUpperCase()}`] ?? '');
    if (leaf === 'icon_brawler_class') state.frames.set(entry.path, classes[brawler.character.ClassArchetype] ?? 'damage');
    if (leaf === 'progress_txt') state.text.set(entry.path, String(store.value.trophies[brawler.id] ?? 0));
    if (parts.includes('power_level') && leaf === 'level_num') state.text.set(entry.path, '1');
    if (parts.includes('power_level') && leaf === 'level_num_next') state.text.set(entry.path, '2');
    if (parts.includes('power_level') && leaf === 'level_num_txt') state.text.set(entry.path, '1');
    if (parts.includes('power_level') && leaf === 'level_num_txt_next') state.text.set(entry.path, '2');
    if (leaf === 'oc_vfx_top_start' || leaf === 'TID_POWER_PROGRESS_MAX_LEVEL') state.hidden.add(entry.path);
    if (parts.includes('power_level') && leaf === 'level_txt') state.text.set(entry.path, 'POWER');
    if (leaf === 'stats_box') state.frames.set(entry.path, 'default');
    if (parts.includes('stat_health') && leaf === 'txt') state.text.set(entry.path, summary.health);
    if (parts.includes('stat_attack') && leaf === 'attack_txt') state.text.set(entry.path, summary.attack ?? '');
    if (parts.includes('stat_super') && leaf === 'super_txt') state.text.set(entry.path, summary.superName);
    if (leaf === 'label_txt' && parts.includes('stat_health')) state.text.set(entry.path, assets.texts.TID_HERO_INFO_HEALTH_LABEL);
    if (leaf === 'label_txt' && parts.includes('stat_attack')) state.text.set(entry.path, assets.texts.TID_HERO_INFO_ABILITY_LABEL);
    if (leaf === 'label_txt' && parts.includes('stat_super')) state.text.set(entry.path, assets.texts.TID_HERO_INFO_ULTI_LABEL);
    if (leaf === 'button_info' || ['stat_health', 'stat_attack', 'stat_super'].includes(leaf)) state.actions.set(entry.path, 'brawler-stats');
    if (leaf === 'fav_brawler_button') {
      state.actions.set(entry.path, 'toggle-collection-favorite');
      state.frames.set(entry.path, store.value.collectionPreferences.favoriteBrawlerIds.includes(brawler.id) ? 'on' : 'off');
    }
    if (leaf === 'brawler_ph' && parts.includes('rank_icon')) assets.bindEmblem(state, entry.path, brawler.id);
    if (leaf === 'txt' && parts.includes('activate_skin_container')) state.text.set(entry.path, 'SELECT');
    if (leaf === 'activate_skin_container') state.actions.set(entry.path, `select-current`);
    if (leaf === 'btn_test') state.actions.set(entry.path, tryMenuEnabled ? 'toggle-try-popover' : 'try-current');
    if (leaf === 'txt' && parts.includes('btn_test')) state.text.set(entry.path, assets.texts.TID_BUTTON_TEST_HERO ?? 'TRY');
    if (parts.includes('equipment_buttons') && leaf === 'power_level_lock') state.text.set(entry.path + '/txt', '');
  }
  const actorState = assets.state(assets.heroUI, 'hero_screen_center');
  const rotationPath = 'hero_screen_center/hero_item_1/hero_area/hero_rotate';
  bindActorRotationArea(assets.heroUI, actorState, rotationPath, 'hero');
  for (const entry of assets.heroUI.describe('hero_screen_center', 4)) {
    if (entry.path !== rotationPath && !rotationPath.startsWith(entry.path + '/')) actorState.hidden.add(entry.path);
  }
  const actorArea = assets.heroUI.renderViewport(width, height, [{ name: 'hero_screen_center', x: Math.floor(width / 2), y: Math.floor(height / 2) }], actorState);
  return actorArea + nativeHeader(assets, '', '', { rootY: 0, hideBackground: true }) + assets.heroUI.renderViewport(width, height, layers, mainState)
    + assets.heroRightUI.renderViewport(width, height, rightLayers, rightState);
}
