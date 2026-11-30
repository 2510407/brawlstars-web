import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { nativeResourceHeaderPositions } from '../../../src/ui/lobby/native-home';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/native/ui.json', import.meta.url), 'utf8')) as NativeData;
const FIXTURE = JSON.parse(readFileSync(new URL('../../../../research/native/lobby-layout-source/layout-audit.json', import.meta.url), 'utf8'));
const ROOT = 'mainscreen_hud_top_right/top_resources_movable/';

test('resource flow matches128 visibility combinations executed by the original ARM64 loop', () => {
  assert.equal(FIXTURE.status, 'passed'); assert.equal(FIXTURE.cases.length, 128); assert.equal(FIXTURE.emptyVector, 'passed');
  const native = new NativeUI(DATA), names = FIXTURE.source.order.map((row: [number, string]) => row[1]);
  for (const entry of FIXTURE.cases) {
    const hidden = new Set<string>(names.filter((name: string) => !entry.visible.includes(name)).map((name: string) => ROOT + name));
    const positions = nativeResourceHeaderPositions(native, hidden);
    assert.equal(positions.size, entry.visible.length);
    for (const name of entry.visible) assert.equal(positions.get(ROOT + name)![4], entry.positions[name]);
  }
});
