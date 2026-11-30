import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData, type NativeState } from '../../../src/ui/core/native';
import { RANKED_TRACK_ROOTS } from '../../../src/ui/lobby/ranked-track';
import { RANKED_TRACK_BUILD } from '../../../src/ui/lobby/ranked-track-build';
import { rankedCard, rankedHud, rankedBackground } from '../../../src/ui/lobby/ranked-scene';
import { RANKED_DIVISIONS, RANKED_LEAGUES, RANKED_REFERENCE, rankedDivision, rankedPage, rankedSwipePage, rankedPageGeometry, rankedProgressFrame } from '../../../src/platform/ranked/ranked-track';
import { createHash } from 'node:crypto';

const originalViewport = ['innerWidth', 'innerHeight'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
test.before(() => { Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 1600 }); Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 900 }); });
test.after(() => { for (const [key, descriptor] of originalViewport) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); } });

const bytes = readFileSync(new URL(`../../../public${RANKED_TRACK_BUILD.graph.path}`, import.meta.url));
const graph = JSON.parse(bytes.toString()) as NativeData;
const native = new NativeUI(graph);
const texts = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8')) as Record<string, string>;
function assets(capture: NativeState[] = []) {
  return { texts, state() {
    const state = { loops: new Map(), hidden: new Set<string>(), frames: new Map(), text: new Map(), actions: new Map(), images: new Map(), transforms: new Map() };
    capture.push(state); return state;
  } };
}

test('Ranked assets retain the verified source roots and graph identity', () => {
  assert.equal(createHash('sha256').update(bytes).digest('hex'), RANKED_TRACK_BUILD.graph.sha256);
  for (const [name, id] of Object.entries(RANKED_TRACK_ROOTS)) assert.equal(graph.exports[name], id);
  assert.equal(RANKED_DIVISIONS.length, 22); assert.equal(RANKED_LEAGUES.length, 8);
  for (const divisions of RANKED_LEAGUES) {
    assert.ok(graph.exports[divisions[0].icon]); assert.ok(graph.exports[divisions[0].background]);
  }
});

test('Ranked thresholds resolve every division boundary without gaps', () => {
  for (const division of RANKED_DIVISIONS) {
    assert.equal(rankedDivision(division.minimum), division);
    if (division.maximum !== null) {
      assert.equal(rankedDivision(division.maximum), division);
      assert.equal(rankedDivision(division.maximum + 1).rank, division.rank + 1);
    }
  }
  assert.throws(() => rankedDivision(-1)); assert.throws(() => rankedDivision(2.5));
  assert.equal(rankedDivision(11250).group, 8);
});

test('Ranked progress uses native integer division and page geometry', () => {
  const silver = RANKED_LEAGUES[1];
  assert.equal(rankedProgressFrame(silver, 749, 219), 0);
  assert.equal(rankedProgressFrame(silver, 750, 219), 0);
  assert.equal(rankedProgressFrame(silver, 999, 219), 72);
  assert.equal(rankedProgressFrame(silver, 1000, 219), 72);
  assert.equal(rankedProgressFrame(silver, 1499, 219), 218);
  assert.equal(rankedProgressFrame(silver, 1500, 219), 218);
  assert.equal(rankedPage(-100, 1000), 0); assert.equal(rankedPage(7500, 1000), 7);
  assert.equal(rankedPage(1500, 1000), 2);
  assert.deepEqual(rankedPageGeometry(1000, 1, 1000), { y: 0, progressOpacity: 1 });
  assert.equal(rankedPageGeometry(2000, 1, 1000).progressOpacity, 0);
  assert.equal(rankedPageGeometry(1500, 1, 1000).y, 34.9635);
});

test('short swipes can inspect every league independently of the account rank', () => {
  for (let page = 0; page < 8; page++) {
    assert.equal(rankedSwipePage(page * 1000, page * 1000 + 125, 100, 1000), Math.min(7, page + 1));
    assert.equal(rankedSwipePage(page * 1000, page * 1000 - 125, -100, 1000), Math.max(0, page - 1));
  }
  assert.equal(rankedSwipePage(1000, 1010, 0, 1000), 1);
  assert.equal(rankedSwipePage(1000, 1050, 2000, 1000), 2);
  assert.equal(rankedSwipePage(1000, 1200, -600, 1000), 1);
});

test('Every source league renders independently without mutating the asset graph', () => {
  const before = JSON.stringify(graph);
  for (let page = 0; page < 8; page++) {
    const svg = rankedCard(native, assets(), page, RANKED_REFERENCE, true, 576);
    assert.match(svg, /data-native-motion/);
    assert.ok(svg.includes(page === 7 ? 'competitive_track_masters_item' : 'competitive_track_league_item'));
    assert.ok(rankedBackground(native, page, 1024, 576).includes(RANKED_LEAGUES[page][0].background));
  }
  assert.equal(JSON.stringify(graph), before);
});

test('Ranked HUD routes to its own leaderboard and preserves source account bindings', () => {
  const captured: NativeState[] = [];
  const svg = rankedHud(native, assets(captured), RANKED_REFERENCE, 1024, 576);
  const state = captured[0];
  assert.equal(state.actions?.get('competitive_track_screen_hud_bottom_right/button_leaderboards'), 'ranked-leaderboards');
  assert.equal(state.frames?.get('competitive_track_screen_hud_left/competitive_pass_button/season_background'), 5);
  assert.match(svg, /data-ranked-pass-actor/);
  assert.match(svg, /150\/2000/);
  assert.match(svg, /Month 1/);
  assert.match(svg, /2M 20d 16h/);
});
