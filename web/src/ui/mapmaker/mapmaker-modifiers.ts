import { escape } from '../core/icons';
import type { NativeState, NativeUI } from '../core/native';

const POPUP = 'popup_editor_modifier';
const ROW = 'modifier_item';
const TITLE_TID = 'TID_MAP_EDITOR_MODIFIERS_TITLE';
const ON_TID = 'TID_SETTINGS_ON';
const OFF_TID = 'TID_SETTINGS_OFF';

export interface MapMakerModifierRow {
  index: number;
  titleTid: string;
  descriptionTid: string;
  iconExport: string | null;
}

export interface MapMakerModifierLayout {
  viewportWidth: number;
  viewportHeight: number;
  popup: { left: number; top: number; width: number; height: number };
  list: { left: number; top: number; width: number; height: number };
  row: { width: number; height: number; firstTop: number; gap: number; count: number; contentHeight: number };
}

export interface MapMakerModifierBinding {
  action: string;
  role: 'switch';
  checked: boolean;
  label: string;
}

export interface MapMakerModifiersResult {
  html: string;
  layout: MapMakerModifierLayout;
  bindings: MapMakerModifierBinding[];
}

export interface MapMakerModifiersInput {
  native: NativeUI;
  texts: Readonly<Record<string, string>>;
  rows: readonly MapMakerModifierRow[];
  selected: readonly number[];
  viewportWidth: number;
  viewportHeight: number;
}

const STYLE = `<style>
.mapmaker-modifiers-popup{position:absolute;inset:0;overflow:hidden;color:#fff}
.mapmaker-modifiers-popup>.native-scene{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.mapmaker-modifiers-list{position:absolute;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;box-sizing:border-box;scrollbar-width:none}
.mapmaker-modifiers-list::-webkit-scrollbar{display:none}
.mapmaker-modifiers-content{position:relative;width:100%}
.mapmaker-modifiers-row{position:absolute;left:0;width:100%;overflow:visible}
.mapmaker-modifiers-row-art{position:absolute;overflow:visible;max-width:none}
.mapmaker-modifiers-row-icon{position:absolute;pointer-events:none;overflow:visible;max-width:none}
.mapmaker-modifiers-row-art>.native-scene,.mapmaker-modifiers-row-icon>.native-scene{width:100%;height:100%;overflow:visible}
</style>`;

function requiredText(texts: Readonly<Record<string, string>>, tid: string) {
  const value = texts[tid];
  if (typeof value !== 'string') throw new Error(`Map Maker modifier text is missing: ${tid}`);
  return value;
}

function namedChild(native: NativeUI, root: string, name: string) {
  const id = native.data.exports[root];
  const clip = id === undefined ? undefined : native.data.clips[id];
  const index = clip?.names.indexOf(name) ?? -1;
  if (!clip || index < 0) throw new Error(`Map Maker modifier source child is missing: ${root}/${name}`);
  const element = clip.frames[0]?.find(entry => entry[0] === index);
  const child = clip.children[index];
  const matrix = element && native.data.matrices[element[1]];
  if (!matrix) throw new Error(`Map Maker modifier source placement is missing: ${root}/${name}`);
  return { clip, index, child, matrix };
}

function boundsRect(bounds: readonly number[], matrix: readonly number[]) {
  const points = [bounds[0], bounds[2]].flatMap(x => [bounds[1], bounds[3]].map(y => [
    matrix[0] * x + matrix[2] * y + matrix[4],
    matrix[1] * x + matrix[3] * y + matrix[5],
  ]));
  return {
    left: Math.min(...points.map(point => point[0])),
    top: Math.min(...points.map(point => point[1])),
    right: Math.max(...points.map(point => point[0])),
    bottom: Math.max(...points.map(point => point[1])),
  };
}

function cssNumber(value: number) { return value; }
function style(values: Record<string, number>) {
  return Object.entries(values).map(([key, value]) => `${key}:${cssNumber(value)}px`).join(';');
}

function validateSource(native: NativeUI) {
  const popupId = native.data.exports[POPUP], rowId = native.data.exports[ROW];
  const popup = popupId === undefined ? undefined : native.data.clips[popupId];
  const row = rowId === undefined ? undefined : native.data.clips[rowId];
  if (!popup || !row) throw new Error('Map Maker modifier popup source exports are missing');
  const toggle = namedChild(native, ROW, 'mod_toggle');
  const toggleClip = native.data.clips[toggle.child];
  if (toggleClip?.labels.active !== 0 || toggleClip.labels.inactive !== 1) throw new Error('Map Maker modifier toggle source labels changed');
  namedChild(native, POPUP, 'txt');
  namedChild(native, POPUP, 'title_txt');
  namedChild(native, POPUP, 'button_close');
  namedChild(native, ROW, 'icon_ph');
}

export function renderMapMakerModifiers(input: MapMakerModifiersInput): MapMakerModifiersResult {
  const { native, texts, rows, selected, viewportWidth, viewportHeight } = input;
  validateSource(native);
  if (![viewportWidth, viewportHeight].every(value => Number.isFinite(value) && value > 0)) throw new Error('Invalid Map Maker modifier viewport');
  if (new Set(rows.map(row => row.index)).size !== rows.length || rows.some(row => !Number.isSafeInteger(row.index) || row.index < 0))
    throw new Error('Map Maker modifier rows must have unique nonnegative indices');
  if (new Set(selected).size !== selected.length || selected.some(index => !Number.isSafeInteger(index) || index < 0))
    throw new Error('Map Maker modifier selection must contain unique nonnegative indices');

  const popupId = native.data.exports[POPUP]!;
  const rowId = native.data.exports[ROW]!;
  const popupBounds = native.sourceBounds(popupId);
  const popupWidth = popupBounds[2] - popupBounds[0], popupHeight = popupBounds[3] - popupBounds[1];
  const popupX = viewportWidth / 2;
  const popupY = viewportHeight / 2;

  const textField = native.data.texts[namedChild(native, POPUP, 'txt').child];
  if (!textField) throw new Error('Map Maker modifier scroll field is not a source text object');
  const textPlacement = namedChild(native, POPUP, 'txt').matrix;
  const listBounds = boundsRect([textField.left, textField.top, textField.right, textField.bottom], textPlacement);
  const list = {
    left: popupX + listBounds.left,
    top: popupY + listBounds.top,
    width: listBounds.right - listBounds.left,
    height: listBounds.bottom - listBounds.top,
  };

  const title = requiredText(texts, TITLE_TID);
  const onText = requiredText(texts, ON_TID), offText = requiredText(texts, OFF_TID);
  const titlePath = `${POPUP}/title_txt`, closePath = `${POPUP}/button_close`;
  const popupState: NativeState = {
    text: new Map([[titlePath, title]]),
    actions: new Map([[closePath, 'mapmaker:cancel-modifiers']]),
  };
  const popupSvg = native.render(viewportWidth, viewportHeight, [{ name: POPUP, x: popupX, y: popupY }], popupState);

  const rowBounds = native.sourceBounds(rowId);
  const rowWidth = rowBounds[2] - rowBounds[0], rowHeight = rowBounds[3] - rowBounds[1];
  const gap = 10, firstTop = 5;
  const centeredLeft = (list.width - rowWidth) / 2;
  const iconSlot = namedChild(native, ROW, 'icon_ph');
  const placeholderBounds = native.sourceBounds(iconSlot.child);
  const placeholderHeight = placeholderBounds[3] - placeholderBounds[1];
  const titlePathInRow = `${ROW}/mod_title`, descriptionPathInRow = `${ROW}/mod_desc`;
  const togglePath = `${ROW}/mod_toggle`;
  const bindings: MapMakerModifierBinding[] = [];

  const rowHtml = rows.map((row, position) => {
    const rowTitle = requiredText(texts, row.titleTid), description = requiredText(texts, row.descriptionTid);
    const isSelected = selected.includes(row.index);
    const action = `mapmaker:modifier-toggle:${row.index}`;
    const rowState: NativeState = {
      hidden: new Set([`${ROW}/icon_ph`]),
      text: new Map([
        [titlePathInRow, rowTitle], [descriptionPathInRow, description],
        [`${togglePath}/text_on`, onText], [`${togglePath}/text_off`, offText],
      ]),
      frames: new Map([[togglePath, isSelected ? 'active' : 'inactive']]),
      actions: new Map([[togglePath, action]]),
    };
    const top = firstTop + position * (rowHeight + gap);
    const artSvg = native.render(rowWidth, rowHeight, [{ name: ROW, x: 0, y: 0 }], rowState);
    let icon = '';
    if (row.iconExport !== null) {
      const iconId = native.data.exports[row.iconExport];
      if (iconId === undefined) throw new Error(`Map Maker modifier icon export is missing: ${row.iconExport}`);
      const iconBounds = native.sourceBounds(iconId);
      const iconScale = placeholderHeight / (iconBounds[3] - iconBounds[1]);
      const iconSvg = native.render(rowWidth, rowHeight, [{
        name: row.iconExport,
        x: iconSlot.matrix[4],
        y: iconSlot.matrix[5],
        scale: iconScale,
      }]);
      icon = `<div class="mapmaker-modifiers-row-icon" aria-hidden="true" style="${style({ left: centeredLeft, top: 0, width: rowWidth, height: rowHeight })}">${iconSvg}</div>`;
    }
    bindings.push({ action, role: 'switch', checked: isSelected, label: rowTitle });
    return `<div class="mapmaker-modifiers-row" role="listitem" data-modifier-index="${row.index}" data-selected="${isSelected}" style="${style({ top, height: rowHeight })}"><div class="mapmaker-modifiers-row-art" style="${style({ left: centeredLeft, top: 0, width: rowWidth, height: rowHeight })}">${artSvg}</div>${icon}</div>`;
  }).join('');
  const contentHeight = rows.length ? firstTop + rows.length * rowHeight + (rows.length - 1) * gap : 0;
  const layout: MapMakerModifierLayout = {
    viewportWidth, viewportHeight,
    popup: { left: popupX + popupBounds[0], top: popupY + popupBounds[1], width: popupWidth, height: popupHeight },
    list,
    row: { width: rowWidth, height: rowHeight, firstTop, gap, count: rows.length, contentHeight },
  };
  const content = `<div class="mapmaker-modifiers-content" style="height:${cssNumber(contentHeight)}px">${rowHtml}</div>`;
  const html = `${STYLE}<section class="mapmaker-modifiers-popup" aria-label="${escape(title)}">${popupSvg}<div class="mapmaker-modifiers-list" role="list" style="${style({ left: list.left, top: list.top, width: list.width, height: list.height })}">${content}</div></section>`;
  return { html, layout, bindings };
}
