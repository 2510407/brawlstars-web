import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

const PACKAGE_URL = new URL('../../../public/assets/native/vault_pass_screen/ui.json', import.meta.url);
const PACKAGE_FILE = fileURLToPath(PACKAGE_URL);
const ASSET_DIR = fileURLToPath(new URL('../../../public/assets/native/vault_pass_screen/', import.meta.url));
const ASSET_REVIEW = JSON.parse(readFileSync(new URL('../../../../research/native/pass-screen-assets/manifest.json', import.meta.url), 'utf8'));
const PUBLICATION = JSON.parse(readFileSync(new URL('../../../../research/native/pass-screen-assets/web-publication.json', import.meta.url), 'utf8'));
const SOURCE_REVIEW = JSON.parse(readFileSync(new URL('../../../../research/native/pass-screen-inputs/manifest.json', import.meta.url), 'utf8'));
const SOURCE_GRAPH = JSON.parse(readFileSync(new URL('../../../../research/native/pass-screen-inputs/vault_pass.json', import.meta.url), 'utf8'));
const REVIEW = JSON.parse(readFileSync(new URL('../../../../research/native/pass-screen-inputs/independent-review.json', import.meta.url), 'utf8'));
const SOURCE_SHA256 = 'b18637de41b817123ee3084770021aa9966f0dd007e02cc263dc7eec611487a2';
const STAGED_GRAPH_SHA256 = '173786d6f33a1a0c030138431dd380c1a97b288057bb6005ffe966845db1f4c9';
const PUBLIC_GRAPH_SHA256 = 'f88fbad292c38f4767e89cae9b1ff3a72337b4685fd444fafcf409fc53cf8cd6';
const ROOT_NAMES = Object.keys(ASSET_REVIEW.exportIds);
const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const parseJson = (url: URL) => JSON.parse(readFileSync(url, 'utf8').replace(/^\uFEFF/, ''));

function readPackage(): NativeData {
  assert.ok(existsSync(PACKAGE_FILE), `Published pass screen package is missing: ${PACKAGE_FILE}`);
  return parseJson(PACKAGE_URL) as NativeData;
}

function assertSvgReferencesResolve(svg: string) {
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'rendered SVG IDs must be unique');
  const idSet = new Set(ids);
  for (const match of svg.matchAll(/(?:href="#|url\(#)([^"\s)]+)/g)) {
    assert.ok(idSet.has(match[1]), `unresolved SVG reference #${match[1]}`);
  }
  assert.ok(!/NaN|Infinity/.test(svg));
}

test('published pass graph matches the staged artifact, source identity, and reviewed exports', () => {
  const data = readPackage();
  const graphBytes = readFileSync(PACKAGE_FILE);
  assert.equal(sha256(graphBytes), PUBLIC_GRAPH_SHA256);
  assert.equal(PUBLICATION.publicGraphSha256, PUBLIC_GRAPH_SHA256);
  assert.equal(PUBLICATION.stagedGraphSha256, STAGED_GRAPH_SHA256);
  assert.equal(ASSET_REVIEW.artifactHashes.nativeData.sha256, STAGED_GRAPH_SHA256);
  assert.equal(ASSET_REVIEW.source.sha256, SOURCE_SHA256);
  assert.equal(SOURCE_REVIEW.source.sha256, SOURCE_SHA256);
  assert.equal(SOURCE_GRAPH.source.sha256, SOURCE_SHA256);
  assert.equal(REVIEW.status, 'pass');
  assert.equal(REVIEW.verification.source.sha256, SOURCE_SHA256);
  assert.equal(REVIEW.verification.seasonAndRuntimeClaims.activeSeasonAssigned, false);

  assert.equal(data.source.sourceSha256, SOURCE_SHA256);
  assert.equal(data.source.version, 5);
  assert.deepEqual(data.source.unresolved, []);
  assert.equal((data.source as NativeData['source'] & { runtimeParityVerified?: boolean }).runtimeParityVerified, false);
  assert.deepEqual(data.exports, ASSET_REVIEW.exportIds);
  assert.ok(SOURCE_REVIEW.exportInventory, 'reviewed native export inventory exists');
  assert.deepEqual(data.exports, Object.fromEntries(ROOT_NAMES.map(name => [name, SOURCE_REVIEW.exportInventory[name]])));
  assert.deepEqual(Object.keys(data.exports).sort(), [...ROOT_NAMES].sort());
  assert.deepEqual(Object.fromEntries(Object.entries(SOURCE_GRAPH.exports).filter(([name]) => name in data.exports)), Object.fromEntries(Object.entries(data.exports).filter(([name]) => name in SOURCE_GRAPH.exports)));
  assert.equal(REVIEW.verification.seasonAndRuntimeClaims.runtimeParityClaimed, false);

  const counts = {
    clips: Object.keys(data.clips).length,
    shapes: Object.keys(data.shapes).length,
    textFields: Object.keys(data.texts).length,
    atlases: Object.keys(data.textures).length,
    rasters: Object.keys(data.sprites ?? {}).length,
    exports: Object.keys(data.exports).length,
  };
  assert.deepEqual(counts, ASSET_REVIEW.counts);
  assert.deepEqual(counts, PUBLICATION.counts);
});

test('all seven published roots retain their reviewed IDs and direct named bindings', () => {
  const data = readPackage();
  for (const name of ROOT_NAMES) {
    const id = ASSET_REVIEW.exportIds[name];
    assert.equal(data.exports[name], id, `${name} root ID`);
    const clip = data.clips[id];
    assert.ok(clip, `${name} root clip exists`);

    const reviewedBindings = ASSET_REVIEW.nativeBindings[name];
    if (reviewedBindings) {
      assert.equal(reviewedBindings.clipId, id);
      assert.deepEqual(clip.names.filter(Boolean), reviewedBindings.namedDirectChildren, `${name} direct named source bindings`);
    } else {
      assert.equal(SOURCE_REVIEW.exportInventory[name], id, `${name} reviewed source export ID`);
    }
    clip.children.forEach((child, index) => {
      assert.ok(data.clips[child] || data.shapes[child] || data.texts[child] || data.modifiers[child] !== undefined,
        `${name}/${clip.names[index] || `@${index}`} child ${child} resolves`);
    });
  }
});

test('published asset references exactly cover and hash-match all 912 reviewed public files', () => {
  const data = readPackage();
  const entries = new Map<string, { sha256: string; bytes: number }>(Object.entries(ASSET_REVIEW.assetVerification.assetHashes));
  const reported = new Map<string, string>(PUBLICATION.assets.map((asset: { path: string; sha256: string }) => [asset.path, asset.sha256]));
  const references = new Set<string>();
  const record = (asset: { path: string }) => {
    const prefix = '/assets/native/vault_pass_screen/';
    assert.ok(asset.path.startsWith(prefix), `unexpected package asset URL ${asset.path}`);
    const relative = asset.path.slice(prefix.length);
    assert.ok(entries.has(relative), `asset is not listed in the package review: ${relative}`);
    references.add(relative);
  };

  Object.values(data.textures).forEach(record);
  for (const sprite of Object.values(data.sprites ?? {})) {
    if (sprite.path) record({ path: sprite.path });
    sprite.tiles?.forEach(record);
    (sprite as typeof sprite & { workTiles?: { path: string }[] }).workTiles?.forEach(record);
  }
  assert.equal(references.size, 912);
  assert.deepEqual([...references].sort(), [...entries.keys()].sort(), 'every reviewed file is referenced and no unreviewed file is used');
  assert.equal(reported.size, 912);
  for (const [relative, expected] of entries) {
    const file = join(ASSET_DIR, relative);
    assert.ok(existsSync(file), `published asset is missing: ${relative}`);
    assert.equal(statSync(file).size, expected.bytes, `${relative} byte length`);
    assert.equal(sha256(readFileSync(file)), expected.sha256, `${relative} SHA-256`);
    assert.equal(reported.get(`web/public/assets/native/vault_pass_screen/${relative}`), expected.sha256, `${relative} publication record`);
  }
});

test('dynamic text defaults remain blank and do not imply zero or live season/account values', () => {
  const data = readPackage();
  assert.equal(ASSET_REVIEW.localizationTidEvidence.textDefaultsBound, false);
  assert.equal(ASSET_REVIEW.notes.some((note: string) => note.includes('Dynamic season, XP, price, ownership, reward, and claim values are not populated.')), true);
  assert.ok(Object.values(data.texts).length > 0);
  for (const [id, field] of Object.entries(data.texts)) {
    assert.equal(field.text, '', `native text field ${id} must preserve its blank source default`);
  }
});

test('NativeUI renders every published root statically without a DOM and resolves local SVG references', () => {
  const data = readPackage();
  assert.equal(typeof document, 'undefined', 'this test exercises the renderer without a browser DOM');
  const native = new NativeUI(data);
  for (const name of ROOT_NAMES) {
    const svg = native.render(1136, 720, [{ name, x: 568, y: 360 }]);
    assert.ok(svg.startsWith('<svg'), `${name} renders as SVG`);
    assertSvgReferencesResolve(svg);
    for (const match of svg.matchAll(/<image href="([^"]+)"/g)) {
      assert.ok(match[1].startsWith('/assets/native/vault_pass_screen/'), `${name} uses a package-local image reference`);
      assert.ok(existsSync(join(ASSET_DIR, match[1].slice('/assets/native/vault_pass_screen/'.length))), `${name} image resolves: ${match[1]}`);
    }
  }
});
