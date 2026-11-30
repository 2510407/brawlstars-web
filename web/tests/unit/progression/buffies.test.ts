import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BUFFIES_BUILD, buffiesEntry, buffiesRequiresPayment, validateBuffies } from '../../../src/ui/progression/buffies-data';
import { buffiesDisplayBounds } from '../../../src/ui/progression/buffies-geometry';
import { NativeUI } from '../../../src/ui/core/native';

const load = (name: string) => new NativeUI(JSON.parse(readFileSync(new URL(`../public/assets/native/${name}/ui.json`, new URL("../../", import.meta.url)), 'utf8')));
const assets = { native: load('buffies'), icons: load('buffies_icons'), common: load('buffies_common'), clawCommon: load('buffies_claw_common'), portraits: load('buffies_portraits'),
  tabIcons: { 'sc/emoji_1.sc': load('buffies_emoji_1'), 'sc/emoji_2.sc': load('buffies_emoji_2') },
  data: JSON.parse(readFileSync(new URL('../../../public/assets/native/buffies/data.json', import.meta.url), 'utf8')) };

test('Buffies access agrees with unchanged ARM64 predicates, including distinct override identifiers', () => {
  const audit = JSON.parse(readFileSync(new URL('../../../../research/native/buffies/audit.json', import.meta.url), 'utf8'));
  assert.equal(audit.status, 'passed'); assert.equal(audit.source.apk, BUFFIES_BUILD.apk);
  for (const c of audit.nativeCases.filter((c: { missing?: string }) => !c.missing)) {
    assert.equal(Number(buffiesEntry(c.trophies, Object.values(c.counts).reduce<number>((a, b) => a + Number(b), 0), c.skin, c.threshold ?? 1000)), c.actual);
  }
  for (const invalid of [-1, NaN, 0.5, Infinity]) assert.throws(() => buffiesEntry(invalid, 0, false));
  for (const c of audit.nativePaymentCases) assert.equal(Number(buffiesRequiresPayment(c.setting ?? 0, c.marker)), c.actual);
});

test('Complete Buffies acquisition rejects mixed-build graphs and orphan pictograms', () => {
  assert.doesNotThrow(() => validateBuffies(assets));
  assert.throws(() => validateBuffies({ ...assets, portraits: new NativeUI({ ...assets.portraits.data, source: { ...assets.portraits.data.source, sourceSha256: 'wrong' } }) }));
  const bad = structuredClone(assets.data); delete bad.tabIcons.SpawnerDude;
  assert.throws(() => validateBuffies({ ...assets, data: bad }), /pictogram/);
});

test('Pictogram bounds use the displayed last frame, including nested authored transforms', () => {
  const graph = assets.tabIcons['sc/emoji_1.sc'], id = graph.data.exports.emoji_lou, clip = graph.data.clips[id];
  const initial = buffiesDisplayBounds(graph.data, id), still = buffiesDisplayBounds(graph.data, id, clip.frames.length - 1);
  assert.ok(still.every(Number.isFinite) && still[3] > still[1]);
  assert.notDeepEqual(initial, still);
  const state = { frames: new Map([['emoji_lou', clip.frames.length - 1]]) };
  assert.match(graph.fragment('emoji_lou', state), /data-native-path="emoji_lou/);
});
