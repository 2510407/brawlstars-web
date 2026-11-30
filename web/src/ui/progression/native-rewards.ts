import type { RewardReceipt } from '../../platform/progression/progression';
import { NativeUI, type NativeState } from '../core/native';
import { type NativeAssets, viewport } from '../shell/native-assets';
import type { NativeRewardResource } from '../../platform/data/native-delivery';

export const REWARD_BUILD = {
  version: '70.647.1',
  sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  sceneSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  coinThresholds: [25, 50, 100, 300], gemThresholds: [4, 6, 9],
  creditsFrames: [{ frame: 0, max: 50 }, { frame: 1, max: 2000 }, { frame: 2, max: -1 }],
  roots: { Coins: 'gatcha_screen_gold_drop', Diamonds: 'gatcha_screen_gem_drop', PowerPoints: 'gatcha_screen_generic_power_points_drop', Credits: 'gatcha_screen_recruit_token_drop', Bling: 'gatcha_screen_cosmetic_coins_drop', TokenDoubler: 'gatcha_screen_coindoubler' },
  sounds: { Coins: 'Emit_coins', Diamonds: 'Emit_gems', Credits: 'Emit_tickets', Bling: 'Emit_bling' },
} as const;
const PRESENTATION = { milliseconds: 1000, sampleRate: 60 } as const;
export interface RewardPresentationData { build: { sha: string; version: string }; sceneSha256: string; creditsFrames: { frame: number; max: number | null }[] }
export type RewardPresentationReceipt = Omit<RewardReceipt, 'currency'> & { currency: NativeRewardResource; bonus?: boolean };
export function validateRewardPresentation(data: RewardPresentationData, native: NativeUI, build: string) {
  if (build !== REWARD_BUILD.sha || data?.build?.sha !== build || data.build.version !== REWARD_BUILD.version || data.sceneSha256 !== REWARD_BUILD.sceneSha256 || native.data.source.sourceSha256 !== REWARD_BUILD.sceneSha256) throw new Error('Reward presentation belongs to a different APK build');
  if (JSON.stringify(data.creditsFrames) !== JSON.stringify(REWARD_BUILD.creditsFrames)) throw new Error('Reward credit frame thresholds are invalid');
  for (const root of [...Object.entries(REWARD_BUILD.roots).filter(([key]) => key !== 'TokenDoubler').map(([, root]) => root), 'gatcha_screen_hud_noBox']) {
    const id = native.data.exports[root], clip = native.data.clips[id];
    if (!clip || clip.frames.length < 1 || clip.fps <= 0) throw new Error(`Reward graph is incomplete: ${root}`);
    if (root === 'gatcha_screen_hud_noBox') continue;
    const paths = new Set(native.describe(root, 8).map(entry => entry.path));
    for (const leaf of root === REWARD_BUILD.roots.PowerPoints ? ['rarity_bg', 'power_count/description_txt', 'title/description_txt', 'progress_bar/value_txt'] : ['icon_animation', 'icon_animation/txt', 'description_txt/txt']) if (!paths.has(`${root}/${leaf}`)) throw new Error(`Reward graph binding is incomplete: ${root}/${leaf}`);
  }
  const points = native.data.clips[native.data.exports[REWARD_BUILD.roots.PowerPoints]];
  for (const label of ['points_appear', 'resource_bar_appear']) if (!Number.isSafeInteger(points.labels[label])) throw new Error(`Reward event is missing: ${label}`);
}
export function validateDoublerPresentation(native: NativeUI, build: string) {
  if (build !== REWARD_BUILD.sha || native.data.source.sourceSha256 !== REWARD_BUILD.sceneSha256 || native.data.source.unresolved.length) throw new Error('Doubler presentation belongs to a different APK build');
  const root = REWARD_BUILD.roots.TokenDoubler, paths = new Set(native.describe(root, 8).map(entry => entry.path));
  for (const leaf of ['doubler_animation/txt', 'description_txt/txt', 'description_txt/bonus_txt', 'yoken_info/desc_txt']) if (!paths.has(`${root}/${leaf}`)) throw new Error(`Doubler graph binding is incomplete: ${root}/${leaf}`);
}
function rewardNative(assets: NativeAssets, currency: NativeRewardResource) {
  const native = currency === 'TokenDoubler' ? assets.rewards?.doubler : assets.rewards?.native;
  if (!native) throw new Error('Reward presentation has not loaded');
  return native;
}
export function rewardVariant(currency: NativeRewardResource, amount: number, data: RewardPresentationData) {
  if (currency === 'Coins') return REWARD_BUILD.coinThresholds.filter(n => amount >= n).length;
  if (currency === 'Diamonds') return REWARD_BUILD.gemThresholds.filter(n => amount >= n).length;
  if (currency === 'Credits') return data.creditsFrames.find(r => r.max === -1 || r.max !== null && amount <= r.max)?.frame ?? data.creditsFrames[0].frame;
  return 0;
}

export function rewardTimeline(native: NativeUI, root: string, seconds: number, fixed: Map<string, number>) {
  const frames = new Map<string, number>();
  const walk = (id: number, path: string, born: number, stack: Set<number>) => {
    const clip = native.data.clips[id]; if (!clip || stack.has(id)) return;
    if (!Number.isFinite(clip.fps) || clip.fps <= 0) throw new Error(`Reward timeline is invalid: ${path}`);
    const override = fixed.get(path), frame = override ?? Math.min(clip.frames.length - 1, Math.max(0, Math.floor((seconds - born) * clip.fps)));
    if (!clip.frames[frame]) throw new Error(`Reward frame is unresolved: ${path} [${frame}]`);
    frames.set(path, frame); const next = new Set(stack).add(id), seen = new Set<number>();
    for (const [child] of clip.frames[frame]) {
      if (seen.has(child)) continue; seen.add(child);
      let first = frame;
      if (override === undefined) while (first > 0 && clip.frames[first - 1].some(e => e[0] === child)) first--;
      const childBorn = override === undefined ? born + first / clip.fps : born;
      walk(clip.children[child], `${path}/${clip.names[child] || `@${child}`}`, childBorn, next);
    }
  };
  walk(native.data.exports[root], root, 0, new Set()); return frames;
}
export function nativeRewardFrame(assets: NativeAssets, receipt: RewardPresentationReceipt, seconds: number) {
  if (!assets.rewards) throw new Error('Reward presentation has not loaded');
  const { data } = assets.rewards, native = rewardNative(assets, receipt.currency), { width, height } = viewport(), root = REWARD_BUILD.roots[receipt.currency];
  if (receipt.currency === 'TokenDoubler') {
    const state = assets.state(native, root); state.frames = rewardTimeline(native, root, seconds, new Map());
    for (const [leaf, key] of [['description_txt/txt', 'TID_GATCHA_SCREEN_COIN_DOUBLER_HEADER'], ['yoken_info/desc_txt', 'TID_GATCHA_SCREEN_COIN_DOUBLER_DESC'], ['doubler_animation/txt', 'TID_GATCHA_SCREEN_COIN_DOUBLER_VALUE']] as const) {
      const value = assets.texts[key]; if (value === undefined) throw new Error(`Reward localization is missing: ${key}`);
      state.text.set(`${root}/${leaf}`, value.replaceAll('<AMOUNT>', String(receipt.amount)));
    }
    if (receipt.bonus) {
      const value = assets.texts.TID_GATCHA_SCREEN_TICKET_DROP_BONUS;
      if (value === undefined) throw new Error('Doubler bonus localization is missing');
      state.text.set(`${root}/description_txt/bonus_txt`, value);
    }
    return native.renderViewport(width, height, [{ name: root, x: width / 2, y: height / 2 }], state);
  }
  const variant = rewardVariant(receipt.currency, receipt.amount, data), isPower = receipt.currency === 'PowerPoints';
  const fixed = new Map([[`${root}/${isPower ? 'rarity_bg' : 'icon_animation'}`, variant]]);
  const state: NativeState = assets.state(native, root); state.frames = rewardTimeline(native, root, seconds, fixed);
  const title = receipt.currency === 'PowerPoints' ? 'GENERIC_POWER_POINTS' : receipt.currency === 'Coins' ? 'GOLD' : receipt.currency === 'Diamonds' ? 'GEM' : receipt.currency === 'Credits' ? 'RECRUIT_TOKEN' : 'BLING';
  const key = `TID_GATCHA_SCREEN_${title}_DROP_TITLE`, label = assets.texts[key];
  if (label === undefined) throw new Error(`Reward localization is missing: ${key}`);
  if (isPower) {
    state.text!.set(`${root}/title/description_txt`, label);
    state.text!.set(`${root}/power_count/description_txt`, assets.texts.TID_GATCHA_SCREEN_GENERIC_POWER_POINTS_DROP_VALUE.replace('<VALUE>', String(receipt.amount)));
    state.text!.set(`${root}/progress_bar/value_txt`, String(receipt.after));
    for (const leaf of ['progress_bar/progress_bar', 'progress_bar/levelup_txt_clip', 'spawn_area', 'extra_drops']) state.hidden!.add(`${root}/${leaf}`);
  } else {
    state.text!.set(`${root}/description_txt/txt`, label);
    state.text!.set(`${root}/icon_animation/txt`, `x ${receipt.amount}`);
    const description = assets.texts[`TID_GATCHA_SCREEN_${title}_DROP_DESC`];
    if (description !== undefined) state.text!.set(`${root}/yoken_info/desc_txt`, description);
  }
  return native.renderViewport(width, height, [{ name: root, x: width / 2, y: height / 2 }], state);
}

export function nativeRewardBackdrop(assets: NativeAssets) {
  const native = assets.rewards!.native, { width, height } = viewport(), root = 'gatcha_screen_hud_noBox', state = assets.state(native, root);
  for (const leaf of ['bigbox_counter', 'summary_items', 'items_remain_txt']) state.hidden.add(`${root}/${leaf}`);
  return assets.backdrop() + native.renderViewport(width, height, [{ name: root, x: width / 2, y: height / 2 }], state);
}

export class RewardView {
  private readonly abort = new AbortController();
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private request = 0;
  private elapsed = 0;
  private previous: number | null = null;
  private sampled = -1;
  private readonly duration: number;
  private readonly fired = new Set<string>();
  constructor(private readonly host: HTMLElement, private readonly assets: NativeAssets, readonly receipt: RewardPresentationReceipt, private readonly sound: (name: string) => void = () => {}) {
    const native = rewardNative(assets, receipt.currency);
    const span = (id: number, stack = new Set<number>()): number => {
      const clip = native.data.clips[id]; if (!clip || stack.has(id)) return 0;
      return clip.frames.length / clip.fps + Math.max(0, ...clip.children.map(child => span(child, new Set(stack).add(id))));
    };
    this.duration = span(native.data.exports[REWARD_BUILD.roots[receipt.currency]]) * PRESENTATION.milliseconds;
    document.addEventListener('visibilitychange', () => { this.previous = null; }, { signal: this.abort.signal });
    this.reduced.addEventListener('change', () => { cancelAnimationFrame(this.request); this.previous = null; this.render(); this.request = requestAnimationFrame(this.tick); }, { signal: this.abort.signal });
    this.render(); this.cues(); this.request = requestAnimationFrame(this.tick);
  }
  render() { this.host.innerHTML = nativeRewardFrame(this.assets, this.receipt, (this.reduced.matches ? this.duration : this.elapsed) / PRESENTATION.milliseconds); }
  private cues() {
    const emit = (name: string) => { if (!this.fired.has(name)) { this.fired.add(name); this.sound(name); } };
    if (this.receipt.currency === 'TokenDoubler') return;
    if (this.receipt.currency !== 'PowerPoints') { emit(REWARD_BUILD.sounds[this.receipt.currency]); return; }
    const native = this.assets.rewards!.native, clip = native.data.clips[native.data.exports[REWARD_BUILD.roots.PowerPoints]];
    for (const [label, name] of [['points_appear', 'Get_powerpoints_accent'], ['resource_bar_appear', 'Get_powerpoints_accent_2']]) if (this.elapsed >= clip.labels[label] / clip.fps * PRESENTATION.milliseconds) emit(name);
  }
  private tick = (now: number) => {
    if (!document.hidden && !this.reduced.matches) {
      if (this.previous !== null) this.elapsed += now - this.previous;
      this.cues();
      const sample = Math.floor(this.elapsed * PRESENTATION.sampleRate / PRESENTATION.milliseconds);
      if (sample !== this.sampled) { this.sampled = sample; this.render(); }
    }
    this.previous = document.hidden ? null : now;
    if (this.elapsed < this.duration && !this.reduced.matches) this.request = requestAnimationFrame(this.tick);
  };
  dispose() { cancelAnimationFrame(this.request); this.abort.abort(); }
}
