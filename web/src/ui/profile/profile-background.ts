import { NativeUI, type NativeData } from '../core/native';
import { loadVerifiedJson } from '../../platform/data/verified-json';

export const PROFILE_BACKGROUND = {
  path: '/assets/native/profile_backdrop/be40df260dcf38964ad399c8131fb1e5230387754bdd6976d6db639b7f6ad388/ui.json',
  sha256: 'be40df260dcf38964ad399c8131fb1e5230387754bdd6976d6db639b7f6ad388',
  sourceSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  exportName: 'bg_anim_skulls',
  exportId: 4421,
} as const;

export async function loadProfileBackground() {
  const data = await loadVerifiedJson<NativeData>(PROFILE_BACKGROUND);
  if (data.source.sourceSha256 !== PROFILE_BACKGROUND.sourceSha256
    || data.source.unresolved.length || data.exports[PROFILE_BACKGROUND.exportName] !== PROFILE_BACKGROUND.exportId)
    throw new Error('Profile background source changed');
  return new NativeUI(data);
}

export function renderProfileBackground(native: NativeUI, width: number, height: number) {
  const loops = new Map(native.describe(PROFILE_BACKGROUND.exportName, Number.MAX_SAFE_INTEGER)
    .filter(entry => native.data.clips[entry.id]?.frames.length > 1)
    .map(entry => [entry.path, {}]));
  return `<div class="native-backdrop" data-profile-background="${PROFILE_BACKGROUND.exportName}">${native.renderViewport(width, height,
    [{ name: PROFILE_BACKGROUND.exportName, x: width / 2, y: height / 2, scale: Math.max(width / 1024, height / 576) }], { loops })}</div>`;
}
