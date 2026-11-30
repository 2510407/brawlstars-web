import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { GameData, Mode } from '../../../src/game/core/types';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import type { BattlelogData } from '../../../src/ui/profile/native-battlelog';

const publicBytes = (path: string) => readFileSync(new URL(`../public/${path}`, new URL("../../", import.meta.url)));
const gameRows = JSON.parse(publicBytes('assets/game-data.json').toString('utf8')) as GameData;
const battlelogGraphBytes = publicBytes('assets/native/battlelog/ui.json');
const battlelogDataBytes = publicBytes('assets/native/battlelog/data.json');
const battlelogData = JSON.parse(battlelogDataBytes.toString('utf8')) as BattlelogData;
const modes: Mode[] = ['GemGrab', 'Showdown', 'Bounty', 'BrawlBall'];

function gameFixture(): GameData {
  const roster = ['shelly', 'colt', 'spike'].map(id => {
    const row = gameRows.roster.find(brawler => brawler.id === id);
    assert.ok(row, `public GameData has a ${id} roster row`);
    return row;
  });
  const maps = modes.map(mode => {
    const row = gameRows.maps.find(map => map.GameModeVariation === mode);
    assert.ok(row, `public GameData has a ${mode} map row`);
    return row;
  });
  return { build: gameRows.build, roster, maps } as unknown as GameData;
}

function assetsFixture() {
  const ui = new NativeUI(JSON.parse(publicBytes('assets/native/ui.json').toString('utf8')) as NativeData);
  return Reflect.construct(NativeAssets, [ui, ui, ui, null, {}, {}, gameFixture()]) as NativeAssets;
}

function jsonResponse(value: unknown) {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
}

test('ensureBattlelogArt acquires only the real native graph', async () => {
  const assets = assetsFixture(), originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async input => {
    const path = String(input);
    requests.push(path);
    assert.equal(path, '/assets/native/battlelog/ui.json');
    return new Response(battlelogGraphBytes, { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const native = await assets.ensureBattlelogArt();
    assert.equal(native, assets.battlelog);
    assert.equal(native.data.source.sourceSha256, assets.ui.data.source.sourceSha256);
    assert.equal(assets.battlelogData, null);
    assert.deepEqual(requests, ['/assets/native/battlelog/ui.json']);
  } finally { globalThis.fetch = originalFetch; }
});

test('concurrent ensureBattlelog calls share graph and data requests', async () => {
  const assets = assetsFixture(), originalFetch = globalThis.fetch;
  let graphCalls = 0, dataCalls = 0;
  let releaseGraph!: (response: Response) => void, releaseData!: (response: Response) => void;
  let markDataStarted!: () => void;
  const graphResponse = new Promise<Response>(resolve => { releaseGraph = resolve; });
  const dataResponse = new Promise<Response>(resolve => { releaseData = resolve; });
  const dataStarted = new Promise<void>(resolve => { markDataStarted = resolve; });
  globalThis.fetch = async input => {
    const path = String(input);
    if (path === '/assets/native/battlelog/ui.json') { graphCalls++; return graphResponse; }
    if (path === '/assets/native/battlelog/data.json') { dataCalls++; markDataStarted(); return dataResponse; }
    throw new Error(`Unexpected Battlelog request: ${path}`);
  };
  try {
    const first = assets.ensureBattlelog(), second = assets.ensureBattlelog();
    assert.equal(graphCalls, 1);
    assert.equal(dataCalls, 0);
    releaseGraph(new Response(battlelogGraphBytes, { status: 200 }));
    await dataStarted;
    assert.equal(dataCalls, 1);
    assert.ok(assets.battlelog, 'the valid graph is available while data is pending');
    assert.equal(assets.battlelogData, null, 'data is not published while its request is pending');
    releaseData(new Response(battlelogDataBytes, { status: 200 }));
    const [firstNative, secondNative] = await Promise.all([first, second]);
    assert.equal(firstNative, secondNative);
    assert.equal(firstNative, assets.battlelog);
    const publishedData = assets.battlelogData as BattlelogData | null;
    assert.ok(publishedData);
    assert.equal(publishedData.build.sha, gameRows.build.sha);
    assert.equal(graphCalls, 1);
    assert.equal(dataCalls, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test('data failures and validation errors stay unpublished and retry without reloading the graph', async () => {
  const assets = assetsFixture(), originalFetch = globalThis.fetch;
  let graphCalls = 0, dataCalls = 0;
  const wrongBuild = structuredClone(battlelogData);
  wrongBuild.build.sha = 'wrong-build';
  const wrongIcon = structuredClone(battlelogData);
  wrongIcon.modes.GemGrab.GameModeIconName = 'missing_battlelog_icon';
  const missingPortrait = structuredClone(battlelogData);
  delete missingPortrait.portraits.spike;
  const responses = [
    () => new Response('temporarily unavailable', { status: 503 }),
    () => jsonResponse(wrongBuild),
    () => jsonResponse(wrongIcon),
    () => jsonResponse(missingPortrait),
    () => new Response(battlelogDataBytes, { status: 200 }),
  ];
  globalThis.fetch = async input => {
    const path = String(input);
    if (path === '/assets/native/battlelog/ui.json') {
      graphCalls++;
      return new Response(battlelogGraphBytes, { status: 200 });
    }
    if (path === '/assets/native/battlelog/data.json') {
      dataCalls++;
      const next = responses.shift();
      assert.ok(next, 'only the expected data retries are requested');
      return next();
    }
    throw new Error(`Unexpected Battlelog request: ${path}`);
  };
  try {
    await assert.rejects(assets.ensureBattlelog(), /HTTP 503/);
    assert.ok(assets.battlelog, 'the valid graph is retained after an HTTP data failure');
    assert.equal(assets.battlelogData, null);

    await assert.rejects(assets.ensureBattlelog(), /different APK build/);
    assert.equal(assets.battlelogData, null, 'a build mismatch is not published');

    await assert.rejects(assets.ensureBattlelog(), /mode icon is unresolved: GemGrab/);
    assert.equal(assets.battlelogData, null, 'an unresolved graph icon is not published');

    await assert.rejects(assets.ensureBattlelog(), /portrait is unresolved: spike/);
    assert.equal(assets.battlelogData, null, 'a missing roster portrait is not published');

    const native = await assets.ensureBattlelog();
    assert.equal(native, assets.battlelog);
    const publishedData = assets.battlelogData as BattlelogData | null;
    assert.ok(publishedData);
    assert.equal(publishedData.build.sha, gameRows.build.sha);
    assert.equal(graphCalls, 1, 'all data retries reuse the valid graph');
    assert.equal(dataCalls, 5);
    assert.equal(responses.length, 0);
    assert.equal(await assets.ensureBattlelogArt(), native);
    assert.equal(graphCalls, 1);
  } finally { globalThis.fetch = originalFetch; }
});
