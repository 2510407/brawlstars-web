import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { LEADERBOARDS_BUILD } from '../../../src/ui/social/leaderboards-build';
import { LEADERBOARD_HEADER, leaderboardHeaderState } from '../../../src/ui/social/leaderboard-header';
import { leaderboardBodyState, leaderboardNode, leaderboardRowState, leaderboardScoreOffsets, LEADERBOARD_SCENE } from '../../../src/ui/social/leaderboard-render';
import type { LeaderboardPlayerRow, LeaderboardClubRow } from '../../../src/ui/social/leaderboard-model';
import { NativeUI } from '../../../src/ui/core/native';

const workspace = resolve(fileURLToPath(new URL('../../../../', import.meta.url)));
const publication = JSON.parse(readFileSync(resolve(workspace, 'research/native/leaderboards-complete-assets/web-publication.json'), 'utf8'));
const manifestBytes = readFileSync(resolve(workspace, 'research/native/leaderboards-complete-assets/manifest.json'));
const graphPath = resolve(workspace, 'web/public/assets/native/leaderboards/ui.json');
const graphBytes = readFileSync(graphPath);
const graph = JSON.parse(graphBytes.toString('utf8'));
const native = new NativeUI(graph);
const texts = JSON.parse(readFileSync(resolve(workspace, 'web/public/assets/native/texts.json'), 'utf8'));
const sha256 = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');

test('published leaderboard graph, build configuration, roots and packaged images agree', () => {
  assert.equal(publication.status, 'published-and-verified');
  assert.equal(sha256(manifestBytes), publication.sourceManifestSha256);
  assert.equal(sha256(graphBytes), publication.graph.sha256);
  assert.equal(publication.graph.sha256, LEADERBOARDS_BUILD.graph.sha256);
  assert.equal(publication.graph.path, LEADERBOARDS_BUILD.graph.path);
  const buildConfigPath = resolve(workspace, 'web/src/ui/social/leaderboards-build.ts');
  assert.equal(sha256(readFileSync(buildConfigPath)), publication.config.sha256);
  assert.equal(graph.source.sourceSha256, LEADERBOARDS_BUILD.sourceSha256);
  assert.deepEqual(publication.roots, LEADERBOARDS_BUILD.roots);
  assert.equal(publication.assetReferences, 60);

  for (const [name, id] of Object.entries(LEADERBOARDS_BUILD.roots)) {
    assert.equal(graph.exports[name], id, `export ${name}`);
  }
  for (const [relative, expected] of Object.entries(publication.files) as [string, string][]) {
    const bytes = readFileSync(resolve(workspace, relative));
    assert.equal(sha256(bytes), expected, `published file ${relative}`);
  }
  for (const image of [
    ...Object.values(graph.textures).map((entry: any) => entry.path),
    ...Object.values(graph.sprites).map((entry: any) => entry.path),
  ]) {
    assert.ok(typeof image === 'string' && image.startsWith('/assets/'), `local asset URL ${image}`);
    assert.ok(existsSync(resolve(workspace, 'web/public', image.slice(1))), `referenced image ${image}`);
  }
});

test('controller header and renderer bindings resolve against the four published roots', () => {
  assert.equal(LEADERBOARD_HEADER.sourceSha256, LEADERBOARDS_BUILD.sourceSha256);
  assert.equal(LEADERBOARD_HEADER.root, 'leaderboards_screen_header');
  assert.equal(LEADERBOARD_HEADER.exportId, LEADERBOARDS_BUILD.roots.leaderboards_screen_header);
  assert.equal(LEADERBOARD_SCENE.body, 'leaderboards_popup');
  assert.equal(LEADERBOARD_SCENE.club, 'leaderboard_band_item');
  assert.equal(LEADERBOARD_SCENE.player, 'leaderboard_player_item');
  const required = [
    [LEADERBOARD_SCENE.player, 'bg'], [LEADERBOARD_SCENE.player, 'order_txt'],
    [LEADERBOARD_SCENE.player, 'trophies/trophies_txt'], [LEADERBOARD_SCENE.player, 'trophies/trophy_icon'],
    [LEADERBOARD_SCENE.player, 'pro_league_points'], [LEADERBOARD_SCENE.player, 'rank_icon'],
    [LEADERBOARD_SCENE.player, 'prestige_icon'], [LEADERBOARD_SCENE.player, 'prestige_trophies'],
    [LEADERBOARD_SCENE.player, 'total_prestige_icon/amount/txt'],
    [LEADERBOARD_SCENE.club, 'bg'], [LEADERBOARD_SCENE.club, 'order_txt'],
    [LEADERBOARD_SCENE.club, 'trophies/trophies_txt'], [LEADERBOARD_SCENE.club, 'trophies/trophy_icon'],
    [LEADERBOARD_SCENE.club, 'icon_family_friendly'], [LEADERBOARD_SCENE.body, 'list_bg'],
  ] as const;
  for (const [root, path] of required) assert.ok(leaderboardNode(native, root, path), `${root}/${path}`);

  const player = leaderboardHeaderState(native, texts, 1024, 'prestige');
  const legacy = leaderboardHeaderState(native, texts, 1024, 'legacy');
  assert.equal(player.frames!.get('leaderboards_screen_header/tabs/button_trophies'), 'active');
  assert.equal(legacy.frames!.get('leaderboards_screen_header/tabs/button_leagues'), 'active');
  for (const [group, listType] of [['prestige', 2], ['legacy', 6]] as const) {
    const body = leaderboardBodyState(native, texts, { group, listType, hero: null }, 576);
    assert.equal(body.hidden!.has('leaderboards_popup/tab3_1'), group === 'legacy');
    assert.equal(body.hidden!.has('leaderboards_popup/tab2_1'), group === 'prestige');
  }
});

const syntheticMeasure = (value: string, size: number) => value.length * size * 0.5;
const renderRow = (row: LeaderboardPlayerRow | LeaderboardClubRow) => {
  const state = leaderboardRowState(native, texts, row, { measure: syntheticMeasure });
  const root = row.kind === 'player' ? LEADERBOARD_SCENE.player : LEADERBOARD_SCENE.club;
  const svg = native.render(500, 80, [{ name: root, x: 250, y: 40 }], state);
  return { state, svg, root };
};

test('synthetic player and club rows cover backgrounds, ordinals, missing data and conditional prestige', () => {
  const ordinary = renderRow({ kind: 'player', key: 'synthetic-player-0', ordinal: 0, self: false, score: 1234, totalPrestige: 0, player: { name: 'Synthetic Zero', icon: null } });
  const alternating = renderRow({ kind: 'player', key: 'synthetic-player-1', ordinal: 1, self: false, score: 99, totalPrestige: 0, player: { name: 'Synthetic One', icon: null } });
  const self = renderRow({ kind: 'player', key: 'synthetic-player-self', ordinal: -1, self: true, score: 7, totalPrestige: 5, player: { name: 'Synthetic Prestige', icon: null } });
  assert.equal(ordinary.state.frames!.get(`${ordinary.root}/bg`), 1);
  assert.equal(alternating.state.frames!.get(`${alternating.root}/bg`), 2);
  assert.equal(self.state.frames!.get(`${self.root}/bg`), 0);
  assert.equal(ordinary.state.text!.get(`${ordinary.root}/order_txt`), '1');
  assert.equal(self.state.text!.get(`${self.root}/order_txt`), '-');
  assert.equal(ordinary.state.hidden!.has(`${ordinary.root}/prestige_trophies`), true);
  assert.equal(self.state.hidden!.has(`${self.root}/prestige_trophies`), false);
  assert.equal(self.state.hidden!.has(`${self.root}/trophies`), true);
  assert.equal(self.state.text!.get(`${self.root}/total_prestige_icon/amount/txt`), '5');
  for (const row of [ordinary, alternating, self]) {
    assert.equal(row.state.hidden!.has(`${row.root}/player_icon`), true, 'unresolved identity artwork is hidden');
    for (const name of ['pro_league_points', 'rank_icon', 'prestige_icon']) assert.equal(row.state.hidden!.has(`${row.root}/${name}`), true);
    assert.ok(row.svg.includes('Synthetic'));
  }

  const absentPlayer = renderRow({ kind: 'player', key: 'synthetic-player-missing', ordinal: -1, self: false, score: 0, totalPrestige: 0, player: null });
  assert.equal(absentPlayer.state.text!.get(`${absentPlayer.root}/player_name_txt`), texts[LEADERBOARD_SCENE.playerMissingTid]);
  const club = renderRow({ kind: 'club', key: 'synthetic-club', ordinal: 0, self: false, score: 456, club: { name: 'Synthetic Club', icon: null, members: 3 } });
  assert.equal(club.state.frames!.get(`${club.root}/bg`), 1);
  assert.equal(club.state.text!.get(`${club.root}/order_txt`), '1');
  assert.equal(club.state.hidden!.has(`${club.root}/icon_family_friendly`), true);
  assert.equal(club.state.text!.get(`${club.root}/member_count_txt`), '3/30');
  const absentClub = renderRow({ kind: 'club', key: 'synthetic-club-missing', ordinal: -1, self: false, score: 0, club: null });
  assert.equal(absentClub.state.text!.get(`${absentClub.root}/clan_name_txt`), texts[LEADERBOARD_SCENE.clubMissingTid]);
  assert.equal(absentClub.state.hidden!.has(`${absentClub.root}/icon_family_friendly`), true);
});

test('score offsets match the 91B9C4 synthetic replay, including float32 positions and null icon', () => {
  const fixtures = JSON.parse(readFileSync(resolve(workspace, 'research/native/leaderboards-score-oracle/native-fixtures.json'), 'utf8'));
  assert.equal(fixtures.objects.referenceString, 'literal 99');
  assert.equal(fixtures.notExecutedPaths.nativeFonts, 'not used; callbacks are measurement inputs only.');
  for (const fixture of fixtures.cases) {
    const reference = Math.fround(fixture.referenceWidthSynthetic);
    const current = Math.fround(fixture.currentWidthSynthetic);
    const delta = Math.fround(Math.fround(reference - current) * 0.5);
    const expectedIconOffset = fixture.iconPresent && (fixture.align === 0 || fixture.align === 2) ? delta : 0;
    const expectedTextOffset = fixture.iconPresent && fixture.align === 0 ? delta : 0;
    const actual = leaderboardScoreOffsets(reference, current, fixture.align, fixture.iconPresent);
    assert.deepEqual(actual, { icon: expectedIconOffset, text: expectedTextOffset }, fixture.id);
    if (fixture.iconPresent) {
      assert.equal(Math.fround(Math.fround(fixture.initialIconX) + actual.icon), Math.fround(Math.fround(fixture.initialIconX) + expectedIconOffset), `${fixture.id} icon x`);
    } else {
      assert.equal(fixture.initialIconX, null, fixture.id);
      assert.equal(actual.icon, 0, `${fixture.id} null icon has no offset`);
    }
    assert.equal(Math.fround(Math.fround(fixture.initialTextX) + actual.text), Math.fround(Math.fround(fixture.initialTextX) + expectedTextOffset), `${fixture.id} text x`);
  }
});
