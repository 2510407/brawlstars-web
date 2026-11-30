import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync, gunzipSync, zstdCompressSync } from 'node:zlib';
import { downloadReleaseAsset, ensureAssets, ensureRuntimeAssets, unpackAssets, validateManifest } from '../../../tools/assets.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const body = Buffer.from('verified asset bytes');
const hash = sha(body);
const identity = { repository: 'example/game', release: 'assets-test' };

test('Zstandard runtime packages reconstruct the same verified objects as gzip', async () => {
  const root = await mkdtemp(join(tmpdir(), 'brawl-assets-zstd-'));
  try {
    const cache = join(root, 'cache'); await mkdir(cache);
    const compressed = zstdCompressSync(gunzipSync(pack()));
    const part = { name: 'runtime-01.bin.zst', compression: 'zstd', bytes: compressed.length, sha256: sha(compressed) };
    await writeFile(join(cache, part.name), compressed);
    await mkdir(join(root, 'web/assets'), { recursive: true });
    await writeFile(join(root, 'web/assets/runtime.json'), JSON.stringify({ ...baseManifest(), parts: [part] }));
    await ensureAssets('runtime', { root, cache });
    await ensureAssets('runtime', { root, verify: true });
    assert.deepEqual(await readFile(join(root, 'web/public/assets/two/asset')), body);
    assert.throws(() => validateManifest({ ...baseManifest(), parts: [{ ...part, compression: 'unknown' }] }), /Invalid asset package/);
    compressed[compressed.length - 1] ^= 255;
    await writeFile(join(cache, part.name), compressed);
    await rm(join(root, 'web/public/assets/two/asset'));
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async () => new Response(compressed);
      await assert.rejects(ensureAssets('runtime', { root, cache }), /integrity check/);
    } finally { globalThis.fetch = originalFetch; }
  } finally { await rm(root, { recursive: true, force: true }); }
});
const entry = { sha256: hash, bytes: body.length };
const baseManifest = () => ({ version: 1, ...identity, files: { 'one/asset': entry, 'two/asset': entry }, parts: [] });
function pack(content = body, digest = hash) {
  const header = Buffer.alloc(40); Buffer.from(digest, 'hex').copy(header); header.writeBigUInt64BE(BigInt(content.length), 32);
  return gzipSync(Buffer.concat([header, content]));
}

test('asset manifests reject unsafe paths, conflicting identities, and excessive allocations', () => {
  for (const manifest of [null, {}, { ...baseManifest(), files: [] }, { ...baseManifest(), files: { asset: null } }, { ...baseManifest(), parts: [null] }]) {
    assert.throws(() => validateManifest(manifest), /Invalid asset/);
  }
  for (const name of ['../outside', '/absolute', 'C:/absolute', 'one\\two', 'one//two']) {
    assert.throws(() => validateManifest({ ...baseManifest(), files: { [name]: entry } }), /path/);
  }
  assert.throws(() => validateManifest({ ...baseManifest(), files: { asset: { ...entry, bytes: 1_000_000_000 } } }), /identity/);
  assert.throws(() => validateManifest({ ...baseManifest(), files: { a: entry, b: { ...entry, bytes: 1 } } }), /conflicting/);
  const part = { name: 'same.bin.gz', bytes: 1, sha256: hash };
  assert.throws(() => validateManifest({ ...baseManifest(), parts: [part, part] }), /Invalid asset package/);
});

test('installation repairs a missing later file and revalidates interrupted receipts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'brawl-assets-repair-'));
  try {
    const cache = join(root, 'cache'); await mkdir(cache);
    const compressed = pack(), part = { name: 'runtime-01.bin.gz', bytes: compressed.length, sha256: sha(compressed) };
    await writeFile(join(cache, part.name), compressed);
    await mkdir(join(root, 'web/assets'), { recursive: true });
    const manifest = { ...baseManifest(), parts: [part] }, content = JSON.stringify(manifest);
    await writeFile(join(root, 'web/assets/runtime.json'), content);
    await ensureAssets('runtime', { root, cache });
    const later = join(root, 'web/public/assets/two/asset');
    await rm(later);
    await ensureAssets('runtime', { root, cache });
    assert.deepEqual(await readFile(later), body);
    await rm(later);
    await writeFile(join(root, 'web/.asset-cache/runtime.json'), JSON.stringify({ sha256: sha(content), completed: false, parts: [part.sha256], objects: [hash] }));
    await ensureAssets('runtime', { root, cache });
    assert.deepEqual(await readFile(later), body);
    await ensureAssets('runtime', { root, verify: true });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('native analysis installs independently from browser assets and the APK', async () => {
  const root = await mkdtemp(join(tmpdir(), 'brawl-native-install-'));
  try {
    const cache = join(root, 'cache'); await mkdir(cache);
    await mkdir(join(root, 'web/assets'), { recursive: true });
    for (const group of ['native']) {
      const compressed = pack(), part = { name: `${group}-01.bin.gz`, bytes: compressed.length, sha256: sha(compressed) };
      await writeFile(join(cache, part.name), compressed);
      await writeFile(join(root, `web/assets/${group}.json`), JSON.stringify({ ...baseManifest(), files: { [`${group}/asset`]: entry }, parts: [part] }));
    }
    await ensureAssets('native', { root, cache });
    assert.deepEqual(await readFile(join(root, 'binaries/source/native/asset')), body);
    await assert.rejects(readFile(join(root, 'web/public/assets/native/asset')), { code: 'ENOENT' });
    await assert.rejects(readFile(join(root, 'binaries/base.apk')), { code: 'ENOENT' });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('repackaging reuses byte-identical installations without downloading replacement packages', async () => {
  const root = await mkdtemp(join(tmpdir(), 'brawl-assets-repackage-'));
  try {
    const cache = join(root, 'cache'); await mkdir(cache);
    const compressed = pack(), part = { name: 'runtime-01.bin.gz', bytes: compressed.length, sha256: sha(compressed) };
    await writeFile(join(cache, part.name), compressed);
    await mkdir(join(root, 'web/assets'), { recursive: true });
    const manifest = { ...baseManifest(), parts: [part] }, path = join(root, 'web/assets/runtime.json');
    await writeFile(path, JSON.stringify(manifest));
    await ensureAssets('runtime', { root, cache });
    const replacement = JSON.stringify({ ...manifest, release: 'repackaged', parts: [{ ...part, name: 'not-downloaded.bin.gz' }] });
    await writeFile(path, replacement);
    await ensureAssets('runtime', { root, cache: join(root, 'absent-cache') });
    const statePath = join(root, 'web/.asset-cache/runtime.json');
    assert.deepEqual(JSON.parse(await readFile(statePath)), { sha256: sha(replacement), completed: true });
    const file = join(root, 'web/public/assets/one/asset');
    await writeFile(file, Buffer.alloc(body.length, 0));
    await writeFile(path, JSON.stringify({ ...manifest, release: 'another-repackage' }));
    await ensureAssets('runtime', { root, cache });
    assert.deepEqual(await readFile(file), body, 'same-size corruption must be repaired, rather than inherited by the new receipt');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('asset installation reconstructs duplicate paths, persists its version, and detects later changes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'brawl-assets-install-'));
  try {
    const cache = join(root, 'cache'); await mkdir(cache);
    const compressed = pack(); const part = { name: 'runtime-01.bin.gz', bytes: compressed.length, sha256: sha(compressed) };
    await writeFile(join(cache, part.name), compressed);
    await mkdir(join(root, 'web/assets'), { recursive: true });
    await writeFile(join(root, 'web/assets/runtime.json'), JSON.stringify({ ...baseManifest(), parts: [part] }));
    await ensureAssets('runtime', { root, cache });
    for (const name of ['one/asset', 'two/asset']) assert.deepEqual(await readFile(join(root, 'web/public/assets', name)), body);
    await rm(cache, { recursive: true });
    await ensureAssets('runtime', { root, cache });
    await writeFile(join(root, 'web/public/assets/one/asset'), 'changed');
    await assert.rejects(ensureAssets('runtime', { root, verify: true }), /missing or changed/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('truncated, corrupt, and unlisted package objects cannot be installed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'brawl-assets-invalid-'));
  try {
    const path = join(root, 'package.gz');
    for (const compressed of [pack(Buffer.from('invalid asset bytes')), pack(body, 'f'.repeat(64)), gzipSync(Buffer.from('short header'))]) {
      await writeFile(path, compressed);
      await assert.rejects(unpackAssets(path, join(root, 'out'), validateManifest(baseManifest())), /integrity|unexpected|truncated/);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('downloads verify compressed bytes and remove partial files after integrity failure', async () => {
  const root = await mkdtemp(join(tmpdir(), 'brawl-assets-download-')), original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(body);
    const path = join(root, 'asset');
    await downloadReleaseAsset(identity, 'asset.bin.gz', path, entry, root);
    assert.deepEqual(await readFile(path), body);
    await assert.rejects(downloadReleaseAsset(identity, 'asset.bin.gz', path, { ...entry, sha256: 'a'.repeat(64) }, root), /integrity/);
    assert.deepEqual(await readFile(path), body);
    await assert.rejects(readFile(`${path}.${process.pid}.partial`), { code: 'ENOENT' });
  } finally { globalThis.fetch = original; await rm(root, { recursive: true, force: true }); }
});

test('private release downloads accept a CI token without invoking an interactive credential helper', async () => {
  const root = await mkdtemp(join(tmpdir(), 'brawl-assets-ci-')), original = globalThis.fetch, token = process.env.GH_TOKEN;
  const requests = [];
  try {
    process.env.GH_TOKEN = 'test-token';
    globalThis.fetch = async (url, options) => {
      requests.push({ url, options });
      if (requests.length === 1) return new Response('', { status: 404 });
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      if (requests.length === 2) return Response.json({ assets: [{ name: 'asset.bin.gz', url: 'https://api.github.com/repos/example/game/releases/assets/1' }] });
      assert.equal(options.headers.Accept, 'application/octet-stream');
      return new Response(body);
    };
    const destination = join(root, 'asset');
    await downloadReleaseAsset(identity, 'asset.bin.gz', destination, entry, root);
    assert.equal(requests.length, 3);
    assert.deepEqual(await readFile(destination), body);
  } finally {
    globalThis.fetch = original;
    if (token === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = token;
    await rm(root, { recursive: true, force: true });
  }
});

test('runtime setup installs and verifies the whole client without a separate UI package', async () => {
  const root = await mkdtemp(join(tmpdir(), 'brawl-runtime-install-'));
  try {
    const cache = join(root, 'cache');
    await mkdir(cache);
    await mkdir(join(root, 'web/assets'), { recursive: true });
    const compressed = pack();
    const part = { name: 'runtime-01.bin.gz', bytes: compressed.length, sha256: sha(compressed) };
    await writeFile(join(cache, part.name), compressed);
    await writeFile(join(root, 'web/assets/runtime.json'), JSON.stringify({ ...baseManifest(), parts: [part] }));
    await ensureRuntimeAssets({ root, cache });
    assert.deepEqual(await readFile(join(root, 'web/public/assets/one/asset')), body);
    await rm(cache, { recursive: true });
    await ensureRuntimeAssets({ root, cache });
    await writeFile(join(root, 'web/public/assets/one/asset'), 'corrupt');
    await assert.rejects(ensureRuntimeAssets({ root, verify: true }), /missing or changed/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
