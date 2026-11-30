import type { FriendlyRoom } from '../../platform/social/friendly-room';
import { friendlyPlan } from '../../platform/social/friendly-room';
import type { GameData } from '../../game/core/types';
import type { ProfileStore } from '../../platform/profile/profile';
import { NativeUI, type NativeData } from '../core/native';
import { viewport, type NativeAssets } from '../shell/native-assets';
import { nativeHome } from '../lobby/native-home';

export const FRIENDLY_BUILD = {
  sourceSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  exportId: 29713,
  graph: { path: '/assets/native/friendly/ui.json', sha256: '7458ab491edcfb6ace6a98627401ea0978673796e1a13435e99742db35464920' },
} as const;
const ROOT = 'gameroom_party_mode';
const MEMBER_COMPONENTS = /^(team5v5|ftvst|survi|trio|teamshowdown)_member_\d+$/;
const MEMBER_HIDDEN = new Set(['invite_player', 'invite_pending', 'swap_hilite', 'player_dot', 'star_power_ph', 'item_ph', 'gear1_ph', 'gear2_ph', 'overcharge_ph', 'slot_off_indicator', 'temp_brawler_mode', 'button_slot_switch']);

export function validateFriendlyGraph(graph: NativeData) {
  if (graph.source.sourceSha256 !== FRIENDLY_BUILD.sourceSha256 || graph.source.unresolved.length || graph.exports[ROOT] !== FRIENDLY_BUILD.exportId) throw new Error('Friendly room source build does not match');
  const native = new NativeUI(graph);
  const names = graph.clips[FRIENDLY_BUILD.exportId]?.names;
  for (const name of ['ftvst_member_1', 'ftvst_member_6', 'survi_member_1', 'survi_member_10', 'title_party_mode', 'panel_versus']) if (!names?.includes(name)) throw new Error(`Friendly room source binding missing: ${name}`);
  return native;
}

export function nativeFriendly(assets: NativeAssets, store: ProfileStore, data: GameData, room: FriendlyRoom) {
  if (!assets.friendly) throw new Error('Friendly room resources are not prepared');
  const plan = friendlyPlan(room, data), native = assets.friendly, { width, height } = viewport();
  const state = assets.state(native, ROOT), prefix = plan.arena.GameModeVariation === 'Showdown' ? 'survi' : 'ftvst';
  state.hidden.add(ROOT + '/panel_versus/cns');
  const sourceRoot = native.data.clips[FRIENDLY_BUILD.exportId];
  for (const name of sourceRoot.names) {
    if (MEMBER_COMPONENTS.test(name)) {
      if (!name.startsWith(prefix + '_')) state.hidden.add(ROOT + '/' + name);
    } else if (!['bg', 'title_party_mode', ...(prefix === 'ftvst' ? ['panel_versus'] : [])].includes(name)) state.hidden.add(ROOT + '/' + name);
  }
  for (const entry of native.describe(ROOT, 5)) {
    const parts = entry.path.split('/'), member = parts[1], leaf = parts.at(-1)!;
    if (!member?.startsWith(prefix + '_member_')) continue;
    const slot = Number(member.split('_').at(-1));
    if (MEMBER_HIDDEN.has(leaf)) state.hidden.add(entry.path);
    if (leaf === 'icon_roomleader' && slot !== 1) state.hidden.add(entry.path);
    if (leaf === 'name_txt') state.text.set(entry.path, slot === 1 ? store.value.name : assets.texts[`TID_BOT_${slot - 1}`]);
    if (leaf === 'status_txt') state.text.set(entry.path, slot === 1 ? '' : assets.texts.TID_TEAM_NO_MEMBER_KNOWN_BOT);
    if (leaf === 'image_ph' && parts.length === 3) {
      if (slot === 1) {
        const emblem = assets.emblems[plan.brawler.id]?.emblem;
        if (!emblem) throw new Error('Friendly owner emblem is unavailable');
        const bounds = native.sourceBounds(entry.id), side = Math.min(bounds[2] - bounds[0], bounds[3] - bounds[1]);
        state.images.set(entry.path, { href: emblem.path, x: (bounds[0] + bounds[2] - side) / 2, y: (bounds[1] + bounds[3] - side) / 2, width: side, height: side });
        state.actions.set(entry.path, 'friendly-brawlers');
      }
      else state.hidden.add(entry.path);
    }
    if (leaf === 'hidden_hero' && slot === 1) state.hidden.add(entry.path);
  }
  for (const entry of native.describe(ROOT, 3)) if (entry.path.startsWith(ROOT + '/title_party_mode') && native.data.texts[entry.id]) state.text.set(entry.path, assets.texts.TID_PARTY_MODE_TITLE);
  const roomSvg = native.renderViewport(width, height, [{ name: ROOT, x: width / 2, y: height / 2 }], state);
  const back = assets.state(assets.ui, 'screen_header');
  for (const entry of assets.ui.describe('screen_header', 1)) if (entry.path !== 'screen_header' && entry.path !== 'screen_header/button_back') back.hidden.add(entry.path);
  back.transforms.set('screen_header/button_back', [1, 0, 0, 1, -width / 2 + 57, 3]);
  back.actions.set('screen_header/button_back', 'friendly-leave');
  return nativeHome(assets, store, data, plan.arena, room) + roomSvg + assets.ui.renderViewport(width, height, [{ name: 'screen_header', x: width / 2, y: 24 }], back);
}
