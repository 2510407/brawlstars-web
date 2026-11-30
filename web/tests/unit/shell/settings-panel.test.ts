import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { settingsSliderGeometry, settingsSliderX } from '../../../src/ui/settings/settings-layout';
import { settingsPanelArt, settingsPanelInputs, settingsPanelState } from '../../../src/ui/settings/settings-panel';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/ui.json', import.meta.url), 'utf8')) as NativeData;
const texts = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8'));
const ui = new NativeUI(graph);
const assets = Object.assign(Object.create(NativeAssets.prototype) as NativeAssets, { ui, texts });

test('source track and handle geometry shrink travel; values cannot move handle outside track', () => {
  for (const channel of ['sound', 'music'] as const) {
    const g = settingsSliderGeometry(ui, channel);
    assert.ok(g.right - g.left > 220 && g.right - g.left < 222);
    assert.ok(Math.abs(settingsSliderX(g, 0) - g.left) < 0.00002);
    assert.ok(Math.abs(settingsSliderX(g, 100) - g.right) < 0.00002);
    assert.equal(settingsSliderX(g, -1), settingsSliderX(g, 0));
    assert.equal(settingsSliderX(g, 101), settingsSliderX(g, 100));
  }
});

test('source sliders are independent, duplicate toggles hidden, account values never fabricated', context => {
  const previous = ['innerWidth', 'innerHeight'].map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 1024 });
  Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 576 });
  context.after(() => ['innerWidth', 'innerHeight'].forEach((key, index) => {
    if (previous[index]) Object.defineProperty(globalThis, key, previous[index]!); else Reflect.deleteProperty(globalThis, key);
  }));
  const store = new ProfileStore(); store.value.soundVolume = 0.2; store.value.musicVolume = 0.8;
  const original = JSON.stringify(graph), s = settingsPanelState(assets, store.value);
  assert.ok(s.hidden.has('settings_popup/button_sfx')); assert.ok(s.hidden.has('settings_popup/button_music'));
  assert.notEqual(s.transforms.get('settings_popup/slider_sound')![4], s.transforms.get('settings_popup/slider_music')![4]);
  assert.equal(s.text.get('settings_popup/button_country/Text'), '—');
  assert.equal(s.frames.get('settings_popup/button_sc_id'), 'active');
  assert.equal(s.actions.get('settings_popup/button_mute_settings'), 'social-settings');
  assert.equal(s.text.has('settings_popup/player_id_txt'), false);
  const html = settingsPanelArt(assets, store.value, 1024, 576);
  assert.ok(!html.includes('data-native-path="settings_popup/button_sfx"'));
  assert.ok(html.includes('data-action="settings-audio:sound:0"'));
  assert.ok(!html.includes('PLAYER TAG')); assert.ok(!html.includes('France'));
  const input = settingsPanelInputs(assets, store.value, 1024, 576);
  assert.ok(input.includes('data-setting="soundVolume"')); assert.ok(input.includes('value="20"'));
  assert.ok(input.includes('data-setting="musicVolume"')); assert.ok(input.includes('value="80"'));
  assert.equal(JSON.stringify(graph), original);
});
