import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { BrawlerData } from '../../../src/game/core/types';
import type { NativeData } from '../../../src/ui/core/native';
import { ProfileBadges, profileBadgeState } from '../../../src/ui/profile/profile-badges';
import { PROFILE_BADGES_BUILD } from '../../../src/ui/profile/profile-badges-build';

const bytes = readFileSync(`public${PROFILE_BADGES_BUILD.graph.path}`);
const graph = JSON.parse(bytes.toString('utf8')) as NativeData;
const roster = JSON.parse(readFileSync('public/assets/game-data.json', 'utf8')).roster as BrawlerData[];

test('all playable brawlers retain their seven original profile emblem frames and source blending', () => {
  assert.equal(createHash('sha256').update(bytes).digest('hex'), PROFILE_BADGES_BUILD.graph.sha256);
  for (const texture of Object.values(graph.textures)) {
    assert.equal(texture.sourceRegion, undefined, 'SVG patterns must use cropped dimensions');
    assert.ok(texture.width <= 512 && texture.height <= 512, 'large atlas tiles exhaust GPU memory when the profile expands');
  }
  for (const commands of Object.values(graph.shapes)) for (const command of commands) {
    if (command.solidColor) continue;
    for (const vertex of command.vertices) {
      assert.ok(vertex[2] >= 0 && vertex[2] <= 65535 && vertex[3] >= 0 && vertex[3] <= 65535);
    }
  }
  const badges = new ProfileBadges(graph, roster);
  for (const brawler of roster) {
    const native = badges.forBrawler(brawler), name = brawler.character.EmblemExportName;
    assert.equal(native, badges.forBrawler(brawler));
    assert.deepEqual(Object.keys(native.data.exports), ['trophy_tier_icon', name]);
    assert.equal(native.data.clips[native.data.exports[name]].frames.length, 7);
    assert.ok(Object.values(native.data.clips).some(clip => clip.blending.includes(8)), name);
    assert.ok(Object.keys(native.data.textures).length < Object.keys(graph.textures).length, 'a badge must not load every brawler texture');
  }
  assert.throws(() => new ProfileBadges({ ...graph, source: { ...graph.source, sourceSha256: 'changed' } }, roster), /source/);
});

test('profile badges select both source timelines and preserve the uncapped prestige counter', () => {
  // libg.so 70.647.1: tier at 0x1113CF4, profile list at 0x943254.
  const badges = new ProfileBadges(graph, roster), brawler = roster[0];
  for (const [trophies, frame, prestige] of [
    [0, 0, 0], [249, 0, 0], [250, 1, 0], [499, 1, 0], [500, 2, 0], [749, 2, 0],
    [750, 3, 0], [999, 3, 0], [1000, 4, 1], [1999, 4, 1], [2000, 5, 2], [2999, 5, 2],
    [3000, 6, 3], [4000, 6, 4], [12000, 6, 12],
  ]) {
    const state = profileBadgeState(brawler, trophies);
    assert.equal(state.frames.get('trophy_tier_icon'), frame);
    assert.equal(state.frames.get('trophy_tier_icon/brawler_ph'), frame);
    assert.equal(state.symbols?.get('trophy_tier_icon/brawler_ph'), brawler.character.EmblemExportName);
    assert.equal(state.hidden?.has('trophy_tier_icon/tier'), prestige === 0);
    assert.equal(state.text?.get('trophy_tier_icon/tier/txt'), String(prestige));
    const markup = badges.forBrawler(brawler).render(120, 140, [{ name: 'trophy_tier_icon', x: 60, y: 70 }], state);
    assert.ok(!markup.includes('/brawler-ui/'), 'the flattened white-face PNG must not be used');
    assert.ok(markup.includes('mix-blend-mode:plus-lighter'));
    if (prestige) assert.match(markup, new RegExp(`>${prestige}</tspan>`));
  }
  for (const value of [-1, 1.5, Infinity]) assert.throws(() => profileBadgeState(brawler, value), /trophies/);
});
