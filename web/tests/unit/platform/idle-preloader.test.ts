import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { IdlePreloader } from '../../../src/platform/data/idle-preloader';

function fixture() {
  const idle = new Set<() => void>();
  let enabled = true;
  const loader = new IdlePreloader(run => { idle.add(run); return () => { idle.delete(run); }; }, () => enabled);
  return {
    loader, idle,
    enable(value: boolean) { enabled = value; },
    async tick() { const run = idle.values().next().value; if (run) { idle.delete(run); run(); } await setImmediate(); },
  };
}

test('preloads run sequentially and repeated intent does not reload completed resources', async () => {
  const f = fixture(), calls: string[] = [];
  let release!: () => void;
  const first = () => new Promise<void>(resolve => { calls.push('first'); release = resolve; });
  f.loader.enqueue('first', first); f.loader.enqueue('first', first);
  f.loader.enqueue('second', async () => { calls.push('second'); });
  await f.tick(); assert.deepEqual(calls, ['first']); assert.equal(f.idle.size, 0);
  f.loader.enqueue('first', first); release(); await setImmediate(); await f.tick();
  f.loader.enqueue('first', first); await f.tick();
  assert.deepEqual(calls, ['first', 'second']); f.loader.dispose();
});

test('failed preloads remain retryable and do not block later resources', async () => {
  const f = fixture(); let attempts = 0, later = false;
  const task = async () => { if (++attempts === 1) throw new Error('Network unavailable'); };
  f.loader.enqueue('retry', task); f.loader.enqueue('later', async () => { later = true; });
  await f.tick(); await f.tick(); assert.equal(later, true);
  f.loader.enqueue('retry', task); await f.tick(); assert.equal(attempts, 2); f.loader.dispose();
});

test('hidden or busy views retain their queue without running until resumed', async () => {
  const f = fixture(); let calls = 0;
  f.loader.enqueue('resource', async () => { calls++; }); f.enable(false);
  await f.tick(); assert.equal(calls, 0); assert.equal(f.idle.size, 0);
  f.enable(true); f.loader.resume(); await f.tick(); assert.equal(calls, 1); f.loader.dispose();
});

test('disposal cancels scheduled work and prevents queued work after an active request finishes', async () => {
  const f = fixture(); let calls = 0;
  f.loader.enqueue('cancel', async () => { calls++; }); f.loader.dispose();
  await f.tick(); assert.equal(calls, 0);
  const active = fixture(); let release!: () => void;
  active.loader.enqueue('first', () => new Promise<void>(resolve => { release = resolve; }));
  active.loader.enqueue('later', async () => { calls++; }); await active.tick();
  active.loader.dispose(); release(); await setImmediate(); await active.tick(); assert.equal(calls, 0);
});
