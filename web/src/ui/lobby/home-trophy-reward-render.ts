import { escape } from '../core/icons';
import { NativeUI } from '../core/native';
import { fitHomeReward, homeRewardPosition, type RewardBounds } from './home-trophy-reward-fit';
import type { HomeTrophyRewardDescriptor } from './home-trophy-reward-selection';

export function homeTrophyRewardFragment(parent: NativeUI, placeholderId: number, source: NativeUI, reward: HomeTrophyRewardDescriptor, placement?: readonly number[]) {
  const id = source.data.exports[reward.exportName];
  if (id === undefined) throw new Error(`Home trophy reward export is missing: ${reward.exportName}`);
  const frame = reward.frameLabel ?? 0;
  if (typeof frame === 'string' && source.data.clips[id]?.labels[frame] === undefined) throw new Error(`Home trophy reward frame is missing: ${frame}`);
  const frameIndex = typeof frame === 'string' ? source.data.clips[id].labels[frame] : frame;
  const slot = parent.data.texts[placeholderId];
  const placeholderBounds: [number, number, number, number] = slot
    ? [slot.left, slot.top, slot.right, slot.bottom]
    : parent.sourceBounds(placeholderId);
  const childBounds = source.sourceBounds(id, frameIndex);
  const fit = fitHomeReward(placeholderBounds, childBounds);
  if (placement) {
    const points = [placeholderBounds[0], placeholderBounds[2]].flatMap(x => [placeholderBounds[1], placeholderBounds[3]].map(y => [
      placement[0] * x + placement[2] * y + placement[4],
      placement[1] * x + placement[3] * y + placement[5],
    ]));
    const bounds: RewardBounds = [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
    const scaled = childBounds.map(value => Math.fround(Math.fround(value) * fit.scale)) as [number, number, number, number];
    Object.assign(fit, homeRewardPosition(bounds, scaled));
  }
  return `<g data-home-trophy-reward="${escape(reward.exportName)}" data-home-trophy-index="${reward.index}" data-home-trophy-frame="${escape(reward.frameLabel ?? 'default')}" transform="translate(${fit.x} ${fit.y}) scale(${fit.scale})">${source.fragment(reward.exportName, { frames: new Map([[reward.exportName, frame]]) })}</g>`;
}
