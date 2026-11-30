import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { loadVerifiedJson } from '../../../src/platform/data/verified-json';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

test('verified JSON decodes matching data and reports HTTP failures', async () => {
  const original = globalThis.fetch, bytes = new TextEncoder().encode('{"ready":true}');
  try {
    globalThis.fetch = async () => new Response(bytes);
    assert.deepEqual(await loadVerifiedJson({ path: '/data.json', sha256: sha(bytes) }), { ready: true });
    globalThis.fetch = async () => new Response(null, { status: 503 });
    await assert.rejects(loadVerifiedJson({ path: '/data.json', sha256: sha(bytes) }), /HTTP 503/);
  } finally { globalThis.fetch = original; }
});

test('verified JSON rejects altered content and invalid UTF-8 before accepting data', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('{}');
    await assert.rejects(loadVerifiedJson({ path: '/data.json', sha256: 'a'.repeat(64) }), /identity changed/);
    const invalid = new Uint8Array([0xff, 0xfe]);
    globalThis.fetch = async () => new Response(invalid);
    await assert.rejects(loadVerifiedJson({ path: '/data.json', sha256: sha(invalid) }), TypeError);
  } finally { globalThis.fetch = original; }
});
