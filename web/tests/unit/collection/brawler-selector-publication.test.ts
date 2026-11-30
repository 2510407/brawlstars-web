import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repo = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const packageDir = path.join(repo, 'research/native/brawler-selector-assets');
const sourceFile = path.join(packageDir, 'buddy/frames/scene.json');
const publishedDir = path.join(repo, 'web/public/assets/native/brawler_selector');
const publishedGraphFile = path.join(publishedDir, 'ui.json');
const publicationFile = path.join(packageDir, 'web-publication.json');

type Tile = { path: string; x: number; y: number; width: number; height: number };
type Scene = {
  source: string;
  sourceSha256: string;
  nativeVersion: number;
  exports: Record<string, number>;
  clips: Record<string, unknown>;
  shapes: Record<string, { commands: unknown; tiles: Tile[] }>;
  texts: Record<string, unknown>;
  modifiers: Record<string, number>;
  matrices: number[][];
  colors: number[][];
  atlases: Record<string, { path: string; width: number; height: number }>;
};
type WebGraph = {
  source: { sourceSha256: string; version: number; unresolved: string[] };
  exports: Record<string, number>;
  clips: Record<string, unknown>;
  shapes: Record<string, unknown>;
  texts: Record<string, unknown>;
  modifiers: Record<string, number>;
  matrices: number[][];
  colors: number[][];
  textures: Record<string, { path: string; width: number; height: number }>;
  sprites: Record<string, { x: number; y: number; width: number; height: number; tiles: Tile[] }>;
};
type Publication = {
  sourceSha256: string;
  manifestSha256: string;
  graph: { path: string; sha256: string };
  files: Record<string, { bytes: number; sha256: string }>;
  unresolved: string[];
};
type PackageManifest = { files: { path: string; bytes: number; sha256: string }[] };

const readJson = async <T>(file: string) => JSON.parse(await readFile(file, 'utf8')) as T;
const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const publishedPath = (relative: string) => `/assets/native/brawler_selector/${relative}`;

function confinedPath(root: string, relative: string): string {
  assert.ok(relative.length > 0, 'published relative path is non-empty');
  assert.ok(!path.posix.isAbsolute(relative) && !path.win32.isAbsolute(relative), `${relative} is relative`);
  assert.ok(!relative.includes('\\'), `${relative} uses POSIX separators`);
  assert.equal(path.posix.normalize(relative), relative, `${relative} is normalized`);
  assert.ok(!relative.split('/').includes('..'), `${relative} has no parent traversal`);
  return path.join(root, ...relative.split('/'));
}

function isWithin(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function independentlyConverted(scene: Scene): WebGraph {
  const textures = Object.fromEntries(Object.entries(scene.atlases).map(([id, atlas]) => [id, {
    path: publishedPath(atlas.path), width: atlas.width, height: atlas.height,
  }]));
  const sprites = Object.fromEntries(Object.entries(scene.shapes).map(([id, shape]) => {
    const tiles = shape.tiles.map(tile => ({ ...tile, path: publishedPath(tile.path) }));
    const first = tiles[0];
    return [id, {
      x: first?.x ?? 0, y: first?.y ?? 0,
      width: first?.width ?? 0, height: first?.height ?? 0,
      tiles,
    }];
  }));
  return {
    source: { sourceSha256: scene.sourceSha256, version: scene.nativeVersion, unresolved: [] },
    exports: scene.exports,
    clips: scene.clips,
    shapes: Object.fromEntries(Object.entries(scene.shapes).map(([id, shape]) => [id, shape.commands])),
    texts: scene.texts,
    modifiers: scene.modifiers,
    matrices: scene.matrices,
    colors: scene.colors,
    textures,
    sprites,
  };
}

test('published brawler selector graph matches an independent scene conversion', async () => {
  const scene = await readJson<Scene>(sourceFile);
  const actual = await readJson<WebGraph>(publishedGraphFile);
  assert.deepEqual(actual, independentlyConverted(scene), 'only texture and sprite paths are rewritten for web publication');
});

test('web publication proof covers 148 image references and 149 confined files', async () => {
  const [scene, graph, publication, manifest] = await Promise.all([
    readJson<Scene>(sourceFile),
    readJson<WebGraph>(publishedGraphFile),
    readJson<Publication>(publicationFile),
    readJson<PackageManifest>(path.join(packageDir, 'manifest.json')),
  ]);
  const graphBytes = await readFile(publishedGraphFile);
  const manifestBytes = await readFile(path.join(packageDir, 'manifest.json'));

  assert.equal(publication.sourceSha256, scene.sourceSha256, 'publication refers to the Buddy scene source');
  assert.equal(publication.graph.path, 'web/public/assets/native/brawler_selector/ui.json');
  assert.equal(publication.graph.sha256, sha256(graphBytes), 'publication graph SHA-256');
  assert.equal(publication.manifestSha256, sha256(manifestBytes), 'publication package manifest SHA-256');
  assert.deepEqual(publication.unresolved, [], 'published graph has no unresolved references');

  const references = [
    ...Object.values(graph.textures).map(texture => texture.path),
    ...Object.values(graph.sprites).flatMap(sprite => sprite.tiles.map(tile => tile.path)),
  ];
  assert.equal(references.length, 148, '148 image/file references occur in textures and sprite tiles');
  const uniqueReferences = new Set(references);
  assert.equal(uniqueReferences.size, 148, 'all 148 image/file references are unique');

  const listed = new Map(Object.entries(publication.files));
  assert.equal(listed.size, 149, 'publication proof lists 149 unique files');
  assert.ok(listed.has('ui.json'), 'published graph is included in publication files');
  assert.deepEqual(
    [...listed.keys()].sort(),
    [...uniqueReferences].map(value => value.slice('/assets/native/brawler_selector/'.length)).concat('ui.json').sort(),
    'published files are exactly the graph plus its referenced images/files',
  );

  const packageManifestHash = new Map(manifest.files.map(file => [file.path, file.sha256]));
  assert.ok(packageManifestHash.size === manifest.files.length, 'source package manifest paths are unique');
  const publishedRoot = await realpath(publishedDir);
  for (const [relative, record] of listed) {
    const target = confinedPath(publishedDir, relative);
    const actualPath = await realpath(target);
    assert.ok(isWithin(publishedRoot, actualPath), `${relative} resolves inside the published asset directory`);
    const bytes = await readFile(actualPath);
    assert.equal(bytes.length, record.bytes, `${relative} byte size`);
    assert.equal(sha256(bytes), record.sha256, `${relative} SHA-256`);
    if (relative !== 'ui.json') {
      const sourcePath = relative.startsWith('buddy/') ? relative : `buddy/${relative}`;
      assert.equal(packageManifestHash.get(sourcePath), record.sha256, `${relative} retains its source-package SHA-256`);
    }
  }
});
