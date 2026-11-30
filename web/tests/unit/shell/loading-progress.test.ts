import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { LoadingProgress } from '../../../src/ui/loading/loading-progress';
import { NativeUI } from '../../../src/ui/core/native';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { nativeLoading } from '../../../src/ui/loading/native-loading';

test('loading controller keeps frame and percentage through out-of-order updates', () => {
  const progress = new LoadingProgress();
  assert.deepEqual(progress.update(70.9, 100), { frame: 70, percent: 70 });
  assert.deepEqual(progress.update(23, 100), { frame: 70, percent: 70 });
  assert.deepEqual(progress.update(23, 100, true), { frame: 23, percent: 70 });
  assert.deepEqual(progress.update(50, 100), { frame: 50, percent: 70 });
  assert.deepEqual(progress.update(200, 100), { frame: 99, percent: 100 });
  assert.deepEqual(new LoadingProgress().update(-1, 100), { frame: 0, percent: 0 });
  assert.throws(() => progress.update(NaN, 100), /finite/);
  assert.throws(() => progress.update(50, 1), /frame count/);
});

test('actual Thunderfrogs graph retains its displayed progress when the provider retreats', () => {
  const loading = new NativeUI(JSON.parse(readFileSync(new URL('../../../public/assets/native/loading_frogs/ui.json', import.meta.url), 'utf8')));
  const assets = { loading, state: NativeAssets.prototype.state } as NativeAssets;
  const controller = new LoadingProgress();
  let selected = -1;
  const original = loading.render.bind(loading);
  loading.render = (...args) => {
    selected = args[3]!.frames!.get('loading_screen/loading_bar/progress_bar') as number;
    return original(...args);
  };
  nativeLoading(assets, 80, 1600, 900, controller);
  assert.equal(selected, 79);
  const html = nativeLoading(assets, 20, 1600, 900, controller);
  assert.equal(selected, 79);
  assert.ok(html.includes('aria-valuenow="80"'));
  assert.ok(html.includes('>80%</tspan>'));
  nativeLoading(assets, 20, 1600, 900, new LoadingProgress());
  assert.equal(selected, 20, 'a new session starts with independent state');
});

test('progress arithmetic matches original ARM64 blocks at float32 boundaries', () => {
  const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/thunderfrogs-loading/progress-current/native-oracle.json', import.meta.url), 'utf8'));
  assert.equal(oracle.status, 'passed-original-instruction-blocks');
  const cases = oracle.cases.filter((c: { initialFrame: number; initialPercent: number }) => c.initialFrame === 0 && c.initialPercent === 0);
  assert.equal(cases.length, 60);
  for (const c of cases) {
    assert.deepEqual(new LoadingProgress().update(c.fraction * 100, c.frameCount, c.allowFrameRewind),
      { frame: c.frame, percent: c.percent }, JSON.stringify(c));
  }
});
