import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { resizeNativeWidth, screenHeaderTransforms } from '../../../src/ui/core/native-screen-header-layout';

const native = new NativeUI(JSON.parse(readFileSync(new URL('../../../public/assets/native/shop/ui.json', import.meta.url), 'utf8')) as NativeData);
const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/common-header-audit/root-layout/oracle-results.json', import.meta.url), 'utf8'));

test('modern ScreenHeader child placement matches original ARM layout fixtures', () => {
  const original = structuredClone(native.data);
  assert.equal(oracle.status, 'passed');
  assert.equal(oracle.caseCount, 4);
  for (const row of oracle.cases) {
    const transforms = screenHeaderTransforms(native, 'shop_screen_header', row.projections[1].output, row.projections[2].output);
    assert.equal(transforms.size, 8);
    for (const [name, point] of Object.entries(row.children)) assert.deepEqual(transforms.get(`shop_screen_header/${name}`)?.slice(4), point);
  }
  assert.deepEqual(native.data, original);
});

test('both button Y values follow the second projection and fractional children floor', () => {
  const transforms = screenHeaderTransforms(native, 'shop_screen_header', [-512.25, 2.75], [511.75, -1.25]);
  assert.deepEqual(transforms.get('shop_screen_header/button_back')?.slice(4), [-513, -2]);
  assert.deepEqual(transforms.get('shop_screen_header/button_home')?.slice(4), [511, -2]);
  assert.equal(transforms.get('shop_screen_header/title_txt')?.[5], 4);
  assert.throws(() => screenHeaderTransforms(native, 'shop_screen_header', [NaN, 0], [0, 0]), RangeError);
});

test('width resize matches original setter stores and preserves the authored translation', () => {
  const widthOracle = JSON.parse(readFileSync(new URL('../../../../research/native/common-header-audit/root-layout/background-width-oracle.json', import.meta.url), 'utf8'));
  assert.equal(widthOracle.status, 'passed');
  assert.equal(widthOracle.cases.length, 5);
  const matrix = [2, 4, 3, 5, -5.900000095367432, 5.700000286102295] as const;
  for (const row of widthOracle.cases) {
    const result = resizeNativeWidth(matrix, row.currentGetterWidth, row.targetWidth);
    assert.deepEqual([result[0], result[2]], row.storedValues);
    assert.deepEqual([result[1], result[3], ...result.slice(4)], [matrix[1], matrix[3], ...matrix.slice(4)]);
  }
  assert.deepEqual(matrix, [2, 4, 3, 5, -5.900000095367432, 5.700000286102295]);
});
