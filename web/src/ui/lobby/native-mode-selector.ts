import type { GameData } from '../../game/core/types';
import type { ProfileStore } from '../../platform/profile/profile';
import { modeUnlocked } from '../../platform/progression/progression';
import { escape } from '../core/icons';
import { localModeCard, localModeCardLayout, ordinaryModeIconName } from './mode-selector-layout';
import { mapMakerGalleryViewport } from '../mapmaker/mapmaker-chrome';
import { mapMakerGalleryHeaderState } from '../mapmaker/mapmaker-gallery-header';
import { viewport, type NativeAssets } from '../shell/native-assets';
import { MODE_ROOM_ICONS_BUILD } from './mode-room-icons-build';

export function nativeModeSelector(assets: NativeAssets, data: GameData, store: ProfileStore, friendlyArena?: string) {
  const native = assets.modeSelector, extraBanners = assets.modeSelectorBanners;
  if (!native || !extraBanners || !assets.modeRoomIcons || !assets.battlelog || !assets.battlelogData) throw new Error('Mode selector resources have not loaded');
  const view = viewport(), gallery = mapMakerGalleryViewport(native, view.height);
  const cards = data.maps.map(map => {
    const mode = assets.battlelogData!.modes[map.GameModeVariation];
    const theme = data.themes.find(theme => theme.source.Name === map.LocationTheme);
    if (!theme || !mode) throw new Error(`Mode source record missing: ${map.Name}`);
    const bannerExport = theme.source.BannerExportName;
    const banners = extraBanners.data.exports[bannerExport] === undefined ? assets.events : extraBanners;
    if (!banners) throw new Error('Required event banner fallback has not loaded');
    const roomMode = MODE_ROOM_ICONS_BUILD.modes[map.GameModeVariation];
    if (roomMode.Variation !== mode.Variation) throw new Error(`Mode room icon record changed: ${map.GameModeVariation}`);
    const iconName = ordinaryModeIconName(roomMode.GameModeRoomIconName);
    const iconSource = roomMode.GameModeRoomIconName ? assets.modeRoomIcons! : assets.battlelog!;
    const icon = iconSource.fragment(iconName);
    const iconBounds = iconSource.sourceBounds(iconSource.data.exports[iconName]);
    const modeLabel = assets.texts[mode.TID];
    if (!modeLabel) throw new Error(`Mode localization missing: ${mode.TID}`);
    const locked = friendlyArena === undefined && !modeUnlocked(map.GameModeVariation, store.value.progression);
    return { map, modeLabel, locked, ...localModeCard(native, banners, { modeLabel, mapLabel: map.displayName, bannerExport, locked, modeIcon: icon, modeIconBounds: iconBounds }) };
  });
  const layout = localModeCardLayout(cards.map(card => [card.width, card.height] as const), gallery.height);
  const shell = assets.state(native, 'shop_page_hor');
  shell.hidden.add('shop_page_hor/scroll_area');
  const bottom = native.data.clips[native.data.exports.shop_page_hor].children[1];
  for (const name of native.data.clips[bottom].names) if (name !== 'bottom_darkening') shell.hidden.add(`shop_page_hor/bottom_hud/${name}`);
  shell.transforms.set('shop_page_hor/bottom_hud', [1, 0, 0, 1, 0, view.height]);
  const darkening = native.describe('shop_page_hor', 2).find(node => node.path === 'shop_page_hor/bottom_hud/bottom_darkening');
  if (!darkening) throw new Error('Mode selector bottom darkening is missing');
  const darkeningBounds = native.sourceBounds(darkening.id);
  shell.transforms.set(darkening.path, [(view.width + 2) / (darkeningBounds[2] - darkeningBounds[0]), 0, 0, 1, 0, 0]);
  const header = mapMakerGalleryHeaderState(native, view.width);
  header.actions!.set('event_list_screen_header/button_leaderboards', 'leaderboards');
  header.text = new Map([['event_list_screen_header/button_leaderboards/txt', assets.texts.TID_BUTTON_LEADERBOARDS]]);
  const title = assets.texts[friendlyArena === undefined ? 'TID_SELECT_EVENT_TITLE' : 'TID_SELECT_LOCATION_TITLE'];
  if (!title) throw new Error('Mode selector title is missing');
  const titleState = assets.state(assets.ui, 'screen_header');
  const common = assets.ui.data.clips[assets.ui.data.exports.screen_header];
  for (const name of common.names) if (name !== 'title_txt') titleState.hidden.add(`screen_header/${name}`);
  titleState.text.set('screen_header/title_txt', title);
  const titleSvg = assets.ui.renderViewport(view.width, 94, [{ name: 'screen_header', x: view.width / 2, y: 0 }], titleState);
  const content = cards.map((card, index) => {
    const selected = (friendlyArena ?? store.value.arena) === card.map.Name;
    const position = layout.positions[index];
    return `<button class="mode-selector-card" data-action="event" data-value="${escape(card.map.Name)}" data-locked="${card.locked}" aria-label="${escape(card.modeLabel)}: ${escape(card.map.displayName)}${card.locked ? ', locked' : ''}" aria-pressed="${selected}" style="left:${position.left * view.scale}px;top:${position.top * view.scale}px;width:${card.width * view.scale}px;height:${card.height * view.scale}px">${card.svg}</button>`;
  }).join('');
  return `${assets.backdrop()}${native.renderViewport(view.width, view.height, [{ name: 'shop_page_hor', x: view.width / 2, y: 0 }], shell)}<div class="mode-selector-scroll" role="region" aria-label="${escape(title)}" style="top:${gallery.top * view.scale}px;height:${gallery.height * view.scale}px"><div style="position:relative;width:${Math.max(view.width, layout.width) * view.scale}px;height:100%">${content}</div></div><div class="native-header mapmaker-gallery-header">${native.renderViewport(view.width, 94, [{ name: 'event_list_screen_header', x: view.width / 2, y: 0 }], header)}${titleSvg}</div>`;
}
