import { NativeAssets, viewport } from '../shell/native-assets';
import { nativeHeader } from '../core/native-screens';
import { escape } from '../core/icons';
import type { NativeState, NativeUI } from '../core/native';
import VALUES from './club-values.json';
import { ClubSelectorView, type ClubSelectorKind } from './native-club-selectors';
import { ClubFamilyPopover } from './club-family-popover';
import { localSocial } from '../../platform/social/local-social';
import { nativeClubRecommendations } from './native-club-recommendations';
import { nativeClubInfo } from './native-club-info';
import { nativeClubChat } from './native-club-chat';

const CLUB = { root: 'band_no_band', searchLength: 15, package: 'club', fallbackCountry: 'US' } as const;
const BINDINGS = [
  ['create_button/txt', 'TID_CLAN_INTRO_CREATE_GO'],
  ['refresh_button/txt', 'TID_CLAN_INTRO_REFRESH'],
  ['title_txt', 'TID_CLAN_INTRO_AD_TITLE'],
  ['title2_txt', 'TID_CLAN_INTRO_AD_DESC'],
  ['create_txt', 'TID_CLAN_INTRO_CREATE_TITLE'],
  ['tab1/txt', 'TID_CLAN_INTRO_SUGGESTED_CLANS'],
  ['tab2/txt', 'TID_FRIENDS_TAB_3'],
  ['clan_search_bar/search_button/txt', 'TID_CLAN_SEARCH_GO'],
] as const;

function text(assets: NativeAssets, key: string) {
  const value = assets.texts[key];
  if (value === undefined) throw new Error(`Club localization is missing: ${key}`);
  return value.replaceAll('\\n', '\n');
}

export function validateClub(native: NativeUI, sourceSha256: string) {
  if (native.data.source.sourceSha256 !== sourceSha256) throw new Error('Club interface belongs to a different APK build');
  const entries = native.describe(CLUB.root, 4), paths = new Set(entries.map(e => e.path));
  for (const path of [...BINDINGS.map(([path]) => path), 'clan_search_bar/search_txt', 'clan_search_bar/clear_button', 'scroll_area', 'list_bg']) {
    if (!paths.has(`${CLUB.root}/${path}`)) throw new Error(`Club binding is missing: ${path}`);
  }
  const clip = native.data.clips[native.data.exports[CLUB.root]];
  if (clip.labels.not_in_a_club !== 0 || clip.labels.in_a_club !== 1) throw new Error('Club account frames have changed');
  const field = entries.find(e => e.path === `${CLUB.root}/clan_search_bar/search_txt`)!;
  const rect = native.data.texts[field.id];
  if (!rect || ![rect.left, rect.right, rect.top, rect.bottom, rect.font_size].every(Number.isFinite) || rect.right <= rect.left || rect.bottom <= rect.top) throw new Error('Club search field is invalid');
  const settings = native.describe('band_settings', 5);
  for (const name of ['name_txt', 'desc_txt', 'save_button', 'min_trophies_txt', 'type_txt', 'button_family_toggle']) {
    if (!settings.some(e => e.path === `band_settings/${name}`)) throw new Error(`Club creation binding is missing: ${name}`);
  }
}

export class ClubView {
  private readonly familyPopover: ClubFamilyPopover;
  private selector: ClubSelectorView | null = null;
  private selectorElement: HTMLElement | null = null;
  private pendingSelector: ClubSelectorKind | null = null;
  private pendingCreation = false;
  private selectorGeneration = 0;
  private badge: string | null = null;
  private country: string | null = null;
  private creating = false;
  private draft = { name: '', description: '', type: 0, trophy: 0, family: true };
  private tab: 1 | 2 = 1;
  private query = '';
  private selectedClub: string | null = localSocial.joinedClubId;
  private chatting = false;
  private chatDraft = '';
  private notice: string | null = null;
  private focusBeforeNotice: string | null = null;
  private readonly abort = new AbortController();
  constructor(private readonly root: HTMLElement, private readonly assets: NativeAssets, private readonly sound: (name?: string) => void) {
    if (!assets.club) throw new Error('Club assets have not loaded');
    this.familyPopover = new ClubFamilyPopover(root, assets, name => this.sound(name),
      () => this.showNotice('The explanation could not load. Close this message and try INFO again.'));
    root.addEventListener('click', this.click, { signal: this.abort.signal });
    root.addEventListener('input', event => {
      const target = event.target as HTMLInputElement;
      if (target.id === 'club-search') this.query = target.value;
      if (target.id === 'club-name') this.draft.name = target.value;
      if (target.id === 'club-description') this.draft.description = target.value;
      if (target.id === 'local-club-chat-input') this.chatDraft = target.value;
    }, { signal: this.abort.signal });
    root.addEventListener('keydown', event => {
      if (event.target instanceof HTMLInputElement && event.target.id === 'club-search' && event.key === 'Enter' && !event.isComposing) {
        event.preventDefault(); event.stopPropagation(); this.search();
      }
    }, { signal: this.abort.signal });
    root.addEventListener('submit', event => {
      if ((event.target as HTMLFormElement).id !== 'local-club-chat-form') return;
      event.preventDefault(); event.stopPropagation();
      const club = this.selectedClub;
      if (!club) return;
      this.chatDraft = root.querySelector<HTMLInputElement>('#local-club-chat-input')?.value ?? this.chatDraft;
      if (localSocial.sendLocalChat(club, this.chatDraft)) this.chatDraft = '';
      this.render(); root.querySelector<HTMLInputElement>('#local-club-chat-input')?.focus();
      const log = root.querySelector<HTMLElement>('[data-club-chat-log]');
      if (log) log.scrollTop = log.scrollHeight;
    }, { signal: this.abort.signal });
    this.render();
  }
  private search() {
    if (!this.query.trim()) { this.showNotice(text(this.assets, 'TID_CLAN_SEARCH_EMPTY')); return; }
    this.selectedClub = null; this.render();
  }
  private showNotice(message: string) {
    const active = document.activeElement as HTMLElement | null;
    this.focusBeforeNotice = active?.dataset.action ?? (active?.matches('.native-club-input') ? `id:${active.id}` : null);
    this.notice = message; this.render();
    this.root.querySelector<HTMLElement>('[data-action="club-notice-close"]')?.focus();
  }
  private click = (event: MouseEvent) => {
    const action = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
    if (!action?.startsWith('club-')) return;
    event.preventDefault(); event.stopPropagation(); this.sound();
    if (action === 'club-notice-close') { this.back(); return; }
    else if (action.startsWith('club-open:')) { this.selectedClub = action.slice('club-open:'.length); this.chatting = false; this.render(); }
    else if (action === 'club-chat') { this.chatting = true; this.render(); }
    else if (action === 'club-chat-send') this.root.querySelector<HTMLFormElement>('#local-club-chat-form')?.requestSubmit();
    else if (action.startsWith('club-join:')) {
      const id = action.slice('club-join:'.length);
      if (localSocial.joinClub(id)) { this.selectedClub = id; this.render(); }
      else this.showNotice(localSocial.joinedClubId ? 'Leave your current local club before joining another.' : 'This fictional club is full or requires an invitation.');
    }
    else if (action.startsWith('club-request:')) {
      const id = action.slice('club-request:'.length);
      localSocial.requestClubInvite(id); this.render();
    }
    else if (action === 'club-leave') {
      if (!localSocial.leaveClub()) { this.showNotice('The local club change could not be saved. Check browser storage and try again.'); return; }
      this.selectedClub = null; this.render();
    }
    if (action === 'club-search') this.search();
    else if (action === 'club-clear') {
      this.query = ''; const input = this.root.querySelector<HTMLInputElement>('#club-search');
      if (input) { input.value = ''; input.focus(); }
    } else if (action === 'club-tab:1' || action === 'club-tab:2') {
      this.tab = action === 'club-tab:1' ? 1 : 2; this.render();
      this.root.querySelector<HTMLElement>(`[data-action="${action}"]`)?.focus();
    } else if (action === 'club-refresh') {
      this.query = ''; this.selectedClub = null; this.tab = 1; this.render();
      this.root.querySelector<HTMLElement>('[data-action="club-refresh"]')?.focus();
    }
    else if (action === 'club-create') void this.openCreation();
    else if (action === 'club-browse') { this.creating = false; if (this.chatting) this.chatting = false; else this.selectedClub = null; this.render(); }
    else if (action === 'club-submit') {
      if (this.draft.name.trim().length < 2) { this.showNotice(text(this.assets, 'TID_ALLIANCE_NAME_TOO_SHORT')); return; }
      const type = (['Open', 'Invite only', 'Closed'] as const)[this.draft.type];
      const country = this.assets.clubSelectors?.data.countries.find(row => row.name === this.country);
      const created = type && this.badge && country && localSocial.createClub({ name: this.draft.name, description: this.draft.description, type, region: country.name, minimumTrophies: VALUES.trophies[this.draft.trophy], family: this.draft.family, badge: this.badge });
      if (!created) { this.showNotice('The local club could not be saved. Check the name and available browser storage, then try again.'); return; }
      this.creating = false; this.selectedClub = localSocial.joinedClubId; this.notice = 'Club created locally for free. No Coins were spent.'; this.render();
    }
    else if (action === 'club-family') { this.draft.family = !this.draft.family; this.render(); }
    else if (action.startsWith('club-type:')) { this.draft.type = (this.draft.type + Number(action.split(':')[1]) + VALUES.typeKeys.length) % VALUES.typeKeys.length; this.render(); }
    else if (action.startsWith('club-trophy:')) { this.draft.trophy = (this.draft.trophy + Number(action.split(':')[1]) + VALUES.trophies.length) % VALUES.trophies.length; this.render(); }
    else if (action === 'club-badge' || action === 'club-country') void this.openSelector(action === 'club-badge' ? 'badge' : 'country');
    else if (action === 'club-selector-cancel') this.cancelSelectorRequest();
    else if (action === 'club-family-info') void this.familyPopover.toggle();
  };
  private cancelSelectorRequest() {
    const action = this.pendingCreation ? 'club-create' : `club-${this.pendingSelector}`;
    ++this.selectorGeneration; this.pendingSelector = null; this.pendingCreation = false; this.render();
    this.root.querySelector<HTMLElement>(`[data-action="${action}"]`)?.focus({ preventScroll: true });
  }
  private async openCreation() {
    if (this.pendingCreation || this.pendingSelector || this.selector) return;
    if (this.badge && this.country) { this.creating = true; this.render(); return; }
    const request = ++this.selectorGeneration; this.pendingCreation = true; this.render();
    try {
      const source = await this.assets.ensureClubSelectors();
      if (request !== this.selectorGeneration || this.abort.signal.aborted) return;
      if (!source.data.countries.some(row => row.name === CLUB.fallbackCountry)) throw new Error('Source fallback Club location is missing');
      const random = crypto.getRandomValues(new Uint32Array(1))[0];
      this.badge = source.data.badges[random % source.data.badges.length].name;
      this.country = CLUB.fallbackCountry;
      this.pendingCreation = false; this.creating = true; this.render();
    } catch (error) {
      if (request !== this.selectorGeneration || this.abort.signal.aborted) return;
      this.pendingCreation = false; this.showNotice(error instanceof Error ? error.message : String(error)); this.focusBeforeNotice = 'club-create';
    }
  }
  private async openSelector(kind: ClubSelectorKind) {
    if (!this.creating || this.selector || this.pendingSelector) return;
    const request = ++this.selectorGeneration;
    this.pendingSelector = kind; this.render();
    try {
      await this.assets.ensureClubSelectors();
      if (request !== this.selectorGeneration || this.abort.signal.aborted) return;
      this.pendingSelector = null; this.render();
      const element = document.createElement('div'); element.className = 'native-club-selector';
      element.setAttribute('role', 'group'); element.setAttribute('aria-label', kind === 'badge' ? 'Select badge' : 'Select location');
      for (const child of this.root.children) child.setAttribute('inert', '');
      this.root.append(element); this.selectorElement = element;
      const close = (value?: string) => {
        if (value !== undefined) { if (kind === 'badge') this.badge = value; else this.country = value; }
        this.selector?.dispose(); this.selector = null; this.selectorElement = null; this.render();
        this.root.querySelector<HTMLElement>(`[data-action="club-${kind}"]`)?.focus({ preventScroll: true });
      };
      this.selector = new ClubSelectorView(element, this.assets, kind, kind === 'badge' ? this.badge : this.country, value => close(value), () => close(), this.sound);
      this.selector.focus();
    } catch (error) {
      if (request !== this.selectorGeneration || this.abort.signal.aborted) return;
      this.pendingSelector = null; this.selector?.dispose(); this.selector = null; this.selectorElement?.remove(); this.selectorElement = null;
      this.showNotice(error instanceof Error ? error.message : String(error));
      this.focusBeforeNotice = `club-${kind}`;
    }
  }
  back() {
    if (this.familyPopover.isOpen) { this.familyPopover.close(true); return true; }
    if (this.pendingSelector || this.pendingCreation) { this.cancelSelectorRequest(); return true; }
    if (this.selector) {
      const kind = this.selector.kind; this.selector.dispose(); this.selector = null; this.selectorElement = null; this.render();
      this.root.querySelector<HTMLElement>(`[data-action="club-${kind}"]`)?.focus({ preventScroll: true }); return true;
    }
    if (!this.notice) {
      if (this.chatting) { this.chatting = false; this.render(); return true; }
      if (this.selectedClub) { this.selectedClub = null; this.render(); return true; }
      if (!this.creating) return false;
      this.creating = false; this.render(); this.root.querySelector<HTMLElement>('[data-action=club-create]')?.focus(); return true;
    }
    this.notice = null; const focus = this.focusBeforeNotice; this.render();
    (focus?.startsWith('id:') ? this.root.querySelector<HTMLElement>(`#${focus.slice(3)}`) : [...this.root.querySelectorAll<HTMLElement>('[data-action]')].find(e => e.dataset.action === focus))?.focus();
    return true;
  }
  render() {
    if (this.selector) { this.selector.render(); return; }
    const native = this.assets.club!;
    const focused = document.activeElement as HTMLInputElement | null;
    const inputId = focused?.matches('.native-club-input') ? focused.id : null;
    const selection = inputId ? [focused!.selectionStart, focused!.selectionEnd] as const : null;
    const focusAction = focused?.dataset.action;
    const { width, height } = viewport();
    const scale = 1;
    const state: ReturnType<NativeAssets['state']> & NativeState = this.assets.state(native, CLUB.root), p = CLUB.root + '/';
    state.frames.set(CLUB.root, 'not_in_a_club');
    for (const [path, key] of BINDINGS) state.text.set(p + path, text(this.assets, key));
    for (const name of ['search_button', 'search_title_txt', 'title3_txt']) state.hidden.add(p + name);
    state.text.set(p + 'band_list_txt', this.tab === 1 ? text(this.assets, 'TID_CLAN_INTRO_SUGGESTED_CLANS') : text(this.assets, 'TID_FRIENDS_TAB_3'));
    state.frames.set(p + 'tab1', this.tab === 1 ? 'active' : 'inactive');
    state.frames.set(p + 'tab2', this.tab === 2 ? 'active' : 'inactive');
    state.hidden.add(p + 'tab1'); state.hidden.add(p + 'tab2');
    for (const [path, action] of [['tab1', 'club-tab:1'], ['tab2', 'club-tab:2'], ['refresh_button', 'club-refresh'], ['create_button', 'club-create'], ['clan_search_bar/search_button', 'club-search'], ['clan_search_bar/clear_button', 'club-clear']] as const) state.actions.set(p + path, action);
    const inputPath = p + 'clan_search_bar/search_txt';
    const field = native.data.texts[native.describe(CLUB.root, 3).find(e => e.path === inputPath)!.id];
    const scrollId = native.findPath(`${CLUB.root}/scroll_area`);
    const fragments = new Map<string, string>([[inputPath, `<foreignObject x="${field.left}" y="${field.top}" width="${field.right - field.left}" height="${field.bottom - field.top}"><input xmlns="http://www.w3.org/1999/xhtml" id="club-search" class="native-club-input" aria-label="${escape(text(this.assets, 'TID_CLAN_SEARCH_TITLE'))}" value="${escape(this.query)}" maxlength="${CLUB.searchLength}" autocomplete="off" spellcheck="false" style="font-size:${field.font_size}px"/></foreignObject>`]]);
    if (!this.creating && scrollId !== undefined) {
      const area = native.data.texts[scrollId];
      if (!area) throw new Error('Native club list bounds are missing');
      fragments.set(p + 'scroll_area', `<foreignObject x="${area.left}" y="${area.top}" width="${area.right - area.left}" height="${area.bottom - area.top}">${this.clubResultsMarkup()}</foreignObject>`);
    }
    state.fragments = fragments;
    const detail = this.selectedClub ? localSocial.club(this.selectedClub) : null;
    const content = this.creating ? this.createMarkup(scale) : detail ? this.chatting ? nativeClubChat(this.assets, detail, width, height, this.chatDraft) : nativeClubInfo(this.assets, detail, localSocial.joinedClubId === detail.id, width, height) : native.renderViewport(width, height, [{ name: CLUB.root, x: width / 2, y: 0, scale }], state);
    const header = nativeHeader(this.assets, text(this.assets, this.creating ? 'TID_CLAN_CREATE_TITLE' : detail ? this.chatting ? 'TID_CLAN_POPUP_TAB_CHAT' : localSocial.joinedClubId === detail.id ? 'TID_CLAN_POPUP_TITLE' : 'TID_CLAN_INFO_TITLE' : 'TID_CLAN_JOIN_POPUP_TITLE'));
    const loading = this.pendingSelector || this.pendingCreation ? '<div class="asset-loading" role="status"><div><h2>LOADING</h2><span class="asset-loading-spinner"></span><button class="blue-button" data-action="club-selector-cancel">BACK</button></div></div>' : '';
    this.root.innerHTML = this.assets.backdrop() + content + header + (this.notice ? this.noticeMarkup() : '') + loading;
    if (this.creating || detail) this.root.querySelector('[data-native-path="screen_header/button_back"]')?.setAttribute('data-action', 'club-browse');
    if (this.pendingSelector || this.pendingCreation) {
      for (const child of this.root.children) if (!child.classList.contains('asset-loading')) child.setAttribute('inert', '');
      this.root.querySelector<HTMLElement>('[data-action="club-selector-cancel"]')?.focus({ preventScroll: true });
    } else if (this.notice) {
      for (const child of this.root.children) if (!child.classList.contains('native-club-notice')) child.setAttribute('inert', '');
      this.root.querySelector<HTMLElement>('[data-action="club-notice-close"]')?.focus({ preventScroll: true });
    } else if (selection) {
      const input = this.root.querySelector<HTMLInputElement>(`#${inputId}`);
      input?.focus({ preventScroll: true }); input?.setSelectionRange(...selection);
    } else if (focusAction) {
      [...this.root.querySelectorAll<HTMLElement>('[data-action]')].find(e => e.dataset.action === focusAction)?.focus({ preventScroll: true });
    }
    this.familyPopover.render();
  }
  private clubResultsMarkup() {
    return nativeClubRecommendations(this.assets, localSocial.searchClubs(this.query), localSocial.joinedClubId);
  }
  private createMarkup(scale: number) {
    const native = this.assets.club!, root = 'band_settings', p = root + '/', { width, height } = viewport();
    const state: ReturnType<NativeAssets['state']> & NativeState = this.assets.state(native, root);
    state.frames.set(p + 'save_button', 'create');
    state.text.set(p + 'save_button/txt', text(this.assets, 'TID_CLAN_CREATE_BUTTON'));
    const entries = native.describe(root, 5);
    for (const entry of entries) if (entry.path.includes('/save_button/cost/') && native.data.texts[entry.id]) state.text.set(entry.path, 'FREE');
    state.text.set(p + 'type_txt', text(this.assets, VALUES.typeKeys[this.draft.type]));
    state.text.set(p + 'min_trophies_txt', String(VALUES.trophies[this.draft.trophy]));
    const country = this.assets.clubSelectors?.data.countries.find(row => row.name === this.country);
    state.text.set(p + 'country_txt', country ? `${country.displayName} (${country.name})` : '—');
    state.frames.set(p + 'button_family_toggle', this.draft.family ? 'active' : 'inactive');
    state.text.set(p + 'button_family_toggle/text_on', text(this.assets, 'TID_SETTINGS_ON'));
    state.text.set(p + 'button_family_toggle/text_off', text(this.assets, 'TID_SETTINGS_OFF'));
    for (const key of ['badge_button', 'country_button']) state.text.set(p + key + '/txt', text(this.assets, 'TID_CLAN_INFO_SELECT_BADGE'));
    for (const [path, action] of [['save_button', 'club-submit'], ['type_left_button', 'club-type:-1'], ['type_right_button', 'club-type:1'], ['min_trophies_left_button', 'club-trophy:-1'], ['min_trophies_right_button', 'club-trophy:1'], ['button_family_toggle', 'club-family'], ['button_info', 'club-family-info'], ['badge_button', 'club-badge'], ['country_button', 'club-country']] as const) state.actions.set(p + path, action);
    state.fragments = new Map();
    if (this.badge) {
      const source = this.assets.clubSelectors;
      const badge = source?.data.badges.find(row => row.name === this.badge);
      if (!source || !badge) throw new Error('Selected Club badge is no longer in the source catalogue');
      state.fragments.set(p + 'badge', source.native.fragment(badge.export));
    }
    for (const [path, id, value, limit] of [['name_txt', 'club-name', this.draft.name, VALUES.nameLength], ['desc_txt', 'club-description', this.draft.description, VALUES.descriptionLength]] as const) {
      const field = native.data.texts[entries.find(e => e.path === p + path)!.id];
      const tag = id === 'club-description' ? 'textarea' : 'input';
      state.fragments.set(p + path, `<foreignObject x="${field.left}" y="${field.top}" width="${field.right - field.left}" height="${field.bottom - field.top}"><${tag} xmlns="http://www.w3.org/1999/xhtml" id="${id}" class="native-club-input" aria-label="${escape(text(this.assets, id === 'club-name' ? 'TID_CLAN_INFO_NAME' : 'TID_CLAN_INFO_DESC'))}" maxlength="${limit}" autocomplete="off" spellcheck="false" style="font-size:${field.font_size}px"${tag === 'input' ? ` value="${escape(value)}"/>` : `>${escape(value)}</textarea>`}</foreignObject>`);
    }
    return native.renderViewport(width, height, [{ name: root, x: width / 2, y: 0, scale }], state);
  }
  private noticeMarkup() {
    const root = 'popup_generic', { width, height } = viewport(), state: NativeState = this.assets.state(this.assets.ui, root);
    for (const key of ['button_no', 'button_yes', 'button_negative']) state.hidden!.add(root + '/' + key);
    state.text!.set(root + '/title_txt', text(this.assets, 'TID_CLAN_INTRO_HEADER'));
    state.text!.set(root + '/txt', this.notice!); state.text!.set(root + '/button_ok/txt', 'OK');
    state.actions!.set(root + '/button_ok', 'club-notice-close'); state.actions!.set(root + '/button_close', 'club-notice-close');
    return `<div class="native-club-notice" role="alertdialog" aria-modal="true" aria-label="${escape(this.notice!)}">${this.assets.ui.renderViewport(width, height, [{ name: root, x: width / 2, y: height / 2 }], state)}</div>`;
  }
  dispose() { ++this.selectorGeneration; this.familyPopover.dispose(); this.pendingSelector = null; this.pendingCreation = false; this.selector?.dispose(); this.selector = null; this.selectorElement = null; this.abort.abort(); this.root.replaceChildren(); }
}
