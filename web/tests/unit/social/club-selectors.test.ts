import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { clubLayoutBounds, clubChoicePositions, validateClubSelectors, type ClubSelectorData, type ClubSelectorKind } from '../../../src/ui/social/native-club-selectors';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/club_selectors/ui.json', import.meta.url), 'utf8')) as NativeData;
const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/club_selectors/data.json', import.meta.url), 'utf8')) as ClubSelectorData;

test('942 grid positions match the original ARM64 layout loops on declared synthetic geometry', () => {
  const report = JSON.parse(readFileSync(new URL('../../../../research/native/club-selectors/layout-fixtures.json', import.meta.url), 'utf8'));
  for (const c of report.cases) {
    const positions = clubChoicePositions(c.kind as ClubSelectorKind, c.paneWidth, c.bounds, c.count, c.header);
    assert.deepEqual(positions.map((p, index) => ({ index, ...p })), c.positions);
  }
});

test('selector source catalogue requires every badge, country, selected frame and source identity', () => {
  validateClubSelectors(new NativeUI(graph), data, graph.source.sourceSha256);
  assert.throws(() => validateClubSelectors(new NativeUI(graph), data, 'other build'), /different APK/);
  const duplicate = structuredClone(data); duplicate.countries[1] = duplicate.countries[0];
  assert.throws(() => validateClubSelectors(new NativeUI(graph), duplicate, graph.source.sourceSha256), /country source binding/);
  const missing = structuredClone(graph); delete missing.exports[data.badges[59].export];
  assert.throws(() => validateClubSelectors(new NativeUI(missing), data, graph.source.sourceSha256), /badge source binding/);
  const changed = structuredClone(graph); changed.clips[changed.exports.country_item].labels.active = 1;
  assert.throws(() => validateClubSelectors(new NativeUI(changed), data, graph.source.sourceSha256), /selected-state/);
});

test('layout keeps empty source text margins independently of painted badge/country geometry', () => {
  const native = new NativeUI(graph);
  for (const row of data.badges) assert.deepEqual(clubLayoutBounds(native, graph.exports[row.export]), [-30, -30, 30, 30]);
  const country = clubLayoutBounds(native, graph.exports.country_item);
  assert.ok(Math.abs(country[2] - country[0] - 213) < 1e-10);
  assert.ok(Math.abs(country[3] - country[1] - 90) < 1e-10);
  assert.ok(native.sourceBounds(graph.exports.country_item)[2] - native.sourceBounds(graph.exports.country_item)[0] < 174);
  const corrupt = structuredClone(graph);
  const clip = corrupt.clips[corrupt.exports.clan_select_country], i = clip.names.indexOf('scroll_area');
  const matrix = clip.frames[0].find(e => e[0] === i)![1]; corrupt.matrices[matrix][0] = NaN;
  assert.throws(() => validateClubSelectors(new NativeUI(corrupt), data, graph.source.sourceSha256), /field basis/);
});
