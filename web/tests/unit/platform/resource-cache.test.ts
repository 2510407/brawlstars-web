import assert from 'node:assert/strict';
import test from 'node:test';
import { ResourceCache } from '../../../src/platform/data/resource-cache';

test('resource loads coalesce, preserve recent entries, and release the least recent idle resource', async () => {
  const released: string[] = [], cache = new ResourceCache<string>(2, value => { released.push(value); });
  let calls = 0;
  const first = cache.load('first', async () => { calls++; return 'first'; });
  assert.equal(cache.load('first', async () => 'unexpected'), first); await first;
  await cache.load('second', async () => 'second');
  await cache.load('first', async () => 'unexpected'); await cache.load('third', async () => 'third');
  assert.equal(calls, 1); assert.deepEqual(released, ['second']); cache.dispose(); cache.dispose();
  assert.deepEqual(released.sort(), ['first', 'second', 'third']);
});

test('visible resources remain alive and become evictable after their view releases them', async () => {
  const released: string[] = [], protectedIds = new Set(['visible']);
  const cache = new ResourceCache<string>(1, value => { released.push(value); }, value => protectedIds.has(value));
  await cache.load('visible', async () => 'visible'); await cache.load('other', async () => 'other');
  assert.deepEqual(released, []);
  protectedIds.clear(); await cache.load('new', async () => 'new');
  assert.deepEqual(released, ['visible', 'other']); cache.dispose();
});

test('failed loads retry and disposing during acquisition releases the eventual resource once', async () => {
  const released: string[] = [], cache = new ResourceCache<string>(1, value => { released.push(value); });
  await assert.rejects(cache.load('retry', async () => { throw new Error('Network failure'); }), /Network/);
  assert.equal(await cache.load('retry', async () => 'retry'), 'retry');
  let finish!: (value: string) => void;
  const pending = cache.load('pending', () => new Promise<string>(resolve => { finish = resolve; }));
  await Promise.resolve(); cache.dispose(); finish('pending');
  await assert.rejects(pending, /disposed during loading/);
  assert.deepEqual(released, ['retry', 'pending']);
  await assert.rejects(cache.load('later', async () => 'later'), /disposed/);
});
