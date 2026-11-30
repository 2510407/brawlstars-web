import type { GameData, Row } from '../../game/core/types';
import { NativeUI, type NativeData, type NativeState } from '../core/native';
import { NativeMotionPlayer } from '../core/native-motion';

export const CONTROL_BUILD = {
  version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  source: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  directory: '/assets/native/combat_controls/',
  chargeFrames: 200,
  displacement: 130,
} as const;
const ROOTS = ['virtuastick_move_bg', 'virtuastick_move_stick', 'virtuastick_attack_bg', 'virtuastick_attack_stick', 'virtuastick_ulti_bg', 'ulti_stick', 'button_ulti_skull', 'button_ulti_blue_skull'] as const;
const PATHS = { charge: 'ulti_stick/bar/bar', blue: 'ulti_stick/bar/ulti_blue_button/icon_ph', ready: 'ulti_stick/button_ulti/icon_ph' } as const;
const ICON_FIELDS = ['ButtonSWF', 'ButtonExportName', 'ButtonExportNameBlue'] as const;

export interface CombatControlData {
  build: GameData['build']; source: string; sourceSha256: string; graphSha256: string;
  bindings: Record<string, { skill: string; ready: string; charging: string; source: Row }>;
  exports: string[]; sprites: Record<string, { sha256: string; width: number; height: number }>;
}

async function acquire(path: string, expected?: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Combat controls: HTTP ${response.status} ${path}`);
  const raw = await response.arrayBuffer();
  if (expected) {
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', raw))].map(value => value.toString(16).padStart(2, '0')).join('');
    if (sha !== expected) throw new Error(`Combat control resource identity changed: ${path}`);
  }
  return raw;
}

export function controlChargeFrame(charge: number, count = CONTROL_BUILD.chargeFrames) {
  if (!Number.isFinite(charge) || charge < 0 || charge > 1 || !Number.isInteger(count) || count < 2) throw new Error('Combat control charge snapshot is invalid');
  return Math.trunc((count - 1) * charge);
}

export class CombatControlLibrary {
  private constructor(readonly native: NativeUI, readonly data: CombatControlData, private readonly urls: string[]) {}
  static async load(game: GameData) {
    const data = JSON.parse(new TextDecoder().decode(await acquire(CONTROL_BUILD.directory + 'data.json'))) as CombatControlData;
    if (game.build.version !== CONTROL_BUILD.version || game.build.sha !== CONTROL_BUILD.fingerprint || data.build.version !== game.build.version || data.build.sha !== game.build.sha || data.source !== 'assets/sc/ui.sc' || data.sourceSha256 !== CONTROL_BUILD.source || !/^[a-f0-9]{64}$/.test(data.graphSha256)) throw new Error('Combat controls belong to a different APK build');
    const graph = JSON.parse(new TextDecoder().decode(await acquire(CONTROL_BUILD.directory + 'ui.json', data.graphSha256))) as NativeData;
    if (graph.source.sourceSha256 !== CONTROL_BUILD.source || graph.source.unresolved.length || ROOTS.some(name => graph.exports[name] === undefined) || !graph.sprites || Object.keys(graph.shapes).some(key => !graph.sprites![Number(key)])) throw new Error('Combat control source graph is unresolved');
    const native = new NativeUI(graph);
    for (const brawler of game.roster) {
      const binding = data.bindings[brawler.id];
      if (!binding || binding.skill !== brawler.super.Name || ICON_FIELDS.some(field => binding.source[field] !== brawler.super[field]) || binding.ready !== (brawler.super.ButtonExportName || 'button_ulti_skull') || binding.charging !== (brawler.super.ButtonExportNameBlue || 'button_ulti_blue_skull') || brawler.skinConf?.Skills || graph.exports[binding.ready] === undefined || graph.exports[binding.charging] === undefined) throw new Error(`Combat control icon binding is unresolved: ${brawler.id}`);
    }
    const charge = native.describe('ulti_stick', 3).find(entry => entry.path === PATHS.charge);
    if (!charge || graph.clips[charge.id]?.frames.length !== CONTROL_BUILD.chargeFrames) throw new Error('Combat control charge timeline changed');
    for (const label of ['not_ready', 'ready', 'being_pressed']) if (graph.clips[graph.exports.ulti_stick].labels[label] === undefined) throw new Error(`Combat control state is missing: ${label}`);
    const urls = new Map<string, string>();
    try {
      const results = await Promise.allSettled(Object.entries(data.sprites).map(async ([path, entry]) => {
        if (!path.startsWith(CONTROL_BUILD.directory + 'shapes/') || !/^[a-f0-9]{64}$/.test(entry.sha256) || ![entry.width, entry.height].every(value => Number.isInteger(value) && value > 0)) throw new Error('Combat control raster metadata is invalid');
        const url = URL.createObjectURL(new Blob([await acquire(path, entry.sha256)], { type: 'image/webp' })); urls.set(path, url);
        const image = new Image(); image.src = url; await image.decode();
        if (image.naturalWidth !== entry.width || image.naturalHeight !== entry.height) throw new Error(`Combat control raster dimensions changed: ${path}`);
      }));
      const failure = results.find(result => result.status === 'rejected');
      if (failure?.status === 'rejected') throw failure.reason;
      for (const sprite of Object.values(graph.sprites ?? {})) for (const tile of sprite.tiles ?? [sprite]) {
        const url = tile.path && urls.get(tile.path);
        if (!url) throw new Error('Combat control raster is unresolved');
        tile.path = url;
      }
      return new CombatControlLibrary(native, data, [...urls.values()]);
    } catch (error) { for (const url of urls.values()) URL.revokeObjectURL(url); throw error; }
  }
  dispose() { for (const url of this.urls) URL.revokeObjectURL(url); this.urls.length = 0; }
}

function graphic(native: NativeUI, name: string, state: NativeState = {}, bounds = native.sourceBounds(native.data.exports[name])) {
  return native.render(bounds[2] - bounds[0], bounds[3] - bounds[1], [{ name, x: -bounds[0], y: -bounds[1] }], state);
}

function iconFragment(native: NativeUI, name: string) {
  const state: NativeState = { loops: new Map() };
  for (const entry of native.describe(name, 16)) {
    const clip = native.data.clips[entry.id];
    if (!clip || clip.frames.length < 2) continue;
    const layouts = new Set(clip.frames.map(frame => frame.map(element => element[0]).join(',')));
    state.loops!.set(entry.path, layouts.size > 1 ? { bake: true } : {});
  }
  return native.fragment(name, state);
}

export class CombatControlsView {
  private readonly button: HTMLButtonElement;
  private readonly body: HTMLElement;
  private readonly background: HTMLElement;
  private readonly motion: NativeMotionPlayer;
  private key = '';
  private disposed = false;
  constructor(root: HTMLElement, readonly library: CombatControlLibrary) {
    const native = library.native;
    for (const [kind, back, knob] of [['move', 'virtuastick_move_bg', 'virtuastick_move_stick'], ['aim', 'virtuastick_attack_bg', 'virtuastick_attack_stick']] as const) {
      const element = root.querySelector<HTMLElement>(`[data-stick="${kind}"]`);
      if (!element) throw new Error(`Combat control element is missing: ${kind}`);
      const bounds = native.sourceBounds(native.data.exports[back]);
      element.classList.add('native-combat-stick');
      element.dataset.nativeWidth = String(bounds[2] - bounds[0]); element.dataset.nativeHeight = String(bounds[3] - bounds[1]);
      element.dataset.nativeDisplacement = String(CONTROL_BUILD.displacement);
      element.innerHTML = `<span class="native-stick-background">${graphic(native, back, { frames: new Map([[back, 0]]) }, bounds)}</span><i>${graphic(native, knob, { frames: new Map([[knob, 0]]) }, bounds)}</i>`;
    }
    this.button = root.querySelector<HTMLButtonElement>('.super-button')!;
    if (!this.button) throw new Error('Super control element is missing');
    this.button.classList.add('native-super-control'); this.button.dataset.control = 'super';
    const bounds = native.sourceBounds(native.data.exports.ulti_stick);
    this.button.dataset.nativeWidth = String(bounds[2] - bounds[0]); this.button.dataset.nativeHeight = String(bounds[3] - bounds[1]);
    this.button.dataset.nativeDisplacement = String(CONTROL_BUILD.displacement);
    this.button.innerHTML = `<span class="native-super-background" hidden>${graphic(native, 'virtuastick_ulti_bg', { frames: new Map([['virtuastick_ulti_bg', 1]]) }, bounds)}</span><span class="native-super-graphic"></span>`;
    this.body = this.button.querySelector('.native-super-graphic')!; this.background = this.button.querySelector('.native-super-background')!;
    this.motion = new NativeMotionPlayer(this.button, true);
  }
  update(id: string, charge: number, armed: boolean, alive: boolean, paused: boolean) {
    if (this.disposed) throw new Error('Combat controls are disposed');
    const binding = this.library.data.bindings[id];
    if (!binding) throw new Error(`Super control binding is missing: ${id}`);
    const frame = controlChargeFrame(charge), ready = charge >= 1;
    const label = armed && ready ? 'being_pressed' : ready ? 'ready' : 'not_ready';
    const key = `${id}:${frame}:${label}`;
    this.button.disabled = !ready || !alive || paused;
    this.button.setAttribute('aria-pressed', String(armed && ready));
    this.button.dataset.chargeFrame = String(frame); this.button.dataset.nativeState = label;
    this.background.hidden = !armed || !ready;
    if (key !== this.key) {
      const native = this.library.native;
      const state: NativeState = { frames: new Map<string, string | number>([['ulti_stick', label], [PATHS.charge, frame]]),
        hidden: new Set(['ulti_stick/amount_txt']), fragments: new Map(ready ? [[PATHS.ready, iconFragment(native, binding.ready)]] : [[PATHS.blue, iconFragment(native, binding.charging)]]), loops: new Map() };
      if (!ready) state.loops!.set('ulti_stick/bar', {});
      if (label === 'ready') state.loops!.set('ulti_stick/@2', { bake: true });
      if (label === 'being_pressed') state.loops!.set('ulti_stick/glow_state3', {});
      this.body.innerHTML = graphic(native, 'ulti_stick', state);
      this.key = key;
    }
    this.motion.setPaused(paused || !alive);
  }
  get diagnostics() { return { disposed: this.disposed, state: this.button.dataset.nativeState, chargeFrame: Number(this.button.dataset.chargeFrame), motion: this.motion.diagnostics }; }
  dispose() { this.motion.dispose(); this.disposed = true; }
}
