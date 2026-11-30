import type { NativeState, NativeUI } from '../core/native';
import { collectionTrophyFrame } from '../progression/native-trophy-tier';

export const BUDDY_CARD_SOURCE = '9f54d2067fe07aa6e724b8e8f3c7821b32b24bf4f730b505be48e2094297a9da';
export const BUDDY_CARD_ROOTS = {
  collection: 'brawler_list', selection: 'brawlerselect_list',
  locked: 'brawler_list_locked', unlocking: 'brawler_list_currently_unlocking',
} as const;
export interface BrawlerCardModel {
  kind: keyof typeof BUDDY_CARD_ROOTS;
  name: string;
  portrait: string;
  rarityFrame: number;
  trophies: number;
  power: number;
  selected: boolean;
}

export function buddyPortraitRect(native: NativeUI, root: string) {
  const node = native.describe(root, 3).find(node => node.path === `${root}/image_ph/image_ph`);
  const clip = node && native.data.clips[node.id];
  const slot = clip?.frames[0].find(([index]) => native.data.texts[clip.children[index]] !== undefined);
  const field = slot && native.data.texts[clip!.children[slot[0]]];
  const matrix = slot && native.data.matrices[slot[1]];
  if (!field || !matrix || matrix[1] !== 0 || matrix[2] !== 0 || matrix[0] <= 0 || matrix[3] <= 0) throw new Error('Buddy portrait source placement is unavailable');
  return { x: field.left * matrix[0] + matrix[4], y: field.top * matrix[3] + matrix[5], width: (field.right - field.left) * matrix[0], height: (field.bottom - field.top) * matrix[3] };
}

export function buddyBrawlerCardState(native: NativeUI, model: BrawlerCardModel): NativeState {
  if (native.data.source.sourceSha256 !== BUDDY_CARD_SOURCE || !model.name || !model.portrait
    || !Number.isSafeInteger(model.rarityFrame) || model.rarityFrame < 0
    || !Number.isSafeInteger(model.trophies) || model.trophies < 0
    || !Number.isSafeInteger(model.power) || model.power < 1 || model.power > 11) throw new Error('Buddy card source or model is invalid');
  const root = BUDDY_CARD_ROOTS[model.kind];
  const id = native.data.exports[root];
  if (id === undefined) throw new Error(`Buddy card source root is missing: ${root}`);
  const nodes = native.describe(root, 5);
  const state: NativeState = { hidden: new Set(), frames: new Map(), text: new Map(), images: new Map(), loops: new Map() };
  const hide = ['mutant_vfx_back_ph', 'mutant_rarity_bg_ph', 'mutant_vfx_front_ph', 'mutant_icon_ph',
    'notification', 'quest_icon', 'icon_fav_brawler', 'button_winstreak', 'collab_item_lobby',
    'upgrade_cost', 'score_container_season', 'upgrade_count_container', 'upgrade_noti', 'upgradeblue_noti',
    'trophy_unlock_container', 'price_gems', 'price_gems_discount', 'buddy/upgrade_noti'];
  for (const path of hide) state.hidden!.add(`${root}/${path}`);
  for (const node of nodes) if (node.path.endsWith('/mutation_name_txt')) state.hidden!.add(node.path);
  if (!model.selected) state.hidden!.add(`${root}/selected_frame`);
  else {
    const selection = nodes.find(node => node.path === `${root}/selected_frame`);
    if (selection && native.data.clips[selection.id]?.frames.length > 1) state.loops!.set(selection.path, { bake: true });
  }
  const rarity = nodes.find(node => node.path === `${root}/rarity_bg`);
  const rarityClip = rarity && native.data.clips[rarity.id];
  if (!rarityClip || model.rarityFrame >= rarityClip.frames.length) throw new Error('Buddy rarity frame is unavailable');
  state.frames!.set(`${root}/rarity_bg`, model.rarityFrame);
  state.frames!.set(`${root}/buddy`, 'base');
  state.frames!.set(`${root}/buddy/level`, 'power_level');
  for (const slot of ['gadget', 'sp', 'oc']) state.frames!.set(`${root}/buddy/${slot}`, 'basic_locked');
  for (const node of nodes) {
    if (node.path === `${root}/score_container/progress_bar`) state.frames!.set(node.path, collectionTrophyFrame(model.trophies, native.data.clips[node.id].frames.length));
    if (node.path === `${root}/score_container/progress_txt`) state.text!.set(node.path, String(model.trophies));
  }
  state.text!.set(`${root}/name_level_group/name_txt`, model.name.toUpperCase());
  state.text!.set(`${root}/name_txt`, model.name.toUpperCase());
  state.text!.set(`${root}/buddy/level/txt`, String(model.power));
  state.images!.set(`${root}/image_ph/image_ph`, { href: model.portrait, ...buddyPortraitRect(native, root) });
  return state;
}

export function buddyBrawlerCard(native: NativeUI, model: BrawlerCardModel) {
  const root = BUDDY_CARD_ROOTS[model.kind], state = buddyBrawlerCardState(native, model);
  const [left, top, right, bottom] = native.sourceBounds(native.data.exports[root]);
  const width = right - left, height = bottom - top;
  if (!(width > 0 && height > 0)) throw new Error('Buddy card bounds are invalid');
  return { width, height, root, state, svg: native.render(width, height, [{ name: root, x: -left, y: -top }], state) };
}
