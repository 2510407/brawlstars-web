import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI } from '../../../src/ui/core/native';
import { SHOP_PASS_BANNER_BUILD } from '../../../src/ui/shop/shop-config';
import { BRAWL_VICE_PASS_PORTRAITS } from '../../../src/render/shop/shop-pass-portraits';
import { SHOP_PASS_RASTER_BUILD } from '../../../src/render/shop/shop-pass-raster-build';
import { validateShopPassRasters, type ShopPassRasterManifest, type ShopPassRasterExpected } from '../../../src/render/shop/shop-pass-raster-cache';

const bytes = readFileSync(new URL('../public' + SHOP_PASS_BANNER_BUILD.graph.path, new URL("../../", import.meta.url)));
assert.equal(createHash('sha256').update(bytes).digest('hex'), SHOP_PASS_BANNER_BUILD.graph.sha256);
const native = new NativeUI(JSON.parse(bytes.toString('utf8')));
const paths = [...BRAWL_VICE_PASS_PORTRAITS.slots, ...BRAWL_VICE_PASS_PORTRAITS.brawlers, ...BRAWL_VICE_PASS_PORTRAITS.buddies].map(slot => slot.graphPath);
const pin = SHOP_PASS_RASTER_BUILD.manifest;
const legacyPin = {
  path: '/assets/native/shop_pass_rasters/378595f41eab5ba66399d3efb07642a087bd0d9af3241297379007b953a26a0d/manifest.json',
  sha256: '971320df78fb02267a4fc73fb69e09b3e9ba91082f322c16772cb6d91fb946b1',
};
const expected: ShopPassRasterExpected = {
  build: BRAWL_VICE_PASS_PORTRAITS.build,
  graph: { ...SHOP_PASS_BANNER_BUILD.graph, sourceSha256: SHOP_PASS_BANNER_BUILD.source,
    root: SHOP_PASS_BANNER_BUILD.root, rootId: SHOP_PASS_BANNER_BUILD.rootId },
  renderer: { bundleSha256: SHOP_PASS_RASTER_BUILD.renderer.bundleSha256,
    sourceSha256: SHOP_PASS_RASTER_BUILD.renderer.sourceSha256 },
  paths,
};

function readManifest(url: URL, manifestPin: { sha256: string }): ShopPassRasterManifest {
  const data = readFileSync(url);
  assert.equal(createHash('sha256').update(data).digest('hex'), manifestPin.sha256);
  return JSON.parse(data.toString('utf8')) as ShopPassRasterManifest;
}

const legacyManifest = readManifest(new URL('../../../../research/performance/current/shop-pass-portrait-cache-80aae55be800/staged-package/manifest.json', import.meta.url), legacyPin);
const adaptiveManifest = readManifest(new URL('../../../../research/performance/current/shop-pass-portrait-resolution/adaptive-package/staged-package/manifest.json', import.meta.url), pin);

test('the archived one-times package defaults missing sampling metadata to density one', () => {
  const manifest = structuredClone(legacyManifest), before = structuredClone(manifest);
  assert.equal(validateShopPassRasters(native, manifest, legacyPin, expected), manifest);
  assert.ok(manifest.portraits.every(row => row.image.samplingDensity === undefined && row.image.idealPixelRatio === undefined));
  assert.deepEqual(manifest, before);
});

test('the adaptive package validates physical pixel sizes separately from logical placements', () => {
  const manifest = structuredClone(adaptiveManifest), before = structuredClone(manifest);
  assert.equal(validateShopPassRasters(native, manifest, pin, expected), manifest);
  assert.deepEqual(manifest, before);
  assert.equal(manifest.renderer.instrumentedChunk?.originalSha256, '356632f9c6cdcecae7b2383a907e43b5b8c8427d651c92923602600fab2b6500');
  assert.equal(manifest.renderer.instrumentedChunk?.responseSha256, 'b4e8d0116b1d0f7a7f2cecaa2a179849ba5af27d6e641ecadfed5a34a107bc9b');
  assert.equal(manifest.renderer.instrumentedChunk?.substitution.count, 1);
  assert.ok(manifest.portraits.every(row => row.image.width !== row.placement.width || row.image.height !== row.placement.height));
  for (const row of manifest.portraits) {
    const density = row.image.samplingDensity!;
    assert.equal(row.image.idealPixelRatio, density);
    assert.equal(row.image.width, Math.floor(row.placement.width * density));
    assert.equal(row.image.height, Math.floor(row.placement.height * density));
    assert.equal(row.placement.width, legacyManifest.portraits.find(old => old.graphPath === row.graphPath)!.placement.width);
    assert.equal(row.placement.height, legacyManifest.portraits.find(old => old.graphPath === row.graphPath)!.placement.height);
  }
});

test('invalid density, physical dimensions, and patch evidence are rejected', () => {
  const mutations: ((manifest: ShopPassRasterManifest) => void)[] = [
    manifest => { manifest.portraits[0].image.samplingDensity = 0; },
    manifest => { manifest.portraits[0].image.samplingDensity = -1; },
    manifest => { manifest.portraits[0].image.samplingDensity = Number.NaN; },
    manifest => { manifest.portraits[0].image.samplingDensity = Number.POSITIVE_INFINITY; },
    manifest => { manifest.portraits[0].image.idealPixelRatio = 1; },
    manifest => { manifest.portraits[0].image.idealPixelRatio = undefined; },
    manifest => { manifest.portraits[0].image.width++; },
    manifest => { manifest.portraits[0].image.height++; },
    manifest => { manifest.renderer.instrumentedChunk = undefined; },
    manifest => { manifest.renderer.instrumentedChunk!.substitution.count = 2; },
    manifest => { manifest.renderer.instrumentedChunk!.substitution.from = 'this.renderer.setPixelRatio(2)'; },
    manifest => { manifest.renderer.instrumentedChunk!.responseSha256 = 'not-a-hash'; },
  ];
  for (const change of mutations) {
    const manifest = structuredClone(adaptiveManifest);
    change(manifest);
    assert.throws(() => validateShopPassRasters(native, manifest, pin, expected));
  }
});

test('wrong source identity, duplicate slots, fitting, and external images are rejected', () => {
  const mutations: ((manifest: ShopPassRasterManifest) => void)[] = [
    manifest => { manifest.sourceGraph.sha256 = '0'.repeat(64); },
    manifest => { manifest.renderer.sourceHashes['render/shop-pass-portraits.ts'] = '0'.repeat(64); },
    manifest => { manifest.portraits[1].graphPath = manifest.portraits[0].graphPath; },
    manifest => { manifest.portraits[0].field.bottom++; },
    manifest => { manifest.portraits[0].placement.x = manifest.portraits[0].field.left + 1; },
    manifest => { manifest.portraits[0].image.path = 'https://example.invalid/raster.png'; },
    manifest => { manifest.portraits[0].image.path = pin.path.replace('manifest.json', '../raster.png'); },
  ];
  for (const change of mutations) {
    const manifest = structuredClone(adaptiveManifest);
    change(manifest);
    assert.throws(() => validateShopPassRasters(native, manifest, pin, expected));
  }
});
