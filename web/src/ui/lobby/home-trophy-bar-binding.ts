import type { NativeUI, NativeState } from '../core/native';
import { selectHomeTrophyBarFrame } from './home-trophy-bar';
import type { HomeTrophyRewardCatalogue, HomeTrophyRewardSelection } from './home-trophy-reward-selection';

const BAR = 'mainscreen_hud_top_left/button_trophy_road/trophy_container/progress_bar';
const HIGHLIGHTS = ['bar_highlight_01', 'bar_highlight_02', 'bar_sparks', 'highlight_1', 'highlight_2'];

export function bindHomeTrophyBar(native: NativeUI, catalogue: HomeTrophyRewardCatalogue | null, selection: HomeTrophyRewardSelection | null, state: NativeState) {
  const hidden = state.hidden ??= new Set(), frames = state.frames ??= new Map();
  for (const name of HIGHLIGHTS) hidden.add(BAR + '/' + name);
  frames.set(BAR, 0);
  if (!catalogue || !selection) return;
  const next = selection.progress.nextRow ?? catalogue.progressRows.at(-1);
  if (!next) return;
  const ordinal = catalogue.progressRows.findIndex(row => row.index === next.index);
  if (ordinal < 0) throw new Error('Home trophy bar milestone is absent from the local table');
  const lower = ordinal >= 1 ? catalogue.progressRows[ordinal - 1].threshold : 0;
  const entry = native.describe('mainscreen_hud_top_left', 5).find(entry => entry.path === BAR);
  if (!entry) throw new Error('Home trophy bar source binding is missing');
  const clip = native.data.clips[entry.id];
  const {requestedFrame} = selectHomeTrophyBarFrame({value: selection.progress.displayTrophies, lower, upper: next.threshold, frameCount: clip.frames.length, reverse: false});
  if (requestedFrame < 0 || requestedFrame >= clip.frames.length) throw new Error('Home trophy bar requested an invalid source frame');
  frames.set(BAR, requestedFrame);
}
