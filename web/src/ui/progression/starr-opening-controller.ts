import type { NativeUI } from '../core/native';

export const STARR_OPENING_BUILD = {
  version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  sceneSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  root: 'random_reward_opening', description: 'random_reward_opening_description_screen_hud_bottom',
  defaultTapCount: 4, maximumRarityDelaySeconds: 0.75,
  modelBounds: [-300, -300, 300, 300],
} as const;
export interface StarrOpeningData {
  build: { version: string; sha: string }; sceneSha256: string;
  orderedContainers: string[]; containers: Record<string, Record<string, string>>;
  roots: string[]; effects: string[];
  controller: { defaultTapCount: number; maximumRarityDelaySeconds: number };
}
export interface OpeningEvent {
  kind: 'miss' | 'upgrade' | 'open'; container: string; ready: boolean;
  effects: { name: string; layer: 'background' | 'foreground' }[]; sounds: string[];
}

export function validateStarrOpening(data: StarrOpeningData, native: NativeUI, build: { version: string; sha: string }) {
  if (build.version !== STARR_OPENING_BUILD.version || build.sha !== STARR_OPENING_BUILD.sha || data.build.version !== build.version || data.build.sha !== build.sha || data.sceneSha256 !== STARR_OPENING_BUILD.sceneSha256 || native.data.source.sourceSha256 !== data.sceneSha256) throw new Error('Starr opening belongs to a different APK build');
  if (data.controller.defaultTapCount !== STARR_OPENING_BUILD.defaultTapCount || data.controller.maximumRarityDelaySeconds !== STARR_OPENING_BUILD.maximumRarityDelaySeconds || data.orderedContainers.length !== 5 || new Set(data.orderedContainers).size !== 5) throw new Error('Starr opening controller schema changed');
  const root = native.data.clips[native.data.exports[STARR_OPENING_BUILD.root]], description = native.data.clips[native.data.exports[STARR_OPENING_BUILD.description]];
  if (!root || !description || ![root, description].every(clip => clip.fps > 0)) throw new Error('Starr opening source root is missing');
  for (let i = 0; i <= data.controller.defaultTapCount; i++) if (description.labels[`tap_${i + 1}`] === undefined) throw new Error('Starr opening touch counter is missing');
  for (const [index, name] of data.orderedContainers.entries()) {
    const row = data.containers[name];
    if (!row || row.Name !== name || Number(row.Rarity) !== index + 1 || row.GroupType || row.VisualType || row.SCW !== 'sc3d/rng_reward_geo.glb' || root.labels[row.BackgroundFrameLabel] === undefined || root.labels[`${row.BackgroundFrameLabel}_idle`] === undefined) throw new Error(`Starr opening container schema changed: ${name}`);
  }
  for (const name of data.effects) if (!native.data.clips[native.data.exports[name]]) throw new Error(`Starr opening effect is missing: ${name}`);
  for (const leaf of ['star_rare', 'vfx_container_background', 'vfx_container_foreground']) if (!root.names.includes(leaf)) throw new Error(`Starr opening slot is missing: ${leaf}`);
}

export class StarrOpeningController {
  private currentIndex: number;
  private readonly finalIndex: number;
  private taps = 0;
  private cooldown = 0;
  private opening = false;
  private completed = false;
  readonly tapCount: number;

  constructor(readonly data: StarrOpeningData, finalContainer: string, tapCount = -1, private readonly randomInteger: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0]) {
    this.finalIndex = data.orderedContainers.indexOf(finalContainer);
    if (this.finalIndex < 0) throw new Error(`Final Starr container is unresolved: ${finalContainer}`);
    if (!Number.isInteger(tapCount) || tapCount < -1 || tapCount > data.controller.defaultTapCount) throw new Error('Starr opening touch configuration is unresolved');
    this.tapCount = tapCount < 0 ? data.controller.defaultTapCount : tapCount;
    this.currentIndex = this.tapCount === 0 ? this.finalIndex : 0;
  }

  get container() { return this.data.orderedContainers[this.currentIndex]; }
  get ready() { return this.taps >= this.tapCount; }
  get diagnostics() { return { container: this.container, finalContainer: this.data.orderedContainers[this.finalIndex], taps: this.taps, tapCount: this.tapCount, ready: this.ready, cooldown: this.cooldown, opening: this.opening, completed: this.completed }; }
  update(delta: number) {
    if (!Number.isFinite(delta) || delta < 0) throw new Error('Invalid Starr opening time');
    this.cooldown = Math.max(0, Math.fround(this.cooldown - Math.fround(delta)));
  }
  finish() { if (!this.opening || this.completed) return false; this.completed = true; return true; }
  tap(): OpeningEvent | null {
    if (this.opening || this.completed || this.cooldown > 0) return null;
    let next = this.currentIndex;
    if (!this.ready && this.taps + 1 < this.tapCount && this.finalIndex > this.currentIndex) {
      const random = this.randomInteger();
      if (!Number.isSafeInteger(random) || random < 0) throw new Error('Invalid Starr presentation random integer');
      next += random % (this.finalIndex - this.currentIndex + 1);
    } else if (!this.ready) next = this.finalIndex;
    const kind: OpeningEvent['kind'] = this.ready ? 'open' : next === this.currentIndex ? 'miss' : 'upgrade';
    if (kind === 'open') this.opening = true;
    else {
      ++this.taps; this.currentIndex = next;
      if (next === this.data.orderedContainers.length - 1) { this.taps = this.tapCount; this.cooldown = this.data.controller.maximumRarityDelaySeconds; }
    }
    const row = this.data.containers[this.container], effects: OpeningEvent['effects'] = [], sounds: string[] = [];
    const effect = (field: string, layer: 'background' | 'foreground') => { if (row[field]) effects.push({ name: row[field], layer }); };
    const sound = (field: string) => { if (row[field]) sounds.push(row[field]); };
    if (kind === 'open') { effect('OpeningEffectClip', 'foreground'); effect('OpeningEffectClipBg', 'background'); sound('SoundOpen'); }
    else {
      sound(kind === 'miss' ? 'SoundMiss' : 'SoundUpgrade');
      if (this.ready) {
        effect('FinalContainerEffectClip', 'foreground'); effect('FinalContainerEffectClipBg', 'background');
        sound('SoundReadyToOpen'); sound('SoundReadyToOpen2');
      } else { effect('TapEffectClip1', 'foreground'); effect('TapEffectClipBg', 'background'); }
    }
    return { kind, container: this.container, ready: this.ready, effects, sounds };
  }
}
