import type { Fighter, GameData, MatchMode, Pet, Row } from '../../game/core/types';
import { NativeUI, type NativeData, type NativeState } from '../core/native';
import { NativeMotionPlayer } from '../core/native-motion';

export const LABEL_BUILD = {
  version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  source: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  directory: '/assets/native/fighter_labels/',
  healthFrames: 100, ammoFrames: 100,
  damageDelay: 0.3499999940395355,
  ammoUnits: 1000,
  lowHealthRate: 20, mediumHealthRate: 12, healthTintAmplitude: 120,
  gemGlowThresholds: [2, 3, 4],
} as const;
const CHARACTER_FIELDS = ['HealthBar', 'HealthBarOffsetY', 'HealthBarScale', 'FloorIndicatorScale'] as const;
const SUMMON_FIELDS = ['Name', 'Type', 'DefaultSkin', 'HealthBar', 'HealthBarOffsetY', 'HealthBarScale'] as const;
const WEAPON_FIELDS = ['Name', 'BehaviorType', 'MaxCharge', 'HoldToShoot', 'BooleanAttributes'] as const;
const HEALTH_CHILDREN = new Set(['hp_bar_bg', 'bar1', 'bar2', 'hpNumber']);
const TIMER_BEHAVIORS = new Set(['HoldToBuildUpDamageAndAoe', 'HoldToBuildUpDamage', 'HoldToIncreaseRange']);
const BOUNTY_POLICY = { base: 2, maximum: 7 } as const;
type Role = 'self' | 'ally' | 'enemy';
type Matrix = [number, number, number, number, number, number];
let viewSequence = 0;

function updateData(element: HTMLElement, name: string, value: string) {
  if (element.dataset[name] !== value) element.dataset[name] = value;
}

function updateAttribute(element: Element, name: string, value: string) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}
export interface FighterLabelData {
  build: GameData['build']; source: string; sourceSha256: string; graphSha256: string;
  bindings: Record<string, { character: Row; weapon: Row }>;
  summons: Record<string, { character: Row }>;
  badges: Record<string, { source: Row; roles: Record<Role, { top: string; bottom: string }> }>;
  exports: string[]; sprites: Record<string, { sha256: string; width: number; height: number }>;
}

async function acquire(path: string, expected?: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Fighter labels: HTTP ${response.status} ${path}`);
  const raw = await response.arrayBuffer();
  if (expected) {
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', raw))].map(value => value.toString(16).padStart(2, '0')).join('');
    if (sha !== expected) throw new Error(`Fighter label resource identity changed: ${path}`);
  }
  return raw;
}

function children(native: NativeUI, id: number) {
  const clip = native.data.clips[id];
  if (!clip) throw new Error(`Fighter label clip is unresolved: ${id}`);
  return clip.frames[0].map(([index, matrix]) => ({ name: clip.names[index] || `@${index}`, id: clip.children[index], matrix: native.data.matrices[matrix] }));
}
function child(native: NativeUI, id: number, name: string) {
  const entry = children(native, id).find(entry => entry.name === name);
  if (!entry) throw new Error(`Fighter label child is unresolved: ${name}`);
  return entry;
}

export class FighterLabelLibrary {
  private constructor(readonly native: NativeUI, readonly data: FighterLabelData, private readonly urls: string[]) {}
  registerCannon(character: Row) {
    const badge = this.data.badges[character.HealthBar];
    if (character.Name !== 'ArtilleryDudeTurret' || !badge || !Number.isFinite(Number(character.HealthBarOffsetY)) || !Number.isFinite(Number(character.HealthBarScale))) throw new Error('Cannon health source is unresolved');
    for (const role of ['ally', 'enemy'] as const) {
      const root = this.native.data.exports[badge.roles[role].top];
      if (root === undefined) throw new Error('Cannon health export is unresolved');
      const health = child(this.native, root, 'health_bar');
      for (const bar of ['bar1', 'bar2']) if (this.native.data.clips[child(this.native, health.id, bar).id]?.frames.length !== LABEL_BUILD.healthFrames) throw new Error('Cannon health timeline changed');
    }
    const prior = this.data.summons.cannon?.character;
    if (prior && SUMMON_FIELDS.some(field => prior[field] !== character[field])) throw new Error('Cannon health source changed');
    this.data.summons = { ...this.data.summons, cannon: { character: { ...character } } };
  }
  static async load(game: GameData) {
    const data = JSON.parse(new TextDecoder().decode(await acquire(LABEL_BUILD.directory + 'data.json'))) as FighterLabelData;
    if (game.build.version !== LABEL_BUILD.version || game.build.sha !== LABEL_BUILD.fingerprint || data.build.version !== game.build.version || data.build.sha !== game.build.sha || data.source !== 'assets/sc/ui.sc' || data.sourceSha256 !== LABEL_BUILD.source || !/^[a-f0-9]{64}$/.test(data.graphSha256)) throw new Error('Fighter labels belong to a different APK build');
    const graph = JSON.parse(new TextDecoder().decode(await acquire(LABEL_BUILD.directory + 'ui.json', data.graphSha256))) as NativeData;
    if (graph.source.sourceSha256 !== LABEL_BUILD.source || graph.source.unresolved.length || !graph.sprites || Object.keys(graph.shapes).some(key => !graph.sprites![Number(key)])) throw new Error('Fighter label source graph is unresolved');
    const native = new NativeUI(graph);
    for (const brawler of game.roster) {
      const binding = data.bindings[brawler.id], badge = binding && data.badges[binding.character.HealthBar];
      if (!binding || !badge || CHARACTER_FIELDS.some(field => binding.character[field] !== brawler.character[field]) || WEAPON_FIELDS.some(field => binding.weapon[field] !== brawler.weapon[field]) || brawler.skinConf?.Skills) throw new Error(`Fighter label binding is unresolved: ${brawler.id}`);
      if (!Number.isFinite(Number(binding.character.HealthBarOffsetY)) || !Number.isInteger(Number(binding.weapon.MaxCharge)) || Number(binding.weapon.MaxCharge) < 1) throw new Error(`Fighter label source values are invalid: ${brawler.id}`);
      for (const role of ['self', 'ally', 'enemy'] as const) {
        const exports = badge.roles[role];
        for (const name of [exports.top, exports.bottom]) if (graph.exports[name] === undefined) throw new Error(`Fighter label export is unresolved: ${name}`);
        const health = child(native, graph.exports[exports.top], 'health_bar');
        for (const bar of ['bar1', 'bar2']) if (graph.clips[child(native, health.id, bar).id]?.frames.length !== LABEL_BUILD.healthFrames) throw new Error('Fighter health timeline changed');
      }
    }
    if (!data.summons || Object.keys(data.summons).length !== game.pets.length) throw new Error('Summon health bindings are unresolved');
    for (const pet of game.pets) {
      const binding = data.summons[pet.id], badge = binding && data.badges[binding.character.HealthBar];
      if (!binding || !badge || SUMMON_FIELDS.some(field => binding.character[field] !== pet.character[field]) || !Number.isFinite(Number(binding.character.HealthBarOffsetY)) || !Number.isFinite(Number(binding.character.HealthBarScale))) throw new Error(`Summon health binding is unresolved: ${pet.id}`);
      for (const role of ['ally', 'enemy'] as const) {
        const root = graph.exports[badge.roles[role].top];
        if (root === undefined) throw new Error(`Summon health export is unresolved: ${pet.id}/${role}`);
        const health = child(native, root, 'health_bar');
        for (const bar of ['bar1', 'bar2']) if (graph.clips[child(native, health.id, bar).id]?.frames.length !== LABEL_BUILD.healthFrames) throw new Error('Summon health timeline changed');
      }
    }
    const urls = new Map<string, string>();
    try {
      const results = await Promise.allSettled(Object.entries(data.sprites).map(async ([path, entry]) => {
        if (!path.startsWith(LABEL_BUILD.directory + 'shapes/') || !/^[a-f0-9]{64}$/.test(entry.sha256) || ![entry.width, entry.height].every(value => Number.isInteger(value) && value > 0)) throw new Error('Fighter label raster metadata is invalid');
        const url = URL.createObjectURL(new Blob([await acquire(path, entry.sha256)], { type: 'image/webp' })); urls.set(path, url);
        const image = new Image(); image.src = url; await image.decode();
        if (image.naturalWidth !== entry.width || image.naturalHeight !== entry.height) throw new Error(`Fighter label raster dimensions changed: ${path}`);
      }));
      const failure = results.find(result => result.status === 'rejected');
      if (failure?.status === 'rejected') throw failure.reason;
      for (const sprite of Object.values(graph.sprites ?? {})) for (const tile of sprite.tiles ?? [sprite]) {
        const url = tile.path && urls.get(tile.path);
        if (!url) throw new Error('Fighter label raster is unresolved');
        tile.path = url;
      }
      return new FighterLabelLibrary(native, data, [...urls.values()]);
    } catch (error) { for (const url of urls.values()) URL.revokeObjectURL(url); throw error; }
  }
  dispose() { for (const url of this.urls) URL.revokeObjectURL(url); this.urls.length = 0; }
}

export function healthFrame(hp: number, maximum: number, count = LABEL_BUILD.healthFrames) {
  if (![hp, maximum].every(Number.isFinite) || maximum <= 0 || hp < 0 || hp > maximum || !Number.isInteger(count) || count < 2) throw new Error('Invalid fighter health snapshot');
  return count - 1 - Math.trunc((count - 1) * hp / maximum);
}

export class DamageTrail {
  private foreground: number | null = null;
  private frame = 0;
  private cursor = 0;
  private delay = 0;
  reset() { this.foreground = null; this.frame = this.cursor = this.delay = 0; }
  update(frame: number, dt: number, count = LABEL_BUILD.healthFrames) {
    if (!Number.isInteger(frame) || frame < 0 || frame >= count || !Number.isFinite(dt) || dt < 0) throw new Error('Invalid damage trail snapshot');
    this.delay -= dt;
    if (this.foreground === null || frame < this.frame) this.frame = this.cursor = frame;
    else if (frame > this.frame && this.foreground === this.frame) this.delay = LABEL_BUILD.damageDelay;
    else if (this.delay <= 0 && frame > this.frame) { this.cursor += count * dt; this.frame = Math.min(Math.trunc(this.cursor), frame); }
    this.foreground = frame;
    return this.frame;
  }
}

export function ammoLayout(weapon: Row) {
  const capacity = Number(weapon.MaxCharge), attributes = new Set(weapon.BooleanAttributes.split(';'));
  if (!Number.isInteger(capacity) || capacity < 1) throw new Error('Invalid fighter ammo capacity');
  const timer = !attributes.has('UseNormalAmmoIndicator') && (TIMER_BEHAVIORS.has(weapon.BehaviorType) || attributes.has('UseHoldAim'));
  const continuous = capacity > 4 || timer;
  return { capacity, timer, continuous, count: continuous ? 1 : capacity === 4 ? 4 : 3, name: continuous ? 'reload_3' : capacity === 4 ? 'reload_2' : 'reload' };
}
export function ammoFrames(ammo: number, weapon: Row, count = LABEL_BUILD.ammoFrames) {
  const layout = ammoLayout(weapon);
  if (!Number.isFinite(ammo) || ammo < 0 || ammo > layout.capacity) throw new Error('Invalid fighter ammo snapshot');
  const units = Math.trunc(ammo * LABEL_BUILD.ammoUnits);
  return Array.from({ length: layout.count }, (_, index) => Math.trunc((count - 1) * Math.min(LABEL_BUILD.ammoUnits, Math.max(0, weapon.HoldToShoot === 'true' ? Math.trunc(units / layout.capacity) : units - index * LABEL_BUILD.ammoUnits)) / LABEL_BUILD.ammoUnits));
}

export class SummonLabelView {
  readonly element = document.createElement('div');
  private readonly trail = new DamageTrail();
  private key = '';
  private wasVisible = false;
  private disposed = false;
  constructor(readonly library: FighterLabelLibrary, readonly id: number, readonly kind: Pet['kind']) {
    this.element.className = 'fighter-label native-summon-label'; this.element.dataset.summonId = String(id);
    this.element.hidden = true;
  }
  hide(reason?: string) {
    this.element.hidden = true;
    this.element.replaceChildren(); this.element.removeAttribute('aria-label');
    for (const key of ['role', 'kind', 'sourceExport', 'hpFrame', 'damageFrame', 'sourceOffsetY', 'sourceScale']) delete this.element.dataset[key];
    if (reason) this.element.dataset.failure = reason; else delete this.element.dataset.failure;
    this.key = ''; this.wasVisible = false; this.trail.reset();
  }
  update(pet: Pet, character: Row, role: 'ally' | 'enemy', visible: boolean, dt: number, x: number, y: number, scale: number) {
    if (this.disposed) throw new Error('Summon label is disposed');
    try {
      const binding = this.library.data.summons[this.kind];
      if (pet.id !== this.id || pet.kind !== this.kind || !binding || SUMMON_FIELDS.some(field => binding.character[field] !== character[field])) throw new Error('Summon health source binding changed');
      if (![pet.hp, pet.maxHp, dt, x, y, scale].every(Number.isFinite) || pet.maxHp <= 0 || pet.hp < 0 || pet.hp > pet.maxHp || dt < 0 || scale <= 0 || !['ally', 'enemy'].includes(role)) throw new Error('Invalid summon health snapshot');
      if (!visible || pet.hp === 0) { this.hide(); return; }
      if (!this.wasVisible) this.trail.reset();
      const hp = Math.ceil(pet.hp), maximum = Math.ceil(pet.maxHp), foreground = healthFrame(hp, maximum), trailing = this.trail.update(foreground, dt);
      const native = this.library.native, badge = this.library.data.badges[binding.character.HealthBar], root = badge.roles[role].top;
      const key = JSON.stringify([root, hp, foreground, trailing]);
      if (key !== this.key) {
        const state: NativeState = { hidden: new Set(), frames: new Map(), text: new Map(), transforms: new Map(), fixedTextSize: new Set([`${root}/health_bar/hpNumber`]) };
        for (const entry of children(native, native.data.exports[root])) if (entry.name !== 'health_bar') state.hidden!.add(`${root}/${entry.name}`);
        const health = child(native, native.data.exports[root], 'health_bar');
        for (const entry of children(native, health.id)) if (!HEALTH_CHILDREN.has(entry.name)) state.hidden!.add(`${root}/health_bar/${entry.name}`);
        state.frames!.set(`${root}/health_bar/bar1`, foreground); state.frames!.set(`${root}/health_bar/bar2`, trailing);
        state.text!.set(`${root}/health_bar/hpNumber`, String(hp));
        const healthScale = Number(binding.character.HealthBarScale);
        if (healthScale >= 1) { const matrix = [...health.matrix] as Matrix; for (let i = 0; i < 4; i++) matrix[i] *= healthScale / 100; state.transforms!.set(`${root}/health_bar`, matrix); }
        this.element.innerHTML = native.render(1, 1, [{ name: root, x: 0, y: Number(binding.character.HealthBarOffsetY) }], state);
        this.key = key;
      }
      this.element.hidden = false; delete this.element.dataset.failure;
      Object.assign(this.element.dataset, { role, kind: this.kind, sourceExport: root, hpFrame: String(foreground), damageFrame: String(trailing), sourceOffsetY: binding.character.HealthBarOffsetY, sourceScale: binding.character.HealthBarScale });
      this.element.style.transform = `translate(${x}px,${y}px) scale(${scale})`;
      this.element.setAttribute('aria-label', `${binding.character.Name}: ${hp}/${maximum}`);
      this.wasVisible = true;
    } catch (error) { this.hide(error instanceof Error ? error.message : String(error)); }
  }
  dispose() { this.hide(); this.element.remove(); this.disposed = true; }
}

export class FighterLabelView {
  readonly element = document.createElement('div');
  private readonly trail = new DamageTrail();
  private key = '';
  private brawler = '';
  private wasVisible = false;
  private disposed = false;
  private readonly motion: NativeMotionPlayer;
  private readonly tintId = `fighter-health-${viewSequence++}`;
  private tintPhase = 0;
  private previousHp = Infinity;
  private lastTransform = '';
  private tintFilter: Element | null = null;
  constructor(readonly library: FighterLabelLibrary, readonly id: number) {
    this.element.className = 'fighter-label native-fighter-label'; this.element.dataset.fighterId = String(id);
    this.element.hidden = true;
    this.motion = new NativeMotionPlayer(this.element, true);
  }
  private invalidate(reason: string) {
    this.element.hidden = true; this.element.dataset.failure = reason;
    for (const name of ['role', 'brawler', 'sourceExport', 'hpFrame', 'damageFrame', 'ammoFrames', 'ammoLayout', 'ammoInput', 'healthTint', 'activeTimerFrame']) delete this.element.dataset[name];
    this.element.removeAttribute('aria-label');
    this.element.replaceChildren(); this.key = ''; this.trail.reset(); this.wasVisible = false;
    this.lastTransform = ''; this.tintFilter = null;
    this.previousHp = Infinity; this.tintPhase = 0; this.motion.setPaused(true);
  }
  update(fighter: Fighter, role: Role, mode: MatchMode, visible: boolean, dt: number, x: number, y: number, scale: number, activeTimerFrame: number | null = null) {
    if (this.disposed) throw new Error('Fighter label is disposed');
    try {
      const binding = this.library.data.bindings[fighter.brawler.id];
      if (!binding || CHARACTER_FIELDS.some(field => binding.character[field] !== fighter.brawler.character[field]) || WEAPON_FIELDS.some(field => binding.weapon[field] !== fighter.brawler.weapon[field])) throw new Error('Source binding changed');
      if (![fighter.hp, fighter.maxHp, fighter.ammo, dt, x, y, scale].every(Number.isFinite) || fighter.maxHp <= 0 || fighter.hp < 0 || fighter.hp > fighter.maxHp || dt < 0 || scale <= 0 || ![fighter.power, fighter.gems, fighter.kills].every(value => Number.isInteger(value) && value >= 0)) throw new Error('Invalid fighter label snapshot');
      const layout = ammoLayout(binding.weapon), frames = ammoFrames(fighter.ammo, binding.weapon);
      if (activeTimerFrame !== null && (!Number.isInteger(activeTimerFrame) || activeTimerFrame < 0 || activeTimerFrame > 99)) throw new Error('Invalid active skill timer frame');
      const timerFrame = role === 'self' ? activeTimerFrame : null;
      if (!visible || fighter.hp === 0) { if (!this.element.hidden) this.element.hidden = true; this.wasVisible = false; this.trail.reset(); this.previousHp = Infinity; this.motion.setPaused(true); return; }
      if (!this.wasVisible || this.brawler !== fighter.brawler.id) { this.trail.reset(); this.previousHp = Infinity; this.tintPhase = 0; }
      this.motion.setPaused(dt === 0);
      const hp = Math.ceil(fighter.hp), maximum = Math.ceil(fighter.maxHp), foreground = healthFrame(hp, maximum), trailing = this.trail.update(foreground, dt);
      const native = this.library.native, badge = this.library.data.badges[binding.character.HealthBar];
      const root = badge.roles[role].top;
      const gems = mode === 'GemGrab' ? fighter.gems : 0, power = mode === 'Showdown' ? fighter.power : 0;
      const bounty = mode === 'Bounty' ? Math.min(BOUNTY_POLICY.maximum, BOUNTY_POLICY.base + fighter.kills) : 0;
      if (this.element.hidden) this.element.hidden = false;
      if (this.element.dataset.failure !== undefined) delete this.element.dataset.failure;
      const transform = `translate(${x}px,${y}px) scale(${scale})`;
      if (transform !== this.lastTransform) { this.element.style.transform = transform; this.lastTransform = transform; }
      updateData(this.element, 'role', role); updateData(this.element, 'brawler', fighter.brawler.id); updateData(this.element, 'sourceExport', root);
      updateData(this.element, 'hpFrame', String(foreground)); updateData(this.element, 'damageFrame', String(trailing));
      updateData(this.element, 'ammoFrames', frames.join(',')); updateData(this.element, 'ammoLayout', layout.name);
      updateData(this.element, 'ammoInput', layout.timer ? 'local-ammo-timer-unresolved' : 'local-ammo');
      updateData(this.element, 'activeTimerFrame', timerFrame === null ? '' : String(timerFrame));
      const key = JSON.stringify([root, fighter.brawler.id, fighter.name, hp, foreground, trailing, frames, gems, power, bounty, timerFrame]);
      if (key !== this.key) {
        const state: NativeState = { hidden: new Set(), frames: new Map(), text: new Map(), transforms: new Map(), loops: new Map(), fixedTextSize: new Set([`${root}/health_bar/hpNumber`]) };
        const entries = children(native, native.data.exports[root]);
        const kept = new Set(['health_bar', 'player_name', ...(role === 'self' ? [layout.name] : []), ...(timerFrame !== null ? ['special_timer'] : []), ...(gems ? ['stars'] : []), ...(power ? ['player_buffs'] : []), ...(bounty ? ['wanted_star'] : [])]);
        for (const entry of entries) if (!kept.has(entry.name)) state.hidden!.add(`${root}/${entry.name}`);
        if (timerFrame !== null) state.frames!.set(`${root}/special_timer/bar1`, timerFrame);
        const health = child(native, native.data.exports[root], 'health_bar');
        for (const entry of children(native, health.id)) if (!HEALTH_CHILDREN.has(entry.name)) state.hidden!.add(`${root}/health_bar/${entry.name}`);
        state.frames!.set(`${root}/health_bar/bar1`, foreground); state.frames!.set(`${root}/health_bar/bar2`, trailing);
        state.text!.set(`${root}/health_bar/hpNumber`, String(hp)); state.text!.set(`${root}/player_name`, fighter.name);
        const healthScale = Number(binding.character.HealthBarScale);
        if (healthScale >= 1) { const matrix = [...health.matrix] as Matrix; for (let i = 0; i < 4; i++) matrix[i] *= healthScale / 100; state.transforms!.set(`${root}/health_bar`, matrix); }
        if (role === 'self') {
          const reload = child(native, native.data.exports[root], layout.name);
          const matrix = [...reload.matrix] as Matrix;
          matrix[4] = child(native, native.data.exports[root], layout.continuous ? 'reload' : layout.count === 4 ? 'reload_2' : 'reload_3').matrix[4];
          const attack = child(native, reload.id, 'attack_1'), bounds = native.sourceBounds(attack.id);
          if (!layout.continuous && layout.capacity < 3) matrix[4] += (bounds[2] - bounds[0]) * Math.hypot(attack.matrix[0], attack.matrix[1]) * Math.hypot(matrix[0], matrix[1]) * (layout.capacity === 1 ? 1 : .5);
          state.transforms!.set(`${root}/${layout.name}`, matrix);
          for (let index = 0; index < layout.count; index++) {
            const path = `${root}/${layout.name}/attack_${index + 1}`;
            if (index >= layout.capacity && layout.count <= 3) state.hidden!.add(path);
            else state.frames!.set(path, frames[index]);
          }
        }
        if (gems) {
          state.text!.set(`${root}/stars/txt`, String(gems));
          const selected = gems >= LABEL_BUILD.gemGlowThresholds[2] ? 'glow_state3' : gems >= LABEL_BUILD.gemGlowThresholds[1] ? 'glow_state2' : gems >= LABEL_BUILD.gemGlowThresholds[0] ? 'glow_state1' : '';
          for (const name of ['glow_state1', 'glow_state2', 'glow_state3']) {
            const path = `${root}/stars/${name}`;
            if (name !== selected) state.hidden!.add(path);
            else {
              const entry = child(native, child(native, native.data.exports[root], 'stars').id, name), clip = native.data.clips[entry.id];
              const layouts = new Set(clip.frames.map(frame => frame.map(element => element[0]).join(',')));
              state.loops!.set(path, layouts.size > 1 ? { bake: true } : {});
            }
          }
          state.hidden!.add(`${root}/stars/gem_enemy_4x3`);
        }
        if (power) state.text!.set(`${root}/player_buffs/buff_text`, String(power));
        if (bounty) {
          const wanted = child(native, native.data.exports[root], 'wanted_star');
          state.frames!.set(`${root}/wanted_star`, Math.min(bounty - 1, native.data.clips[wanted.id].frames.length - 1));
        }
        this.element.innerHTML = native.render(1, 1, [{ name: root, x: 0, y: Number(binding.character.HealthBarOffsetY) }], state);
        this.tintFilter = null;
        if (role === 'self') {
          const defs = this.element.querySelector('defs')!;
          const filter = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
          filter.id = this.tintId; filter.setAttribute('color-interpolation-filters', 'sRGB');
          filter.innerHTML = '<feColorMatrix type="matrix"/>'; defs.append(filter);
          this.tintFilter = filter.firstElementChild;
          this.element.querySelector(`[data-native-path="${root}/health_bar/bar1"]`)!.parentElement!.setAttribute('filter', `url(#${this.tintId})`);
        }
        this.key = key;
      }
      if (role === 'self') {
        const low = hp <= Math.trunc(maximum / 3), medium = hp <= Math.trunc(2 * maximum / 3);
        const threshold = low ? Math.trunc(maximum / 3) : Math.trunc(2 * maximum / 3);
        if (this.previousHp > threshold) this.tintPhase = 0;
        if (medium) this.tintPhase = Math.fround(this.tintPhase + Math.fround(dt * (low ? LABEL_BUILD.lowHealthRate : LABEL_BUILD.mediumHealthRate)));
        const tint = medium ? Math.trunc(Math.fround(Math.fround(Math.sin(this.tintPhase) * LABEL_BUILD.healthTintAmplitude) + LABEL_BUILD.healthTintAmplitude)) : 0;
        const green = low ? 255 - tint : 255, blue = 255 - tint;
        if (!this.tintFilter) throw new Error('Fighter health tint filter is missing');
        updateAttribute(this.tintFilter, 'values', `1 0 0 0 ${tint / 255} 0 ${green / 255} 0 0 0 0 0 ${blue / 255} 0 0 0 0 0 1 0`);
        updateData(this.element, 'healthTint', String(tint));
      }
      this.previousHp = hp;
      updateAttribute(this.element, 'aria-label', `${fighter.name}: ${hp}/${maximum}`);
      this.brawler = fighter.brawler.id; this.wasVisible = true;
    } catch (error) { this.invalidate(error instanceof Error ? error.message : String(error)); }
  }
  dispose() { this.motion.dispose(); this.element.remove(); this.element.replaceChildren(); this.trail.reset(); this.tintFilter = null; this.lastTransform = ''; this.disposed = true; }
}
