import type { Arena, GameData } from '../../game/core/types';
import type { NativeState } from '../core/native';
import { viewport, type NativeAssets } from '../shell/native-assets';
import { eventMapPreview } from './event-map-preview';

export function nativeEventInfo(assets: NativeAssets, data: GameData, arena: Arena) {
  const native = assets.interfaceCorrections, tiles = assets.eventMapTiles;
  if (!native || !tiles || !assets.battlelog || !assets.battlelogData) throw new Error('Event information is not prepared');
  const root = 'event_info_popup', large = arena.GameModeVariation === 'Showdown';
  const info = `${root}/${large ? 'event_info_mega' : 'event_info'}`, view = viewport();
  const mode = assets.battlelogData.modes[arena.GameModeVariation];
  const requiredText = (tid: string) => { const text = assets.texts[tid]; if (!text) throw new Error(`Event text is missing: ${tid}`); return text.replaceAll('\\n', '\n'); };
  const title = requiredText(mode.TID), description = requiredText(arena.GameModeVariation === 'Showdown' ? `TID_GAME_MODE_${mode.Variation}_SOLO_DUO_DESC` : `TID_GAME_MODE_${mode.Variation}_DESC`);
  const state: NativeState = { text: new Map(), hidden: new Set(), actions: new Map([[`${root}/button_close`, 'close']]), fragments: new Map() };
  const hidden = ['ranked_pick_ban_header_anim', large ? 'event_info' : 'event_info_mega', 'recommended_brawlers', 'modifiers_list', 'tab_info', 'tab_modifiers', 'club_trophy_bubble', 'tagteam_bubble', 'tagteam_trophies_button', 'club_trophies_button', 'pro_league_button', 'event_mod_button', 'event_mod_button_2', 'event_mod_button_3', 'quest_button'];
  for (const name of hidden) state.hidden!.add(`${root}/${name}`);
  for (const node of native.describe(root, 3)) {
    if (node.path.startsWith(`${root}/map_preview_`)) state.hidden!.add(node.path);
    if (node.path.startsWith(info + '/') && /ranked_|club_league_|player_map_tag_txt|icon_community|event_description_txt_long/.test(node.path)) state.hidden!.add(node.path);
  }
  state.text!.set(`${root}/title_txt`, requiredText('TID_EVENT_PREVIEW_TITLE'));
  state.text!.set(`${info}/gamemode_txt`, title);
  state.text!.set(`${info}/location_txt`, arena.displayName);
  const descriptionField = large ? 'event_description_txt' : 'event_description_txt_long';
  if (!large) state.hidden!.add(`${info}/event_description_txt`);
  state.hidden!.delete(`${info}/${descriptionField}`);
  state.text!.set(`${info}/${descriptionField}`, description);
  state.text!.set(`${info}/versus_txt`, requiredText(arena.GameModeVariation === 'Showdown' ? `TID_EVENT_POPUP_GAME_MODE_${mode.Variation}_SOLO_DUO` : 'TID_EVENT_POPUP_GMV_LABEL_TEAM'));
  const icon = { GemGrab: 'event_icon_gemgrab', Showdown: 'event_icon_survival', Bounty: 'event_icon_wanted', BrawlBall: 'event_icon_brawlball' }[arena.GameModeVariation];
  state.fragments!.set(`${info}/gamemode_icon`, assets.battlelog.fragment(icon));
  const mapRoot = `${root}/map_preview_${arena.GameModeVariation === 'BrawlBall' ? 'brawl_ball_map' : arena.GameModeVariation === 'Showdown' ? 'mega_map' : 'small_map'}`;
  const mapId = native.findPath(mapRoot + '/image');
  if (mapId === undefined) throw new Error('Event preview source slot is missing');
  const bounds = native.sourceBounds(mapId), preview = eventMapPreview(tiles, data, arena);
  const width = bounds[2] - bounds[0], height = bounds[3] - bounds[1];
  state.hidden!.delete(mapRoot); state.hidden!.delete(mapRoot + '/image');
  state.fragments!.set(mapRoot + '/image', `<svg x="${bounds[0]}" y="${bounds[1]}" width="${width}" height="${height}" viewBox="0 0 ${preview.width} ${preview.height}" preserveAspectRatio="none" overflow="visible" data-event-map="${arena.Name}">${preview.markup}</svg>`);
  return native.renderViewport(view.width, view.height, [{ name: root, x: view.width / 2, y: view.height / 2 }], state);
}
