import type { NativeAssets } from '../shell/native-assets';
import type { NativeState } from '../core/native';
import type { LocalSocialClub } from '../../platform/social/local-social';
import { localSocial } from '../../platform/social/local-social';
import { escape } from '../core/icons';

export function nativeClubChat(assets: NativeAssets, club: LocalSocialClub, width: number, height: number, draft: string) {
  const native = assets.clubCurrent;
  const footerNative = assets.clubChatExtras;
  if (!native || !footerNative) throw new Error('Club chat artwork has not loaded');
  const root = 'chat', state: ReturnType<NativeAssets['state']> & NativeState = assets.state(native, root);
  state.hidden.add(root + '/goto_new'); state.fragments = new Map();
  const scroll = native.data.texts[native.findPath(root + '/scroll_area')!];
  const rows = localSocial.chatMessages(club.id).map((message, ordinal) => {
    const name = message.local ? 'chat_entry_you' : 'chat_entry_others', s = assets.state(native, name);
    s.text.set(name + '/time_txt', message.time); s.text.set(name + '/body_txt', message.body);
    s.text.set(name + '/player_name_txt', message.author);
    s.text.set(name + '/member_status_txt', '');
    return `<div data-club-message="${escape(message.id)}" style="position:absolute;left:0;top:${ordinal * 94}px;width:590px;height:94px">${native.render(590, 94, [{ name, x: 295, y: 0 }], s)}</div>`;
  }).join('');
  const listHeight = Math.max(1, height - 180);
  state.fragments.set(root + '/scroll_area', `<foreignObject x="${scroll.left}" y="${scroll.top}" width="${scroll.right - scroll.left}" height="${listHeight}"><div xmlns="http://www.w3.org/1999/xhtml" data-club-chat-log style="position:relative;width:100%;height:100%;overflow:auto;scrollbar-width:none;pointer-events:auto"><div style="position:relative;height:${Math.max(listHeight, localSocial.chatMessages(club.id).length * 94)}px">${rows}</div></div></foreignObject>`);
  const footer = 'chat_footer', s: ReturnType<NativeAssets['state']> & NativeState = assets.state(footerNative, footer);
  s.hidden.add(footer + '/new_messages_container'); s.hidden.add(footer + '/input_txt');
  const inputPath = footer + '/chat_button/TID_CLUB_SAY_SOMETHING';
  const field = footerNative.data.texts[footerNative.findPath(inputPath)!];
  const button = footerNative.data.clips[footerNative.findPath(footer + '/chat_button')!];
  const label = button.frames[0].find(element => element[0] === button.names.indexOf('TID_CLUB_SAY_SOMETHING'))!;
  const m = footerNative.data.matrices[label[1]], det = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(det) || det === 0) throw new Error('Club chat prompt placement is singular');
  const inverse = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
  const bounds = footerNative.sourceBounds(button.children[1]), side = bounds[3] - bounds[1];
  // The source sprite combines the bar and bubble; only its right-hand square sends.
  const send = `<g transform="matrix(${inverse.join(' ')})"><rect x="${bounds[2] - side}" y="${bounds[1]}" width="${side}" height="${side}" fill="transparent" pointer-events="all" data-action="club-chat-send" role="button" tabindex="0" aria-label="Send club chat message" class="native-action"/></g>`;
  s.fragments = new Map([[inputPath, `<foreignObject x="${field.left}" y="${field.top}" width="${field.right - field.left}" height="${field.bottom - field.top}"><form xmlns="http://www.w3.org/1999/xhtml" id="local-club-chat-form" style="margin:0;width:100%;height:100%"><input id="local-club-chat-input" aria-label="Club chat message" placeholder="${escape(assets.texts.TID_CLUB_SAY_SOMETHING)}" maxlength="120" autocomplete="off" value="${escape(draft)}" style="font:inherit;font-size:${field.font_size}px;color:white;background:transparent;border:0;box-sizing:border-box;padding:0;width:100%;height:100%;outline:none"/></form></foreignObject>${send}`]]);
  return `<div data-club-native-chat>${native.renderViewport(width, height, [{ name: root, x: width / 2, y: 94 }], state)}${footerNative.renderViewport(width, height, [{ name: footer, x: width / 2, y: height }], s)}</div>`;
}
