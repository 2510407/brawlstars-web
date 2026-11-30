import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAIN_UI_PARTITION_BUILD } from '../../../src/ui/shell/main-ui-partition-build';
import { NativeUI, type NativeData, type NativeState } from '../../../src/ui/core/native';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const PUBLIC = join(ROOT, 'web/public');
const ASSET_DIR = join(ROOT, 'research/native/main-ui-partition-assets');
const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const json = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;
const source = json<NativeData>(join(PUBLIC, 'assets/native/ui.json'));
const publication = json<any>(join(ASSET_DIR, 'web-publication.json'));
const packBuild = MAIN_UI_PARTITION_BUILD.packages;
const packages = Object.entries(packBuild).map(([id, spec]) => ({
  id, spec, graph: json<NativeData>(join(PUBLIC, spec.path.slice(1))),
  record: publication.packages.find((item: any) => item.id === id),
}));

function assertKeys(actual: object, expected: Set<string>, label: string) {
  assert.deepEqual(Object.keys(actual).sort(), [...expected].sort(), `${label} ids`);
}

function sourceOwners() {
  const owners = new Map<string, 'clips' | 'shapes' | 'texts' | 'modifiers'>();
  for (const table of ['clips', 'shapes', 'texts', 'modifiers'] as const) {
    for (const id of Object.keys(source[table])) {
      assert.ok(!owners.has(id), `source object ${id} has multiple owners`);
      owners.set(id, table);
    }
  }
  return owners;
}

function closure(roots: readonly string[], owners: Map<string, string>) {
  const ids = { clips: new Set<string>(), shapes: new Set<string>(), texts: new Set<string>(), modifiers: new Set<string>() };
  const pending = roots.map(name => String(source.exports[name]));
  while (pending.length) {
    const id = pending.pop()!;
    const owner = owners.get(id) as keyof typeof ids | undefined;
    assert.ok(owner, `reachable source object ${id} has no owner`);
    if (ids[owner].has(id)) continue;
    ids[owner].add(id);
    if (owner === 'clips') {
      const clip = source.clips[Number(id)];
      for (const child of clip.children) pending.push(String(child));
    }
  }
  return ids;
}

function checkPackageSemantics(graph: NativeData, roots: readonly string[], owners: Map<string, string>, id: string) {
  const reachable = closure(roots, owners);
  for (const table of ['clips', 'shapes', 'texts'] as const) assertKeys(graph[table], reachable[table], `${id}.${table}`);
  assert.deepEqual(Object.keys(graph.modifiers).sort(), Object.keys(source.modifiers).sort(), `${id}.modifiers shared lookup`);
  assert.deepEqual(graph.source, source.source, `${id} source metadata`);
  assert.deepEqual(graph.exports, Object.fromEntries(roots.map(root => [root, source.exports[root]])), `${id} exports`);
  assert.deepEqual(graph.modifiers, source.modifiers, `${id} modifier lookup`);
  assert.deepEqual(new Set(Object.keys(graph.sprites ?? {})), reachable.shapes, `${id} sprite ownership`);

  const usedMatrices = new Set<number>(), usedColors = new Set<number>(), usedTextures = new Set<number>();
  for (const clipId of reachable.clips) {
    const before = source.clips[Number(clipId)], after = graph.clips[Number(clipId)];
    assert.ok(after, `${id} missing clip ${clipId}`);
    for (const key of Object.keys(before) as (keyof typeof before)[]) {
      if (key !== 'frames') assert.deepEqual(after[key], before[key], `${id} clip ${clipId}.${key}`);
    }
    assert.equal(after.frames.length, before.frames.length, `${id} frame count ${clipId}`);
    before.frames.forEach((frame, fi) => {
      assert.equal(after.frames[fi].length, frame.length, `${id} frame elements ${clipId}/${fi}`);
      frame.forEach(([childIndex, matrixIndex, colorIndex], ei) => {
        const actual = after.frames[fi][ei];
        assert.equal(actual[0], childIndex, `${id} child index ${clipId}/${fi}/${ei}`);
        usedMatrices.add(matrixIndex); usedColors.add(colorIndex);
        assert.deepEqual(graph.matrices[actual[1]], source.matrices[matrixIndex], `${id} matrix ${clipId}/${fi}/${ei}`);
        assert.deepEqual(graph.colors[actual[2]], source.colors[colorIndex], `${id} color ${clipId}/${fi}/${ei}`);
      });
    });
  }
  assert.equal(graph.matrices.length, usedMatrices.size, `${id} matrix closure size`);
  assert.equal(graph.colors.length, usedColors.size, `${id} color closure size`);
  for (const shapeId of reachable.shapes) {
    const before = source.shapes[Number(shapeId)], after = graph.shapes[Number(shapeId)];
    assert.ok(after, `${id} missing shape ${shapeId}`);
    assert.equal(after.length, before.length, `${id} shape frame count ${shapeId}`);
    before.forEach((shape, index) => {
      const published = after[index];
      const { texture: sourceTexture, ...sourceShape } = shape;
      const { texture: packageTexture, ...packageShape } = published;
      assert.deepEqual(packageShape, sourceShape, `${id} shape ${shapeId}/${index}`);
      usedTextures.add(sourceTexture);
      assert.deepEqual(graph.textures[packageTexture], source.textures[sourceTexture], `${id} texture descriptor ${shapeId}/${index}`);
    });
    assert.deepEqual(graph.sprites![Number(shapeId)], source.sprites![Number(shapeId)], `${id} sprite ${shapeId}`);
  }
  assert.equal(Object.keys(graph.textures).length, usedTextures.size, `${id} texture closure size`);
  for (const textId of reachable.texts) assert.deepEqual(graph.texts[Number(textId)], source.texts[Number(textId)], `${id} text ${textId}`);
}

function referencedImagePaths(graph: NativeData): string[] {
  const refs: string[] = [];
  for (const texture of Object.values(graph.textures)) refs.push(texture.path);
  for (const sprite of Object.values(graph.sprites ?? {})) {
    if (sprite.path) refs.push(sprite.path);
    for (const tile of sprite.tiles ?? []) refs.push(tile.path);
    for (const tile of ((sprite as typeof sprite & { workTiles?: { path: string }[] }).workTiles ?? [])) refs.push(tile.path);
  }
  return refs;
}

function assertConfinedPublicAsset(url: string): string {
  assert.ok(url.startsWith('/assets/'), `image URL is not a public asset: ${url}`);
  const parts = url.slice(1).split('/');
  assert.ok(parts.every(part => part && part !== '.' && part !== '..'), `unsafe image URL segment: ${url}`);
  let cursor = PUBLIC;
  for (const part of parts) {
    cursor = join(cursor, part);
    const stat = lstatSync(cursor);
    assert.ok(!stat.isSymbolicLink(), `image path traverses symlink: ${url}`);
  }
  const real = realpathSync(cursor), publicReal = realpathSync(PUBLIC);
  assert.ok(real.startsWith(publicReal + sep), `resolved image escapes public assets: ${url}`);
  return real;
}

function normalizedSvg(native: NativeUI, root: string, state?: NativeState) {
  let svg = native.render(1440, 900, [{ name: root, x: 720, y: 450 }], state);
  const filterIds = new Map<string, string>();
  for (const match of svg.matchAll(/<filter id="([^"]+)"[^>]*>([\s\S]*?)<\/filter>/g)) {
    if (!/-color-\d+$/.test(match[1])) continue;
    filterIds.set(match[1], `color-value-${hash(match[2])}`);
  }
  for (const [from, to] of filterIds) {
    svg = svg.replaceAll(`id="${from}"`, `id="${to}"`).replaceAll(`url(#${from})`, `url(#${to})`);
  }
  return svg.replace(/sc-\d+-/g, 'sc-N-');
}

test('five static packages match the pinned source and assign each export to one owner', () => {
  const sourceBytes = readFileSync(join(PUBLIC, 'assets/native/ui.json'));
  assert.equal(hash(sourceBytes), MAIN_UI_PARTITION_BUILD.source.graphSha256);
  assert.equal(hash(sourceBytes), publication.source.graphSha256);
  assert.equal(source.source.sourceSha256, MAIN_UI_PARTITION_BUILD.source.sceneSha256);
  assert.equal((source.source as NativeData['source'] & { runtimeParityVerified: boolean }).runtimeParityVerified, false);
  assert.equal(publication.rootPartition.sourceExportCount, 26);
  assert.equal(publication.rootPartition.assignedExportCount, 26);
  assert.equal(publication.imageAssets.copied, false);
  assert.equal(packages.length, 5);

  const owners = new Map<string, string>();
  for (const { id, spec, graph, record } of packages) {
    assert.ok(record, `${id} publication record`);
    assert.equal(spec.path, record.path, `${id} published URL`);
    const bytes = readFileSync(join(PUBLIC, spec.path.slice(1)));
    assert.equal(bytes.length, spec.rawBytes, `${id} generated build byte count`);
    assert.equal(bytes.length, record.rawBytes, `${id} publication byte count`);
    assert.equal(hash(bytes), spec.sha256, `${id} generated build hash`);
    assert.equal(hash(bytes), record.sha256, `${id} publication hash`);
    assert.deepEqual(record.roots, spec.roots, `${id} package root ownership`);
    for (const root of spec.roots) {
      assert.ok(source.exports[root] !== undefined, `${root} is a source export`);
      assert.ok(!owners.has(root), `${root} assigned to both ${owners.get(root)} and ${id}`);
      owners.set(root, id);
    }
    assert.deepEqual(Object.keys(graph.exports).sort(), [...spec.roots].sort(), `${id} packaged roots`);
  }
  assert.deepEqual([...owners.keys()].sort(), Object.keys(source.exports).sort());
});

test('each partition preserves every reachable object, frame structure, transform, and color value', () => {
  const owners = sourceOwners();
  assert.equal(owners.size, Object.values(source.clips).length + Object.values(source.shapes).length + Object.values(source.texts).length + Object.values(source.modifiers).length);
  for (const { id, spec, graph } of packages) checkPackageSemantics(graph, spec.roots, owners, id);
});

test('all unique package image references match publication hashes and stay inside public assets', () => {
  const refs = new Set(packages.flatMap(({ graph }) => referencedImagePaths(graph)));
  const published = publication.imageAssets.assets as Record<string, { sha256: string; bytes: number }>;
  assert.equal(refs.size, publication.imageAssets.uniqueReferencedPaths);
  assert.equal(refs.size, Object.keys(published).length);
  for (const url of refs) {
    const path = assertConfinedPublicAsset(url);
    const bytes = readFileSync(path), record = published[url];
    assert.ok(record, `missing image hash record ${url}`);
    assert.equal(bytes.length, record.bytes, `${url} byte count`);
    assert.equal(hash(bytes), record.sha256, `${url} SHA-256`);
  }
});

test('NativeUI output matches the original for every root and selected authored frames', () => {
  const original = new NativeUI(source);
  const roots = Object.keys(source.exports);
  for (const { spec, graph } of packages) {
    const partition = new NativeUI(graph);
    for (const root of spec.roots) {
      assert.equal(normalizedSvg(partition, root), normalizedSvg(original, root), `${root} default frame SVG`);
      const clip = source.clips[source.exports[root]];
      if (clip.frames.length > 1 && /hero|settings|popup|header|mainscreen_hud_(?:top|bottom|left|right)/i.test(root)) {
        const frame = (clip.labels && Object.values(clip.labels).find(index => index > 0)) ?? 1;
        assert.ok(frame < clip.frames.length, `${root} representative frame exists`);
        const frames = new Map([[root, frame]]);
        assert.equal(normalizedSvg(partition, root, { frames }), normalizedSvg(original, root, { frames }), `${root} frame ${frame} SVG`);
      }
    }
  }
  assert.equal(roots.length, 26);
});

test('menu, header, popup, settings, and hero pose samples preserve their authored labeled frames', () => {
  const samples = [
    ['mainscreen_hud_right', 'mainscreen_hud_right/hamburger_menu', 'sfx_menu_slide_in'],
    ['screen_header', 'screen_header/tabs/button_quests', 'inactive'],
    ['settings_popup', 'settings_popup/button_faq/number_of_entrys', 'green'],
    ['hero_screen_center', 'hero_screen_center/skin_subcategory_selector_container', 'hide_starts'],
    ['hero_screen_hud_bottom_left', 'hero_screen_hud_bottom_left/activate_skin_container', 'scid'],
    ['hero_select_popup', 'hero_select_popup/event_info/gamemode_bg', 1],
  ] as const;
  const original = new NativeUI(source);
  for (const [root, path, requested] of samples) {
    const packageEntry = packages.find(({ spec }) => (spec.roots as readonly string[]).includes(root));
    assert.ok(packageEntry, `${root} has one owning package`);
    const clipId = path.split('/').slice(1).reduce((id, segment) => {
      const clip = source.clips[id];
      assert.ok(clip, `source path clip exists at ${segment}`);
      const index = clip.names.indexOf(segment);
      assert.ok(index >= 0, `${path} child ${segment} exists`);
      return clip.children[index];
    }, source.exports[root]);
    const clip = source.clips[clipId];
    assert.ok(clip, `${path} resolves to a clip`);
    const frame = typeof requested === 'number' ? requested : clip.labels[requested];
    assert.ok(frame !== undefined && frame > 0 && frame < clip.frames.length, `${path} frame exists`);
    const state = { frames: new Map([[path, frame]]) };
    const partition = new NativeUI(packageEntry.graph);
    assert.equal(normalizedSvg(partition, root, state), normalizedSvg(original, root, state), `${path} frame ${frame} SVG`);
  }
});
