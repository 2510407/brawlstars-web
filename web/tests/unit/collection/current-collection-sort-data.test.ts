import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { CURRENT_COLLECTION_SORT_BUILD } from '../../../src/ui/collection/current-collection-sort-build';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const PACKAGE = resolve(ROOT, 'research/native/brawler-selector-audit/current-owner/sort-runtime-assets');
const PUBLIC = resolve(ROOT, 'web/public/assets/native/current_collection_sort');
const PUBLIC_NATIVE_ROOT = resolve(ROOT, 'web/public/assets/native');
const SOURCE_GRAPH_PATH = resolve(PACKAGE, 'native/ui.json');
const PUBLISHED_GRAPH_PATH = resolve(PUBLIC, 'ui.json');
const MANIFEST = JSON.parse(readFileSync(resolve(PACKAGE, 'manifest.json'), 'utf8'));
const PUBLICATION = JSON.parse(readFileSync(resolve(PACKAGE, 'web-publication.json'), 'utf8'));
const NOTES_PATH = resolve(PACKAGE, 'data-test-notes.json');
const NOTES = JSON.parse(readFileSync(NOTES_PATH, 'utf8'));
const ROOTS = { button_chat_item: 28281, popover_9slice: 31748 } as const;
const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const parse = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;
type ReferencedSprite = { path?: string; tiles?: { path: string }[]; workTiles?: { path: string }[] };

function imagePaths(graph: NativeData) {
  const sprites = graph.sprites as Record<string, ReferencedSprite> | undefined;
  return [
    ...Object.values(graph.textures).map(texture => texture.path),
    ...Object.values(sprites ?? {}).flatMap(sprite => [
      ...(sprite.path ? [sprite.path] : []),
      ...(sprite.tiles ?? []).map(tile => tile.path),
      ...(sprite.workTiles ?? []).map(tile => tile.path),
    ]),
  ];
}

function isWithin(path: string, boundary: string) {
  const rel = relative(boundary, path);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

function assertConfinedRegularFile(path: string, boundary: string) {
  const resolvedBoundary = realpathSync(boundary);
  const resolvedPath = realpathSync(path);
  assert.ok(isWithin(resolvedPath, resolvedBoundary), `${path} resolves inside ${boundary}`);
  let cursor = path;
  while (isWithin(cursor, boundary)) {
    assert.equal(lstatSync(cursor).isSymbolicLink(), false, `no symlink in ${cursor}`);
    if (resolve(cursor) === resolve(boundary)) break;
    cursor = dirname(cursor);
  }
  assert.ok(statSync(resolvedPath).isFile(), `${path} is a regular file`);
}

function assertSvgReferencesResolve(svg: string) {
  const ids = new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
  for (const match of svg.matchAll(/url\(#([^\)]+)\)|href="#([^"]+)"/g)) {
    const id = match[1] ?? match[2];
    assert.ok(ids.has(id), `SVG internal reference #${id} resolves`);
  }
}

function authoredSourceBounds(graph: NativeData, id: number, memo = new Map<number, number[]>()): number[] {
  const cached = memo.get(id);
  if (cached) return cached;
  const points: [number, number][] = (graph.shapes[id] ?? []).flatMap(command =>
    command.vertices.map(vertex => [vertex[0], vertex[1]] as [number, number]));
  const clip = graph.clips[id];
  for (const [childIndex, matrixIndex, colorIndex] of clip?.frames[0] ?? []) {
    if (graph.colors[colorIndex][3] === 0) continue;
    const childBounds = authoredSourceBounds(graph, clip.children[childIndex], memo);
    const [a, b, c, d, tx, ty] = graph.matrices[matrixIndex];
    for (const x of [childBounds[0], childBounds[2]]) for (const y of [childBounds[1], childBounds[3]]) {
      points.push([a * x + c * y + tx, b * x + d * y + ty]);
    }
  }
  const field = graph.texts[id];
  if (field) points.push([field.left, field.top], [field.right, field.bottom]);
  const box = [
    Math.min(...points.map(point => point[0])), Math.min(...points.map(point => point[1])),
    Math.max(...points.map(point => point[0])), Math.max(...points.map(point => point[1])),
  ];
  if (points.length === 0) box.splice(0, 4, 0, 0, 0, 0);
  memo.set(id, box);
  return box;
}

test('published sort graph follows the pinned package and publication hashes', () => {
  const sourceBytes = readFileSync(SOURCE_GRAPH_PATH);
  const publishedBytes = readFileSync(PUBLISHED_GRAPH_PATH);
  const source = parse<NativeData>(SOURCE_GRAPH_PATH);
  const published = parse<NativeData>(PUBLISHED_GRAPH_PATH);
  assert.equal(sha256(readFileSync(resolve(PACKAGE, 'source/ui.sc'))), MANIFEST.source.sceneSha256);
  assert.equal(source.source.sourceSha256, MANIFEST.source.sceneSha256);
  assert.equal(source.source.sourceSha256, CURRENT_COLLECTION_SORT_BUILD.sourceSha256);
  assert.equal(source.source.unresolved.length, 0);
  assert.deepEqual(source.exports, ROOTS);
  assert.deepEqual(published.exports, ROOTS);
  assert.deepEqual(PUBLICATION.roots, ROOTS);
  assert.equal(PUBLICATION.status, 'published-static-assets');
  assert.equal(PUBLICATION.runtimeParityVerified, false);
  assert.equal(MANIFEST.runtimeParityVerified, false);
  assert.equal(CURRENT_COLLECTION_SORT_BUILD.runtimeParityVerified, false);

  const graphHash = sha256(publishedBytes);
  assert.equal(graphHash, PUBLICATION.graph.sha256);
  assert.equal(graphHash, CURRENT_COLLECTION_SORT_BUILD.graph.sha256);
  assert.equal(PUBLICATION.graph.path, 'web/public/assets/native/current_collection_sort/ui.json');
  assert.equal(CURRENT_COLLECTION_SORT_BUILD.graph.path, '/assets/native/current_collection_sort/ui.json');
  assert.deepEqual(PUBLICATION.files['ui.json'], { bytes: publishedBytes.byteLength, sha256: graphHash });
  assert.equal(sha256(sourceBytes), MANIFEST.assetFiles['native/ui.json'].sha256);

  const normalized = structuredClone(published) as NativeData;
  const reusedByPath = new Map<string, string>(Object.entries(PUBLICATION.reusedImages)
    .map(([packagePath, record]: [string, any]) => [record.path, packagePath.replace(/^native\//, '')]));
  const normalizePath = (path: string) => {
    if (reusedByPath.has(path)) return reusedByPath.get(path)!;
    const prefix = '/assets/native/current_collection_sort/';
    assert.ok(path.startsWith(prefix), `new package path has expected prefix: ${path}`);
    return path.slice(prefix.length);
  };
  for (const texture of Object.values(normalized.textures)) texture.path = normalizePath(texture.path);
  const normalizedSprites = normalized.sprites as Record<string, ReferencedSprite> | undefined;
  for (const sprite of Object.values(normalizedSprites ?? {})) {
    if (sprite.path) sprite.path = normalizePath(sprite.path);
    for (const tile of [...(sprite.tiles ?? []), ...(sprite.workTiles ?? [])]) tile.path = normalizePath(tile.path);
  }
  assert.deepEqual(normalized, source, 'published graph differs only in texture and sprite URL rewrites');
});

test('source package references are confined, sized, hashed, and identical reused assets match', () => {
  const source = parse<NativeData>(SOURCE_GRAPH_PATH);
  const published = parse<NativeData>(PUBLISHED_GRAPH_PATH);
  const refs = new Set<string>();
  for (const path of imagePaths(source)) refs.add(path);
  assert.ok(refs.size > 0);

  for (const rel of refs) {
    assert.ok(rel && !rel.startsWith('/') && !rel.includes('\\') && !rel.split('/').includes('..'), `safe relative image path: ${rel}`);
    const path = resolve(PACKAGE, 'native', rel);
    assertConfinedRegularFile(path, resolve(PACKAGE, 'native'));
    const bytes = readFileSync(path);
    const record = MANIFEST.assetFiles[`native/${rel}`];
    assert.ok(record, `manifest records native/${rel}`);
    assert.equal(bytes.byteLength, record.bytes, `byte size for native/${rel}`);
    assert.equal(sha256(bytes), record.sha256, `SHA-256 for native/${rel}`);
  }

  for (const [packagePath, reused] of Object.entries(PUBLICATION.reusedImages) as [string, any][]) {
    const sourcePath = resolve(PACKAGE, packagePath);
    const publicRelative = reused.path.replace(/^\/assets\/native\//, '');
    assert.ok(reused.path.startsWith('/assets/native/') && !publicRelative.split('/').includes('..'));
    const publicPath = resolve(PUBLIC_NATIVE_ROOT, publicRelative);
    assertConfinedRegularFile(publicPath, PUBLIC_NATIVE_ROOT);
    const sourceBytes = readFileSync(sourcePath);
    const publicBytes = readFileSync(publicPath);
    assert.equal(sourceBytes.byteLength, publicBytes.byteLength, `${packagePath} reused byte size`);
    assert.deepEqual(publicBytes, sourceBytes, `${packagePath} is byte-identical at ${reused.path}`);
    assert.equal(sha256(publicBytes), reused.sha256, `${packagePath} reuse hash`);
  }

  for (const path of imagePaths(published)) {
    assert.ok(path.startsWith('/assets/native/'), `published reference is a native asset URL: ${path}`);
    const relativePath = path.replace(/^\/assets\/native\//, '');
    const diskPath = resolve(PUBLIC_NATIVE_ROOT, relativePath);
    assertConfinedRegularFile(diskPath, PUBLIC_NATIVE_ROOT);
    const packagePath = (Object.entries(PUBLICATION.reusedImages) as [string, any][])
      .find(([, reused]) => reused.path === path)?.[0]
      ?? `native/${path.replace('/assets/native/current_collection_sort/', '')}`;
    const packageRecord = MANIFEST.assetFiles[packagePath];
    assert.ok(packageRecord, `published image maps to a manifest asset: ${path}`);
    const publishedBytes = readFileSync(diskPath);
    assert.equal(publishedBytes.byteLength, packageRecord.bytes, `published byte size: ${path}`);
    assert.equal(sha256(publishedBytes), packageRecord.sha256, `published SHA-256: ${path}`);
  }
  assert.ok(existsSync(NOTES_PATH));
});

test('root text defaults and documented source bounds follow authored conventions', () => {
  const graph = parse<NativeData>(SOURCE_GRAPH_PATH);
  assert.ok(Object.keys(graph.texts).length > 0);
  for (const [id, field] of Object.entries(graph.texts)) {
    assert.equal(field.text, '', `source text ${id} remains blank by default`);
  }
  assert.equal(NOTES.bounds.coordinateSpace, 'authored ui.sc source units');
  for (const [name, id] of Object.entries(ROOTS)) {
    assert.deepEqual(authoredSourceBounds(graph, id), NOTES.bounds.roots[name], `${name} archived root bounds`);
  }
});

test('NativeUI statically renders both source roots with resolvable SVG refs and an immutable graph', () => {
  assert.equal(typeof document, 'undefined', 'static renderer runs without a browser DOM');
  const graph = parse<NativeData>(SOURCE_GRAPH_PATH);
  const before = JSON.stringify(graph);
  const native = new NativeUI(graph);
  for (const name of Object.keys(ROOTS)) {
    const svg = native.render(1000, 400, [{ name, x: 500, y: 200 }]);
    assert.ok(svg.startsWith('<svg'), `${name} renders through NativeUI`);
    assertSvgReferencesResolve(svg);
    assert.match(svg, /<image href="/);
    for (const match of svg.matchAll(/<image href="([^"]+)"/g)) {
      const href = match[1];
      assert.ok(href.startsWith('/assets/native/') || !href.startsWith('/'), `${name} uses a local image ref: ${href}`);
      if (href.startsWith('/assets/native/')) {
        const diskPath = resolve(PUBLIC_NATIVE_ROOT, href.slice('/assets/native/'.length));
        assertConfinedRegularFile(diskPath, PUBLIC_NATIVE_ROOT);
      }
    }
  }
  assert.equal(JSON.stringify(graph), before, 'rendering does not mutate the source graph');
});
