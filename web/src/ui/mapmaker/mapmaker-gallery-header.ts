import type { NativeAssets } from '../shell/native-assets';
import type { NativeState, NativeUI } from '../core/native';
import { nativeHeaderTransforms } from '../core/native-header-layout';

export const MAPMAKER_HEADER = {
  root: 'event_list_screen_header',
  exportId: 11885,
  sourceSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  layerHeight: 94,
} as const;

export function mapMakerGalleryHeaderState(native: NativeUI, width: number): NativeState {
  const config = MAPMAKER_HEADER, root = native.data.clips[native.data.exports[config.root]];
  if (!Number.isSafeInteger(width) || width <= 0 || native.data.source.sourceSha256 !== config.sourceSha256
    || native.data.exports[config.root] !== config.exportId || !root) throw new Error('Map Maker header source or viewport changed');
  const transforms = nativeHeaderTransforms(native, config.root, width);
  return {
    transforms,
    actions: new Map([
      [`${config.root}/button_back`, 'close'],
      [`${config.root}/button_home`, 'lobby'],
      [`${config.root}/button_leaderboards`, 'mapmaker:leaderboards'],
    ]),
  };
}

export function mapMakerGalleryHeader(native: NativeUI, assets: NativeAssets, width: number): string {
  const state = mapMakerGalleryHeaderState(native, width);
  const label = assets.texts.TID_BUTTON_LEADERBOARDS;
  if (typeof label !== 'string' || !label) throw new Error('Map Maker leaderboard localization is missing');
  state.text = new Map([[`${MAPMAKER_HEADER.root}/button_leaderboards/txt`, label]]);
  return `<div class="native-header mapmaker-gallery-header">${native.renderViewport(width, MAPMAKER_HEADER.layerHeight,
    [{ name: MAPMAKER_HEADER.root, x: width / 2, y: 0 }], state)}</div>`;
}
