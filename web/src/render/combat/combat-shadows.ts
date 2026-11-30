import { Group, LinearFilter, Texture, type Camera } from 'three';
import type { GameData, Row } from '../../game/core/types';
import { CombatClip, CombatGraphLibrary, type CombatGraph } from './combat-clip';
import { PENNY_RUNTIME_BUILD } from './penny-runtime-build';
import type { PresentationCompanion } from '../actors/presentation';

export const COMBAT_SHADOW_BUILD = {
  build: { version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2' },
  source: 'sc/ui.sc', sourceSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  manifest: '/assets/combat-shadows/manifest.json', directory: '/assets/combat-shadows/graphs/',
  export: 'player_shadow', radiusFactor: Math.fround(.006), displayTile: 48,
} as const;
const POLICY = { floorY: .025, renderOrder: -20 } as const;
const FIELDS = ['Name', 'CollisionRadius', 'CarryableType'] as const;
export interface ShadowManifest {
  build: GameData['build']; sourceSha256: string; characters: Record<string, Row>;
  summons: Record<string, { actor: string; character: string; skin: string; skinConf: string; model: string; modelSha256: string; Scale: string }>;
  exports: Record<string, string[]>;
  graphs: Record<string, { path: string; sha256: string; sourceSha256: string }>;
}
interface Snapshot { id: number; x: number; y: number; hp: number; maxHp: number }
interface Instance { root: Group; clip: CombatClip; source: string; radius: string; scale: number; failure: string | null }
const sameBuild = (build: GameData['build']) => build?.version === COMBAT_SHADOW_BUILD.build.version && build.sha === COMBAT_SHADOW_BUILD.build.sha;

export function combatShadowScale(character: Row) {
  const value = character.CollisionRadius;
  if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) <= 0 || character.CarryableType !== '') throw new Error('Normal combat shadow source is invalid');
  const scale = Math.max(1, Math.fround(Number(value) * COMBAT_SHADOW_BUILD.radiusFactor));
  if (!Number.isFinite(scale)) throw new Error('Combat shadow scale exceeds source float range');
  return scale;
}
export function validateCombatShadows(manifest: ShadowManifest, game: GameData) {
  const b = COMBAT_SHADOW_BUILD;
  if (!sameBuild(manifest.build) || !sameBuild(game.build) || manifest.sourceSha256 !== b.sourceSha256) throw new Error('Combat shadows belong to a different APK build');
  for (const entity of [...game.roster, ...game.pets]) {
    const row = manifest.characters[entity.id];
    if (!row || FIELDS.some(field => row[field] !== entity.character[field])) throw new Error(`Combat shadow binding is unresolved: ${entity.id}`);
    combatShadowScale(row);
  }
  for (const pet of game.pets) {
    const binding = manifest.summons[pet.id];
    const cannon = pet.id === 'cannon' && binding?.actor === PENNY_RUNTIME_BUILD.actor && binding.model === PENNY_RUNTIME_BUILD.references.model.url && binding.modelSha256 === PENNY_RUNTIME_BUILD.references.model.sha256;
    if (!binding || binding.character !== pet.character.Name || binding.skin !== pet.character.DefaultSkin || binding.Scale !== pet.character.Scale || !binding.actor || !binding.skinConf || (pet.id === 'cannon' ? !cannon : !binding.model.startsWith('/assets/models/')) || !/^[a-f0-9]{64}$/.test(binding.modelSha256)) throw new Error(`Combat summon binding is unresolved: ${pet.id}`);
  }
  const graph = manifest.graphs[b.source];
  if (!graph?.path.startsWith(b.directory) || !/^[a-f0-9]{64}$/.test(graph.sha256) || graph.sourceSha256 !== b.sourceSha256 || manifest.exports[b.source]?.length !== 1 || manifest.exports[b.source][0] !== b.export) throw new Error('Combat shadow graph identity is unresolved');
}
async function bytes(path: string, expected?: string) {
  const response = await fetch(path); if (!response.ok) throw new Error(`Combat shadow: HTTP ${response.status} ${path}`);
  const raw = await response.arrayBuffer();
  if (expected) {
    const actual = [...new Uint8Array(await crypto.subtle.digest('SHA-256', raw))].map(v => v.toString(16).padStart(2, '0')).join('');
    if (actual !== expected) throw new Error(`Combat shadow resource identity changed: ${path}`);
  }
  return raw;
}

export class CombatShadowGraphics {
  async registerCannon(base: GameData, game: GameData, source: PresentationCompanion) {
    await this.ensure(base);
    if (source.id !== PENNY_RUNTIME_BUILD.actor || source.model !== PENNY_RUNTIME_BUILD.references.model.url || !source.skin) throw new Error('Cannon shadow actor source changed');
    const prior = this.manifest!;
    const next: ShadowManifest = { ...prior, characters: { ...prior.characters, cannon: { ...source.character } },
      summons: { ...prior.summons, cannon: { actor: source.id, character: source.character.Name, skin: source.skin.Name,
        skinConf: source.skinConf.Name, model: source.model, modelSha256: PENNY_RUNTIME_BUILD.references.model.sha256, Scale: source.character.Scale } } };
    validateCombatShadows(next, game); this.manifest = next;
  }
  private manifest: ShadowManifest | null = null;
  private library: CombatGraphLibrary | null = null;
  private textures: Texture[] = [];
  private pending: Promise<void> | null = null;
  private generation = 0;
  private disposed = false;
  private failure: string | null = null;
  private readonly instances = new Map<number, Instance>();
  async ensure(game: GameData): Promise<void> {
    if (this.disposed) throw new Error('Combat shadows are disposed');
    if (!sameBuild(game.build)) throw new Error('Combat shadows belong to a different APK build');
    if (this.manifest) { validateCombatShadows(this.manifest, game); return; }
    if (this.pending) { await this.pending; if (!this.manifest) throw new Error('Combat shadow acquisition cancelled'); validateCombatShadows(this.manifest, game); return; }
    const generation = this.generation;
    const pending = (async () => {
      const textures: Texture[] = []; let library: CombatGraphLibrary | null = null;
      try {
        const b = COMBAT_SHADOW_BUILD, manifest = JSON.parse(new TextDecoder().decode(await bytes(b.manifest))) as ShadowManifest;
        validateCombatShadows(manifest, game);
        const entry = manifest.graphs[b.source], graph = JSON.parse(new TextDecoder().decode(await bytes(entry.path, entry.sha256))) as CombatGraph;
        if (!sameBuild(graph.build!) || graph.source !== b.source || graph.sourceSha256 !== b.sourceSha256 || Object.keys(graph.exports).length !== 1 || graph.exports[b.export] === undefined || Object.keys(graph.modifiers).length || Object.keys(graph.texts).length) throw new Error('Combat shadow source graph is unresolved');
        for (const entry of graph.textures) {
          if (!entry.path.startsWith(b.directory) || !entry.sha256 || !/^[a-f0-9]{64}$/.test(entry.sha256) || ![entry.width, entry.height].every(v => Number.isSafeInteger(v) && v > 0)) throw new Error('Combat shadow atlas metadata is invalid');
          const image = new Image(), url = URL.createObjectURL(new Blob([await bytes(entry.path, entry.sha256)], { type: 'image/png' }));
          try { image.src = url; await image.decode(); } finally { URL.revokeObjectURL(url); }
          if (image.naturalWidth !== entry.width || image.naturalHeight !== entry.height) throw new Error('Combat shadow atlas dimensions changed');
          const texture = new Texture(image); texture.generateMipmaps = false; texture.minFilter = texture.magFilter = LinearFilter; texture.needsUpdate = true; textures.push(texture);
        }
        library = new CombatGraphLibrary(graph, textures);
        if (generation !== this.generation || this.disposed) throw new Error('Combat shadow acquisition cancelled');
        this.library = library; this.textures = textures; this.manifest = manifest; this.failure = null;
      } catch (error) {
        library?.dispose(); textures.forEach(texture => texture.dispose());
        if (generation === this.generation) this.failure = error instanceof Error ? error.message : String(error);
        throw error;
      }
    })();
    this.pending = pending; try { await pending; } finally { if (this.pending === pending) this.pending = null; }
  }
  create(id: number, source: string) {
    if (!this.library || !this.manifest) throw new Error('Combat shadows have not been acquired');
    if (!Number.isSafeInteger(id) || this.instances.has(id)) throw new Error(`Invalid or duplicate combat shadow: ${id}`);
    const row = this.manifest.characters[source]; if (!row) throw new Error(`Combat shadow source is unresolved: ${source}`);
    const root = new Group(), clip = new CombatClip(this.library, COMBAT_SHADOW_BUILD.export);
    root.name = `source-combat-shadow:${id}`; root.visible = false; root.add(clip.root);
    this.instances.set(id, { root, clip, source, radius: row.CollisionRadius, scale: combatShadowScale(row), failure: null });
    return root;
  }
  update(snapshot: Snapshot, source: string, character: Row, visible: boolean, camera: Camera) {
    const instance = this.instances.get(snapshot.id); if (!instance) throw new Error(`Combat shadow instance is unresolved: ${snapshot.id}`);
    try {
      if (source !== instance.source || character.CollisionRadius !== instance.radius || character.CarryableType !== '' || ![snapshot.x, snapshot.y, snapshot.hp, snapshot.maxHp, Math.fround(snapshot.x), Math.fround(snapshot.y)].every(Number.isFinite) || snapshot.hp < 0 || snapshot.hp > snapshot.maxHp || snapshot.maxHp <= 0) throw new Error('Combat shadow snapshot or binding is invalid');
      instance.root.visible = visible && snapshot.hp > 0; instance.failure = null;
      if (!instance.root.visible) return true;
      instance.root.position.set(snapshot.x, POLICY.floorY, snapshot.y);
      instance.clip.update(0, 0, camera, instance.scale / COMBAT_SHADOW_BUILD.displayTile, 0, 1, { order: POLICY.renderOrder });
      instance.clip.root.rotation.set(-Math.PI / 2, 0, 0);
      return true;
    } catch (error) { instance.root.visible = false; instance.failure = error instanceof Error ? error.message : String(error); return false; }
  }
  releaseInstance(id: number) { const instance = this.instances.get(id); if (instance) { instance.clip.dispose(); instance.root.removeFromParent(); this.instances.delete(id); } }
  hideAll(reason: string) { for (const instance of this.instances.values()) { instance.root.visible = false; instance.failure = reason; } }
  clear() { for (const id of this.instances.keys()) this.releaseInstance(id); }
  release() { this.generation++; this.pending = null; this.clear(); this.library?.dispose(); this.library = null; this.textures.forEach(t => t.dispose()); this.textures = []; this.manifest = null; this.failure = null; }
  dispose() { this.disposed = true; this.release(); }
  get diagnostics() { return { prepared: !!this.library, textures: this.textures.length, failure: this.failure, instances: [...this.instances].map(([id, i]) => ({ id, source: i.source, visible: i.root.visible, scale: i.scale, position: i.root.position.toArray(), failure: i.failure })) }; }
}
