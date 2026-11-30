import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { MAIN_UI_PARTITION_BUILD } from '../../../src/ui/shell/main-ui-partition-build';

const packages = MAIN_UI_PARTITION_BUILD.packages;
function bytes(name: keyof typeof packages) {
  return readFileSync(new URL(`../public${packages[name].path}`, new URL("../../", import.meta.url)));
}
function fixture() {
  const core = new NativeUI(JSON.parse(bytes('lobby-core').toString()) as NativeData);
  return Reflect.construct(NativeAssets, [core, core, core, null, {}, {}, {}]) as NativeAssets;
}

test('boot-only assets keep shared error and header roots while settings coalesces on demand', async () => {
  const assets = fixture(), original = globalThis.fetch;
  assert.ok(assets.ui.data.exports.screen_header);
  assert.ok(assets.ui.data.exports.popup_generic);
  for (const name of ['settings_popup', 'hero_screen_center', 'bg_anim_skulls']) assert.equal(assets.ui.data.exports[name], undefined);
  assert.throws(() => assets.settingsUI, /not been prepared/);
  assert.throws(() => assets.heroUI, /not been prepared/);
  assert.throws(() => assets.shopBackgroundUI, /not been prepared/);
  let calls = 0, release!: (response: Response) => void;
  globalThis.fetch = async input => {
    assert.equal(String(input), packages['settings-route-ui'].path);
    calls++;
    return new Promise<Response>(resolve => { release = resolve; });
  };
  try {
    const a = assets.ensureSettings(), b = assets.ensureSettings();
    assert.equal(calls, 1);
    assert.throws(() => assets.settingsUI, /not been prepared/);
    release(new Response(bytes('settings-route-ui')));
    const [first, second] = await Promise.all([a, b]);
    assert.equal(first, second);
    assert.equal(assets.settingsUI, first);
    assert.deepEqual(first.data.exports, JSON.parse(bytes('settings-route-ui').toString()).exports);
    assert.equal(await assets.ensureSettings(), first);
    assert.equal(calls, 1);
    assert.equal(assets.ui.data.exports.settings_popup, undefined, 'loading a route does not mutate the boot graph');
  } finally { globalThis.fetch = original; }
});

test('settings HTTP and integrity failures remain retryable without publishing a scene', async () => {
  const assets = fixture(), original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return new Response('', { status: 503 });
    if (calls === 2) return new Response('{}');
    return new Response(bytes('settings-route-ui'));
  };
  try {
    await assert.rejects(assets.ensureSettings(), /HTTP 503/);
    assert.throws(() => assets.settingsUI, /not been prepared/);
    await assert.rejects(assets.ensureSettings(), /identity changed/);
    assert.throws(() => assets.settingsUI, /not been prepared/);
    await assets.ensureSettings();
    assert.ok(assets.settingsUI.data.exports.settings_popup);
    assert.equal(calls, 3);
  } finally { globalThis.fetch = original; }
});

test('offline complete graphs resolve their scenes without network acquisition', async () => {
  const full = new NativeUI(JSON.parse(readFileSync(new URL('../../../public/assets/native/ui.json', import.meta.url), 'utf8')));
  const assets = Reflect.construct(NativeAssets, [full, full, full, null, {}, {}, {}]) as NativeAssets;
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('unexpected request'); };
  try {
    assert.equal(await assets.ensureSettings(), full);
    assert.equal(assets.settingsUI, full);
    assert.equal(assets.heroUI, full);
    assert.equal(assets.shopBackgroundUI, full);
  } finally { globalThis.fetch = original; }
});
