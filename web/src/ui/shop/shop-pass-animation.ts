import type { NativeState, NativeUI } from '../core/native';

export const SHOP_PASS_TIMELINE = {
  path: 'panel_vault_pass/bp_vault_anim',
  sourceStart: 0,
  sourceEnd: 1259,
  frameRate: 60,
  frameCount: 1260,
  startLabel: 'anim_start',
  endLabel: 'out_animation',
} as const;

export function configureShopPassTimeline(native: NativeUI, state: NativeState) {
  const id = native.findPath(SHOP_PASS_TIMELINE.path);
  const clip = id === undefined ? undefined : native.data.clips[id];
  if (!clip || clip.frames.length !== SHOP_PASS_TIMELINE.frameCount || clip.fps !== SHOP_PASS_TIMELINE.frameRate
    || clip.labels[SHOP_PASS_TIMELINE.startLabel] !== SHOP_PASS_TIMELINE.sourceStart
    || clip.labels[SHOP_PASS_TIMELINE.endLabel] !== SHOP_PASS_TIMELINE.sourceEnd)
    throw new Error('Brawl Pass shop timeline no longer matches its source identity');

  state.frames?.delete(SHOP_PASS_TIMELINE.path);
  state.loops ??= new Map();
  state.loops.set(SHOP_PASS_TIMELINE.path, {
    first: SHOP_PASS_TIMELINE.sourceStart,
    last: SHOP_PASS_TIMELINE.sourceEnd,
    once: false,
    reconcileChildren: true,
  });
}
