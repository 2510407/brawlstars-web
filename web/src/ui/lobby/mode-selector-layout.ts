import type { NativeState, NativeUI } from '../core/native';
import { mapMakerBannerBounds } from '../mapmaker/mapmaker-banner';
import { layoutMapMakerCards } from '../mapmaker/mapmaker-gallery-layout';

const ROOT = 'event_info';
const SOURCE = '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812';

export function ordinaryModeIconName(name: string) { return name || 'event_icon_gemgrab'; }

export interface LocalModeCard {
  modeLabel: string;
  mapLabel: string;
  bannerExport: string;
  locked: boolean;
  modeIcon?: string;
  modeIconBounds?: readonly [number, number, number, number];
}

export function localModeCardState(native: NativeUI, banners: NativeUI, card: LocalModeCard): NativeState {
  if (native.data.source.sourceSha256 !== SOURCE || native.data.exports[ROOT] !== 11936) throw new Error('Mode selector graph belongs to another source');
  if (!card.modeLabel || !card.mapLabel || !banners.data.exports[card.bannerExport]) throw new Error('Mode card source data is incomplete');
  const nodes = native.describe(ROOT, 5);
  const placeholder = nodes.find(node => node.path === `${ROOT}/map_container/map/@0`);
  const field = placeholder && native.data.texts[placeholder.id];
  if (!field || field.right <= field.left || field.bottom <= field.top) throw new Error('Mode card banner slot changed');
  const bounds = mapMakerBannerBounds(banners, card.bannerExport);
  const sx = (field.right - field.left) / (bounds[2] - bounds[0]);
  const sy = (field.bottom - field.top) / (bounds[3] - bounds[1]);
  const state: NativeState = {
    frames: new Map([[ROOT, card.locked ? 'locked' : 'idle']]),
    text: new Map([
      [`${ROOT}/details_container/gamemode_txt`, card.modeLabel],
      [`${ROOT}/details_container/location_txt`, card.mapLabel],
      [`${ROOT}/gamemode_txt`, card.modeLabel],
      [`${ROOT}/gamemode_info_txt`, card.mapLabel],
    ]),
    fragments: new Map([[`${ROOT}/map_container/map`, `<g transform="scale(${sx} ${sy})">${banners.fragment(card.bannerExport)}</g>`]]),
    hidden: new Set([
      'collab_play_reward_icon', 'overlay_map_maker', 'pro_league', 'halloween', 'mutant_ph',
      'rush_rainbow', 'button_info', 'button_quest_icon', 'club_trophy_reward',
      'details_container/powerup', 'details_container/time_txt', 'details_container/info_txt',
      'details_container/players_txt',
    ].map(path => `${ROOT}/${path}`)),
  };
  if (card.modeIcon) state.fragments!.set(`${ROOT}/event_mode`, card.modeIcon);
  else state.hidden!.add(`${ROOT}/event_mode`);
  return state;
}

export function localModeCard(native: NativeUI, banners: NativeUI, card: LocalModeCard) {
  const state = localModeCardState(native, banners, card);
  const bounds = native.sourceBounds(native.data.exports[ROOT]);
  if (card.modeIcon && card.modeIconBounds) {
    const clip = native.data.clips[native.data.exports[ROOT]];
    const slot = clip.names.indexOf('event_mode');
    const placement = clip.frames[clip.labels[card.locked ? 'locked' : 'idle']].find(element => element[0] === slot);
    if (!placement) throw new Error('Mode icon placement is missing');
    const m = native.data.matrices[placement[1]], b = card.modeIconBounds;
    if (!b.every(Number.isFinite) || b[2] <= b[0] || b[3] <= b[1]) throw new Error('Mode icon bounds are invalid');
    for (const x of [b[0], b[2]]) for (const y of [b[1], b[3]]) {
      const px = m[0] * x + m[2] * y + m[4], py = m[1] * x + m[3] * y + m[5];
      bounds[0] = Math.min(bounds[0], px); bounds[1] = Math.min(bounds[1], py);
      bounds[2] = Math.max(bounds[2], px); bounds[3] = Math.max(bounds[3], py);
    }
  }
  const [left, top, right, bottom] = bounds;
  const width = right - left, height = bottom - top;
  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) throw new Error('Mode card bounds are invalid');
  return { width, height, left, top, svg: native.render(width, height, [{ name: ROOT, x: -left, y: -top }], state) };
}

export function localModeCardLayout(dimensions: readonly (readonly [number, number])[], viewportHeight: number, leftInset = 0) {
  const layout = layoutMapMakerCards(dimensions, viewportHeight, leftInset);
  return {
    positions: layout.positions.map((center, index) => ({
      left: center.x - dimensions[index][0] / 2,
      top: center.y - dimensions[index][1] / 2,
    })),
    width: Math.max(0, ...layout.positions.map((center, index) => center.x + dimensions[index][0] / 2)),
  };
}
