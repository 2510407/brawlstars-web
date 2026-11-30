import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { renderMapMakerModifiers, type MapMakerModifierRow } from '../../../src/ui/mapmaker/mapmaker-modifiers';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker_modifiers/ui.json', import.meta.url), 'utf8')) as NativeData;
const sourceTexts = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker_modifiers/localization.json', import.meta.url), 'utf8')) as {
  tids: { EN: Record<string, string> };
};
const eligible = [1, 11, 13, 14, 21, 26, 27, 28, 31, 34, 38, 45, 48, 50, 51, 52, 66, 68];
const rows: MapMakerModifierRow[] = eligible.map(index => ({
  index,
  titleTid: index === 68 ? 'Unused' : `TID_EVENT_MODIFIER_${index}`,
  descriptionTid: index === 68 ? 'Unused' : `TID_EVENT_MODIFIER_DESC_${index}`,
  iconExport: graph.exports[`icon_modifier_${index}`] === undefined ? null : `icon_modifier_${index}`,
}));
const texts: Record<string, string> = { ...sourceTexts.tids.EN, Unused: 'Unused' };

function frameGraph() { return new NativeUI(graph); }
function closeTo(actual: number, expected: number, label: string) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `${label}: ${actual} != ${expected}`);
}

test('state-6 Map Maker modifier renderer uses the published graph and supplied source rows', () => {
  const native = frameGraph(), before = JSON.stringify(native.data);
  const output = renderMapMakerModifiers({ native, texts, rows, selected: [1, 21, 68], viewportWidth: 1024, viewportHeight: 576 });
  assert.equal(output.layout.row.count, 18);
  assert.deepEqual(rows.map(row => row.index), eligible);
  assert.match(output.html, /mapmaker:cancel-modifiers/);
  assert.match(output.html, /Modifiers/);
  assert.match(output.html, /mapmaker:modifier-toggle:1/);
  assert.match(output.html, /mapmaker:modifier-toggle:68/);
  assert.equal(output.bindings.length, 18);
  assert.deepEqual(output.bindings.find(binding => binding.action.endsWith(':1')), {
    action: 'mapmaker:modifier-toggle:1', role: 'switch', checked: true, label: texts.TID_EVENT_MODIFIER_1,
  });
  assert.deepEqual(output.bindings.find(binding => binding.action.endsWith(':11')), {
    action: 'mapmaker:modifier-toggle:11', role: 'switch', checked: false, label: texts.TID_EVENT_MODIFIER_11,
  });
  assert.match(output.html, /data-selected="true"/);
  assert.match(output.html, /data-selected="false"/);
  assert.equal((output.html.match(/class="mapmaker-modifiers-row-icon"/g) ?? []).length, 17);
  assert.match(output.html, />ON</);
  assert.match(output.html, />OFF</);
  assert.equal(JSON.stringify(native.data), before, 'renderer must not change the source graph');
});

test('popup and scroll layout derive from source bounds and authored text transform', () => {
  const native = frameGraph();
  const output = renderMapMakerModifiers({ native, texts, rows, selected: [], viewportWidth: 1024, viewportHeight: 576 });
  const popupBounds = native.sourceBounds(native.data.exports.popup_editor_modifier);
  const popupX = 1024 / 2;
  const popupY = 576 / 2;
  closeTo(output.layout.popup.left, popupX + popupBounds[0], 'popup left');
  closeTo(output.layout.popup.top, popupY + popupBounds[1], 'popup top');
  closeTo(output.layout.popup.width, popupBounds[2] - popupBounds[0], 'popup width');

  const popup = native.data.clips[native.data.exports.popup_editor_modifier];
  const fieldIndex = popup.names.indexOf('txt');
  const placementIndex = popup.frames[0].find(element => element[0] === fieldIndex)![1];
  const matrix = native.data.matrices[placementIndex];
  const field = native.data.texts[popup.children[fieldIndex]];
  const corners = [field.left, field.right].flatMap(x => [field.top, field.bottom].map(y => [
    matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5],
  ]));
  closeTo(output.layout.list.left, popupX + Math.min(...corners.map(point => point[0])), 'source text list left');
  closeTo(output.layout.list.top, popupY + Math.min(...corners.map(point => point[1])), 'source text list top');
  closeTo(output.layout.list.width, Math.max(...corners.map(point => point[0])) - Math.min(...corners.map(point => point[0])), 'source text list width');
  closeTo(output.layout.list.height, Math.max(...corners.map(point => point[1])) - Math.min(...corners.map(point => point[1])), 'source text list height');

  const rowBounds = native.sourceBounds(native.data.exports.modifier_item);
  closeTo(output.layout.row.width, rowBounds[2] - rowBounds[0], 'row source width');
  closeTo(output.layout.row.height, rowBounds[3] - rowBounds[1], 'row source height');
  closeTo(output.layout.row.firstTop, 5, 'B29634 initial row Y');
  closeTo(output.layout.row.gap, 10, 'B2A534 row advance gap');
  closeTo(output.layout.row.contentHeight, 5 + rows.length * output.layout.row.height + (rows.length - 1) * 10, 'scroll content height');
  assert.match(output.html, /overflow-y:auto/);
});

test('icon sibling position and scale derive from the row placeholder and icon source bounds', () => {
  const native = frameGraph();
  const output = renderMapMakerModifiers({ native, texts, rows: [rows[0]], selected: [], viewportWidth: 1024, viewportHeight: 576 });
  const rowBounds = native.sourceBounds(native.data.exports.modifier_item);
  const slotClip = native.data.clips[native.data.exports.modifier_item];
  const slotIndex = slotClip.names.indexOf('icon_ph');
  const slotMatrixIndex = slotClip.frames[0].find(entry => entry[0] === slotIndex)![1];
  const slotMatrix = native.data.matrices[slotMatrixIndex];
  const slotBounds = native.sourceBounds(slotClip.children[slotIndex]);
  const iconBounds = native.sourceBounds(native.data.exports[rows[0].iconExport!]!);
  const placeholderHeight = slotBounds[3] - slotBounds[1];
  const iconScale = placeholderHeight / (iconBounds[3] - iconBounds[1]);
  const centeredLeft = (output.layout.list.width - (rowBounds[2] - rowBounds[0])) / 2;
  const styleAttribute = output.html.match(/class="mapmaker-modifiers-row-icon"[^>]*style="([^"]+)"/)?.[1];
  assert.ok(styleAttribute);
  assert.ok(styleAttribute.includes(`left:${centeredLeft}px`));
  assert.ok(styleAttribute.includes('top:0px'));
  assert.ok(output.html.includes(`transform="translate(${slotMatrix[4]} ${slotMatrix[5]}) scale(${iconScale})"`), 'native icon local XY must remain unnormalized');
  assert.ok(output.html.includes('transform="translate(0 0) scale(1)"'), 'native row origin must remain authored');
  assert.ok(!output.html.includes('modifier_item/icon_ph'), 'empty placeholder art should be hidden');
});

test('two logical viewport mappings preserve the source popup origin without changing the graph', () => {
  const native = frameGraph(), before = JSON.stringify(native.data);
  for (const [width, height] of [[1024, 576], [820, 1180]]) {
    const output = renderMapMakerModifiers({ native, texts, rows, selected: [], viewportWidth: width, viewportHeight: height });
    const bounds = native.sourceBounds(native.data.exports.popup_editor_modifier);
    closeTo(output.layout.popup.left, width / 2 + bounds[0], `${width} popup origin X`);
    closeTo(output.layout.popup.top, height / 2 + bounds[1], `${height} popup origin Y`);
    assert.equal(output.layout.viewportWidth, width);
    assert.equal(output.layout.viewportHeight, height);
    assert.ok(output.html.includes(`left:${output.layout.list.left}px`));
  }
  assert.equal(JSON.stringify(native.data), before);
});

test('all SVG ids are unique and references resolve in the composed modifier popup', () => {
  const html = renderMapMakerModifiers({ native: frameGraph(), texts, rows, selected: [11, 50], viewportWidth: 1280, viewportHeight: 720 }).html;
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'native SVG IDs must not collide across row scenes');
  const idSet = new Set(ids);
  const references = [
    ...[...html.matchAll(/\b(?:href|xlink:href)="#([^"]+)"/g)].map(match => match[1]),
    ...[...html.matchAll(/url\(#([^\)]+)\)/g)].map(match => match[1]),
  ];
  assert.ok(references.length > 0);
  for (const reference of references) assert.ok(idSet.has(reference), `unresolved SVG reference ${reference}`);
});

test('both native toggle poses render while the accessibility binding carries checked state', () => {
  const native = frameGraph();
  const enabled = renderMapMakerModifiers({ native, texts, rows: [rows[0]], selected: [1], viewportWidth: 1024, viewportHeight: 576 });
  const disabled = renderMapMakerModifiers({ native, texts, rows: [rows[0]], selected: [], viewportWidth: 1024, viewportHeight: 576 });
  assert.notEqual(enabled.html, disabled.html);
  assert.deepEqual(enabled.bindings[0], { action: 'mapmaker:modifier-toggle:1', role: 'switch', checked: true, label: texts.TID_EVENT_MODIFIER_1 });
  assert.deepEqual(disabled.bindings[0], { action: 'mapmaker:modifier-toggle:1', role: 'switch', checked: false, label: texts.TID_EVENT_MODIFIER_1 });
  assert.match(enabled.html, />ON</);
  assert.match(disabled.html, />OFF</);
});
