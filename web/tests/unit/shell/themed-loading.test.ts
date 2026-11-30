import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import type { NativeData } from '../../../src/ui/core/native';
import { THEMED_LOADING, loadThemedLoading, validateThemedLoading, type LoadingTheme } from '../../../src/ui/loading/themed-loading';

const webRoot = resolve(fileURLToPath(new URL("../../", import.meta.url)), '..');
const graphPath: Record<LoadingTheme, string> = {
  Default: 'public/assets/native/loading/ui.json',
  Thunderfrogs: 'public/assets/native/loading_frogs/ui.json',
};
function graph(theme: LoadingTheme) {
  return JSON.parse(readFileSync(resolve(webRoot, graphPath[theme]), 'utf8')) as NativeData;
}

for (const theme of ['Default', 'Thunderfrogs'] as const) {
  test(`${theme} loading verifies pinned public graph bytes and source identity`, async () => {
    const bytes = readFileSync(resolve(webRoot, graphPath[theme]));
    const previousFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(bytes);
    try {
      const loaded = await loadThemedLoading(theme);
      assert.equal(loaded.theme, theme);
      assert.equal(loaded.native.data.source.sourceSha256, THEMED_LOADING[theme].sourceSha256);
      const altered = Buffer.from(bytes);
      altered[altered.length - 2] ^= 1;
      globalThis.fetch = async () => new Response(altered);
      await assert.rejects(loadThemedLoading(theme), error => error instanceof Error
        && /loading artwork could not be loaded/.test(error.message)
        && error.cause instanceof Error && /identity changed/.test(error.cause.message));
    } finally {
      globalThis.fetch = previousFetch;
    }
  });

  test(`${theme} loading graph keeps the root and progress bindings complete`, () => {
    const data = graph(theme), native = validateThemedLoading(data, theme);
    const entries = native.describe('loading_screen', Number.MAX_SAFE_INTEGER);
    assert.equal(native.data.exports.loading_screen, 80);
    assert.equal(entries.find(entry => entry.path === 'loading_screen/loading_bar')?.id, 53);
    assert.equal(entries.find(entry => entry.path === 'loading_screen/loading_bar/progress_bar')?.id, 52);
    assert.equal(entries.find(entry => entry.path === 'loading_screen/loading_bar/text')?.id, 27);
    assert.equal(data.clips[52].frames.length, 100);
    assert.equal(data.clips[53].frames.length, 101);
    assert.deepEqual(data.source.unresolved, []);
  });
}

test('loading defaults remain Default and Thunderfrogs jingle is only a descriptor', () => {
  assert.equal(THEMED_LOADING.Default.jingle, null);
  const descriptor = THEMED_LOADING.Thunderfrogs.jingle;
  assert.ok(descriptor);
  assert.equal(descriptor.path, '/assets/native/loading_frogs/frog_stars_loading_jingle_01.ogg');
  assert.equal(descriptor.sha256, 'b24094032493b1a4d1b2c26af4df9a164ea85d71e0103c316b05ceeeb7cd396f');
  assert.equal(descriptor.loop, false);
  assert.equal(descriptor.autoPlay, false);
});
