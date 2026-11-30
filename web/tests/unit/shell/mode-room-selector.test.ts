import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { GameData, Mode } from '../../../src/game/core/types';
import type { ProfileStore } from '../../../src/platform/profile/profile';
import { NativeUI } from '../../../src/ui/core/native';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { nativeModeSelector } from '../../../src/ui/lobby/native-mode-selector';
import { MODE_ROOM_ICONS_BUILD } from '../../../src/ui/lobby/mode-room-icons-build';

const json = (relative: string) => JSON.parse(readFileSync(new URL(relative, new URL("../../", import.meta.url)), 'utf8'));
const scene = (path: string) => new NativeUI(json(`../public/assets/native/${path}/ui.json`));

test('the real selector composes all forty maps using room icons while history keeps its own icon field', () => {
  const data = json('../public/assets/game-data.json') as GameData;
  const texts = json('../public/assets/native/texts.json');
  const assets = Object.assign(Object.create(NativeAssets.prototype), {
    ui: new NativeUI(json('../public/assets/native/ui.json')),
    modeSelector: scene('mode_selector'),
    modeSelectorBanners: scene('mapmaker_banners'),
    modeRoomIcons: scene('mode_room_icons'),
    events: scene('events'),
    battlelog: scene('battlelog'),
    battlelogData: json('../public/assets/native/battlelog/data.json'),
    texts,
    backdrop: () => '',
  }) as NativeAssets;
  const store = { value: { arena: data.maps[0].Name } } as unknown as ProfileStore;
  const dimensions = ['innerWidth', 'innerHeight'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  try {
    Object.defineProperty(globalThis, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(globalThis, 'innerHeight', { value: 720, configurable: true });
    const html = nativeModeSelector(assets, data, store, data.maps[0].Name);
    assert.equal((html.match(/class="mode-selector-card"/g) ?? []).length, 40);
    for (const [mode, source] of Object.entries(MODE_ROOM_ICONS_BUILD.modes)) {
      assert.ok(html.includes(`data-native-path="${source.GameModeRoomIconName}"`), mode);
      assert.notEqual(source.GameModeRoomIconName as string, source.GameModeIconName as string);
      assert.equal(assets.battlelogData!.modes[mode as Mode].GameModeIconName, source.GameModeIconName);
    }
    assert.ok(!html.includes('data-native-path="event_icon_'), 'small history icons must not replace room exports');
    assert.ok(!html.includes('data-native-path="event_info/event_mode/@0"'), 'the original purple placeholder must be removed');
  } finally {
    for (const [key, descriptor] of dimensions) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
