import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { NativeFaceLibrary, NATIVE_FACE_BUILD } from '../../../src/render/actors/native-faces';

test('facial atlases reject altered bytes, missing hashes and external URLs before image decoding', async () => {
  const original = globalThis.fetch;
  const hash = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
  try {
    for (const fault of ['bytes', 'hash', 'url']) {
      const atlas = new Uint8Array([1, 2, 3]), requests: string[] = [];
      const entry: any = { path: '/assets/atlas.png', width: 1, height: 1, sha256: hash(atlas) };
      if (fault === 'hash') delete entry.sha256;
      if (fault === 'url') entry.path = '//external.test/atlas.png';
      const graph = JSON.stringify({ build: { version: NATIVE_FACE_BUILD.version, sha: NATIVE_FACE_BUILD.fingerprint }, sourceSha256: NATIVE_FACE_BUILD.sourceSha256, textures: [entry] });
      const manifest = JSON.stringify({ build: { version: NATIVE_FACE_BUILD.version, sha: NATIVE_FACE_BUILD.fingerprint }, actors: { fixture: { graph: { path: '/graph.json', sha256: hash(Buffer.from(graph)), sourceSha256: NATIVE_FACE_BUILD.sourceSha256 } } } });
      globalThis.fetch = async input => {
        const path = String(input); requests.push(path);
        return new Response(path === '/manifest.json' ? manifest : path === '/graph.json' ? graph : new Uint8Array([9, 9, 9]));
      };
      const library = new NativeFaceLibrary();
      await library.load({ version: NATIVE_FACE_BUILD.version, sha: NATIVE_FACE_BUILD.fingerprint }, '/manifest.json');
      await assert.rejects(library.ensure('fixture'), /facial atlas (identity|URL)/);
      assert.ok(requests.every(path => path.startsWith('/')));
      if (fault !== 'bytes') assert.equal(requests.length, 2);
      assert.equal(library.diagnostics.actors, 0); library.dispose();
    }
  } finally { globalThis.fetch = original; }
});
