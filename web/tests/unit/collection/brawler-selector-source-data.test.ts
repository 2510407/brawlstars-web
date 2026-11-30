import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { NativeUI, type NativeData, type NativeState } from '../../../src/ui/core/native.ts';

const repo = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const packageDir = path.join(repo, 'research/native/brawler-selector-assets');
const readJson = async <T>(file: string) => JSON.parse(await readFile(file, 'utf8')) as T;
const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

type Manifest = {
  provenance: { sources: Record<string, { apkEntry: string; sha256: string; bytes: number; exactEntryMatch: boolean }> };
  files: { path: string; bytes: number; sha256: string }[];
};
type Scene = {
  source: string; sourceSha256: string; nativeVersion: number; exports: Record<string, number>;
  clips: Record<string, { children: number[]; names: string[]; frames: number[][][]; labels: Record<string, number>; fps: number; scalingGrid: unknown; blending: number[] }>;
  shapes: Record<string, { commands: { texture: number; vertices: number[][] }[]; tiles: { path: string; x: number; y: number; width: number; height: number }[] }>;
  texts: Record<string, { id: number; font_name: string; text: string; left: number; top: number; right: number; bottom: number; font_color: number; outline_color: number; font_size: number; align: number; styles: number }>;
  modifiers: Record<string, number>; matrices: number[][]; colors: number[][];
  atlases: Record<string, { path: string; width: number; height: number; sha256: string }>;
};

async function packageFiles(dir: string, prefix = ''): Promise<string[]> {
  const result: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const relative = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) result.push(...await packageFiles(path.join(dir, entry.name), relative));
    else result.push(relative);
  }
  return result;
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) freezeDeep(child);
  }
  return value;
}

function textState(scene: Scene, root: string): NativeState {
  const replacements = new Map<string, string>();
  const visit = (id: number, currentPath: string, stack: Set<number>) => {
    if (scene.texts[id]) replacements.set(currentPath, 'SYNTHETIC TEXT');
    const clip = scene.clips[id];
    if (!clip || stack.has(id)) return;
    const next = new Set(stack).add(id);
    for (const [childIndex] of clip.frames[0] ?? []) {
      const child = clip.children[childIndex];
      const name = clip.names[childIndex] || `@${childIndex}`;
      visit(child, `${currentPath}/${name}`, next);
    }
  };
  visit(scene.exports[root], root, new Set());
  return { text: replacements };
}

function nativeData(scene: Scene): NativeData {
  const textures = Object.fromEntries(Object.entries(scene.atlases).map(([id, atlas]) => [id, {
    path: `/research/native/brawler-selector-assets/${atlas.path}`, width: atlas.width, height: atlas.height,
  }]));
  const sprites = Object.fromEntries(Object.entries(scene.shapes).map(([id, shape]) => [id, {
    x: shape.tiles[0]?.x ?? 0, y: shape.tiles[0]?.y ?? 0,
    width: shape.tiles[0]?.width ?? 0, height: shape.tiles[0]?.height ?? 0,
    tiles: shape.tiles.map(tile => ({ ...tile, path: `/research/native/brawler-selector-assets/${tile.path}` })),
  }]));
  return {
    source: { sourceSha256: scene.sourceSha256, version: scene.nativeVersion, unresolved: [] },
    exports: scene.exports, clips: scene.clips as NativeData['clips'],
    shapes: Object.fromEntries(Object.entries(scene.shapes).map(([id, shape]) => [id, shape.commands])) as NativeData['shapes'],
    texts: scene.texts, modifiers: scene.modifiers, matrices: scene.matrices as NativeData['matrices'],
    colors: scene.colors as NativeData['colors'], textures, sprites,
  };
}

test('brawler selector package has the exact manifest inventory and hashes', async () => {
  const manifest = await readJson<Manifest>(path.join(packageDir, 'manifest.json'));
  const listed = new Map(manifest.files.map(file => [file.path, file]));
  assert.equal(listed.size, 293, 'manifest has 293 unique package files');
  const actual = (await packageFiles(packageDir)).filter(file => !['manifest.json', 'independent-review.json', 'data-test-notes.json', 'web-publication.json', 'publication-notes.json', 'publication-test-notes.json'].includes(file)).sort();
  assert.deepEqual(actual, [...listed.keys()].sort(), 'no package files are missing or unlisted');
  for (const [relative, record] of listed) {
    const bytes = await readFile(path.join(packageDir, relative));
    assert.equal(bytes.length, record.bytes, `${relative} byte count`);
    assert.equal(sha256(bytes), record.sha256, `${relative} SHA-256`);
  }
});

test('source-qualified selector exports keep their own SC identity', async () => {
  const manifest = await readJson<Manifest>(path.join(packageDir, 'manifest.json'));
  const review = await readJson<{ verification: { manifestFiles: { listed: number; present: number; sizeAndSha256Match: number }; sourceBytes: Record<string, { apkEntry: string; sha256: string; rawByteIdenticalToApkEntry: boolean }>; graphReferences: { exportRoots: number; missingRootNodes: number; clipChildReferences: number; missingClipChildren: number } } }>(path.join(packageDir, 'independent-review.json'));
  assert.equal(review.verification.manifestFiles.listed, 293);
  assert.equal(review.verification.manifestFiles.present, 293);
  assert.equal(review.verification.manifestFiles.sizeAndSha256Match, 293);
  assert.equal(review.verification.graphReferences.missingRootNodes, 0);
  assert.equal(review.verification.graphReferences.missingClipChildren, 0);
  for (const [key, source] of Object.entries(manifest.provenance.sources)) {
    assert.equal(source.exactEntryMatch, true, `${key} has an exact APK entry match`);
    assert.equal(review.verification.sourceBytes[key]?.rawByteIdenticalToApkEntry, true);
    assert.equal(review.verification.sourceBytes[key]?.apkEntry, source.apkEntry);
    assert.equal(review.verification.sourceBytes[key]?.sha256, source.sha256);
  }

  const collection = await readJson<{ exports: Record<string, number> }>(path.join(packageDir, 'brawler_collection/bindings/exports.json'));
  const buddy = await readJson<{ exports: Record<string, number> }>(path.join(packageDir, 'buddy/bindings/exports.json'));
  assert.notEqual(collection.exports.brawler_list, buddy.exports.brawler_list);
  assert.deepEqual(Object.keys(collection.exports).sort(), ['brawler_list', 'brawler_list_screen_hud_right', 'separator_brawlers_class'].sort());
  assert.deepEqual(Object.keys(buddy.exports).sort(), ['brawler_list', 'brawlerselect_list', 'brawler_list_locked', 'brawler_list_currently_unlocking'].sort());
});

test('published selector roots render from immutable source graphs with synthetic text', async () => {
  for (const source of ['brawler_collection', 'buddy']) {
    const file = path.join(packageDir, source, 'frames/scene.json');
    const scene = await readJson<Scene>(file);
    const data = freezeDeep(nativeData(scene));
    const before = JSON.stringify(data);
    const native = new NativeUI(data);
    for (const root of Object.keys(scene.exports)) {
      const svg = native.render(400, 300, [{ name: root, x: 0, y: 0 }], textState(scene, root), `${source}-${root}-`);
      assert.match(svg, /<svg\b/);
      assert.ok(svg.includes('SYNTHETIC TEXT') || !Object.keys(scene.texts).some(id => reachableTexts(scene, scene.exports[root], Number(id))), `${source}.${root} text fixtures if that graph contains text`);
      const ids = new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
      const references = [
        ...[...svg.matchAll(/\b(?:href|xlink:href)="#([^"]+)"/g)].map(match => match[1]),
        ...[...svg.matchAll(/url\(#([^\)]+)\)/g)].map(match => match[1]),
      ];
      for (const reference of references) assert.ok(ids.has(reference), `${source}.${root} resolves SVG reference #${reference}`);
    }
    assert.equal(JSON.stringify(data), before, `${source} graph stays unchanged by rendering`);
  }
});

function reachableTexts(scene: Scene, id: number, target: number, seen = new Set<number>()): boolean {
  if (id === target) return true;
  const clip = scene.clips[id];
  if (!clip || seen.has(id)) return false;
  const next = new Set(seen).add(id);
  return clip.children.some(child => reachableTexts(scene, child, target, next));
}
