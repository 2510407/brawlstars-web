import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

function fixture(clips: Record<number, { names: string[]; children: number[] }>) {
  return new NativeUI({ source: { unresolved: [] }, exports: { root: 0 }, clips,
    texts: {} } as unknown as NativeData);
}

test('actor binding finds the same source field without describing unrelated branches', () => {
  const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/main_ui_partition/lobby-core/ui.json', import.meta.url), 'utf8')) as NativeData;
  const native = new NativeUI(graph), path = 'mainscreen_center/player_1_area/player_1/@0';
  const described = native.describe('mainscreen_center', 4);
  const expected = described.find(entry => entry.path === path);
  assert.ok(expected && graph.texts[expected.id]);
  assert.equal(native.findPath(path), expected.id);
  assert.equal(native.findPath('mainscreen_center'), graph.exports.mainscreen_center);
  assert.equal(native.findPath('missing'), undefined);
  const root = graph.clips[graph.exports.mainscreen_center];
  const unrelatedId = root.children[root.names.indexOf('player_5_area')];
  const untouched = graph.clips[unrelatedId];
  Object.defineProperty(graph.clips, unrelatedId, {
    get() { throw new Error('Unrelated branch visited'); }, configurable: true,
  });
  assert.equal(native.findPath(path), expected.id);
  Object.defineProperty(graph.clips, unrelatedId, { value: untouched, configurable: true });
});

test('positional aliases apply only to unnamed children and preserve duplicate-name depth-first order', () => {
  const native = fixture({
    0: { names: ['branch', 'branch', ''], children: [1, 2, 3] },
    1: { names: ['other'], children: [4] },
    2: { names: ['leaf'], children: [5] },
  });
  assert.equal(native.findPath('root/@0'), undefined);
  assert.equal(native.findPath('root/@2'), 3);
  assert.equal(native.findPath('root/branch/leaf'), 5);
  assert.equal(native.findPath('root/branch'), 1);
  assert.equal(native.findPath('root/branch/other'), 4);
  assert.equal(native.findPath('root/branch/leaf'), native.describe('root', 3).find(row => row.path === 'root/branch/leaf')?.id);
});

test('cyclic paths are skipped while a later noncyclic duplicate remains searchable', () => {
  const native = fixture({ 0: { names: ['branch', 'branch'], children: [0, 1] }, 1: { names: ['leaf'], children: [2] } });
  assert.equal(native.findPath('root/branch'), 1);
  assert.equal(native.findPath('root/branch/leaf'), 2);
  assert.equal(native.findPath('root/branch/missing'), undefined);
  assert.equal(native.findPath('root/branch/leaf/missing'), undefined);
});
