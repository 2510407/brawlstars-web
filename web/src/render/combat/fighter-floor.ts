import { Group, LinearFilter, Texture, type Camera } from 'three';
import type { Fighter, GameData, Row, TrainingTarget } from '../../game/core/types';
import { CombatClip, CombatGraphLibrary, type CombatGraph } from './combat-clip';

export const FIGHTER_FLOOR_BUILD = {
  version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  source: 'sc/ui.sc', sourceSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  manifest: '/assets/fighter-floor/manifest.json', directory: '/assets/fighter-floor/graphs/',
  displayTile: 48, nativeTile: 300, radiusFactor: Math.fround(.006), percent: Math.fround(.01),
  firstAnimationFrame: 1, circle: 'player_circle', ready: 'ulti_ready', aim: 'ulti_ring',
} as const;
const POLICY = { floorY: .025, baseOrder: 0, superOrder: 20 } as const;
const ROLES = ['self', 'ally', 'enemy'] as const;
const FIELDS = ['HealthBar', 'CollisionRadius', 'FloorIndicatorScale'] as const;
type Role = typeof ROLES[number];
type Phase = 'base' | 'ready' | 'aim';
export interface FighterFloorManifest {
  build: GameData['build']; sourceSha256: string;
  characters: Record<string, Row>;
  badges: Record<string, { source: Row; roles: Record<Role, string> }>;
  graphs: Record<string, { path: string; sha256: string; sourceSha256: string }>;
}
interface Instance { root: Group; base: CombatClip; pulse: CombatClip | null; role: Role; brawler: string; phase: Phase; elapsed: number; scale: number; failure: string | null; exportName: string }
const sameBuild = (build: GameData['build']) => build?.version === FIGHTER_FLOOR_BUILD.version && build.sha === FIGHTER_FLOOR_BUILD.fingerprint;

function integer(row: Row, field: string) {
  if (!Object.hasOwn(row, field) || !/^-?\d*$/.test(row[field]) || row[field] === '-') throw new Error(`Fighter floor source field is invalid: ${field}`);
  const value = row[field] ? Number(row[field]) : 0;
  if (!Number.isSafeInteger(value)) throw new Error(`Fighter floor source field is invalid: ${field}`);
  return value;
}
export function fighterFloorScale(character: Row) {
  const radius = integer(character, 'CollisionRadius'), configured = integer(character, 'FloorIndicatorScale');
  if (radius <= 0) throw new Error('Fighter floor radius is invalid');
  const f32 = Math.fround, wrapper = Math.max(1, f32(radius * FIGHTER_FLOOR_BUILD.radiusFactor));
  return f32(wrapper * (configured >= 1 ? f32(f32(FIGHTER_FLOOR_BUILD.percent) * configured) : 1));
}
export function fighterFloorTime(elapsed: number, frames: number, fps: number) {
  if (!Number.isFinite(elapsed) || elapsed < 0 || !Number.isInteger(frames) || frames < 2 || !Number.isFinite(fps) || fps <= 0) throw new Error('Fighter floor animation clock is invalid');
  return Math.min(elapsed + FIGHTER_FLOOR_BUILD.firstAnimationFrame / fps, (frames - 1) / fps);
}
export function validateFighterFloor(manifest: FighterFloorManifest, game: GameData) {
  const b = FIGHTER_FLOOR_BUILD;
  if (!sameBuild(game.build) || !sameBuild(manifest.build) || manifest.sourceSha256 !== b.sourceSha256) throw new Error('Fighter floor belongs to a different APK build');
  for (const fighter of game.roster) {
    const source = manifest.characters[fighter.id], badge = source && manifest.badges[source.HealthBar];
    if (!source || !badge || FIELDS.some(field => source[field] !== fighter.character[field]) || badge.source.FileName !== b.source || ROLES.some(role => !badge.roles[role])) throw new Error(`Fighter floor binding is unresolved: ${fighter.id}`);
    fighterFloorScale(source);
  }
  const graph = manifest.graphs[b.source];
  if (!graph?.path.startsWith(b.directory) || !/^[a-f0-9]{64}$/.test(graph.sha256) || graph.sourceSha256 !== b.sourceSha256) throw new Error('Fighter floor display graph identity is unresolved');
}

async function bytes(path: string, expected?: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Fighter floor: HTTP ${response.status} ${path}`);
  const raw = await response.arrayBuffer();
  if (expected) {
    const actual = [...new Uint8Array(await crypto.subtle.digest('SHA-256', raw))].map(v => v.toString(16).padStart(2, '0')).join('');
    if (actual !== expected) throw new Error(`Fighter floor resource identity changed: ${path}`);
  }
  return raw;
}

function branch(exportName: string, phase: Phase) { return `${exportName}#floor:${phase}`; }
export function floorBranches(graph: CombatGraph, manifest: FighterFloorManifest): CombatGraph {
  const clips = { ...graph.clips }, exports = { ...graph.exports };
  let alias = -1;
  for (const name of new Set(Object.values(manifest.badges).flatMap(badge => Object.values(badge.roles)))) {
    const source = graph.clips[graph.exports[name]];
    if (!source || source.frames.length !== 1) throw new Error(`Fighter floor root changed: ${name}`);
    for (const [phase, component] of [['base', FIGHTER_FLOOR_BUILD.circle], ['ready', FIGHTER_FLOOR_BUILD.ready], ['aim', FIGHTER_FLOOR_BUILD.aim]] as const) {
      const index = source.names?.indexOf(component) ?? -1, child = graph.clips[source.children[index]];
      if (index < 0 || !child || !source.frames[0].some(element => element[0] === index)) throw new Error(`Fighter floor component is unresolved: ${name}/${component}`);
      const id = alias--; exports[branch(name, phase)] = id;
      clips[id] = { ...source, frames: source.frames.map(frame => frame.filter(element => element[0] === index)) };
    }
  }
  return { ...graph, clips, exports };
}

export class FighterFloorGraphics {
  private manifest: FighterFloorManifest | null = null;
  private library: CombatGraphLibrary | null = null;
  private textures: Texture[] = [];
  private pending: Promise<void> | null = null;
  private generation = 0;
  private disposed = false;
  private failure: string | null = null;
  private readonly instances = new Map<number, Instance>();

  async ensure(game: GameData): Promise<void> {
    if (this.disposed) throw new Error('Fighter floor graphics are disposed');
    if (!sameBuild(game.build)) throw new Error('Fighter floor belongs to a different APK build');
    if (this.manifest) { validateFighterFloor(this.manifest, game); return; }
    if (this.pending) { await this.pending; if (!this.manifest) throw new Error('Fighter floor acquisition cancelled'); validateFighterFloor(this.manifest, game); return; }
    const generation = this.generation;
    const pending = (async () => {
      const textures: Texture[] = []; let library: CombatGraphLibrary | null = null;
      try {
        const b = FIGHTER_FLOOR_BUILD, manifest = JSON.parse(new TextDecoder().decode(await bytes(b.manifest))) as FighterFloorManifest;
        validateFighterFloor(manifest, game);
        const entry = manifest.graphs[b.source], graph = JSON.parse(new TextDecoder().decode(await bytes(entry.path, entry.sha256))) as CombatGraph;
        if (!graph.build || !sameBuild(graph.build) || graph.source !== b.source || graph.sourceSha256 !== b.sourceSha256 || Object.keys(graph.modifiers).length || Object.keys(graph.texts).length) throw new Error('Fighter floor source graph is unresolved');
        const branches = floorBranches(graph, manifest);
        for (const entry of graph.textures) {
          if (!entry.path.startsWith(b.directory) || !entry.sha256 || !/^[a-f0-9]{64}$/.test(entry.sha256) || ![entry.width, entry.height].every(v => Number.isInteger(v) && v > 0)) throw new Error('Fighter floor atlas metadata is invalid');
          const image = new Image(), url = URL.createObjectURL(new Blob([await bytes(entry.path, entry.sha256)], { type: 'image/png' }));
          try { image.src = url; await image.decode(); } finally { URL.revokeObjectURL(url); }
          if (image.naturalWidth !== entry.width || image.naturalHeight !== entry.height) throw new Error('Fighter floor atlas dimensions changed');
          const texture = new Texture(image); texture.generateMipmaps = false; texture.minFilter = texture.magFilter = LinearFilter; texture.needsUpdate = true; textures.push(texture);
        }
        library = new CombatGraphLibrary(branches, textures);
        if (generation !== this.generation || this.disposed) throw new Error('Fighter floor acquisition cancelled');
        this.library = library; this.textures = textures; this.manifest = manifest; this.failure = null;
      } catch (error) {
        library?.dispose(); textures.forEach(texture => texture.dispose());
        if (generation === this.generation) this.failure = error instanceof Error ? error.message : String(error);
        throw error;
      }
    })();
    this.pending = pending;
    try { await pending; } finally { if (this.pending === pending) this.pending = null; }
  }

  create(fighter: Fighter, role: Role) {
    if (!this.manifest) throw new Error('Fighter floor graphics have not been acquired');
    const character = this.manifest.characters[fighter.brawler.id];
    if (!character) throw new Error(`Fighter floor character is unresolved: ${fighter.brawler.id}`);
    return this.createSource(fighter.id, fighter.brawler.id, character, role);
  }

  createTrainingTarget(target: TrainingTarget, role: Role) {
    if (target.character.Name !== target.characterId || Number(target.character.InstanceID) !== target.characterInstanceId
      || target.character.DefaultSkin !== target.actorPackageId) throw new Error('Training floor source character changed');
    return this.createSource(target.id, target.characterId, target.character, role);
  }

  private createSource(id: number, sourceId: string, character: Row, role: Role) {
    if (!this.library || !this.manifest) throw new Error('Fighter floor graphics have not been acquired');
    if (this.instances.has(id)) throw new Error(`Duplicate fighter floor: ${id}`);
    const badge = this.manifest.badges[character.HealthBar];
    if (!badge || !ROLES.includes(role)) throw new Error(`Fighter floor role is unresolved: ${sourceId}/${role}`);
    const exportName = badge.roles[role];
    const base = new CombatClip(this.library, branch(exportName, 'base')), root = new Group();
    root.name = `source-fighter-floor:${id}`; root.visible = false; root.add(base.root);
    this.instances.set(id, { root, base, pulse: null, role, brawler: sourceId, exportName,
      phase: 'base', elapsed: 0, scale: fighterFloorScale(character), failure: null });
    return root;
  }

  update(fighter: Fighter, visible: boolean, aimingSuper: boolean, dt: number, camera: Camera) {
    return this.updateSource(fighter, fighter.brawler.id, fighter.superCharge, visible, aimingSuper, dt, camera);
  }

  updateTrainingTarget(target: TrainingTarget, visible: boolean, dt: number, camera: Camera) {
    return this.updateSource(target, target.characterId, 0, visible, false, dt, camera);
  }

  private updateSource(fighter: Pick<Fighter, 'id' | 'x' | 'y' | 'hp' | 'maxHp'>,
    sourceId: string, superCharge: number, visible: boolean, aimingSuper: boolean, dt: number, camera: Camera) {
    const instance = this.instances.get(fighter.id);
    if (!instance) throw new Error(`Fighter floor instance is unresolved: ${fighter.id}`);
    try {
      if (sourceId !== instance.brawler || ![fighter.x, fighter.y, fighter.hp, fighter.maxHp, superCharge, dt].every(Number.isFinite) || fighter.hp < 0 || fighter.hp > fighter.maxHp || fighter.maxHp <= 0 || superCharge < 0 || superCharge > 1 || dt < 0) throw new Error('Fighter floor snapshot is invalid');
      const shown = visible && fighter.hp > 0, phase: Phase = !shown || superCharge < 1 ? 'base' : aimingSuper ? 'aim' : 'ready';
      if (phase !== instance.phase || instance.failure) {
        instance.pulse?.root.removeFromParent(); instance.pulse?.dispose(); instance.pulse = null;
        instance.phase = phase; instance.elapsed = 0;
        if (phase !== 'base') {
          instance.pulse = new CombatClip(this.library!, branch(instance.exportName, phase)); instance.root.add(instance.pulse.root);
        }
      } else if (shown) instance.elapsed += dt;
      instance.failure = null; delete instance.root.userData.failure;
      instance.root.visible = shown;
      if (!shown) return true;
      instance.root.position.set(fighter.x, POLICY.floorY, fighter.y);
      const scale = instance.scale / FIGHTER_FLOOR_BUILD.displayTile;
      instance.base.update(0, 0, camera, scale, 0, 1, { order: POLICY.baseOrder });
      instance.base.root.rotation.set(-Math.PI / 2, 0, 0);
      if (instance.pulse) {
        const graph = this.library!.graph, root = graph.clips[instance.pulse.timeline.root], child = graph.clips[root.children[root.frames[0][0][0]]];
        const time = fighterFloorTime(instance.elapsed, child.frames.length, child.fps);
        instance.pulse.update(time, 0, camera, scale, 0, 1, { order: POLICY.superOrder });
        instance.pulse.root.rotation.set(-Math.PI / 2, 0, 0);
      }
      return true;
    } catch (error) {
      instance.failure = error instanceof Error ? error.message : String(error);
      instance.root.userData.failure = instance.failure; instance.root.visible = false;
      instance.pulse?.root.removeFromParent(); instance.pulse?.dispose(); instance.pulse = null; instance.phase = 'base'; instance.elapsed = 0;
      return false;
    }
  }

  get diagnostics() { return { prepared: !!this.library, textures: this.textures.length, failure: this.failure, instances: [...this.instances].map(([id, i]) => ({ id, role: i.role, brawler: i.brawler, phase: i.phase, elapsed: i.elapsed, scale: i.scale, visible: i.root.visible, failure: i.failure })) }; }
  clear() { for (const instance of this.instances.values()) { instance.base.dispose(); instance.pulse?.dispose(); instance.root.removeFromParent(); } this.instances.clear(); }
  release() { this.generation++; this.pending = null; this.clear(); this.library?.dispose(); this.library = null; this.textures.forEach(texture => texture.dispose()); this.textures = []; this.manifest = null; this.failure = null; }
  dispose() { this.disposed = true; this.release(); }
}
