import type { Match } from '../../game/core/match';
import { NativeUI, type NativeState } from '../core/native';
import type { CombatHudLibrary } from './native-combat-hud';
import { viewport } from '../shell/native-assets';
import { observedTrainingHudMatrix } from './training-hud-observation';

const ROOT = 'ingame_hud_top_right';
const PANEL = `${ROOT}/raid_container`;
const LABEL = `${PANEL}/raid_next_rage`;
const VALUE = `${PANEL}/raid_next_rage_time`;

export class TrainingHudView {
  private readonly panel: HTMLElement;
  private readonly native: NativeUI;
  private lastKey = '';

  constructor(readonly root: HTMLElement, readonly library: CombatHudLibrary, readonly texts: Record<string, string>) {
    if (!texts.TID_TRAINING_DPS) throw new Error('Training HUD localization is unresolved: TID_TRAINING_DPS');
    const native = library.hud.native;
    const paths = new Set(native.describe(ROOT, 4).map(entry => entry.path));
    if (![PANEL, LABEL, VALUE].every(path => paths.has(path))) throw new Error('Training HUD source nodes are unresolved');
    const labelId = native.findPath(LABEL)!, valueId = native.findPath(VALUE)!;
    if (!native.data.texts[labelId] || !native.data.texts[valueId]) throw new Error('Training HUD text fields are unresolved');
    this.native = new NativeUI({ ...native.data, texts: {
      ...native.data.texts,
      [labelId]: { ...native.data.texts[labelId], font_size: 18 },
      [valueId]: { ...native.data.texts[valueId], font_size: 18, font_color: -7829249 >>> 0 },
    } });
    this.root.replaceChildren();
    this.panel = document.createElement('div');
    this.panel.className = 'native-hud-layer';
    this.panel.setAttribute('aria-label', texts.TID_TRAINING_DPS);
    this.root.append(this.panel);
  }

  update(match: Match, paused: boolean) {
    if (match.mode !== 'Training') throw new Error('Training HUD received a non-Training match');
    const { width, height } = viewport();
    const dps = String(match.trainingDps);
    const key = `${width}:${height}:${dps}:${paused}`;
    if (key === this.lastKey) return;
    const native = this.native;
    const target: NativeState = { hidden: new Set(), text: new Map([[LABEL, this.texts.TID_TRAINING_DPS], [VALUE, dps]]) };
    const observedMatrix = observedTrainingHudMatrix(width, height, native.data.source.sourceSha256);
    if (observedMatrix) target.transforms = new Map([[PANEL, observedMatrix]]);
    const rootEntry = native.describe(ROOT, 1).filter(entry => entry.path.startsWith(`${ROOT}/`));
    for (const entry of rootEntry) if (entry.path !== PANEL) target.hidden!.add(entry.path);
    target.hidden!.add(`${PANEL}/raid_difficulty`);
    this.panel.innerHTML = native.renderViewport(width, height, [{ name: ROOT, x: width, y: 0 }], target);
    this.panel.dataset.paused = String(paused);
    this.lastKey = key;
  }

  dispose() { this.panel.remove(); this.lastKey = ''; }
}
