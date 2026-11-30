import { NativeUI, type NativeState } from '../core/native';
import { escape } from '../core/icons';
import type { LocalSocialPlayer } from '../../platform/social/local-social';
import { scoreAt, browserMeasure, type LeaderboardMeasure } from './leaderboard-render';

const libraries = new WeakMap<NativeUI, NativeUI>();
const backgrounds = new WeakMap<NativeUI, NativeUI>();
let nextRequestRender = 0;
function requestLibrary(source: NativeUI) {
  let library = libraries.get(source);
  if (!library) {
    const accept = source.findPath('popup_add_friend/accept_button'), reject = source.findPath('event_info_popup/button_close');
    if (accept === undefined || reject === undefined) throw new Error('Native request buttons are missing');
    library = new NativeUI({ ...source.data, exports: { ...source.data.exports, request_accept: accept, request_reject: reject } });
    libraries.set(source, library);
  }
  return library;
}

export function nativeFriendRequests(source: NativeUI, rowSource: NativeUI, bounds: [number, number, number, number], players: readonly LocalSocialPlayer[], measure: LeaderboardMeasure = browserMeasure) {
  const native = requestLibrary(source), root = 'friendrequest_info';
  let background = backgrounds.get(rowSource);
  if (!background) {
    const id = rowSource.findPath('leaderboard_friend_item/bg');
    if (id === undefined) throw new Error('Native request backplate is missing');
    background = new NativeUI({ ...rowSource.data, exports: { ...rowSource.data.exports, request_backplate: id } });
    backgrounds.set(rowSource, background);
  }
  const rootClip = native.data.clips[native.data.exports[root]], slot = rootClip.frames[0][0];
  const field = native.data.texts[rootClip.children[slot[0]]], matrix = native.data.matrices[slot[1]];
  if (!field || matrix[1] !== 0 || matrix[2] !== 0) throw new Error('Request row source bounds are unresolved');
  // The authored empty text field reserves the full row; graphic bounds omit it.
  const row = [field.left + matrix[4], field.top + matrix[5], field.right + matrix[4], field.bottom + matrix[5]];
  const button = native.sourceBounds(native.data.exports.request_reject);
  const rowWidth = row[2] - row[0], rowHeight = row[3] - row[1], buttonWidth = button[2] - button[0], buttonHeight = button[3] - button[1];
  const gap = 8, width = rowWidth + 2 * (buttonWidth + gap), height = Math.max(rowHeight, buttonHeight);
  const [left, top, right, bottom] = bounds, scale = (right - left) / width;
  const renderId = nextRequestRender++;
  const plateClip = background.data.clips[background.data.exports.request_backplate];
  const plateSlot = plateClip.names.indexOf('bg_top'), platePlacement = plateClip.frames[1].find(entry => entry[0] === plateSlot)!;
  const plateArt = background.sourceBounds(plateClip.children[plateSlot]), plateMatrix = background.data.matrices[platePlacement[1]];
  const plate = [plateArt[0] * plateMatrix[0] + plateMatrix[4], plateArt[1] * plateMatrix[3] + plateMatrix[5], plateArt[2] * plateMatrix[0] + plateMatrix[4], plateArt[3] * plateMatrix[3] + plateMatrix[5]];
  const rows = players.map((player, index) => {
    const state: NativeState = { text: new Map([[`${root}/player_name_txt`, player.name], [`${root}/trophies/trophies_txt`, String(player.trophies)]]),
      images: new Map([[`${root}/player_icon/thumbnail_ph`, { href: '/assets/native/profile/avatar.png', x: -50, y: -50, width: 101, height: 101 }]]),
      hidden: new Set([`${root}/clan_name_txt`, `${root}/player_icon/legendary_lvl_txt`, 'request_accept/txt']),
      actions: new Map([['request_reject', `friend-reject:${player.id}`], ['request_accept', `friend-accept:${player.id}`]]),
      transforms: new Map(), fragments: new Map(),
    };
    const green = native.data.clips[native.data.exports.request_accept], greenBackground = green.frames[0][0];
    scoreAt(native, state, root, 'trophies', player.trophies, measure);
    const art = native.sourceBounds(green.children[greenBackground[0]]), sx = buttonWidth / (art[2] - art[0]), sy = buttonHeight / (art[3] - art[1]);
    state.transforms!.set('request_accept/@0', [sx, 0, 0, sy, -(art[0] + art[2]) * sx / 2, -(art[1] + art[3]) * sy / 2]);
    const tick = native.sourceBounds(native.data.exports.skin_checkmark), tickScale = Math.min(buttonWidth / (tick[2] - tick[0]), buttonHeight / (tick[3] - tick[1])) * 0.65;
    const tickFilter = `request-tick-${renderId}-${index}`;
    const tickMarkup = `<defs><filter id="${tickFilter}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 1 0"/></filter></defs><g filter="url(#${tickFilter})" transform="translate(${-(tick[0] + tick[2]) * tickScale / 2} ${-(tick[1] + tick[3]) * tickScale / 2}) scale(${tickScale})">${native.fragment('skin_checkmark')}</g>`;
    const backplate = `<g transform="scale(${rowWidth / (plate[2] - plate[0])} ${height / (plate[3] - plate[1])}) translate(${-plate[0]} ${-plate[1]})">${background!.fragment('request_backplate', { frames: new Map([['request_backplate', index % 2 ? 2 : 1]]), hidden: new Set(['request_backplate/@1', 'request_backplate/@5', 'request_backplate/@6']) })}</g>`;
    // Append the source check graphic at the button origin, independently of its text slot.
    const svg = native.render(width, height, [
      { name: root, x: -row[0], y: height / 2 - (row[1] + row[3]) / 2 },
      { name: 'request_reject', x: rowWidth + gap - button[0], y: height / 2 - (button[1] + button[3]) / 2 },
      { name: 'request_accept', x: rowWidth + 2 * gap + 1.5 * buttonWidth, y: height / 2 },
    ], state);
    const graphic = svg.replace('</defs>', `</defs>${backplate}`).replace('</svg>', `<g pointer-events="none" transform="translate(${rowWidth + 2 * gap + 1.5 * buttonWidth} ${height / 2})">${tickMarkup}</g></svg>`);
    return `<div data-social-player="${escape(player.id)}" style="position:absolute;top:${index * (height + gap) * scale}px;width:100%;height:${height * scale}px">${graphic}</div>`;
  }).join('');
  return `<foreignObject x="${left}" y="${top}" width="${right - left}" height="${bottom - top}"><div xmlns="http://www.w3.org/1999/xhtml" aria-label="Friend invites" style="width:100%;height:100%;overflow:auto;scrollbar-width:none"><div style="position:relative;height:${players.length * (height + gap) * scale}px">${rows}</div></div></foreignObject>`;
}
