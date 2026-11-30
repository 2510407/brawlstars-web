import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { nativeLobbyActorWidth, nativeHeroActorArea } from '../../../src/ui/collection/actor-layout';

test('lobby camera uses the native area getter including its authored basis', () => {
  const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/ui.json', import.meta.url), 'utf8')) as NativeData;
  const native = new NativeUI(data);
  assert.equal(native.findPath('mainscreen_center/player_1_area/area'), 29048);
  assert.equal(native.findPath('mainscreen_center/player_1_area/area/@0'), 28159);
  assert.equal(nativeLobbyActorWidth(native), 367.431640625);
  const wrongField = data.texts[native.findPath('mainscreen_center/player_1_area/player_1/@0')!];
  assert.equal(wrongField.right - wrongField.left, 263);
  assert.notEqual(nativeLobbyActorWidth(native), 350);
});

function heroData() {
  return JSON.parse(readFileSync(new URL('../../../public/assets/native/main_ui_partition/brawler-detail-route-ui/ui.json', import.meta.url), 'utf8')) as NativeData;
}

test('hero uses the actor parent area and the empty source rectangles, separately from hero_size', () => {
  const native = new NativeUI(heroData());
  assert.equal(native.findPath('hero_screen_center/hero_item_1/hero_area'), 5371);
  assert.deepEqual(nativeHeroActorArea(native), { x: -15.700000762939453, y: 237, height: 378 });
  const wrong = native.data.texts[native.findPath('hero_screen_center/hero_size')!];
  assert.equal(wrong.bottom - wrong.top, 323);
  assert.notEqual(nativeHeroActorArea(native).height, (wrong.bottom - wrong.top) * 1.2998046875);
});

test('hero measurement rejects an altered display list or timeline', () => {
  const changed = heroData(); changed.clips[5371].names[0] = 'other';
  assert.throws(() => nativeHeroActorArea(new NativeUI(changed)), /graph changed/);
  const unsupported = heroData(); unsupported.clips[5369].frames.push(unsupported.clips[5369].frames[0]);
  assert.throws(() => nativeHeroActorArea(new NativeUI(unsupported)), /unsupported/);
});
