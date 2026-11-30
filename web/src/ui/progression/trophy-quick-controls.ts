import type { NativeAssets } from '../shell/native-assets';
import type { TrophyQuickJumpRecord } from './trophy-quick-jump';

export const TROPHY_QUICK_CONTROLS = {
  left: 'trophy_quick_button_left', right: 'trophy_quick_button_right',
  hiddenIcons: ['trophy_world_icon_ph', 'brawler_icon_ph', 'brawler_icon', 'trophy_icon', 'credits_icon', 'starrdrop_icon', 'trophy_next_big_reward', 'trophy'],
  rarityLabels: ['rare', 'super_rare', 'epic', 'mythic', 'legendary'],
} as const;

export interface TrophyControlTarget extends TrophyQuickJumpRecord {
  milestoneIndex: number;
  selected: boolean;
}

export function nativeTrophyQuickControls(
  assets: NativeAssets, width: number, height: number,
  left: TrophyControlTarget | null, right: TrophyControlTarget | null,
) {
  const { native, data } = assets.trophyWorld!;
  const state = assets.state(native, TROPHY_QUICK_CONTROLS.left);
  const rightState = assets.state(native, TROPHY_QUICK_CONTROLS.right);
  for (const [path, text] of rightState.text) state.text.set(path, text);
  const layers: { name: string; x: number; y: number }[] = [];
  for (const [side, target] of [['left', left], ['right', right]] as const) {
    if (!target) continue;
    const root = TROPHY_QUICK_CONTROLS[side], path = root + '/button';
    const rootClip = native.data.clips[native.data.exports[root]];
    const button = native.data.clips[rootClip.children[rootClip.names.indexOf('button')]];
    if (!button) throw new Error(`Trophy shortcut button is unresolved: ${root}`);
    for (const name of TROPHY_QUICK_CONTROLS.hiddenIcons) if (button.names.includes(name)) state.hidden.add(path + '/' + name);
    const row = data.milestones[target.milestoneIndex];
    if (!row) throw new Error('Trophy shortcut milestone is unresolved');
    let artwork = false;
    if (target.rawkind === 5 && button.names.includes('credits_icon')) {
      state.hidden.delete(path + '/credits_icon');
      state.text.set(path + '/credits_icon/amount_txt', row.RewardCount);
      artwork = true;
    } else if ((target.rawkind === 3 || target.rawkind === 4) && button.names.includes('starrdrop_icon')) {
      const icon = native.data.clips[button.children[button.names.indexOf('starrdrop_icon')]];
      const offer = Number(data.rewardArt[row.RewardType]?.OfferType);
      let label: string | undefined;
      if (offer === 83) label = 'splitting_star';
      else if (offer === 47) label = icon.labels.overcharge === undefined ? 'hypercharge' : 'overcharge';
      else if (offer === 50) label = 'wild';
      else if (offer === 49) {
        const container = data.containers.find(item => item.IsRarityOfferContainer.toLowerCase() === 'true' && item.Rarity === row.RewardExtraData);
        label = container?.Rarity ? TROPHY_QUICK_CONTROLS.rarityLabels[Number(container.Rarity) - 1] : container?.VisualType.toLowerCase();
      }
      if (!label || icon.labels[label] === undefined) throw new Error(`Trophy shortcut artwork is unresolved: ${row.RewardType}`);
      state.hidden.delete(path + '/starrdrop_icon');
      state.frames.set(path + '/starrdrop_icon', label);
      artwork = true;
    }
    if (artwork) {
      if (button.names.includes('trophy')) {
        state.hidden.delete(path + '/trophy');
        state.text.set(path + '/trophy/txt', row.TrophyCount);
      }
      if (target.selected && button.names.includes('trophy_next_big_reward')) state.hidden.delete(path + '/trophy_next_big_reward');
    }
    state.actions.set(path, 'trophy-quick:' + side);
    layers.push({ name: root, x: side === 'left' ? 0 : width, y: 0 });
  }
  return native.renderViewport(width, height, layers, state, 'trophy-quick-');
}
