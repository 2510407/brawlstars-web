import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { GameData, Mode } from '../../../src/game/core/types';
import { createFriendlyRoom, setFriendlyMap } from '../../../src/platform/social/friendly-room';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { nativeFriendly, FRIENDLY_BUILD, validateFriendlyGraph } from '../../../src/ui/social/native-friendly';
import { NativeAssets } from '../../../src/ui/shell/native-assets';

const read = (url: URL) => readFileSync(url, 'utf8');
const publishedBytes = read(new URL('../../../public/assets/native/friendly/ui.json', import.meta.url));
const published = JSON.parse(publishedBytes) as NativeData;
const prepared = JSON.parse(read(new URL('../../../../research/native/friendly-assets/native/friendly/ui.json', import.meta.url))) as NativeData;
const packageManifest = JSON.parse(read(new URL('../../../../research/native/friendly-assets/manifest.json', import.meta.url))) as {
  source: { uiSceneSha256: string; exportId: number };
  counts: { exports: number; clips: number; shapes: number; textFields: number; atlases: number; rasters: number };
  packageFileHashes: Record<string, { sha256: string }>;
};
const publication = JSON.parse(read(new URL('../../../../research/native/friendly-assets/web-publication.json', import.meta.url))) as {
  status: string; sourceSha256: string; graphSha256: string; references: number;
};
const uiData = JSON.parse(read(new URL('../../../public/assets/native/ui.json', import.meta.url))) as NativeData;
const battlelogData = JSON.parse(read(new URL('../../../public/assets/native/battlelog/ui.json', import.meta.url))) as NativeData;
const game = JSON.parse(read(new URL('../../../public/assets/game-data.json', import.meta.url))) as GameData;
const texts = JSON.parse(read(new URL('../../../public/assets/native/texts.json', import.meta.url))) as Record<string, string>;
const emblems = JSON.parse(read(new URL('../../../public/assets/brawler-ui/manifest.json', import.meta.url))) as NativeAssets['emblems'];

const EXPECTED_PUBLISHED_SHA256 = '7458ab491edcfb6ace6a98627401ea0978673796e1a13435e99742db35464920';
const MODES: readonly Mode[] = ['GemGrab', 'Showdown', 'Bounty', 'BrawlBall'];
const MODE_ICONS = {
  GemGrab: 'event_icon_gemgrab',
  Showdown: 'event_icon_survival',
  Bounty: 'event_icon_wanted',
  BrawlBall: 'event_icon_brawlball',
} satisfies Record<Mode, string>;

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function stripAssetPaths(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripAssetPaths);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => key !== 'path')
      .map(([key, entry]) => [key, stripAssetPaths(entry)]));
  }
  return value;
}

function nativeReferences(graph: NativeData) {
  const paths = new Set<string>();
  for (const texture of Object.values(graph.textures)) paths.add(texture.path);
  for (const sprite of Object.values(graph.sprites ?? {})) {
    if (sprite.path) paths.add(sprite.path);
    for (const tile of sprite.tiles ?? []) paths.add(tile.path);
    const workTiles = (sprite as typeof sprite & { workTiles?: { path: string }[] }).workTiles ?? [];
    for (const tile of workTiles) paths.add(tile.path);
  }
  return paths;
}

function assetsForRendering(): NativeAssets {
  return Object.assign(Object.create(NativeAssets.prototype) as NativeAssets, {
    ui: new NativeUI(uiData),
    friendly: new NativeUI(published),
    battlelog: new NativeUI(battlelogData),
    texts,
    emblems,
  });
}

function withViewport<T>(width: number, height: number, render: () => T): T {
  const host = globalThis as typeof globalThis & { innerWidth?: number; innerHeight?: number };
  const priorWidth = Object.getOwnPropertyDescriptor(host, 'innerWidth');
  const priorHeight = Object.getOwnPropertyDescriptor(host, 'innerHeight');
  Object.defineProperty(host, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(host, 'innerHeight', { configurable: true, value: height });
  try { return render(); }
  finally {
    if (priorWidth) Object.defineProperty(host, 'innerWidth', priorWidth);
    else Reflect.deleteProperty(host, 'innerWidth');
    if (priorHeight) Object.defineProperty(host, 'innerHeight', priorHeight);
    else Reflect.deleteProperty(host, 'innerHeight');
  }
}

function countSlots(svg: string, family: 'ftvst' | 'survi') {
  return [...svg.matchAll(new RegExp(`data-native-path="gameroom_party_mode/${family}_member_\\d+"`, 'g'))].length;
}

test('published and prepared Friendly NativeData differ only in rebased asset URLs', () => {
  const publishedHash = hash(publishedBytes);
  assert.equal(publishedHash, EXPECTED_PUBLISHED_SHA256);
  assert.equal(publication.status, 'published');
  assert.equal(publication.graphSha256, publishedHash);
  assert.equal(publication.references, 66);
  assert.equal(packageManifest.packageFileHashes['native/friendly/ui.json']?.sha256,
    hash(read(new URL('../../../../research/native/friendly-assets/native/friendly/ui.json', import.meta.url))));

  for (const graph of [prepared, published]) {
    assert.equal(graph.source.sourceSha256, FRIENDLY_BUILD.sourceSha256);
    assert.deepEqual(graph.source.unresolved, []);
    assert.deepEqual(graph.exports, { gameroom_party_mode: 29713 });
    assert.equal(Object.keys(graph.clips).length, 60);
    assert.equal(Object.keys(graph.shapes).length, 56);
    assert.equal(Object.keys(graph.textures).length, 10);
    assert.equal(nativeReferences(graph).size, 66);
    assert.equal(validateFriendlyGraph(graph).data.exports.gameroom_party_mode, 29713);
  }

  assert.equal(packageManifest.source.uiSceneSha256, FRIENDLY_BUILD.sourceSha256);
  assert.equal(packageManifest.source.exportId, 29713);
  assert.deepEqual(packageManifest.counts, {
    exports: 1, clips: 60, shapes: 56, textFields: 15, atlases: 10, rasters: 56, tidsInGraph: [],
  });
  assert.deepEqual(stripAssetPaths(prepared), stripAssetPaths(published),
    'frames, child names, shapes, matrices and colours stay identical after URL rebasing');
});

test('Friendly graph validation rejects source and required-binding drift', () => {
  const wrongSource = structuredClone(published);
  wrongSource.source.sourceSha256 = '0'.repeat(64);
  assert.throws(() => validateFriendlyGraph(wrongSource), /source build does not match/);

  const missingSlot = structuredClone(published);
  const root = missingSlot.clips[FRIENDLY_BUILD.exportId]!;
  root.names = root.names.filter(name => name !== 'ftvst_member_6');
  assert.throws(() => validateFriendlyGraph(missingSlot), /binding missing: ftvst_member_6/);
});

test('native Friendly render selects source slots, mode icons and TID text without changing the profile', () => {
  assert.equal(texts.TID_PARTY_MODE_TITLE, 'FRIENDLY BATTLE');
  assert.ok(emblems.shelly?.emblem, 'owner uses a real published Brawler emblem');
  const assets = assetsForRendering();
  const store = new ProfileStore();
  const gemMap = game.maps.find(arena => arena.GameModeVariation === 'GemGrab');
  assert.ok(gemMap, 'source catalogue includes a Gem Grab map');
  store.value.name = 'Local Pilot';
  store.value.selected = 'shelly';
  store.value.arena = gemMap.Name;
  store.value.trophies = { shelly: 42 };
  const profileBefore = structuredClone(store.value);

  for (const viewport of [{ width: 1280, height: 720 }, { width: 844, height: 390 }]) {
    withViewport(viewport.width, viewport.height, () => {
      for (const mode of MODES) {
        const arena = game.maps.find(candidate => candidate.GameModeVariation === mode);
        assert.ok(arena, `source catalogue includes a ${mode} map`);
        const room = setFriendlyMap(createFriendlyRoom(game, store.value), game, arena.Name);
        const svg = nativeFriendly(assets, store, game, room);
        const family = mode === 'Showdown' ? 'survi' : 'ftvst';
        const slotCount = mode === 'Showdown' ? 10 : 6;
        assert.equal(countSlots(svg, family), slotCount, `${viewport.width}x${viewport.height} ${mode} slot count`);
        assert.ok(svg.includes(`data-native-path="${MODE_ICONS[mode]}"`), `${mode} uses its real battlelog icon`);
        for (const otherMode of MODES.filter(candidate => candidate !== mode)) {
          assert.equal(svg.includes(`data-native-path="${MODE_ICONS[otherMode]}"`), false, `${mode} does not show ${otherMode}'s icon`);
        }
        assert.ok(svg.includes(texts.TID_PARTY_MODE_TITLE), `${mode} title resolves its selected TID`);
        const roomRoot = published.clips[FRIENDLY_BUILD.exportId]!;
        const versusIndex = roomRoot.names.indexOf('panel_versus');
        assert.notEqual(versusIndex, -1, 'source root exposes versus localization panel');
        const versus = published.clips[roomRoot.children[versusIndex]]!;
        assert.ok(versus.names.includes('eng') && versus.names.includes('cns'), 'source graph has separate English and Chinese variants');
        assert.equal(svg.includes('data-native-path="gameroom_party_mode/panel_versus/cns"'), false, 'Chinese versus art stays masked');
        assert.equal(svg.includes('data-native-path="gameroom_party_mode/title_competitive_party_mode"'), false);
        assert.ok(svg.includes(emblems.shelly!.emblem.path), 'owner portrait uses the real Shelly emblem');
        assert.doesNotMatch(svg, /NaN|Infinity/);
      }
    });
  }
  assert.deepEqual(store.value, profileBefore, 'rendering never writes room state into the profile');
});
