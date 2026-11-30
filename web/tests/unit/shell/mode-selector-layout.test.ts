import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { NativeUI } from '../../../src/ui/core/native';
import { localModeCard, localModeCardLayout, localModeCardState, ordinaryModeIconName } from '../../../src/ui/lobby/mode-selector-layout';

const graph = JSON.parse(readFileSync('../research/native/mode-selector-assets/native/mode-selector/ui.json', 'utf8'));
const bannerGraph = JSON.parse(readFileSync('public/assets/native/mapmaker_banners/ui.json', 'utf8'));
const native = new NativeUI(graph), banners = new NativeUI(bannerGraph);
const card = { modeLabel: 'GEM GRAB', mapLabel: 'Source map', bannerExport: 'event_canyon_banner', locked: false };

test('ordinary cards bind real banner and source text paths without inventing event state', () => {
  const before = JSON.stringify(graph), bannerBefore = JSON.stringify(bannerGraph);
  const state = localModeCardState(native, banners, card);
  assert.equal(state.frames?.get('event_info'), 'idle');
  assert.equal(state.text?.get('event_info/details_container/location_txt'), card.mapLabel);
  assert.ok(state.fragments?.get('event_info/map_container/map')?.includes('transform="scale('));
  assert.equal(state.text?.has('event_info/details_container/time_txt'), false);
  assert.ok(state.hidden?.has('event_info/details_container/time_txt'));
  assert.ok(state.hidden?.has('event_info/event_mode'));
  const rendered = localModeCard(native, banners, card);
  assert.ok(rendered.svg.includes('data-native-path="event_info/map_container/map"'));
  assert.ok(rendered.svg.includes('Source map'));
  assert.ok(rendered.width > 0 && rendered.height > 0);
  assert.equal(JSON.stringify(graph), before);
  assert.equal(JSON.stringify(bannerGraph), bannerBefore);
});

test('local lock selects the source pose while source identity and missing banners fail explicitly', () => {
  assert.equal(localModeCardState(native, banners, { ...card, locked: true }).frames?.get('event_info'), 'locked');
  assert.throws(() => localModeCardState(native, banners, { ...card, bannerExport: 'missing_banner' }), /incomplete/);
  const drift = new NativeUI({ ...graph, exports: { ...graph.exports, event_info: 11503 } });
  assert.throws(() => localModeCardState(drift, banners, card), /another source/);
  assert.throws(() => localModeCard(native, banners, { ...card, modeLabel: '' }), /incomplete/);
});

test('native DataIcon replacement removes the entire authored Gem Grab placeholder', () => {
  const icons = new NativeUI(JSON.parse(readFileSync('../research/native/mode-room-icon-assets/native/mode-room-icons/ui.json', 'utf8')));
  const before = JSON.stringify(graph);
  assert.equal(ordinaryModeIconName(''), 'event_icon_gemgrab');
  assert.equal(ordinaryModeIconName('event_gameroom_survival'), 'event_gameroom_survival');
  assert.throws(() => icons.fragment(ordinaryModeIconName('missing_icon')), /does not exist|missing/);
  for (const name of ['event_gameroom_gemgrab', 'event_gameroom_wanted', 'event_gameroom_survival', 'event_gameroom_brawlball']) {
    const fragment = icons.fragment(name);
    const state = localModeCardState(native, banners, { ...card, modeIcon: fragment });
    const svg = native.render(400, 250, [{ name: 'event_info', x: 200, y: 125 }], state);
    assert.ok(svg.includes(`data-native-path="${name}"`));
    assert.ok(svg.includes('data-native-path="event_info/event_mode"'));
    assert.ok(!svg.includes('data-native-path="event_info/event_mode/@0"'), 'authored purple background is replaced');
    assert.ok(!svg.includes('data-native-path="event_info/event_mode/@2"'), 'authored gem is replaced');
    assert.equal(state.fragments?.get('event_info/event_mode'), fragment, 'ordinary replacement does not add a bounds-fit scale');
    const iconBounds = icons.sourceBounds(icons.data.exports[name]);
    const result = localModeCard(native, banners, { ...card, modeIcon: fragment, modeIconBounds: iconBounds });
    assert.ok(result.left <= -189 + iconBounds[0], 'replacement art belongs to its own card bounds');
    assert.ok(result.top <= -68.05 + iconBounds[1]);
  }
  assert.equal(JSON.stringify(graph), before);
});

test('two rectangular rows advance horizontally using caller dimensions on desktop and touch heights', () => {
  const dimensions = [[330, 210], [330, 210], [330, 210], [330, 210], [330, 210]] as const;
  for (const height of [466, 350.5]) {
    const result = localModeCardLayout(dimensions, height, 12.5);
    assert.equal(result.positions.length, dimensions.length);
    assert.equal(result.positions[0].left, result.positions[1].left);
    assert.equal(result.positions[2].left - result.positions[0].left, 330);
    assert.equal(result.positions[3].left, result.positions[2].left);
    assert.equal(result.positions[1].top - result.positions[0].top, 210);
    assert.equal(result.positions[4].left - result.positions[2].left, 330);
    assert.equal(result.width, result.positions[4].left + 330);
  }
  assert.throws(() => localModeCardLayout([[0, 100]], 466), /invalid/);
});
