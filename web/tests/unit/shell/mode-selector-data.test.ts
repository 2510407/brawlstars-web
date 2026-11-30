import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

const read = (url: URL) => readFileSync(url, 'utf8');
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const packageRoot = new URL('../../../../research/native/mode-selector-assets/', import.meta.url);
const packageGraphBytes = read(new URL('native/mode-selector/ui.json', packageRoot));
const publishedGraphBytes = read(new URL('../../../public/assets/native/mode_selector/ui.json', import.meta.url));
const packageGraph = JSON.parse(packageGraphBytes) as NativeData;
const publishedGraph = JSON.parse(publishedGraphBytes) as NativeData;
const manifestBytes = read(new URL('manifest.json', packageRoot));
const manifest = JSON.parse(manifestBytes) as {
  source: { scene: { sha256: string } };
  roots: Record<string, { id: number; evidence: string }>;
  assetValidation: { referencedAssetFiles: number; allReferencesResolved: boolean };
  files: Record<string, { bytes: number; sha256: string }>;
};
const publication = JSON.parse(read(new URL('web-publication.json', packageRoot))) as {
  status: string;
  sourceSha256: string;
  manifestSha256: string;
  graph: { path: string; sha256: string };
  roots: Record<string, number>;
  unresolved: string[];
  files: Record<string, { bytes: number; sha256: string }>;
};
const battlelog = new NativeUI(JSON.parse(read(new URL('../../../public/assets/native/battlelog/ui.json', import.meta.url))) as NativeData);
const battlelogData = JSON.parse(read(new URL('../../../public/assets/native/battlelog/data.json', import.meta.url))) as {
  modes: Record<string, { GameModeIconName: string; TID: string; Variation: string }>;
};

const ROOTS = {
  shop_page_hor: 45309,
  event_list_screen_header: 11885,
  event_info: 11936,
  special_event_info: 11494,
  event_info_editor: 11503,
} as const;
const ICONS = {
  GemGrab: 'event_icon_gemgrab',
  Showdown: 'event_icon_survival',
  Bounty: 'event_icon_wanted',
  BrawlBall: 'event_icon_brawlball',
} as const;

function stripAssetPaths(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripAssetPaths);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => key !== 'path')
      .map(([key, entry]) => [key, stripAssetPaths(entry)]));
  }
  return value;
}

function referencedImages(graph: NativeData) {
  const paths = new Set<string>();
  for (const texture of Object.values(graph.textures)) paths.add(texture.path);
  for (const sprite of Object.values(graph.sprites ?? {})) {
    if (sprite.path) paths.add(sprite.path);
    for (const tile of sprite.tiles ?? []) paths.add(tile.path);
    const workTiles = (sprite as typeof sprite & { workTiles?: { path: string }[] }).workTiles ?? [];
    for (const tile of workTiles) paths.add(tile.path);
  }
  return paths;
}

test('published mode selector matches the package graph and both publication manifests', () => {
  assert.equal(hash(manifestBytes), publication.manifestSha256);
  assert.equal(publication.status, 'published-static-assets');
  assert.equal(publication.sourceSha256, manifest.source.scene.sha256);
  assert.equal(publication.graph.path, 'web/public/assets/native/mode_selector/ui.json');
  assert.equal(hash(publishedGraphBytes), publication.graph.sha256);
  assert.deepEqual(publication.unresolved, []);
  assert.deepEqual(Object.fromEntries(Object.entries(manifest.roots).map(([name, root]) => [name, root.id])), ROOTS);
  assert.deepEqual(publication.roots, ROOTS);
  assert.deepEqual(publishedGraph.source.unresolved, []);
  assert.equal(packageGraph.source.sourceSha256, publication.sourceSha256);
  assert.equal(publishedGraph.source.sourceSha256, publication.sourceSha256);
  assert.deepEqual(packageGraph.exports, ROOTS);
  assert.deepEqual(publishedGraph.exports, ROOTS);

  const packageGraphRecord = manifest.files['native/mode-selector/ui.json'];
  assert.ok(packageGraphRecord);
  assert.equal(Buffer.byteLength(packageGraphBytes), packageGraphRecord.bytes);
  assert.equal(hash(packageGraphBytes), packageGraphRecord.sha256);
  assert.deepEqual(stripAssetPaths(packageGraph), stripAssetPaths(publishedGraph),
    'only image path fields may differ between the source package and published NativeData');

  for (const [relative, record] of Object.entries(manifest.files)) {
    const bytes = readFileSync(new URL(relative, packageRoot));
    assert.equal(bytes.byteLength, record.bytes, `package size: ${relative}`);
    assert.equal(hash(bytes), record.sha256, `package SHA-256: ${relative}`);
  }
  for (const [relative, record] of Object.entries(publication.files)) {
    const bytes = readFileSync(new URL(`../public/assets/native/mode_selector/${relative}`, new URL("../../", import.meta.url)));
    assert.equal(bytes.byteLength, record.bytes, `published size: ${relative}`);
    assert.equal(hash(bytes), record.sha256, `published SHA-256: ${relative}`);
  }

  for (const graph of [packageGraph, publishedGraph]) {
    const refs = referencedImages(graph);
    assert.equal(refs.size, 71);
    for (const assetPath of refs) {
      const assetFile = graph === packageGraph
        ? new URL(`native/mode-selector/${assetPath}`, packageRoot)
        : new URL(`../public${assetPath}`, new URL("../../", import.meta.url));
      assert.ok(existsSync(fileURLToPath(assetFile)), `${graph === packageGraph ? 'package' : 'published'} image exists: ${assetPath}`);
    }
  }
  assert.equal(manifest.assetValidation.referencedAssetFiles, 71);
  assert.equal(manifest.assetValidation.allReferencesResolved, true);
});

test('ordinary event_info source fields and idle/locked frames are present in the published graph', () => {
  const native = new NativeUI(publishedGraph);
  const paths = new Set(native.describe('event_info', 5).map(node => node.path));
  for (const path of [
    'event_info/map_container/map',
    'event_info/details_container/gamemode_txt',
    'event_info/details_container/location_txt',
  ]) assert.ok(paths.has(path), `source binding exists: ${path}`);

  const root = publishedGraph.clips[publishedGraph.exports.event_info]!;
  assert.ok(root.labels.idle !== undefined);
  assert.ok(root.labels.locked !== undefined);
  const rendered = native.render(600, 500, [{ name: 'event_info', x: 0, y: 0 }], {
    frames: new Map([['event_info', 'idle']]),
  });
  assert.ok(rendered.includes('data-native-path="event_info/map_container/map"'));
  const locked = native.render(600, 500, [{ name: 'event_info', x: 0, y: 0 }], {
    frames: new Map([['event_info', 'locked']]),
  });
  assert.ok(locked.includes('data-native-path="event_info"'));
  assert.notEqual(locked, rendered, 'idle and locked select different source frames');
});

test('the four published battlelog mode icons match data.json GameModeIconName bindings', () => {
  for (const [mode, icon] of Object.entries(ICONS)) {
    assert.equal(battlelogData.modes[mode]?.GameModeIconName, icon, `${mode} GameModeIconName`);
    assert.ok(battlelog.data.exports[icon] !== undefined, `${icon} is an exact published export`);
    assert.ok(battlelog.artwork(icon, 96, 96).includes(`data-native-path="${icon}"`), `${mode} renders its named source icon`);
  }
});
