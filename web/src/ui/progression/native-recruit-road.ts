import { NativeAssets, viewport } from '../shell/native-assets';
import { type NativeState } from '../core/native';
import { fameIconPlacement, fameTier, localRecruitRoadSnapshot, type RecruitRoadAssets } from './recruit-road-data';
import { updateNativeScene } from '../core/native-scene-update';
import type { ProfileStore } from '../../platform/profile/profile';

const SCENE = { center: 'recruit_road_center', header: 'recruit_road_screen_header', title: 'recruit_road_hud_top_left', panel: 'fame_panel',
  information: { road: 'recruit_road_info_screen_center', fame: 'fame_info_screen_center' }, milliseconds: 1000, authoredWidth: 1024 } as const;

export class RecruitRoadView {
  private readonly abort = new AbortController();
  private readonly source: RecruitRoadAssets;
  private readonly snapshot;
  private info: keyof typeof SCENE.information | null = null;
  private infoBorn = 0;
  private frame = -1;
  private animation = 0;
  private focusAction: string | null = null;
  constructor(private readonly root: HTMLElement, private readonly assets: NativeAssets, store: ProfileStore, private readonly sound: (name: string) => void) {
    if (!assets.recruitRoad || !assets.trophyWorld) throw new Error('Recruitment assets have not loaded');
    this.source = assets.recruitRoad; this.snapshot = localRecruitRoadSnapshot(assets.game, store.value.progression, assets.trophyWorld.data.milestones);
    root.addEventListener('click', this.click, { signal: this.abort.signal });
    this.render();
  }
  private text(key: string) {
    const text = this.assets.texts[key]; if (!text) throw new Error(`Recruitment text is unresolved: ${key}`);
    return text.replaceAll('\\n', '\n');
  }
  private click = (event: MouseEvent) => {
    const action = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
    if (!action?.startsWith('recruit-')) return;
    event.preventDefault(); event.stopPropagation(); this.sound('ButtonClick2');
    if (action === 'recruit-info-close') { this.back(); return; }
    if (action !== 'recruit-info' && action !== 'recruit-fame-info') return;
    this.focusAction = action; this.info = action === 'recruit-info' ? 'road' : 'fame'; this.infoBorn = performance.now(); this.frame = -1;
    this.render(); this.sound('sfx_brawl_club_league_new_season_jingle_01'); this.drawInfo();
    this.root.querySelector<HTMLElement>('[data-action=recruit-info-close]')?.focus({ preventScroll: true });
  };
  back() {
    if (!this.info) return false;
    this.info = null; cancelAnimationFrame(this.animation); this.animation = 0; this.render();
    if (this.focusAction) [...this.root.querySelectorAll<HTMLElement>('[data-action]')].find(n => n.dataset.action === this.focusAction)?.focus({ preventScroll: true });
    return true;
  }
  private panelState(): NativeState {
    const { native, data } = this.source, name = SCENE.panel, state: NativeState = this.assets.state(native, name), tier = fameTier(this.snapshot.fame, data);
    state.text!.set(name + '/fame_tier_title', this.text(this.snapshot.fame < 1 ? 'TID_FAME_LOCKED_TITLE' : tier.row.TID));
    state.text!.set(name + '/progress_bar/value_txt', `${tier.progress}/${tier.cost}`);
    state.hidden!.add(name + (this.snapshot.fame < 1 ? '/progress_bar' : '/TID_FAME_PANEL_UNLOCK_INFO'));
    state.actions!.set(name + '/button_info', 'recruit-fame-info');
    const bar = native.describe(name, 3).find(e => e.path === name + '/progress_bar/bar')!;
    state.frames!.set(bar.path, Math.trunc((native.data.clips[bar.id].frames.length - 1) * tier.progress / tier.cost));
    const placeholder = native.describe(name, 1).find(e => e.path === name + '/fame_big_tier_ph')!;
    const placement = fameIconPlacement(native, tier.row.IconStarsExportName);
    state.transforms!.set(placeholder.path, [1, 0, 0, 1, placement.x, placement.y]);
    state.fragments = new Map([[placeholder.path, `<g transform="scale(${placement.scaleX} ${placement.scaleY})">${native.fragment(tier.row.IconStarsExportName)}</g>`]]);
    return state;
  }
  render() {
    if (this.abort.signal.aborted) return;
    const { width, height } = viewport(), { native } = this.source;
    const center = this.assets.state(native, SCENE.center); center.hidden.add(SCENE.center + '/scroll_area');
    const header = this.assets.state(native, SCENE.header);
    for (const name of ['recruit_road_tutorial_bubble', 'recruit_road_help_tutorial_bubble', 'chromatic_shop_help_tutorial_bubble']) header.hidden.add(SCENE.header + '/' + name);
    header.actions.set(SCENE.header + '/button_back', 'close'); header.actions.set(SCENE.header + '/help_button', 'recruit-info');
    const headClip = native.data.clips[native.data.exports[SCENE.header]];
    for (const [child, matrix] of headClip.frames[0]) {
      const leaf = headClip.names[child], original = native.data.matrices[matrix];
      if (leaf === 'button_back') header.transforms.set(SCENE.header + '/' + leaf, [...original.slice(0, 4), original[4] + (SCENE.authoredWidth - width) / 2, original[5]] as [number, number, number, number, number, number]);
      if (leaf === 'help_button') header.transforms.set(SCENE.header + '/' + leaf, [...original.slice(0, 4), original[4] + (width - SCENE.authoredWidth) / 2, original[5]] as [number, number, number, number, number, number]);
      if (leaf === 'header_bgr') header.transforms.set(SCENE.header + '/' + leaf, [original[0] * width / SCENE.authoredWidth, original[1], original[2], original[3], original[4], original[5]]);
    }
    const region = native.describe(SCENE.center, 1).find(e => e.path.endsWith('/scroll_area'))!, field = native.data.texts[region.id];
    const centerClip = native.data.clips[native.data.exports[SCENE.center]], index = centerClip.names.indexOf('scroll_area');
    const matrix = native.data.matrices[centerClip.frames[0].find(e => e[0] === index)![1]];
    const panelY = height / 2 + matrix[3] * (field.top + field.bottom) / 2 + matrix[5];
    this.root.innerHTML = `<div class="native-recruit-stage">${native.renderViewport(width, height, [{ name: SCENE.center, x: width / 2, y: height / 2 }], center)}${native.renderViewport(width, height, [{ name: SCENE.panel, x: width / 2, y: panelY }], this.panelState())}</div>`
      + `<div class="native-recruit-header">${native.renderViewport(width, height, [{ name: SCENE.title, x: 0, y: 0 }], this.assets.state(native, SCENE.title))}${native.renderViewport(width, height, [{ name: SCENE.header, x: width / 2, y: 0 }], header)}</div>`
      + (this.info ? '<div class="native-recruit-info"><div class="native-recruit-info-art"></div></div>' : '');
    if (this.info) { this.frame = -1; this.drawInfo(); }
  }
  private drawInfo = () => {
    cancelAnimationFrame(this.animation); this.animation = 0;
    if (!this.info || this.abort.signal.aborted) return;
    const { width, height } = viewport(), { native } = this.source, name = SCENE.information[this.info], clip = native.data.clips[native.data.exports[name]];
    const frame = Math.min(clip.frames.length - 1, Math.floor((performance.now() - this.infoBorn) * clip.fps / SCENE.milliseconds));
    if (frame !== this.frame) {
      this.frame = frame; const state = this.assets.state(native, name); state.frames.set(name, frame); state.actions.set(name + '/ok_button', 'recruit-info-close');
      const host = this.root.querySelector<HTMLElement>('.native-recruit-info-art');
      if (host) updateNativeScene(host, native.renderViewport(width, height, [{ name, x: width / 2, y: height / 2 }], state, 'recruit-info-'));
    }
    if (frame < clip.frames.length - 1) this.animation = requestAnimationFrame(this.drawInfo);
  };
  dispose() { cancelAnimationFrame(this.animation); this.abort.abort(); }
}
