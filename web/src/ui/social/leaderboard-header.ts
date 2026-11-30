import type { NativeState, NativeUI } from '../core/native';
import { nativeHeaderTransforms } from '../core/native-header-layout';
import type { LeaderboardGroup } from './leaderboard-model';

export const LEADERBOARD_HEADER = {
  sourceSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  root: 'leaderboards_screen_header',
  exportId: 26344,
  title: 'TID_LEADERBOARD_TITLE',
  prestige: 'TID_LEADERBOARD_TAB_PRESTIGE',
  legacy: 'TID_LEADERBOARD_TAB_LEGACY_ALL_TIME_HIGH',
} as const;

export function leaderboardHeaderState(native: NativeUI, texts: Record<string, string>, width: number, group: LeaderboardGroup): NativeState {
  const config = LEADERBOARD_HEADER;
  if (native.data.source.sourceSha256 !== config.sourceSha256 || native.data.exports[config.root] !== config.exportId) throw new Error('Leaderboard header source changed');
  if (group !== 'prestige' && group !== 'legacy') throw new Error('Leaderboard header group is invalid');
  const text = new Map<string, string>(), frames = new Map<string, string>();
  const hidden = new Set<string>(), actions = new Map<string, string>();
  const title = texts[config.title];
  if (!title) throw new Error('Leaderboard title is missing');
  text.set(`${config.root}/title_txt`, title);
  actions.set(`${config.root}/button_back`, 'leaderboards:back');
  actions.set(`${config.root}/button_home`, 'leaderboards:home');
  for (const [name, selected, tid] of [['button_trophies', 'prestige', config.prestige], ['button_leagues', 'legacy', config.legacy]] as const) {
    const path = `${config.root}/tabs/${name}`;
    const node = native.describe(config.root, 2).find(node => node.path === path);
    const clip = node && native.data.clips[node.id];
    if (!clip || clip.labels.active === undefined || clip.labels.inactive === undefined || !texts[tid]) throw new Error(`Leaderboard header tab is unresolved: ${name}`);
    frames.set(path, group === selected ? 'active' : 'inactive');
    text.set(`${path}/txt`, texts[tid]);
    hidden.add(`${path}/icon_lock`); hidden.add(`${path}/notification`);
    actions.set(path, `leaderboards:group:${selected}`);
  }
  return { text, frames, hidden, actions, transforms: nativeHeaderTransforms(native, config.root, width) };
}
