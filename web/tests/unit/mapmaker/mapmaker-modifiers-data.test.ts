import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAPMAKER_MODIFIERS_BUILD } from '../../../src/ui/mapmaker/mapmaker-modifiers-build';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const PUBLIC_DIR = join(ROOT, 'web/public');
const PACKAGE_DIR = join(ROOT, 'research/native/mapmaker-modifiers-assets');
const PREPARED_DIR = join(PACKAGE_DIR, 'native/mapmaker-modifiers');
const GRAPH_FILE = join(PUBLIC_DIR, 'assets/native/mapmaker_modifiers/ui.json');
const LOCALIZATION_FILE = join(PUBLIC_DIR, 'assets/native/mapmaker_modifiers/localization.json');
const SOURCE_SHA256 = '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812';
const ROW_NAMES = ['mod_toggle', 'mod_title', 'mod_desc', 'icon_ph'] as const;
const FIXED_TIDS = ['TID_MAP_EDITOR_MODIFIERS_TITLE', 'TID_SETTINGS_ON', 'TID_SETTINGS_OFF'] as const;

interface HashRecord { bytes: number; sha256: string }
interface Publication {
  status: string;
  sourceSha256: string;
  manifestSha256: string;
  graph: { path: string; sha256: string };
  exports: Record<string, number>;
  fileHashes: Record<string, HashRecord>;
  assetHashes: Record<string, HashRecord>;
  sharedImages: Record<string, string>;
  sharedBytesAvoided: number;
  buildModule: { path: string; bytes: number; sha256: string };
  runtimeParityVerified: boolean;
  activeModifierSelection: string;
  goalAchieved: boolean;
}
interface Localization {
  tids: { EN: Record<string, string>; FR: Record<string, string> };
  absentKeys: { EN: string[]; FR: string[] };
  fixedTids: string[];
  iconTitleDescriptionPattern: { title: string; description: string; exportedIds: number[] };
}
type PublishedGraph = NativeData & {
  source: NativeData['source'] & {
    source: string;
    exports: number;
    clips: number;
    shapes: number;
    elements: number;
    matrices: number;
    colors: number;
    runtimeParityVerified: boolean;
  };
};

const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const publication = readJson(join(PACKAGE_DIR, 'web-publication.json')) as Publication;
const publishedBytes = readFileSync(GRAPH_FILE);
const published = readJson(GRAPH_FILE) as PublishedGraph;
const prepared = readJson(join(PREPARED_DIR, 'ui.json')) as PublishedGraph;
const localization = readJson(LOCALIZATION_FILE) as Localization;
const preparedLocalization = readJson(join(PACKAGE_DIR, 'localization.json')) as Localization;

function referencedPaths(graph: NativeData): string[] {
  const paths: string[] = [];
  for (const texture of Object.values(graph.textures)) paths.push(texture.path);
  for (const sprite of Object.values(graph.sprites ?? {})) {
    if (sprite.path) paths.push(sprite.path);
    for (const tile of sprite.tiles ?? []) paths.push(tile.path);
    const workTiles = (sprite as typeof sprite & { workTiles?: { path: string }[] }).workTiles ?? [];
    for (const tile of workTiles) paths.push(tile.path);
  }
  return paths;
}

function publicAssetUrl(relative: string): string {
  if (relative.startsWith('/assets/')) return relative;
  const shared = publication.sharedImages[relative];
  if (shared) return shared;
  assert.ok(publication.fileHashes[relative], `prepared asset has no published file or shared URL: ${relative}`);
  return `/assets/native/mapmaker_modifiers/${relative}`;
}

function rewritePaths(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(rewritePaths);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => {
      if (key === 'path' && typeof entry === 'string') return [key, publicAssetUrl(entry)];
      return [key, rewritePaths(entry)];
    }));
  }
  return value;
}

function iconNames(exports: Record<string, number>): string[] {
  return Object.keys(exports).filter(name => /^icon_modifier_\d+$/.test(name)).sort((a, b) => iconNumber(a) - iconNumber(b));
}

function iconNumber(name: string): number {
  const match = /^icon_modifier_(\d+)$/.exec(name);
  assert.ok(match, `icon export name: ${name}`);
  return Number(match[1]);
}

function explicitFrames(native: NativeUI, root: string, overrides: Record<string, number> = {}) {
  const frames = new Map<string, number>();
  for (const node of native.describe(root, 8)) {
    if (published.clips[node.id]) frames.set(node.path, overrides[node.path] ?? 0);
  }
  for (const [path, frame] of Object.entries(overrides)) frames.set(path, frame);
  return frames;
}

function assertSvgReferencesResolve(svg: string, label: string) {
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, `${label} SVG ids are unique`);
  const idSet = new Set(ids);
  for (const match of svg.matchAll(/(?:href="#|url\(#)([^"\s)]+)/g)) {
    assert.ok(idSet.has(match[1]), `${label} missing SVG def #${match[1]}`);
  }
  assert.doesNotMatch(svg, /NaN|Infinity/);
  const allowed = new Set(Object.keys(publication.assetHashes));
  for (const match of svg.matchAll(/<image href="([^"]+)"/g)) {
    assert.ok(allowed.has(match[1]), `${label} image is outside the 72 published references: ${match[1]}`);
    assert.ok(existsSync(join(PUBLIC_DIR, match[1].slice(1))), `${label} image file ${match[1]}`);
  }
}

test('published modifier graph, build module, and source export ids match the publication record', () => {
  const manifestBytes = readFileSync(join(PACKAGE_DIR, 'manifest.json'));
  const buildPath = join(ROOT, 'web/src/ui/mapmaker/mapmaker-modifiers-build.ts');
  const buildBytes = readFileSync(buildPath);
  const localizationBytes = readFileSync(LOCALIZATION_FILE);
  const icons = iconNames(published.exports);

  assert.equal(publication.status, 'published-static-assets');
  assert.equal(publication.sourceSha256, SOURCE_SHA256);
  assert.equal(sha256(manifestBytes), publication.manifestSha256);
  assert.equal(publication.graph.path, 'web/public/assets/native/mapmaker_modifiers/ui.json');
  assert.equal(sha256(publishedBytes), publication.graph.sha256);
  assert.equal(publication.graph.sha256, MAPMAKER_MODIFIERS_BUILD.graph.sha256);
  assert.equal(MAPMAKER_MODIFIERS_BUILD.graph.path, '/assets/native/mapmaker_modifiers/ui.json');
  assert.equal(publication.buildModule.path, 'web/src/ui/mapmaker-modifiers-build.ts');
  assert.equal(buildBytes.length, publication.buildModule.bytes);
  assert.equal(sha256(buildBytes), publication.buildModule.sha256);
  assert.equal(sha256(localizationBytes), publication.fileHashes['localization.json']?.sha256);
  assert.equal(localizationBytes.length, publication.fileHashes['localization.json']?.bytes);
  assert.equal(MAPMAKER_MODIFIERS_BUILD.localization.sha256, publication.fileHashes['localization.json']?.sha256);
  assert.equal(MAPMAKER_MODIFIERS_BUILD.localization.path, '/assets/native/mapmaker_modifiers/localization.json');
  assert.equal(MAPMAKER_MODIFIERS_BUILD.sourceSHA, SOURCE_SHA256);

  assert.equal(published.source.source, 'assets/sc/ui.sc');
  assert.equal(published.source.sourceSha256, SOURCE_SHA256);
  assert.equal(prepared.source.sourceSha256, SOURCE_SHA256);
  assert.equal(published.source.version, 6);
  assert.deepEqual(published.source.unresolved, []);
  assert.equal(published.source.runtimeParityVerified, false);
  assert.equal(publication.runtimeParityVerified, false);
  assert.equal(publication.activeModifierSelection, 'unknown');
  assert.equal(publication.goalAchieved, false);
  assert.deepEqual(published.exports, publication.exports);
  assert.deepEqual(published.exports, { ...MAPMAKER_MODIFIERS_BUILD.roots, ...MAPMAKER_MODIFIERS_BUILD.icons });
  assert.deepEqual(MAPMAKER_MODIFIERS_BUILD.roots, { popup_editor_modifier: 29184, modifier_item: 29208 });
  assert.equal(Object.keys(published.exports).length, 62);
  assert.equal(published.source.exports, 62);
  assert.equal(icons.length, 60);
  assert.equal(Object.keys(MAPMAKER_MODIFIERS_BUILD.icons).length, 60);
  assert.deepEqual(Object.keys(published.exports).filter(name => !name.startsWith('icon_modifier_')).sort(), ['modifier_item', 'popup_editor_modifier']);
  assert.equal(new Set(Object.values(published.exports)).size, 62);

  const elementCount = Object.values(published.clips).reduce((sum, clip) => sum + clip.frames.reduce((count, frame) => count + frame.length, 0), 0);
  assert.equal(Object.keys(published.clips).length, 72);
  assert.equal(published.source.clips, 72);
  assert.equal(Object.keys(published.shapes).length, 65);
  assert.equal(published.source.shapes, 65);
  assert.equal(elementCount, 159);
  assert.equal(published.source.elements, 159);
  assert.equal(published.matrices.length, 65);
  assert.equal(published.source.matrices, 65);
  assert.equal(published.colors.length, 3);
  assert.equal(published.source.colors, 3);
  assert.equal(Object.keys(published.texts).length, 6);
  assert.equal(Object.keys(published.textures).length, 7);
  assert.equal(Object.keys(published.sprites ?? {}).length, 65);
  for (const field of Object.values(published.texts)) assert.equal(field.text, '');
});

test('published graph data matches the prepared package except URL path rewrites', () => {
  const rewritten = rewritePaths(structuredClone(prepared));
  assert.deepEqual(rewritten, published);
  const preparedPaths = referencedPaths(prepared);
  const publishedPaths = referencedPaths(published);
  assert.equal(preparedPaths.length, 72);
  assert.equal(publishedPaths.length, 72);
  assert.deepEqual(preparedPaths.map(publicAssetUrl), publishedPaths);
  for (const [index, relative] of preparedPaths.entries()) {
    assert.equal(relative.startsWith('/assets/'), false, `prepared reference stays package-relative: ${relative}`);
    assert.equal(publishedPaths[index], publicAssetUrl(relative));
  }
});

test('all 72 referenced images match recorded hashes, including byte-identical mapmaker URLs', () => {
  const referenced = referencedPaths(published);
  assert.equal(new Set(referenced).size, 72);
  assert.deepEqual([...referenced].sort(), Object.keys(publication.assetHashes).sort());
  const sharedUrls = new Set(Object.values(publication.sharedImages));
  assert.equal(sharedUrls.size, Object.keys(publication.sharedImages).length);
  assert.ok(sharedUrls.size > 0);
  let sharedBytes = 0;

  for (const url of referenced) {
    const expected = publication.assetHashes[url];
    assert.ok(expected, url);
    const file = join(PUBLIC_DIR, url.slice(1));
    assert.ok(existsSync(file), url);
    const bytes = readFileSync(file);
    assert.equal(bytes.length, expected.bytes, url);
    assert.equal(sha256(bytes), expected.sha256, url);
    const relative = Object.entries(publication.sharedImages).find(([, shared]) => shared === url)?.[0]
      ?? url.slice('/assets/native/mapmaker_modifiers/'.length);
    const preparedFile = join(PREPARED_DIR, relative);
    assert.ok(existsSync(preparedFile), `prepared package file ${relative}`);
    const preparedBytes = readFileSync(preparedFile);
    assert.equal(sha256(preparedBytes), expected.sha256, `prepared bytes for ${relative}`);
    assert.equal(preparedBytes.length, expected.bytes);
    if (sharedUrls.has(url)) {
      assert.ok(url.startsWith('/assets/native/mapmaker/'), url);
      assert.equal(existsSync(join(PUBLIC_DIR, 'assets/native/mapmaker_modifiers', relative)), false, `shared file is not copied again: ${relative}`);
      sharedBytes += expected.bytes;
      assert.equal(publication.fileHashes[relative], undefined, `shared file stays out of the modifiers copy list: ${relative}`);
    } else {
      assert.ok(url.startsWith('/assets/native/mapmaker_modifiers/'), url);
      assert.equal(publication.fileHashes[relative]?.sha256, expected.sha256, relative);
      assert.equal(publication.fileHashes[relative]?.bytes, expected.bytes, relative);
    }
  }
  assert.equal(sharedBytes, publication.sharedBytesAvoided);
});

test('English and French keys cover the 60 icon ids plus popup title, on, and off', () => {
  assert.deepEqual(localization, preparedLocalization);
  const ids = iconNames(published.exports).map(iconNumber);
  assert.equal(ids.length, 60);
  assert.deepEqual([...ids].sort((a, b) => a - b), [...localization.iconTitleDescriptionPattern.exportedIds].sort((a, b) => a - b));
  assert.equal(localization.iconTitleDescriptionPattern.title, 'TID_EVENT_MODIFIER_%i');
  assert.equal(localization.iconTitleDescriptionPattern.description, 'TID_EVENT_MODIFIER_DESC_%i');
  assert.deepEqual(localization.absentKeys.EN, []);
  assert.deepEqual(localization.absentKeys.FR, []);
  assert.deepEqual([...localization.fixedTids].sort(), [...FIXED_TIDS].sort());

  const expected = [
    ...ids.flatMap(id => [`TID_EVENT_MODIFIER_${id}`, `TID_EVENT_MODIFIER_DESC_${id}`]),
    ...FIXED_TIDS,
  ].sort();
  assert.equal(expected.length, 123);
  assert.deepEqual(Object.keys(localization.tids.EN).sort(), expected);
  assert.deepEqual(Object.keys(localization.tids.FR).sort(), expected);
  for (const key of expected) {
    assert.equal(typeof localization.tids.EN[key], 'string');
    assert.equal(typeof localization.tids.FR[key], 'string');
    assert.ok(localization.tids.EN[key].length > 0, `EN ${key}`);
    assert.ok(localization.tids.FR[key].length > 0, `FR ${key}`);
  }
  for (const key of FIXED_TIDS) assert.notEqual(localization.tids.EN[key], localization.tids.FR[key], key);
});

test('modifier row exposes mod_toggle, mod_title, mod_desc, and icon_ph', () => {
  const rowId = published.exports.modifier_item;
  const row = published.clips[rowId];
  assert.equal(rowId, 29208);
  assert.ok(row);
  assert.deepEqual(row.names, ['', 'mod_title', 'mod_desc', 'mod_toggle', 'icon_ph']);
  for (const name of ROW_NAMES) {
    const child = row.children[row.names.indexOf(name)];
    assert.ok(published.clips[child] || published.shapes[child] || published.texts[child] || published.modifiers[child] !== undefined, name);
  }
  const native = new NativeUI(published);
  const paths = new Set(native.describe('modifier_item', 4).map(node => node.path));
  for (const name of ROW_NAMES) assert.ok(paths.has(`modifier_item/${name}`), name);
  const title = published.texts[row.children[row.names.indexOf('mod_title')]];
  const description = published.texts[row.children[row.names.indexOf('mod_desc')]];
  assert.equal(title?.text, '');
  assert.equal(description?.text, '');
  const toggle = published.clips[row.children[row.names.indexOf('mod_toggle')]];
  assert.ok(toggle);
  assert.deepEqual(toggle.labels, { active: 0, inactive: 1 });
  assert.equal(toggle.frames.length, 2);
  assert.ok(toggle.names.includes('text_on') && toggle.names.includes('text_off'));
});

test('static NativeUI rendering uses explicit synthetic frames and text and resolves SVG defs', () => {
  assert.equal(typeof document, 'undefined');
  const native = new NativeUI(published);
  const before = JSON.stringify(published);
  const popupState = {
    frames: explicitFrames(native, 'popup_editor_modifier'),
    text: new Map<string, string>([
      ['popup_editor_modifier/title_txt', 'synthetic-popup-title'],
      ['popup_editor_modifier/txt', 'synthetic-popup-body'],
    ]),
  };
  const rowText = new Map<string, string>([
    ['modifier_item/mod_title', 'synthetic-row-title'],
    ['modifier_item/mod_desc', 'synthetic-row-description'],
    ['modifier_item/mod_toggle/text_on', 'synthetic-toggle-on'],
    ['modifier_item/mod_toggle/text_off', 'synthetic-toggle-off'],
  ]);
  const rowFrames = [0, 1].map(frame => explicitFrames(native, 'modifier_item', { 'modifier_item/mod_toggle': frame }));
  assert.deepEqual(rowFrames.map(frames => frames.get('modifier_item/mod_toggle')), [0, 1]);
  for (const frames of [popupState.frames, ...rowFrames]) {
    for (const frame of frames.values()) assert.equal(typeof frame, 'number');
  }

  const popupSvg = native.render(1136, 720, [{ name: 'popup_editor_modifier', x: 568, y: 360 }], popupState);
  assert.ok(popupSvg.startsWith('<svg'));
  assert.ok(popupSvg.includes('data-native-path="popup_editor_modifier/title_txt"'));
  assert.ok(popupSvg.includes('>synthetic-popup-title</tspan>'));
  assert.ok(popupSvg.includes('>synthetic-popup-body</tspan>'));
  assert.ok(popupSvg.includes('/assets/native/mapmaker/'));
  assertSvgReferencesResolve(popupSvg, 'popup');

  const rowSvgs = rowFrames.map(frames => native.render(480, 140, [{ name: 'modifier_item', x: 240, y: 70 }], { frames, text: rowText }));
  for (const [frame, svg] of rowSvgs.entries()) {
    assert.ok(svg.includes('data-native-path="modifier_item/mod_title"'), `frame ${frame} title`);
    assert.ok(svg.includes('data-native-path="modifier_item/mod_desc"'), `frame ${frame} description`);
    assert.ok(svg.includes('data-native-path="modifier_item/mod_toggle"'), `frame ${frame} toggle`);
    assert.ok(svg.includes('data-native-path="modifier_item/icon_ph"'), `frame ${frame} icon placeholder`);
    assert.ok(svg.includes('>synthetic-row-title</tspan>'));
    assert.ok(svg.includes('>synthetic-row-description</tspan>'));
    assert.ok(svg.includes('>synthetic-toggle-on</tspan>'));
    assert.ok(svg.includes('>synthetic-toggle-off</tspan>'));
    assertSvgReferencesResolve(svg, `row frame ${frame}`);
  }
  assert.equal(rowSvgs[0].includes('data-native-path="modifier_item/mod_toggle/button_language"'), true);
  assert.equal(rowSvgs[1].includes('data-native-path="modifier_item/mod_toggle/button_language"'), false);
  assert.equal(rowSvgs[1].includes('data-native-path="modifier_item/mod_toggle/@4"'), true);
  assert.ok(rowSvgs.some(svg => svg.includes('/assets/native/mapmaker_modifiers/')));

  for (const name of iconNames(published.exports)) {
    const frames = explicitFrames(native, name);
    assert.equal(frames.get(name), 0);
    const svg = native.render(128, 128, [{ name, x: 64, y: 64 }], { frames });
    assert.ok(svg.startsWith('<svg'), name);
    assert.ok(svg.includes(`data-native-path="${name}"`), name);
    assert.ok(svg.includes('<image href="'), `${name} draws a published image`);
    assertSvgReferencesResolve(svg, name);
  }

  assert.equal(JSON.stringify(published), before);
  for (const field of Object.values(published.texts)) assert.equal(field.text, '');
});
