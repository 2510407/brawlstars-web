import type { NativeUI } from '../core/native';
import type { Profile } from '../../platform/profile/profile';

export type AudioChannel = 'sound' | 'music';
const f = Math.fround;

export function settingsAudioLevel(profile: Pick<Profile, 'sound' | 'music' | 'volume' | 'soundVolume' | 'musicVolume'>, channel: AudioChannel) {
  const level = profile[channel === 'sound' ? 'soundVolume' : 'musicVolume'] ?? profile.volume;
  return profile[channel] ? Math.round(Math.max(0, Math.min(1, level)) * 100) : 0;
}

export function settingsSliderGeometry(ui: NativeUI, channel: AudioChannel) {
  const root = ui.data.clips[ui.data.exports.settings_popup];
  function binding(name: string) {
    const slot = root.names.indexOf(name), element = root.frames[0].find(e => e[0] === slot);
    if (slot < 0 || !element) throw new Error(`Missing settings binding ${name}`);
    const matrix = ui.data.matrices[element[1]];
    if (matrix[1] || matrix[2] || matrix[0] <= 0) throw new Error(`Unexpected slider transform ${name}`);
    return { matrix, bounds: ui.sourceBounds(root.children[slot]) };
  }
  const track = binding(`slider_${channel}_bg`), handle = binding(`slider_${channel}`);
  const handleWidth = f(handle.bounds[2] - handle.bounds[0]);
  const left = f(f(track.bounds[0] * track.matrix[0]) + f(handleWidth * 0.5));
  const right = f(f(track.bounds[2] * track.matrix[0]) - f(handleWidth * 0.5));
  if (!(right > left)) throw new Error('Settings slider has no travel');
  return { left: f(left + track.matrix[4]), right: f(right + track.matrix[4]),
    y: track.matrix[5], handleWidth, originX: track.matrix[4], localLeft: left, localRight: right };
}

export function settingsSliderX(geometry: ReturnType<typeof settingsSliderGeometry>, value: number) {
  const percent = Math.max(0, Math.min(100, Math.trunc(value)));
  return f(f(f(f(geometry.localRight - geometry.localLeft) * percent) / 100) + geometry.localLeft) + geometry.originX;
}
