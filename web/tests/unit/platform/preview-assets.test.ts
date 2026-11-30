import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { previewAssets } from '../../../tools/preview-assets';

test('compiled preview serves local assets, byte ranges, validators, and safe fallthrough', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'brawl-preview-assets-'));
  const publicDirectory = join(directory, 'public');
  await mkdir(publicDirectory);
  await writeFile(join(publicDirectory, 'sound.ogg'), '0123456789');
  const json = JSON.stringify({ rows: Array.from({ length: 1000 }, (_, i) => ({ value: i, name: 'source data' })) });
  await writeFile(join(publicDirectory, 'data.json'), json);
  await writeFile(join(publicDirectory, 'abcdef0123456789abcdef0123456789'), json);
  await writeFile(join(directory, 'private.txt'), 'private');
  const serve = previewAssets(publicDirectory);
  const server = createServer((request, response) => serve(request, response, error => {
    response.writeHead(error ? 500 : 404).end();
  }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  try {
    await t.test('JSON and extensionless actor resources negotiate compression without changing verified bytes', async () => {
      for (const path of ['data.json', 'abcdef0123456789abcdef0123456789']) {
        const compressed = await fetch(`${url}/assets/${path}`, { headers: { 'Accept-Encoding': 'gzip' } });
        assert.equal(compressed.headers.get('content-encoding'), 'gzip');
        assert.equal(compressed.headers.get('vary'), 'Accept-Encoding');
        assert.equal(compressed.headers.get('content-type'), 'application/json');
        assert.equal(await compressed.text(), json);
        const identity = await fetch(`${url}/assets/${path}`, { headers: { 'Accept-Encoding': 'gzip;q=0, *;q=1' } });
        assert.equal(identity.headers.get('content-encoding'), null);
        assert.equal(await identity.text(), json);
        assert.notEqual(identity.headers.get('etag'), compressed.headers.get('etag'));
        const cached = await fetch(`${url}/assets/${path}`, { headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': compressed.headers.get('etag')! } });
        assert.equal(cached.status, 304);
        const range = await fetch(`${url}/assets/${path}`, { headers: { 'Accept-Encoding': 'gzip', Range: 'bytes=0-31' } });
        assert.equal(range.headers.get('content-encoding'), null);
        assert.equal(await range.text(), json.slice(0, 32));
      }
    });
    await t.test('assets use the correct content type and conditional requests avoid retransmission', async () => {
      const response = await fetch(`${url}/assets/sound.ogg`);
      assert.equal(response.status, 200); assert.equal(response.headers.get('content-type'), 'audio/ogg');
      assert.equal(await response.text(), '0123456789');
      const cached = await fetch(`${url}/assets/sound.ogg`, { headers: { 'If-None-Match': response.headers.get('etag')! } });
      assert.equal(cached.status, 304);
      const head = await fetch(`${url}/assets/sound.ogg`, { method: 'HEAD' });
      assert.equal(head.headers.get('content-length'), '10'); assert.equal(await head.text(), '');
    });
    await t.test('audio supports bounded and suffix ranges and rejects invalid ranges', async () => {
      for (const [range, expected] of [['bytes=2-5', '2345'], ['bytes=-3', '789'], ['bytes=7-', '789']]) {
        const response = await fetch(`${url}/assets/sound.ogg`, { headers: { Range: range } });
        assert.equal(response.status, 206); assert.equal(await response.text(), expected);
      }
      for (const range of ['bytes=-', 'bytes=100-', 'bytes=7-2', 'bytes=0-2,4-6']) {
        const response = await fetch(`${url}/assets/sound.ogg`, { headers: { Range: range } });
        assert.equal(response.status, 416); assert.equal(response.headers.get('content-range'), 'bytes */10');
      }
    });
    await t.test('range resumes require a matching representation and cache validators accept lists', async () => {
      const initial = await fetch(`${url}/assets/sound.ogg`);
      const etag = initial.headers.get('etag')!;
      await initial.arrayBuffer();
      for (const validator of [etag, new Date(Date.now() + 60_000).toUTCString()]) {
        const response = await fetch(`${url}/assets/sound.ogg`, { headers: { Range: 'bytes=2-5', 'If-Range': validator } });
        assert.equal(response.status, 206); assert.equal(await response.text(), '2345');
      }
      for (const validator of ['"old"', `W/${etag}`, 'invalid', new Date(0).toUTCString()]) {
        const response = await fetch(`${url}/assets/sound.ogg`, { headers: { Range: 'bytes=2-5', 'If-Range': validator } });
        assert.equal(response.status, 200); assert.equal(await response.text(), '0123456789');
        assert.equal(response.headers.get('content-range'), null);
      }
      for (const validator of [`"old", W/${etag}`, '*']) {
        const response = await fetch(`${url}/assets/sound.ogg`, { headers: { 'If-None-Match': validator } });
        assert.equal(response.status, 304);
      }
    });
    await t.test('compiled code falls through and encoded traversal cannot read private files', async () => {
      assert.equal((await fetch(`${url}/assets/index-example.js`)).status, 404);
      const response = await fetch(`${url}/assets/%2e%2e%2fprivate.txt`);
      assert.equal(response.status, 403); assert.equal(await response.text(), '');
    });
  } finally {
    await new Promise<void>((accept, reject) => server.close(error => error ? reject(error) : accept()));
    await rm(directory, { recursive: true, force: true });
  }
});
