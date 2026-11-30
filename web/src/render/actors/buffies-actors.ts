import type { Row } from '../../game/core/types';
import type { PreparedBuffiesResult } from '../../platform/progression/buffies-delivery';
import { ModelLibrary, type ActorModel, type ActorManifestSource, type StandaloneActorManifest } from './models';
import type { NativeAnimationManifest } from './native-animation';

export const BUFFIES_ACTOR_BUILD = {
  version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  bundle: '/assets/buffies/bundle.json', bundleSha256: '857fc8a5ba0a181452c22f7d85337e2c57210dfca71423ab9693a118434a087b',
  actors: 131, sourceSkins: 132, sourceFaces: 122,
  contexts: { buy: 'BuyScreen', unlocking: 'UnlockingFlow', afterUnlocking: 'AfterUnlockingFlow' }, offsetFactor: Math.fround(0.1), scaleFactor: Math.fround(0.01),
} as const;
interface BuffiesActorSource { id: string; skinIndex: number; model: string; skin: Row; skinConf: Row; character: Row; offsets: Row; animationAliases: Record<string, string> }
interface BuffiesActorManifest extends StandaloneActorManifest { actors: Record<string, BuffiesActorSource>; unresolved: { id: string; skin: string; error: string }[]; odinMaterialBindings: boolean }
interface BuffiesActorBundle { build: { version: string; sha: string }; manifests: Record<'actors' | 'animations' | 'materials' | 'faces', ActorManifestSource> }

export async function checkedActorJson<T>(entry: ActorManifestSource): Promise<T> {
  const response = await fetch(entry.path); if (!response.ok) throw new Error(`Buffies actor source returned HTTP ${response.status}: ${entry.path}`);
  const bytes = await response.arrayBuffer(), hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
  if (hash !== entry.sha256) throw new Error(`Buffies actor source identity changed: ${entry.path}`);
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

export function buffiesUnlockSettings(row: Row, context: keyof typeof BUFFIES_ACTOR_BUILD.contexts) {
  const prefix = BUFFIES_ACTOR_BUILD.contexts[context]; if (!prefix) throw new Error('Unsupported Buffies actor context');
  const integer = (text: string) => { if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(Number(text))) throw new Error('Incomplete Buffies actor offset record'); return Number(text); };
  if (typeof row[prefix + 'Offset'] !== 'string') throw new Error('Missing Buffies actor offset record');
  const offset = row[prefix + 'Offset'].split(';').map(integer);
  if (offset.length !== 3) throw new Error('Incomplete Buffies actor offset vector');
  const rotation = Math.fround(integer(row[prefix + 'Rotation']));
  const scale = Math.fround(Math.fround(integer(row[prefix + 'Scale'])) * BUFFIES_ACTOR_BUILD.scaleFactor);
  return { rotation, offset: offset.map(v => Math.fround(Math.fround(v) * BUFFIES_ACTOR_BUILD.offsetFactor)), scale };
}

export class BuffiesActorLibrary {
  readonly models = new ModelLibrary();
  private readonly pending = new Set<Promise<void>>();
  private readonly active = new Set<ActorModel>();
  private disposed = false;
  private constructor(readonly data: BuffiesActorManifest) {}

  static async load() {
    const bundle = await checkedActorJson<BuffiesActorBundle>({ path: BUFFIES_ACTOR_BUILD.bundle, sha256: BUFFIES_ACTOR_BUILD.bundleSha256 });
    if (bundle.build.version !== BUFFIES_ACTOR_BUILD.version || bundle.build.sha !== BUFFIES_ACTOR_BUILD.sha) throw new Error('Buffies actors belong to a different build');
    const [data, animations] = await Promise.all([checkedActorJson<BuffiesActorManifest>(bundle.manifests.actors), checkedActorJson<NativeAnimationManifest>(bundle.manifests.animations)]);
    if (!data.odinMaterialBindings || Object.keys(data.actors).length !== BUFFIES_ACTOR_BUILD.actors || data.unresolved.length + Object.keys(data.actors).length !== BUFFIES_ACTOR_BUILD.sourceSkins) throw new Error('Buffies actor catalogue is incomplete');
    const indices = new Set<number>();
    for (const [id, source] of Object.entries(data.actors)) {
      if (id !== `buffies_${source.skinIndex}` || indices.has(source.skinIndex) || source.skinConf.Character.split(';')[0] !== source.character.Name
          || source.offsets.BuddyCharacter !== source.character.Name || source.skin.Conf !== source.skinConf.Name) throw new Error(`Buffies actor binding is incomplete: ${id}`);
      indices.add(source.skinIndex); buffiesUnlockSettings(source.offsets, 'buy'); buffiesUnlockSettings(source.offsets, 'unlocking'); buffiesUnlockSettings(source.offsets, 'afterUnlocking');
    }
    const library = new BuffiesActorLibrary(data);
    try { await library.models.loadStandalone(data, animations, bundle.manifests.faces, bundle.manifests.materials); return library; }
    catch (error) { library.models.dispose(); throw error; }
  }

  source(skinIndex: number) {
    if (this.disposed) throw new Error('Buffies actor library is disposed');
    const id = `buffies_${skinIndex}`, source = this.data.actors[id];
    if (!source) {
      const missing = this.data.unresolved.find(entry => entry.id === id);
      throw new Error(missing ? `Buffies actor source is unresolved: ${missing.skin}: ${missing.error}` : `Unknown Buffies actor skin: ${skinIndex}`);
    }
    return source;
  }
  async ensure(skinIndex: number) {
    const source = this.source(skinIndex), pending = this.models.ensure([source.id]); this.pending.add(pending);
    try { await pending; if (this.disposed) throw new Error('Buffies actor acquisition was cancelled'); }
    finally { this.pending.delete(pending); }
  }
  instantiate(skinIndex: number): ActorModel {
    const actor = this.models.sourcePresentation(this.source(skinIndex).id), stop = actor.stop;
    this.active.add(actor); actor.stop = () => { if (this.active.delete(actor)) stop(); }; return actor;
  }
  async prepare(result: PreparedBuffiesResult) {
    const source = this.source(result.skin.index);
    if (source.skin.Name !== result.skin.name || source.character.Name !== result.skin.character) throw new Error('Prepared Buffies result and actor identities differ');
    await this.ensure(source.skinIndex); return source;
  }
  settings(skinIndex: number, context: keyof typeof BUFFIES_ACTOR_BUILD.contexts) { return buffiesUnlockSettings(this.source(skinIndex).offsets, context); }
  dispose() {
    if (this.disposed) return; this.disposed = true;
    for (const actor of [...this.active]) actor.stop();
    if (this.pending.size) void Promise.allSettled([...this.pending]).then(() => this.models.dispose());
    else this.models.dispose();
  }
}
