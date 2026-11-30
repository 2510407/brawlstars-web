import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSelectorThumbnail, validateSelectorThumbnailIndex, type SelectorThumbnailIndex } from '../../../src/render/actors/skin-selector-thumbnails';
import { SKIN_SELECTOR_PORTRAIT_BUILD as build } from '../../../src/render/actors/skin-selector-portraits';
import { readFileSync } from 'node:fs';
import { SKIN_SELECTOR_THUMBNAILS } from '../../../src/render/actors/skin-selector-thumbnail-packages';
import { SKIN_SELECTOR_PORTRAIT_INDEX } from '../../../src/render/actors/skin-selector-portrait-packages';

test('cached portrait indexes validate their full catalogue once while checking every requested projection', async () => {
  const bounds = [0, 0, 1, 1], source = 'e'.repeat(64);
  const index: SelectorThumbnailIndex = {
    apkSha256: build.apkSha256, build: { version: build.version, fingerprint: build.fingerprint },
    sourceIndexSha256: source, actorBounds: bounds, referenceBounds: bounds, width: 1, height: 1,
    portraits: { example: { path: '/assets/native/example.png', sha256: 'f'.repeat(64), bytes: 1, width: 1, height: 1 } },
  };
  const encoded = JSON.stringify(index), bytes = new TextEncoder().encode(encoded);
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
  const originalFetch = globalThis.fetch, originalParse = JSON.parse;
  let requests = 0, catalogueReads = 0;
  globalThis.fetch = async () => { requests++; return new Response(encoded); };
  JSON.parse = ((text: string, ...args: unknown[]) => {
    const parsed = originalParse(text, ...args as []);
    if (text === encoded) parsed.portraits = new Proxy(parsed.portraits, {
      ownKeys(value) { catalogueReads++; return Reflect.ownKeys(value); },
    });
    return parsed;
  }) as typeof JSON.parse;
  try {
    const pin = { path: '/assets/native/validation-once/index.json', sha256: hash };
    assert.equal(await loadSelectorThumbnail(pin, 'missing-first', source, bounds, bounds), null);
    assert.equal(await loadSelectorThumbnail(pin, 'missing-second', source, bounds, bounds), null);
    assert.equal(requests, 1); assert.equal(catalogueReads, 1);
    await assert.rejects(loadSelectorThumbnail(pin, 'missing', source, [1, 1, 2, 2], bounds), /projection/);
  } finally { globalThis.fetch = originalFetch; JSON.parse = originalParse; }
});

test('the published native catalogue accepts punctuation in source title keys', () => {
  const index: SelectorThumbnailIndex = JSON.parse(readFileSync(new URL('../public' + SKIN_SELECTOR_THUMBNAILS.path, new URL("../../", import.meta.url)), 'utf8'));
  assert.equal(validateSelectorThumbnailIndex(index, SKIN_SELECTOR_PORTRAIT_INDEX.sha256, index.actorBounds, index.referenceBounds), index);
  const titles = Object.values(index.portraits).map(row => row.titleTid ?? '');
  assert.ok(titles.some(tid => tid.includes('8-BIT')));
  assert.ok(titles.some(tid => tid.includes('&')));
  assert.ok(titles.some(tid => tid.includes('#1')));
  const first = Object.keys(index.portraits)[0];
  const invalid = { ...index, portraits: { [first]: { ...index.portraits[first], titleTid: 'TID_BAD\nKEY' } } };
  assert.throws(() => validateSelectorThumbnailIndex(invalid, SKIN_SELECTOR_PORTRAIT_INDEX.sha256, index.actorBounds, index.referenceBounds), /dimensions or title/);
});

test('published portraits must preserve the current source index and projection reference', () => {
  const bounds = [-76, -59, 66, 72], reference = [-50, -50, 50, 50];
  const index: SelectorThumbnailIndex = { apkSha256: build.apkSha256,
    build: { version: build.version, fingerprint: build.fingerprint }, sourceIndexSha256: 'a'.repeat(64),
    actorBounds: bounds, referenceBounds: reference, width: 444, height: 409,
    portraits: { BullGuyDefault: { path: '/assets/native/portraits/bull.png', sha256: 'b'.repeat(64),
      bytes: 1000, width: 444, height: 409 } } };
  assert.equal(validateSelectorThumbnailIndex(index, 'a'.repeat(64), bounds, reference), index);
  assert.throws(() => validateSelectorThumbnailIndex(index, 'c'.repeat(64), bounds, reference), /source or projection/);
  assert.throws(() => validateSelectorThumbnailIndex(index, 'a'.repeat(64), [-50, -50, 50, 50], reference), /source or projection/);
  assert.throws(() => validateSelectorThumbnailIndex({ ...index, apkSha256: 'other' }, 'a'.repeat(64), bounds, reference), /source or projection/);
  assert.throws(() => validateSelectorThumbnailIndex({ ...index, width: 256 }, 'a'.repeat(64), bounds, reference), /dimensions/);
});
