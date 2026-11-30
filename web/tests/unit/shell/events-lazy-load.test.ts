import assert from 'node:assert/strict';
import test from 'node:test';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { MAPMAKER_BANNER_BUILD } from '../../../src/ui/mapmaker/mapmaker-banner-build';

const graph = (sha: string = MAPMAKER_BANNER_BUILD.sourceSHA) => new NativeUI({
  source: { sourceSha256: sha, unresolved: [] }, exports: {}, clips: {},
  shapes: {}, texts: {}, modifiers: {}, matrices: [], colors: [], textures: {},
} as unknown as NativeData);

test('event fallback is acquired once and shared by concurrent callers', async () => {
  const assets = Object.create(NativeAssets.prototype) as NativeAssets;
  assets.events = null;
  const original = NativeUI.load;
  let calls = 0, release!: (value: NativeUI) => void;
  NativeUI.load = async name => {
    assert.equal(name, 'events'); calls++;
    return new Promise<NativeUI>(resolve => { release = resolve; });
  };
  try {
    assert.equal(calls, 0);
    const first = assets.ensureEvents(), second = assets.ensureEvents();
    assert.equal(calls, 1);
    const expected = graph(); release(expected);
    assert.equal(await first, expected); assert.equal(await second, expected);
    assert.equal(await assets.ensureEvents(), expected); assert.equal(calls, 1);
  } finally { NativeUI.load = original; }
});

test('an incompatible source is not published and can be retried', async () => {
  const assets = Object.create(NativeAssets.prototype) as NativeAssets;
  assets.events = null;
  const original = NativeUI.load;
  let calls = 0;
  NativeUI.load = async () => { calls++; return calls === 1 ? graph('wrong') : graph(); };
  try {
    await assert.rejects(assets.ensureEvents(), /another source build/);
    assert.equal(assets.events, null);
    assert.equal(await assets.ensureEvents(), assets.events);
    assert.equal(calls, 2);
  } finally { NativeUI.load = original; }
});
