import { NativeUI, type NativeData, type NativeState } from '../core/native';
import { NativeMotionPlayer } from '../core/native-motion';
import { viewport } from '../shell/native-assets';
import { passHeaderSide, passRootPosition } from './pass-screen-layout';
import { PASS_REFERENCE } from '../../platform/progression/pass-reference';
import { nativeAmountState } from '../core/native-amount';

export const PASS_SCREEN_BUILD = {
  source: 'b18637de41b817123ee3084770021aa9966f0dd007e02cc263dc7eec611487a2',
  graph: { path: '/assets/native/vault_pass_screen/ui.json', sha256: 'f88fbad292c38f4767e89cae9b1ff3a72337b4685fd444fafcf409fc53cf8cd6' },
  roots: { center: 'vault_pass_center', header: 'vault_pass_screen_header', hud: 'vault_pass_hud_left' },
  ids: { vault_pass_center: 3314, vault_pass_screen_header: 3738, vault_pass_hud_left: 3816 },
  headerLabels: { in_vault_out_track: 0, idle_vault: 8, out_vault_in_track: 12, idle_track: 20 },
  backgroundReference: { width: 1024, height: 576 },
} as const;
const VIEW = { headerY: 0,
  localNotice: 'Season progress' } as const;
export type PassScreenTab = 'track' | 'vault';
const CENTER = PASS_SCREEN_BUILD.roots.center, HEADER = PASS_SCREEN_BUILD.roots.header, HUD = PASS_SCREEN_BUILD.roots.hud;
const ANIMATION = `${HEADER}/header_anim`;

export function validatePassScreen(data: NativeData) {
  if (data.source.sourceSha256 !== PASS_SCREEN_BUILD.source || data.source.unresolved.length) throw new Error('Pass screen source build changed');
  const native = new NativeUI(data);
  for (const [name, id] of Object.entries(PASS_SCREEN_BUILD.ids)) if (data.exports[name] !== id || !data.clips[id]) throw new Error(`Pass export changed: ${name}`);
  const entries = native.describe(HEADER, 4);
  for (const path of ['button_back', 'button_home', 'header_bgr', 'header_anim', 'header_anim/vault/button_info', 'header_anim/vault/TID_VAULT_PASS_VAULT']) {
    if (!entries.some(entry => entry.path === `${HEADER}/${path}`)) throw new Error(`Pass binding missing: ${path}`);
  }
  const animation = entries.find(entry => entry.path === ANIMATION)!;
  for (const [label, frame] of Object.entries(PASS_SCREEN_BUILD.headerLabels)) if (data.clips[animation.id].labels[label] !== frame) throw new Error(`Pass timeline changed: ${label}`);
  if (!native.describe(HUD, 1).some(entry => entry.path === `${HUD}/open_vault_button`)) throw new Error('Pass Vault navigation is missing');
  return native;
}

export function passScreenMarkup(native: NativeUI, texts: Record<string, string>, view: { width: number; height: number }, tab: PassScreenTab, animate = false, reference = PASS_REFERENCE, rewards?: NativeUI) {
  const state: Required<Pick<NativeState, 'hidden' | 'frames' | 'text' | 'actions' | 'transforms' | 'loops' | 'fragments'>> = {
    hidden: new Set(), frames: new Map(), text: new Map(), actions: new Map(), transforms: new Map(), loops: new Map(), fragments: new Map(),
  };
  const keep = (root: string, allowed: string[]) => {
    const clip = native.data.clips[native.data.exports[root]];
    clip.children.forEach((_, index) => {
      const name = clip.names[index] || `@${index}`;
      if (!allowed.includes(name)) state.hidden.add(`${root}/${name}`);
    });
  };
  const placement = (root: string, name: string) => {
    const clip = native.data.clips[native.data.exports[root]];
    const child = clip.names.indexOf(name), entry = clip.frames[0].find(([index]) => index === child);
    if (child < 0 || !entry) throw new Error(`Pass placement missing: ${root}/${name}`);
    return { id: clip.children[child], matrix: native.data.matrices[entry[1]] };
  };
  keep(CENTER, ['center_bg_top', 'center_bg_bottom', 'bg_pattern', ...(tab === 'track' ? ['head', 'tier_1', 'tier_2', 'tier_3'] : [])]);
  keep(HUD, ['open_vault_button', 'vault_panels', 'activate_image', 'button_purchase']);
  state.text.set(`${HUD}/button_purchase/txt`, texts.TID_GET ?? 'GET');
  for (const name of ['center_bg_top', 'center_bg_bottom']) {
    const { id, matrix } = placement(CENTER, name), box = native.sourceBounds(id);
    const width = box[2] - box[0], height = box[3] - box[1], f = Math.fround;
    if (width <= 0 || height <= 0 || matrix[1] || matrix[2]) throw new Error('Pass background geometry changed');
    const targetWidth = f(f(width * Math.abs(matrix[0])) + f(view.width - PASS_SCREEN_BUILD.backgroundReference.width));
    const targetHeight = f(f(height * Math.abs(matrix[3])) + f(f(view.height - PASS_SCREEN_BUILD.backgroundReference.height) * .5));
    state.transforms.set(`${CENTER}/${name}`, [f(targetWidth / width) * Math.sign(matrix[0]), 0, 0, f(targetHeight / height) * Math.sign(matrix[3]), matrix[4], matrix[5]]);
  }
  for (const name of ['header_gem_resource', 'header_power_points_resource', 'header_craft_resource', 'header_cosmetic_coins_resource']) state.hidden.add(`${ANIMATION}/track/${name}`);
  state.hidden.add(`${ANIMATION}/vault/key_resources`);
  const track = `${ANIMATION}/track`;
  state.text.set(`${track}/season_txt`, `${texts.TID_COMPETITIVE_QUARTER_START_SEASON} ${reference.season}`);
  state.text.set(`${track}/season_timer/timer_txt`, reference.remaining);
  state.text.set(`${track}/tier_progress_bar/progress_txt`, `${reference.progress}/${reference.required}`);
  state.text.set(`${track}/tier_progress_bar/tier_number_txt`, String(reference.nextTier));
  for (const name of ['tail_reward', 'icon_key', 'icon_random_reward', 'icon_big_box']) state.hidden.add(`${track}/tier_progress_bar/${name}`);
  for (const item of reference.rewards) {
    const tier = `${CENTER}/tier_${item.tier}`;
    state.text.set(`${tier}/tier_number_txt`, String(item.tier));
    state.frames.set(`${tier}/tier_progress`, 'complete');
    state.frames.set(`${tier}/reward_small`, 'collect');
    for (const name of ['reward_big', 'reward_plus', 'tier_0_node']) state.hidden.add(`${tier}/${name}`);
    for (const [slot, reward] of [['reward_medium', item.upper], ['reward_small', item.lower]] as const) {
      const path = `${tier}/${slot}/reward_item`;
      state.text.set(`${path}/title_txt`, reward.amount ? String(reward.amount) : texts.TID_RANDOM_REWARD ?? '');
      state.hidden.add(`${path}/brawler_name_txt`);
      state.hidden.add(`${tier}/${slot}/notification`);
      if (rewards) {
        const root = reward.export;
        const iconState = nativeAmountState(rewards, root, reward.amount);
        iconState.text!.set(`${root}/title_txt`, texts.TID_MEGA_BOX ?? 'MEGABOX');
        state.hidden.add(`${path}/title_txt`);
        state.fragments.set(path, rewards.fragment(root, iconState));
      }
    }
  }

  const title = texts.TID_VAULT_PASS_VAULT;
  if (!title?.trim()) throw new Error('Vault header localization is missing');
  state.text.set(`${ANIMATION}/vault/TID_VAULT_PASS_VAULT`, title);
  state.actions.set(`${HEADER}/button_back`, 'close');
  state.actions.set(`${HEADER}/button_home`, 'lobby');
  state.actions.set(`${HUD}/open_vault_button`, 'pass-vault-toggle');
  if (tab === 'vault') state.actions.set(`${ANIMATION}/vault/button_info`, 'pass-information');
  state.frames.set(`${HUD}/open_vault_button`, tab === 'vault' ? 'close' : 'open');
  if (animate) state.loops.set(ANIMATION, tab === 'vault'
    ? { first: 0, last: 8, once: true } : { first: 12, last: 20, once: true });
  else state.frames.set(ANIMATION, tab === 'vault' ? 'idle_vault' : 'idle_track');
  const header = native.data.clips[native.data.exports[HEADER]];
  const authored = (name: string) => native.data.matrices[header.frames[0].find(([index]) => header.names[index] === name)![1]];
  const back = authored('button_back'), home = authored('button_home'), background = authored('header_bgr');
  state.transforms.set(`${HEADER}/button_back`, [back[0], back[1], back[2], back[3], ...passHeaderSide(view.width, back[4], back[5], 'left')]);
  state.transforms.set(`${HEADER}/button_home`, [home[0], home[1], home[2], home[3], ...passHeaderSide(view.width, home[4], home[5], 'right')]);
  const backgroundId = header.children[header.names.indexOf('header_bgr')];
  const bounds = native.sourceBounds(backgroundId), width = bounds[2] - bounds[0];
  if (!(width > 0)) throw new Error('Pass header background geometry is empty');
  state.transforms.set(`${HEADER}/header_bgr`, [Math.fround(view.width / width), background[1], background[2], background[3], background[4], background[5]]);
  const center = passRootPosition(view.width, view.height, 1), hud = passRootPosition(view.width, view.height, 5);
  return native.renderViewport(view.width, view.height, [
    { name: CENTER, x: center[0], y: center[1] },
    { name: HUD, x: hud[0], y: hud[1] },
    { name: HEADER, x: Math.fround(view.width * .5), y: VIEW.headerY },
  ], state, 'pass-screen-');
}

export async function preparePassScreenArtwork(native: NativeUI, texts: Record<string, string>) {
  const paths = new Set<string>();
  const view = viewport();
  for (const tab of ['track', 'vault'] as const) {
    const svg = passScreenMarkup(native, texts, view, tab);
    for (const [, path] of svg.matchAll(/\bhref="(\/assets\/[^"#]+)"/g)) {
      if (!path.startsWith('/assets/native/vault_pass_screen/')) throw new Error('Pass artwork escaped its source package');
      paths.add(path);
    }
  }
  if (!paths.size) throw new Error('Pass screen artwork is empty');
  await Promise.all([...paths].map(path => new Promise<void>((resolve, reject) => {
    const image = new Image(); image.onload = () => resolve(); image.onerror = () => reject(new Error(`Pass artwork failed to load: ${path}`)); image.src = path;
  })));
}

export class NativePassScreenView {
  private tab: PassScreenTab = 'track';
  private animate = false;
  private motion: NativeMotionPlayer | null = null;
  private readonly abort = new AbortController();
  private ownerToken = {};
  get informationToken(): object | null { return this.tab === 'vault' && !this.abort.signal.aborted ? this.ownerToken : null; }
  constructor(private readonly root: HTMLElement, private readonly native: NativeUI, private readonly texts: Record<string, string>, private readonly sound: (name: string) => void, private readonly rewards?: NativeUI) {
    root.dataset.passStatus = 'native-source';
    root.setAttribute('aria-label', texts.TID_BRAWL_PASS_POPUP_TITLE ?? 'BRAWL PASS');
    root.addEventListener('click', event => {
      if (!(event.target instanceof Element) || event.target.closest('[data-action]')?.getAttribute('data-action') !== 'pass-vault-toggle') return;
      event.stopPropagation(); this.change(this.tab === 'track' ? 'vault' : 'track');
      this.sound('ButtonClick2');
    }, { signal: this.abort.signal });
    this.render(); this.motion = new NativeMotionPlayer(root, true);
  }
  private change(tab: PassScreenTab) {
    this.motion?.dispose(); this.motion = null;
    this.ownerToken = {}; this.tab = tab; this.animate = true; this.render();
    this.motion = new NativeMotionPlayer(this.root, true);
    this.root.querySelector<SVGElement>('[data-action="pass-vault-toggle"]')?.focus({ preventScroll: true });
  }
  back() { if (this.tab !== 'vault') return false; this.change('track'); return true; }
  focusInformation() { this.root.querySelector<SVGElement>('[data-action="pass-information"]')?.focus({ preventScroll: true }); }
  render() {
    if (this.abort.signal.aborted) return;
    const active = this.root.contains(document.activeElement) ? (document.activeElement as HTMLElement)?.dataset.action : undefined;
    const view = viewport();
    this.root.style.setProperty('--ui-scale', String(view.scale)); this.root.dataset.passTab = this.tab;
    this.root.innerHTML = passScreenMarkup(this.native, this.texts, view, this.tab, this.animate, PASS_REFERENCE, this.rewards);
    if (active) [...this.root.querySelectorAll<SVGElement>('[data-action]')].find(node => node.dataset.action === active)?.focus({ preventScroll: true });
  }
  dispose() { this.motion?.dispose(); this.motion = null; this.abort.abort(); }
}
