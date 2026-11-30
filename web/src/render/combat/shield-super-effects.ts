import type { GameData, Row } from '../../game/core/types';
import type { EffectManifest, NativeEffect, NativeEmitter } from '../effects/effects-source';

const PACKAGE_PATH = '/assets/native/rosa-shield-super/f48e866c6aa122022bcf0c28/package.fbe4eceaa4499766946e9010f3002119bf9e3b699d9ee3792a4ee5738df1ed62.json';
const PACKAGE_SHA256 = 'fbe4eceaa4499766946e9010f3002119bf9e3b699d9ee3792a4ee5738df1ed62';
const BUILD = { version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2' } as const;
const APK_SHA256 = '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88';
const EFFECT = 'rosa_def_ulti_loop';
const SOURCE = 'sc/effects_brawler.sc';
const SCOPED_SOURCE = `${SOURCE}#${EFFECT}`;

interface PackageFile { path: string; sha256: string; bytes: number }
interface GraphPackageEntry {
  path: string; sha256: string; sourceSha256: string; nativeSource: string;
  nativeExport: string; scopedSource: string; clipId: number;
}
interface ShieldPackage {
  schema: 'rosa-shield-super-effects/1';
  build: GameData['build'];
  source: {
    apkSha256: string; apkEntry: string; effectSha256: string; sourceSC: string; sourceSha256: string;
    skill: { Name: string; LoopEffect: string; OverchargedLoopEffect: string };
  };
  routing: { nativeSource: string; scopedSource: string; export: string };
  sourceEffects: Record<string, NativeEffect>;
  effects: Record<string, NativeEffect>;
  emitters: Record<string, NativeEmitter>;
  graphs: Record<string, GraphPackageEntry>;
  files: PackageFile[];
  textures: Array<{ path: string; sha256: string; bytes: number }>;
  baseGraphReuse: { source: string; reason: string; baseManifestEntry: Record<string, unknown> };
}
export interface LoadedShieldSuperEffects { data: ShieldPackage; graph: Record<string, unknown> }

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b)
    && a.length === b.length && a.every((value, i) => sameValue(value, b[i]));
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  return Object.keys(left).length === Object.keys(right).length
    && Object.keys(left).every(key => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}

async function acquire(path: string, expected: string): Promise<ArrayBuffer> {
  if (!path.startsWith('/assets/native/rosa-shield-super/') || path.split('/').includes('..')
      || !/^[a-f0-9]{64}$/.test(expected)) throw new Error('Invalid Rosa shield effect resource identity');
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Rosa shield effect resource returned HTTP ${response.status}: ${path}`);
  const bytes = await response.arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(value => value.toString(16).padStart(2, '0')).join('');
  if (digest !== expected) throw new Error(`Rosa shield effect resource identity changed: ${path}`);
  return bytes;
}

function parseJson<T>(bytes: ArrayBuffer): T {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;
}

function validatePng(bytes: ArrayBuffer, width: number, height: number) {
  const view = new DataView(bytes);
  if (view.byteLength < 24 || view.getUint32(0) !== 0x89504e47 || view.getUint32(16) !== width || view.getUint32(20) !== height)
    throw new Error('Rosa shield effect atlas signature or dimensions changed');
}

function scopedEffect(source: NativeEffect): NativeEffect {
  const components = source.components.map(component => component.type === 'MovieClip' && component.sc.split(' | ', 1)[0] === SOURCE
    ? { ...component, sc: SCOPED_SOURCE } : component);
  return { ...source, components };
}

export async function loadShieldSuperEffects(game: GameData): Promise<LoadedShieldSuperEffects> {
  if (game.build.version !== BUILD.version || game.build.sha !== BUILD.sha) throw new Error('Rosa shield effect build mismatch');
  const data = parseJson<ShieldPackage>(await acquire(PACKAGE_PATH, PACKAGE_SHA256));
  if (data.schema !== 'rosa-shield-super-effects/1' || data.build.version !== BUILD.version || data.build.sha !== BUILD.sha
      || data.source.apkSha256 !== APK_SHA256 || data.source.apkEntry !== `assets/fx/${EFFECT}._bin`
      || data.source.sourceSC !== `assets/${SOURCE}` || data.source.skill.Name !== 'RosaUlti'
      || data.source.skill.LoopEffect !== EFFECT || data.source.skill.OverchargedLoopEffect !== 'rosa_def_overcharge_loop'
      || data.routing.nativeSource !== SOURCE || data.routing.scopedSource !== SCOPED_SOURCE || data.routing.export !== EFFECT
      || !sameValue(data.effects, data.sourceEffects) || !data.effects[EFFECT]?.loop || Object.keys(data.effects).length !== 1
      || Object.keys(data.emitters).length !== 0 || Object.keys(data.graphs).length !== 1 || !data.graphs[SCOPED_SOURCE])
    throw new Error('Rosa shield effect source package changed');
  const skill = game.schemas?.skills?.RosaUlti;
  if (skill && (skill.Name !== 'RosaUlti' || skill.LoopEffect !== EFFECT || skill.OverchargedLoopEffect !== data.source.skill.OverchargedLoopEffect))
    throw new Error('RosaUlti normal/overcharge binding differs from the source package');

  const graphEntry = data.graphs[SCOPED_SOURCE];
  if (graphEntry.nativeSource !== SOURCE || graphEntry.nativeExport !== EFFECT || graphEntry.scopedSource !== SCOPED_SOURCE
      || graphEntry.sourceSha256 !== data.source.sourceSha256 || !Number.isSafeInteger(graphEntry.clipId))
    throw new Error('Rosa shield scoped graph provenance changed');
  const components = data.sourceEffects[EFFECT].components;
  if (components.length !== 1 || components[0].type !== 'MovieClip'
      || components[0].sc.split(' | ', 1)[0] !== SOURCE || components[0].clip.split(' | ', 1)[0] !== EFFECT)
    throw new Error('Rosa shield native effect closure changed');

  const filePaths = new Set<string>();
  const acquired = new Map<string, ArrayBuffer>();
  await Promise.all(data.files.map(async file => {
    if (!file.path || file.path.startsWith('/') || file.path.split('/').includes('..') || filePaths.has(file.path)
        || !Number.isSafeInteger(file.bytes) || file.bytes <= 0) throw new Error('Rosa shield effect package inventory changed');
    filePaths.add(file.path);
    const url = `/assets/native/rosa-shield-super/${PACKAGE_PATH.split('/')[4]}/${file.path}`;
    const bytes = await acquire(url, file.sha256);
    if (bytes.byteLength !== file.bytes) throw new Error(`Rosa shield effect file size changed: ${file.path}`);
    acquired.set(file.path, bytes);
  }));
  const graphPath = graphEntry.path.replace(`/assets/native/rosa-shield-super/${PACKAGE_PATH.split('/')[4]}/`, '');
  const graphFile = data.files.find(file => file.path === graphPath && file.sha256 === graphEntry.sha256);
  if (!graphFile) throw new Error('Rosa shield graph is not in the package inventory');
  const graph = parseJson<Record<string, unknown>>(acquired.get(graphPath)!);
  const exports = graph.exports as Record<string, number> | undefined;
  const graphTextures = graph.textures as Array<{ path: string; sha256: string; width: number; height: number }> | undefined;
  if (graph.source !== SCOPED_SOURCE || graph.sourceSha256 !== data.source.sourceSha256 || graph.nativeSource !== SOURCE
      || graph.nativeExport !== EFFECT || graph.scopedNamespace !== 'normal-rosa-super-only'
      || exports?.[EFFECT] !== graphEntry.clipId || !graph.clips || !graph.shapes || !graphTextures?.length)
    throw new Error('Rosa shield scoped graph content changed');
  if (graphTextures.length !== data.textures.length || data.textures.some(texture => {
    const graphTexture = graphTextures.find(value => value.path === texture.path);
    return !graphTexture || graphTexture.sha256 !== texture.sha256;
  })) throw new Error('Rosa shield atlas graph bindings changed');
  for (const texture of graphTextures) {
    const rel = texture.path.replace(`/assets/native/rosa-shield-super/${PACKAGE_PATH.split('/')[4]}/`, '');
    const file = data.files.find(value => value.path === rel && value.sha256 === texture.sha256);
    if (!file || !acquired.has(rel)) throw new Error('Rosa shield atlas is outside the package');
    validatePng(acquired.get(rel)!, texture.width, texture.height);
  }
  return { data, graph };
}

export function mergeShieldSuperEffects(manifest: EffectManifest, loaded: LoadedShieldSuperEffects): EffectManifest {
  const { data } = loaded;
  if (manifest.build.version !== data.build.version || manifest.build.sha !== data.build.sha) throw new Error('Rosa shield effect merge build mismatch');
  const priorNativeGraph = manifest.graphs[SOURCE] as (Record<string, unknown> & { path: string; sha256: string; sourceSha256: string }) | undefined;
  const baseGraph = data.baseGraphReuse?.baseManifestEntry as Record<string, unknown> | undefined;
  if (!priorNativeGraph || !baseGraph || priorNativeGraph.path !== baseGraph.path || priorNativeGraph.sha256 !== baseGraph.sha256
      || priorNativeGraph.sourceSha256 !== data.source.sourceSha256 || baseGraph.sourceSha256 !== data.source.sourceSha256)
    throw new Error('Rosa shield base graph changed; scoped graph cannot be attached');
  const additionEffects = { [EFFECT]: scopedEffect(data.sourceEffects[EFFECT]) };
  const additionEmitters = data.emitters;
  const additionGraphs = data.graphs as unknown as EffectManifest['graphs'];
  const priorSkill = manifest.skills?.RosaUlti;
  const addedSkill = data.source.skill as Row;
  if (priorSkill && Object.entries(addedSkill).some(([key, value]) => Object.hasOwn(priorSkill, key) && priorSkill[key] !== value))
    throw new Error('RosaUlti source skill binding collision');
  for (const [name, value] of Object.entries(additionEffects)) if (Object.hasOwn(manifest.effects, name) && !sameValue(manifest.effects[name], value))
    throw new Error(`Rosa shield effect source collision: ${name}`);
  for (const [name, value] of Object.entries(additionEmitters)) if (Object.hasOwn(manifest.emitters, name) && !sameValue(manifest.emitters[name], value))
    throw new Error(`Rosa shield emitter source collision: ${name}`);
  for (const [name, value] of Object.entries(additionGraphs)) if (Object.hasOwn(manifest.graphs, name) && !sameValue(manifest.graphs[name], value))
    throw new Error(`Rosa shield scoped graph collision: ${name}`);
  const skills = { ...(manifest.skills ?? {}), RosaUlti: { ...(priorSkill ?? {}), ...addedSkill } };
  return { ...manifest, skills, effects: { ...manifest.effects, ...additionEffects }, emitters: { ...manifest.emitters, ...additionEmitters }, graphs: { ...manifest.graphs, ...additionGraphs } };
}
