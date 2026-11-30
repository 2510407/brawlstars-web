import type { Row } from '../../game/core/types';
import type { LocalMapRecord, MapEnvironment, MapMakerCatalogue, MapMakerSession } from '../../platform/mapmaker/mapmaker';
import { NATIVE_PLACEMENT_MODE_LABELS_BY_RAW_VALUE } from '../../platform/mapmaker/mapmaker-placement';
import { escape } from '../core/icons';
import type { NativeUI, NativeState } from '../core/native';
import { viewport, type NativeAssets } from '../shell/native-assets';
import { mapMakerBannerFragment } from './mapmaker-banner';
import { mapMakerPaletteBounds } from './mapmaker-palette-layout';

const CREATE_ROOT = 'popup_playermap_create';
const EDITOR_ROOT = 'event_info_editor';
const NATIVE_EDITOR_TITLE_SCALE = 0.75;

export function mapMakerGalleryViewport(native: NativeUI, logicalHeight: number) {
  const root = native.data.clips[native.data.exports.shop_page_hor];
  const slot = root?.names.indexOf('scroll_area');
  const bottom = root?.names.indexOf('bottom_hud');
  const field = slot === undefined || slot < 0 ? undefined : native.data.texts[root.children[slot]];
  const placement = root?.frames[0].find(entry => entry[0] === slot);
  const bottomPlacement = root?.frames[0].find(entry => entry[0] === bottom);
  const matrix = placement && native.data.matrices[placement[1]];
  const bottomMatrix = bottomPlacement && native.data.matrices[bottomPlacement[1]];
  if (!field || !matrix || !bottomMatrix || !Number.isFinite(logicalHeight) || logicalHeight <= 0) throw new Error('Map Maker gallery viewport is unavailable');
  const height = field.bottom - field.top + logicalHeight - bottomMatrix[5];
  if (height <= 0) throw new Error('Map Maker gallery viewport has no height');
  return { top: Math.floor(Math.fround(matrix[5] + field.top)), height };
}

function localized(catalogue: MapMakerCatalogue, tid: string | undefined, fallback: string): string {
  return (tid && catalogue.texts.EN[tid]) || fallback;
}

function namedNode(native: NativeUI, root: string, path: string) {
  const node = native.describe(root, 20).find(item => item.path === path);
  if (!node) throw new Error(`Map Maker native node is missing: ${path}`);
  return node;
}

function bindBanner(native: NativeUI, banners: NativeUI | undefined, state: NativeState, root: string, path: string, theme: string) {
  if (!banners) throw new Error('Map Maker banner resources are unavailable');
  const node = namedNode(native, root, path), clip = native.data.clips[node.id];
  const fields = clip?.children.map(id => native.data.texts[id]).filter(field => field !== undefined);
  if (fields?.length !== 1) throw new Error('Map Maker banner placeholder has changed');
  const field = fields[0];
  (state.fragments ??= new Map()).set(path, mapMakerBannerFragment(banners, theme, field.right - field.left, field.bottom - field.top));
}

function centeredLayer(native: NativeUI, name: string, width: number, height: number) {
  const id = native.data.exports[name];
  if (id === undefined) throw new Error(`Map Maker native export is missing: ${name}`);
  const [left, top, right, bottom] = native.sourceBounds(id);
  return { name, x: width / 2 - (left + right) / 2, y: height / 2 - (top + bottom) / 2 };
}

function popupInput(native: NativeUI, value: string, root = CREATE_ROOT, path = 'name_txt', id = 'mapmaker-name'): string {
  const node = namedNode(native, root, `${root}/${path}`);
  const field = native.data.texts[node.id];
  if (!field) throw new Error('Map Maker name input bounds are missing');
  const width = field.right - field.left;
  const height = field.bottom - field.top;
  const color = '#' + (field.font_color >>> 0).toString(16).padStart(8, '0').slice(2);
  return `<foreignObject x="${field.left}" y="${field.top}" width="${width}" height="${height}"><input xmlns="http://www.w3.org/1999/xhtml" id="${id}" type="text" maxlength="15" aria-label="Map name" value="${escape(value)}" style="box-sizing:border-box;width:100%;height:100%;padding:0;font:${field.font_size}px Lilita;text-align:center;border:0;background:transparent;color:${color};pointer-events:auto" /></foreignObject>`;
}

export function mapMakerRename(native: NativeUI, assets: NativeAssets, catalogue: MapMakerCatalogue, name: string, error = ''): string {
  const root = 'popup_playermap_rename', view = viewport();
  const state: NativeState = {
    text: new Map([
      [`${root}/title_txt`, catalogue.texts.EN.TID_MAP_EDITOR_RENAME_MAP_TITLE],
      [`${root}/body_txt`, catalogue.texts.EN.TID_PLAYER_MAP_CREATE_POPUP_MAP_NAME],
      [`${root}/error`, error],
      [`${root}/button_yes/txt`, assets.texts.TID_BUTTON_OK],
      [`${root}/button_no/txt`, assets.texts.TID_BUTTON_CANCEL],
    ]),
    fragments: new Map([[`${root}/name_input_field`, popupInput(native, name, root, 'name_input_field', 'mapmaker-rename')]]),
    actions: new Map([[`${root}/button_yes`, 'mapmaker:rename-confirm'], [`${root}/button_no`, 'mapmaker:rename-cancel'], [`${root}/button_close`, 'mapmaker:rename-cancel']]),
  };
  return native.renderViewport(view.width, view.height, [centeredLayer(native, root, view.width, view.height)], state);
}

export function mapMakerCreate(native: NativeUI, assets: NativeAssets, catalogue: MapMakerCatalogue, environment: MapEnvironment, name: string, error = ''): string {
  void assets;
  const view = viewport();
  const state: NativeState = { text: new Map(), actions: new Map(), fragments: new Map() };
  const text = state.text!;
  const actions = state.actions!;
  const fragments = state.fragments!;
  const mode = catalogue.modes[environment.mode];
  text.set(`${CREATE_ROOT}/title_txt`, localized(catalogue, 'TID_PLAYER_MAP_CREATE_POPUP_TITLE', ''));
  text.set(`${CREATE_ROOT}/map_name_txt`, localized(catalogue, 'TID_PLAYER_MAP_CREATE_POPUP_MAP_NAME', ''));
  text.set(`${CREATE_ROOT}/banner/details_container/gamemode_txt`, localized(catalogue, mode?.TID, environment.mode));
  text.set(`${CREATE_ROOT}/banner/details_container/select_environment_txt`, localized(catalogue, 'TID_PLAYER_MAP_CREATE_POPUP_SELECT_ENVIRONMENT', ''));
  text.set(`${CREATE_ROOT}/banner/details_container/location_txt`, localized(catalogue, environment.tid, environment.environment));
  text.set(`${CREATE_ROOT}/button_start/txt`, localized(catalogue, 'TID_PLAYER_MAP_CREATE_POPUP_BUTTON_CREATE', ''));
  text.set(`${CREATE_ROOT}/error`, error);
  fragments.set(`${CREATE_ROOT}/name_txt`, popupInput(native, name));
  actions.set(`${CREATE_ROOT}/environment_right_button`, 'mapmaker:environment-next');
  actions.set(`${CREATE_ROOT}/environment_left_button`, 'mapmaker:environment-prev');
  actions.set(`${CREATE_ROOT}/gamemode_right_button`, 'mapmaker:mode-next');
  actions.set(`${CREATE_ROOT}/gamemode_left_button`, 'mapmaker:mode-prev');
  actions.set(`${CREATE_ROOT}/button_start`, 'mapmaker:confirm');
  actions.set(`${CREATE_ROOT}/button_close`, 'mapmaker:back');
  bindBanner(native, assets.mapMaker?.banners, state, CREATE_ROOT, `${CREATE_ROOT}/banner/map_container/map`, environment.theme);
  return native.renderViewport(view.width, view.height, [centeredLayer(native, CREATE_ROOT, view.width, view.height)], state);
}

export function mapMakerEditor(native: NativeUI, assets: NativeAssets, catalogue: MapMakerCatalogue, session: MapMakerSession): string {
  void assets;
  const view = viewport();
  const state: NativeState = { text: new Map(), actions: new Map(), frames: new Map() };
  const text = state.text!;
  const actions = state.actions!;
  const mode = catalogue.modes[session.environment.mode];
  text.set('map_editor_title/gamemode_txt', localized(catalogue, mode?.TID, session.environment.mode));
  text.set('map_editor_title/location_txt', localized(catalogue, session.environment.tid, session.environment.environment));
  const buttonLabels = [
    ['map_editor_ui_screen_hud_top_left/button_1/txt', 'TID_MAP_EDITOR_BUTTON_CLEAR_ALL'],
    ['map_editor_ui_screen_hud_top_left/button_2/txt', 'TID_MAP_EDITOR_BUTTON_UNDO'],
    ['map_editor_ui_screen_hud_top_left/button_3/txt', 'TID_MAP_EDITOR_BUTTON_REDO'],
    ['map_editor_ui_screen_hud_top_right/button_4/txt', 'TID_MAP_EDITOR_BUTTON_SAVE'],
    ['map_editor_ui_screen_hud_top_right/button_5/txt', 'TID_MAP_EDITOR_BUTTON_GRID'],
    ['map_editor_ui_screen_hud_top_right/button_6/txt', 'TID_MAP_EDITOR_BUTTON_MODIFIERS'],
    ['map_editor_ui_screen_hud_top_right/button_exit/txt', 'TID_MAP_EDITOR_BUTTON_QUIT'],
  ] as const;
  for (const [path, tid] of buttonLabels) text.set(path, localized(catalogue, tid, ''));
  const placement = NATIVE_PLACEMENT_MODE_LABELS_BY_RAW_VALUE[session.placementMode];
  text.set('map_editor_mode/button_mode/txt', localized(catalogue, `TID_MAP_EDITOR_PLACEMENT_MODE_${placement.label}`, ''));
  state.frames!.set('map_editor_mode/button_mode', placement.frame);
  actions.set('map_editor_mode/button_mode', 'mapmaker:placement');
  actions.set('map_editor_ui_screen_hud_top_left/button_1', 'mapmaker:clear');
  actions.set('map_editor_ui_screen_hud_top_left/button_2', 'mapmaker:undo');
  actions.set('map_editor_ui_screen_hud_top_left/button_3', 'mapmaker:redo');
  actions.set('map_editor_ui_screen_hud_top_right/button_4', 'mapmaker:save');
  actions.set('map_editor_ui_screen_hud_top_right/button_5', 'mapmaker:grid');
  actions.set('map_editor_ui_screen_hud_top_right/button_6', 'mapmaker:modifiers');
  actions.set('map_editor_ui_screen_hud_top_right/button_exit', 'mapmaker:quit');
  const layers = [
    { name: 'map_editor_ui_screen_hud_top_left', x: 0, y: 0 },
    { name: 'map_editor_ui_screen_hud_top_right', x: view.width, y: 0 },
    { name: 'map_editor_mode', x: view.width / 2, y: 0 },
    { name: 'map_editor_title', x: 0, y: 0, scale: NATIVE_EDITOR_TITLE_SCALE },
  ];
  return native.renderViewport(view.width, view.height, layers, state);
}

export function mapMakerCard(native: NativeUI, assets: NativeAssets, catalogue: MapMakerCatalogue, record: LocalMapRecord, environment: MapEnvironment): string {
  void assets;
  const state: NativeState = { frames: new Map([[EDITOR_ROOT, 'idle']]), text: new Map(), hidden: new Set(), actions: new Map() };
  const mode = catalogue.modes[environment.mode];
  state.text!.set(`${EDITOR_ROOT}/details_container/gamemode_txt`, localized(catalogue, mode?.TID, environment.mode));
  state.text!.set(`${EDITOR_ROOT}/details_container/location_txt`, record.name);
  state.hidden!.add(`${EDITOR_ROOT}/details_container/status_txt`);
  state.actions!.set(`${EDITOR_ROOT}/button_context`, `mapmaker:record-menu:${record.id}`);
  bindBanner(native, assets.mapMaker?.banners, state, EDITOR_ROOT, `${EDITOR_ROOT}/map_container/map`, environment.theme);
  const id = native.data.exports[EDITOR_ROOT];
  if (id === undefined) throw new Error(`Map Maker native export is missing: ${EDITOR_ROOT}`);
  const [left, top, right, bottom] = native.sourceBounds(id);
  const width = Math.ceil(right - left);
  const height = Math.ceil(bottom - top);
  return native.render(width, height, [{ name: EDITOR_ROOT, x: -left, y: -top }], state);
}

export function mapMakerCreateCard(native: NativeUI, catalogue: MapMakerCatalogue, banners: NativeUI): string {
  const state: NativeState = {
    frames: new Map([[EDITOR_ROOT, 'idle']]),
    text: new Map([
      [`${EDITOR_ROOT}/details_container/gamemode_txt`, catalogue.texts.EN.TID_PLAYER_MAP_SLOT_CREATE_NEW_TITLE],
      [`${EDITOR_ROOT}/details_container/location_txt`, catalogue.texts.EN.TID_PLAYER_MAP_SLOT_CREATE_NEW_DESC],
    ]),
    hidden: new Set([`${EDITOR_ROOT}/details_container/status_txt`, `${EDITOR_ROOT}/button_context`]),
    actions: new Map(),
  };
  const id = native.data.exports[EDITOR_ROOT];
  if (id === undefined) throw new Error(`Map Maker native export is missing: ${EDITOR_ROOT}`);
  bindBanner(native, banners, state, EDITOR_ROOT, `${EDITOR_ROOT}/map_container/map`, 'Default');
  const [left, top, right, bottom] = native.sourceBounds(id);
  return native.render(Math.ceil(right - left), Math.ceil(bottom - top), [{ name: EDITOR_ROOT, x: -left, y: -top }], state);
}

export function mapMakerPaletteButton(native: NativeUI, tile: Row, selected: boolean, imageHref?: string, label = ''): string {
  const root = tile.TileCode === '.' ? 'map_editor_remove_button' : 'map_editor_tile_button';
  const buttonPath = `${root}/button`;
  const tilePath = `${buttonPath}/tile_ph`;
  const button = namedNode(native, root, buttonPath);
  const clip = native.data.clips[button.id];
  if (!clip || clip.frames.length < 2) throw new Error('Map Maker tile button selection frames are unavailable');
  const state: NativeState = {
    text: new Map([[`${buttonPath}/txt`, label]]),
    frames: new Map([[buttonPath, selected ? 0 : 1]]),
    hidden: new Set([`${buttonPath}/count`]),
    actions: new Map(),
  };
  if (imageHref && tile.TileCode !== '.') {
    const placeholder = namedNode(native, root, tilePath);
    const [left, top, right, bottom] = native.sourceBounds(placeholder.id);
    state.images = new Map([[tilePath, { href: imageHref, x: left, y: top, width: right - left, height: bottom - top }]]);
  }
  const id = native.data.exports[root];
  if (id === undefined) throw new Error(`Map Maker native export is missing: ${root}`);
  const [left, top, right, bottom] = mapMakerPaletteBounds(native, root);
  const width = right - left;
  const height = bottom - top;
  return native.render(width, height, [{ name: root, x: -left, y: -top }], state);
}
