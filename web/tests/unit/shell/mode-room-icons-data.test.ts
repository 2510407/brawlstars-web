import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native.ts';

const repo = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const packageDir = path.join(repo, 'research/native/mode-room-icon-assets');
const nativeDir = path.join(packageDir, 'native/mode-room-icons');
const buildModulePath = path.join(repo, 'web/src/ui/lobby/mode-room-icons-build.ts');
const publicAssetsDir = path.join(repo, 'web/public/assets');
const readJson = async <T>(file: string) => JSON.parse(await readFile(file, 'utf8')) as T;
const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const roots = {
  event_gameroom_gemgrab: 12245,
  event_gameroom_wanted: 12239,
  event_gameroom_brawlball: 11024,
  event_gameroom_survival: 12250,
};
const expectedModes = {
  GemGrab: { GameModeRoomIconName: 'event_gameroom_gemgrab', GameModeIconName: 'event_icon_gemgrab', Variation: '0' },
  Bounty: { GameModeRoomIconName: 'event_gameroom_wanted', GameModeIconName: 'event_icon_wanted', Variation: '3' },
  BrawlBall: { GameModeRoomIconName: 'event_gameroom_brawlball', GameModeIconName: 'event_icon_brawlball', Variation: '5' },
  Showdown: { GameModeRoomIconName: 'event_gameroom_survival', GameModeIconName: 'event_icon_survival', Variation: '6' },
};

type Manifest = {
  source: { build: string; apk: { sha256: string }; uiScene: { sha256: string }; csv: { apkEntry: string; sha256: string } };
  roots: Record<string, { id: number; sourceColumn: string }>;
  nativeData: string;
  rootFramesBindings: string;
  csvProvenance: string;
  assetValidation: { referencedFiles: number; hashes: Record<string, { bytes: number; sha256: string }> };
  files: Record<string, { bytes: number; sha256: string }>;
};
type RoomBuild = { graph: { path: string; sha256: string }; sourceSha256: string; roots: Record<string, { id: number; sourceColumn: string }>; modes: typeof expectedModes };

async function filesUnder(dir: string, prefix = ''): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) files.push(...await filesUnder(path.join(dir, entry.name), rel));
    else files.push(rel);
  }
  return files;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += char;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function withoutPaths<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutPaths) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [
      key, key === 'path' && typeof child === 'string' ? '<asset-path>' : withoutPaths(child),
    ])) as T;
  }
  return value;
}

function graphAssetPaths(graph: NativeData): string[] {
  const paths = new Set<string>();
  for (const texture of Object.values(graph.textures)) paths.add(texture.path);
  for (const sprite of Object.values(graph.sprites ?? {})) {
    if (sprite.path) paths.add(sprite.path);
    for (const tile of sprite.tiles ?? []) paths.add(tile.path);
  }
  return [...paths].sort();
}

function publicAssetPath(assetPath: string): string {
  const relative = assetPath.replace(/^\/?assets\//, '').replace(/^\//, '');
  return path.join(publicAssetsDir, ...relative.split(/[\\/]/));
}

test('prepared room-icon package matches its pinned inventory, roots, and source evidence', async () => {
  const manifest = await readJson<Manifest>(path.join(packageDir, 'manifest.json'));
  assert.equal(manifest.source.build, '70.647.1');
  assert.equal(manifest.source.apk.sha256, '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88');
  assert.equal(manifest.source.uiScene.sha256, '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812');
  assert.equal(manifest.source.csv.apkEntry, 'assets/csv_logic/game_mode_variations.csv');
  assert.equal(manifest.source.csv.sha256, '261d66ad9170b6779b92e0cf86d2600fc34c89f890df1aa9bf4d6ec15ee09dd6');
  const rawScene = await readFile(path.join(repo, 'research/raw/sc/ui.sc'));
  assert.equal(rawScene.length, 55_718_563);
  assert.equal(sha256(rawScene), manifest.source.uiScene.sha256, 'pinned ui.sc source bytes');

  const listed = new Map(Object.entries(manifest.files));
  const actual = (await filesUnder(packageDir)).filter(file => ![
    'manifest.json', 'data-test-notes.json', 'web-publication.json',
  ].includes(file)).sort();
  assert.deepEqual(actual, [...listed.keys()].sort(), 'sealed package inventory has no missing or unlisted payloads');
  for (const [relative, record] of listed) {
    const bytes = await readFile(path.join(packageDir, ...relative.split('/')));
    assert.equal(bytes.length, record.bytes, `${relative} byte count`);
    assert.equal(sha256(bytes), record.sha256, `${relative} SHA-256`);
  }

  assert.deepEqual(Object.keys(manifest.roots), Object.keys(roots));
  const graph = await readJson<NativeData>(path.join(packageDir, manifest.nativeData));
  assert.deepEqual(graph.exports, roots, 'prepared NativeData contains the four pinned export IDs');
  for (const [name, id] of Object.entries(roots)) {
    assert.equal(manifest.roots[name].id, id);
    assert.equal(manifest.roots[name].sourceColumn, 'GameModeRoomIconName');
  }
  assert.deepEqual(Object.keys(manifest.assetValidation.hashes).sort(), [
    'atlas-6.webp', 'shapes/4198.webp', 'shapes/8515.webp', 'shapes/8540.webp', 'shapes/8549.webp', 'shapes/8596.webp',
  ]);
});

test('pinned root bindings and verified source CSV retain distinct icon fields', async () => {
  const manifest = await readJson<Manifest>(path.join(packageDir, 'manifest.json'));
  const graph = await readJson<NativeData>(path.join(packageDir, manifest.nativeData));
  const bindings = await readJson<{ exports: Record<string, number>; clips: NativeData['clips']; childBindings: Record<string, { index: number; name: string; clipId: number }[]> }>(path.join(packageDir, manifest.rootFramesBindings));
  assert.deepEqual(bindings.exports, roots);
  assert.deepEqual(bindings.clips, graph.clips, 'recorded frames/clips preserve the source graph');
  const expectedChildren = Object.fromEntries(Object.entries(graph.clips).map(([id, clip]) => [id,
    clip.children.map((clipId, index) => ({ index, name: clip.names[index] ?? '', clipId })),
  ]));
  assert.deepEqual(bindings.childBindings, expectedChildren);

  const csv = await readJson<{ source: { build: string; apkEntry: string; sha256: string }; rootSelectionColumn: string; preservedDistinctColumn: string; rows: { csvLine: number; Name: keyof typeof expectedModes; Variation: string; GameModeRoomIconName: string; GameModeIconName: string }[] }>(path.join(packageDir, manifest.csvProvenance));
  assert.equal(csv.source.build, '70.647.1');
  assert.equal(csv.source.apkEntry, manifest.source.csv.apkEntry);
  assert.equal(csv.source.sha256, manifest.source.csv.sha256);
  assert.equal(csv.rootSelectionColumn, 'GameModeRoomIconName');
  assert.equal(csv.preservedDistinctColumn, 'GameModeIconName');
  assert.equal(csv.rows.length, 4);
  const rawCsv = await readFile(path.join(repo, 'research/native/mapmaker-inputs/apk/csv_logic/game_mode_variations.csv'));
  assert.equal(sha256(rawCsv), csv.source.sha256, 'APK CSV bytes match the pinned source hash');
  const csvRows = parseCsv(rawCsv.toString('utf8').replace(/^\uFEFF/, ''));
  const header = csvRows[0];
  assert.ok(header.includes('GameModeRoomIconName') && header.includes('GameModeIconName'));
  for (const row of csv.rows) {
    assert.deepEqual(row, { ...row, ...expectedModes[row.Name] }, `${row.Name} variation source row`);
    assert.notEqual(row.GameModeRoomIconName, row.GameModeIconName, `${row.Name} keeps separate room and general icon values`);
    assert.ok(Object.hasOwn(roots, row.GameModeRoomIconName), `${row.Name} room icon selects a pinned graph root`);
    const sourceRow = csvRows[row.csvLine - 1];
    assert.ok(sourceRow, `${row.Name} CSV line exists in pinned source`);
    assert.equal(sourceRow[header.indexOf('Name')], row.Name);
    assert.equal(sourceRow[header.indexOf('Variation')], row.Variation);
    assert.equal(sourceRow[header.indexOf('GameModeRoomIconName')], row.GameModeRoomIconName);
    assert.equal(sourceRow[header.indexOf('GameModeIconName')], row.GameModeIconName);
  }
});

const publicPackageReady = existsSync(buildModulePath) && existsSync(publicAssetsDir);
test('published build preserves the source graph, assets, and all four renderable roots', { skip: !publicPackageReady }, async () => {
  const manifest = await readJson<Manifest>(path.join(packageDir, 'manifest.json'));
  const sourceGraph = await readJson<NativeData>(path.join(packageDir, manifest.nativeData));
  const sourceEvidence = await readJson<{ sourceSha256: string }>(path.join(nativeDir, 'export-evidence.json'));
  const { MODE_ROOM_ICONS_BUILD: build } = await import('../../../src/ui/lobby/mode-room-icons-build.ts') as { MODE_ROOM_ICONS_BUILD: RoomBuild };

  assert.equal(build.sourceSha256, sourceEvidence.sourceSha256);
  assert.equal(build.sourceSha256, manifest.source.uiScene.sha256);
  assert.deepEqual(build.roots, manifest.roots);
  assert.deepEqual(build.modes, expectedModes, 'published modes retain the exact source CSV rows by Name');
  assert.match(build.graph.path, /^\/assets\//);
  const publicGraphBytes = await readFile(publicAssetPath(build.graph.path));
  assert.equal(sha256(publicGraphBytes), build.graph.sha256, 'published graph matches its build hash');
  const publicGraph = JSON.parse(publicGraphBytes.toString('utf8')) as NativeData;
  assert.deepEqual(withoutPaths(publicGraph), withoutPaths(sourceGraph), 'published graph only changes asset paths');

  const paths = graphAssetPaths(publicGraph);
  assert.equal(paths.length, manifest.assetValidation.referencedFiles);
  for (const publishedPath of paths) {
    const publicFile = publicAssetPath(publishedPath);
    assert.ok(existsSync(publicFile), `public asset exists for ${publishedPath}`);
    const bytes = await readFile(publicFile);
    const fileName = path.basename(publishedPath);
    const expectedEntry = Object.entries(manifest.assetValidation.hashes).find(([relative]) => path.basename(relative) === fileName);
    assert.ok(expectedEntry, `source manifest has hash for ${fileName}`);
    assert.equal(bytes.length, expectedEntry[1].bytes, `${publishedPath} byte count`);
    assert.equal(sha256(bytes), expectedEntry[1].sha256, `${publishedPath} SHA-256`);
  }

  const before = JSON.stringify(publicGraph);
  const native = new NativeUI(publicGraph);
  for (const root of Object.keys(roots)) {
    const svg = native.render(320, 240, [{ name: root, x: 0, y: 0 }], {}, `mode-room-${root}-`);
    assert.match(svg, /^<svg\b/);
    assert.ok(svg.includes('<image') || svg.includes('<pattern'), `${root} SVG references its image assets`);
  }
  assert.equal(JSON.stringify(publicGraph), before, 'rendering leaves the published source graph unchanged');
});
