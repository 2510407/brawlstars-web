import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Row } from '../../../src/game/core/types';
import { NATIVE_PLACEMENT_MODE_LABELS_BY_RAW_VALUE } from '../../../src/platform/mapmaker/mapmaker-placement';
import type { MapMakerCatalogue, MapMakerSession } from '../../../src/platform/mapmaker/mapmaker';
import { mapMakerCreateCard, mapMakerEditor, mapMakerPaletteButton } from '../../../src/ui/mapmaker/mapmaker-chrome';
import { NativeUI, type NativeData, type NativeState } from '../../../src/ui/core/native';
import { viewport, type NativeAssets } from '../../../src/ui/shell/native-assets';

const nativeData = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/ui.json', import.meta.url), 'utf8')) as NativeData;
const native = new NativeUI(nativeData);
const selectionCapture = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-palette-native/selection-update/captures.json', import.meta.url), 'utf8'));
const selectionFunctionCapture = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-palette-native/parent-selection-update.json', import.meta.url), 'utf8'));

function renderedGroup(svg: string, path: string): string {
  const start = new RegExp(`<g\\b[^>]*data-native-path="${path}"[^>]*>`).exec(svg);
  assert.ok(start, `rendered native path exists: ${path}`);
  const openTag = /<\/?g\b[^>]*>/g;
  openTag.lastIndex = start.index;
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = openTag.exec(svg))) {
    if (match[0].startsWith('</')) depth--;
    else if (!match[0].endsWith('/>')) depth++;
    if (depth === 0) return svg.slice(start.index, openTag.lastIndex);
  }
  assert.fail(`unterminated native group: ${path}`);
}

function normalizedGeometry(svg: string, path: string) {
  return renderedGroup(svg, path).replace(/sc-\d+-/g, 'sc-PREFIX-').replace(/slice-\d+(?=[-"])/g, 'slice-PREFIX');
}

function paletteReference(tile: Row, expectedFrame: number, label: string) {
  const root = tile.TileCode === '.' ? 'map_editor_remove_button' : 'map_editor_tile_button';
  const path = `${root}/button`;
  const id = nativeData.exports[root];
  assert.notEqual(id, undefined);
  const [left, top, right, bottom] = native.sourceBounds(id!);
  const state: NativeState = {
    text: new Map([[`${path}/txt`, label]]),
    frames: new Map([[path, expectedFrame]]),
    hidden: new Set([`${path}/count`]),
    actions: new Map([[root, `mapmaker:tile:${tile.TileCode}`]]),
  };
  return native.render(Math.ceil(right - left), Math.ceil(bottom - top), [{ name: root, x: -left, y: -top }], state);
}

test('palette selected state renders the native selected and unselected clipframe geometry', () => {
  assert.equal(nativeData.source.sourceSha256, '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812');
  const update = selectionFunctionCapture.functions.find((entry: { rva: string }) => entry.rva === '0xb2fd8c');
  assert.ok(update?.c.includes('*(unsigned __int8 *)(a1 + 248) ^ 1'));
  assert.ok(selectionFunctionCapture.functions.some((entry: { rva: string }) => entry.rva === '0x6411b8'));
  const selectedFrame = selectionCapture.confirmed.selectedByteOneFrameIndex;
  const unselectedFrame = selectionCapture.confirmed.selectedByteZeroFrameIndex;
  assert.equal(selectedFrame, 0);
  assert.equal(unselectedFrame, 1);

  for (const tile of [{ TileCode: 'M' }, { TileCode: '.' }]) {
    const path = `${tile.TileCode === '.' ? 'map_editor_remove_button' : 'map_editor_tile_button'}/button`;
    for (const selected of [false, true]) {
      const label = tile.TileCode === '.' ? 'Open' : 'Wall1';
      const expectedFrame: number = selected ? selectedFrame : unselectedFrame;
      const actual = mapMakerPaletteButton(native, tile, selected, undefined, label);
      const expected = paletteReference(tile, expectedFrame, label);
      assert.equal(normalizedGeometry(actual, path), normalizedGeometry(expected, path), `${tile.TileCode} selected=${selected} uses native frame ${expectedFrame}`);
    }
    assert.notEqual(
      normalizedGeometry(paletteReference(tile, selectedFrame, 'Same label'), path),
      normalizedGeometry(paletteReference(tile, unselectedFrame, 'Same label'), path),
      `${tile.TileCode} native selected and unselected frames have different rendered geometry`,
    );
  }
});

test('editor placement modes render their native frame and localized label', () => {
  const oldWidth = Reflect.get(globalThis, 'innerWidth') as number | undefined;
  const oldHeight = Reflect.get(globalThis, 'innerHeight') as number | undefined;
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 720 });
  try {
    const texts: Record<string, string> = {
      TID_MAP_EDITOR_PLACEMENT_MODE_NORMAL: 'NORMAL',
      TID_MAP_EDITOR_PLACEMENT_MODE_MIRROR_X: 'MIRROR X',
      TID_MAP_EDITOR_PLACEMENT_MODE_MIRROR_Y: 'MIRROR Y',
      TID_MAP_EDITOR_PLACEMENT_MODE_MIRROR_DIAGONAL: 'MIRROR DIAGONAL',
      TID_MAP_EDITOR_PLACEMENT_MODE_MIRROR_BOTH: 'MIRROR BOTH',
    };
    const catalogue = { texts: { EN: texts }, modes: {} } as unknown as MapMakerCatalogue;
    const expectedFrames = [0, 1, 2, 4, 3];
    const labels = ['NORMAL', 'MIRROR X', 'MIRROR Y', 'MIRROR DIAGONAL', 'MIRROR BOTH'];
    const view = viewport();

    for (let mode = 0; mode < expectedFrames.length; mode++) {
      const placement = NATIVE_PLACEMENT_MODE_LABELS_BY_RAW_VALUE[mode as keyof typeof NATIVE_PLACEMENT_MODE_LABELS_BY_RAW_VALUE];
      const session = { environment: { mode: 'Showdown', tid: 'TID_LOCATION' }, placementMode: mode } as unknown as MapMakerSession;
      const actual = mapMakerEditor(native, {} as NativeAssets, catalogue, session);
      const expectedState: NativeState = {
        text: new Map([['map_editor_mode/button_mode/txt', texts[`TID_MAP_EDITOR_PLACEMENT_MODE_${placement.label}`]]]),
        frames: new Map([['map_editor_mode/button_mode', expectedFrames[mode]]]),
        actions: new Map([['map_editor_mode/button_mode', 'mapmaker:placement']]),
      };
      const expected = native.render(view.width, view.height, [{ name: 'map_editor_mode', x: view.width / 2, y: 0 }], expectedState);
      assert.equal(normalizedGeometry(actual, 'map_editor_mode/button_mode'), normalizedGeometry(expected, 'map_editor_mode/button_mode'), `raw placement mode ${mode} renders native frame ${expectedFrames[mode]}`);
      const text = renderedGroup(actual, 'map_editor_mode/button_mode/txt');
      assert.ok(text.includes(labels[mode]), `raw placement mode ${mode} renders ${labels[mode]}`);
    }
  } finally {
    if (oldWidth === undefined) Reflect.deleteProperty(globalThis, 'innerWidth');
    else Reflect.set(globalThis, 'innerWidth', oldWidth);
    if (oldHeight === undefined) Reflect.deleteProperty(globalThis, 'innerHeight');
    else Reflect.set(globalThis, 'innerHeight', oldHeight);
  }
});

test('gallery creation uses the source LocationItem artwork and its native title bindings', () => {
  const published = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
  const catalogue = published.catalogue as MapMakerCatalogue;
  const banners = new NativeUI(JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker_banners/ui.json', import.meta.url), 'utf8')));
  const svg = mapMakerCreateCard(native, catalogue, banners);
  assert.ok(svg.includes('data-native-path="event_info_editor"'));
  assert.equal(svg.includes('data-action="mapmaker:new"'), false, 'the bounded HTML card owns its action, not a masked SVG group');
  assert.ok(renderedGroup(svg, 'event_info_editor/details_container/gamemode_txt').includes(catalogue.texts.EN.TID_PLAYER_MAP_SLOT_CREATE_NEW_TITLE));
  assert.ok(renderedGroup(svg, 'event_info_editor/details_container/location_txt').includes(catalogue.texts.EN.TID_PLAYER_MAP_SLOT_CREATE_NEW_DESC));
  assert.equal(svg.includes('data-native-path="event_info_editor/button_context"'), false);
  assert.equal(svg.includes('data-native-path="event_info_editor/details_container/status_txt"'), false);
  assert.doesNotMatch(svg, /popup_playermap_create|mapmaker_create_button|<NUM>|<MAX>|NaN|Infinity/);
});
