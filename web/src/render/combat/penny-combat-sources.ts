import { ClampToEdgeWrapping, LinearFilter, NoColorSpace, Texture, TextureLoader } from 'three';
import type { GameData, Row } from '../../game/core/types';
import { CombatGraphLibrary, type CombatGraph } from './combat-clip';
import type { NativeEffect, NativeEmitter } from '../effects/effects-source';
import { PENNY_COMBAT_BUILD } from './penny-combat-build';
import { PENNY_ATLAS_WINDOWS } from './penny-atlas-window-build';

interface GraphSource { path: string; sha256: string; source: string; sourceSha256: string; exports: Record<string, number> }
export interface CannonCombatData {
  build: GameData['build']; kind: 'cannon'; actor: string; character: Row;
  effects: Record<string, NativeEffect>; emitters: Record<string, NativeEmitter>;
  areas: Record<string, Row>; projectiles: Record<string, Row>;
  projectileGraphic: { source: Row; blue: string; red: string; blueModel: string; redModel: string };
  graphs: GraphSource[];
  sounds: Record<string, { path: string; sha256: string; volume: number; source: Row }>;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => sameValue(value, b[i]));
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}

export function mergeCannonRecords<T>(base: Record<string, T>, addition: Record<string, T>): Record<string, T> {
  for (const [name, value] of Object.entries(addition)) if (Object.hasOwn(base, name) && !sameValue(base[name], value)) throw new Error(`Cannon extension changed existing source: ${name}`);
  return { ...addition, ...base };
}

async function acquire(path: string, expected: string) {
  if (!path.startsWith('/assets/') || path.split('/').includes('..') || !/^[a-f0-9]{64}$/.test(expected)) throw new Error('Invalid cannon resource identity');
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Cannon resource returned HTTP ${response.status}: ${path}`);
  const bytes = await response.arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (hash !== expected) throw new Error(`Cannon resource identity changed: ${path}`);
  return bytes;
}

export class PennyCombatSources {
  private readonly graphs = new Map<string, CombatGraphLibrary>();
  private readonly textures = new Map<string, Promise<Texture>>();
  private disposed = false;
  private constructor(readonly data: CannonCombatData) {}

  static async load() {
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await acquire(PENNY_COMBAT_BUILD.path, PENNY_COMBAT_BUILD.sha256))) as CannonCombatData;
    if (data.build?.version !== PENNY_COMBAT_BUILD.build.version || data.build?.sha !== PENNY_COMBAT_BUILD.build.sha
        || data.kind !== 'cannon' || data.actor !== 'ArtilleryDudeTurret' || data.character.Name !== data.actor
        || data.graphs.length !== 4 || new Set(data.graphs.map(graph => graph.path)).size !== 4) throw new Error('Cannon combat source package changed');
    const owner = new PennyCombatSources(data);
    try {
      const results = await Promise.allSettled([
        ...data.graphs.map(entry => owner.loadGraph(entry)),
        ...Object.entries(data.sounds).map(async ([name, sound]) => {
          if (!['Penny_turret_spawn', 'Wiz_barley_fireball_hit'].includes(name) || !sound.path.startsWith('/assets/native/penny_cannon/audio/') || !Number.isFinite(sound.volume) || sound.volume < 0 || sound.volume > 1) throw new Error('Cannon sound source changed');
          await acquire(sound.path, sound.sha256);
        }),
      ]);
      const failure = results.find(result => result.status === 'rejected');
      if (failure?.status === 'rejected') throw failure.reason;
      return owner;
    } catch (error) { owner.dispose(); throw error; }
  }

  private async texture(entry: CombatGraph['textures'][number]) {
    if (!entry.sha256 || ![entry.width, entry.height].every(value => Number.isInteger(value) && value > 0)) throw new Error('Cannon atlas identity is unresolved');
    const key = `${entry.sha256}:${entry.width}:${entry.height}`;
    let task = this.textures.get(key);
    if (!task) {
      task = (async () => {
        const bytes = await acquire(entry.path, entry.sha256!);
        const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
        let texture: Texture | undefined;
        try {
          texture = await new TextureLoader().loadAsync(url);
          const image = texture.image as { width?: number; height?: number } | undefined;
          if (image?.width !== entry.width || image?.height !== entry.height) throw new Error('Cannon atlas dimensions changed');
          texture.generateMipmaps = false; texture.minFilter = texture.magFilter = LinearFilter;
          texture.flipY = true; texture.wrapS = texture.wrapT = ClampToEdgeWrapping; texture.colorSpace = NoColorSpace;
          return texture;
        } catch (error) { texture?.dispose(); throw error; }
        finally { URL.revokeObjectURL(url); }
      })();
      this.textures.set(key, task);
    }
    return task;
  }

  private async loadGraph(entry: GraphSource) {
    const transport = PENNY_ATLAS_WINDOWS.graphs[entry.path as keyof typeof PENNY_ATLAS_WINDOWS.graphs];
    if (!transport || transport.originalSha256 !== entry.sha256 || PENNY_ATLAS_WINDOWS.originalPackageSha256 !== PENNY_COMBAT_BUILD.sha256 ||
        PENNY_ATLAS_WINDOWS.build.version !== this.data.build.version || PENNY_ATLAS_WINDOWS.build.sha !== this.data.build.sha) throw new Error('Cannon atlas transport source changed');
    const graph = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await acquire(transport.path, transport.sha256))) as CombatGraph;
    if (graph.build?.version !== this.data.build.version || graph.build?.sha !== this.data.build.sha
        || graph.source !== entry.source || graph.sourceSha256 !== entry.sourceSha256
        || graph.textures.length !== 1 || graph.textures[0].width !== transport.dimensions[0] || graph.textures[0].height !== transport.dimensions[1]
        || Object.keys(graph.exports).length !== Object.keys(entry.exports).length
        || Object.entries(entry.exports).some(([name, id]) => graph.exports[name] !== id)) throw new Error('Cannon graph source or exports changed');
    const results = await Promise.allSettled(graph.textures.map(entry => this.texture(entry)));
    const failure = results.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
    const textures = results.map(result => (result as PromiseFulfilledResult<Texture>).value);
    this.graphs.set(entry.path, new CombatGraphLibrary(graph, textures, false, 'none', new Map([[0, transport.window]])));
  }

  graph(source: string, name: string) {
    if (this.disposed) throw new Error('Cannon combat sources are disposed');
    return [...this.graphs.values()].find(library => library.graph.source === source && library.graph.exports[name] !== undefined);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const graph of this.graphs.values()) graph.dispose();
    for (const texture of this.textures.values()) void texture.then(value => value.dispose(), () => {});
    this.graphs.clear(); this.textures.clear();
  }
}
