import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { BrawlerInfo, type BrawlerInfoData } from '../../../src/ui/collection/brawler-info';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import type { GameData } from '../../../src/game/core/types';
import type { BrawlerEmblems } from '../../../src/ui/shell/native-assets';
import { HERO_RIGHT_HUD_BUILD } from '../../../src/ui/collection/hero-right-hud-build';

const GAME = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const TEXTS = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8')) as Record<string, string>;
const INFO_BYTES = readFileSync(new URL('../../../public/assets/brawler-info.json', import.meta.url));
const INFO = JSON.parse(INFO_BYTES.toString('utf8')) as BrawlerInfoData;
const EMBLEMS = JSON.parse(readFileSync(new URL('../../../public/assets/brawler-ui/manifest.json', import.meta.url), 'utf8')) as BrawlerEmblems;
const UI_SOURCE_SHA = '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812';
const FULL_UI = JSON.parse(readFileSync(new URL('../../../public/assets/native/ui.json', import.meta.url), 'utf8')) as NativeData;
const RIGHT_BYTES = readFileSync(new URL('../public' + HERO_RIGHT_HUD_BUILD.graph.path, new URL("../../", import.meta.url)));

function graph() {
  return new NativeUI({
    source: { sourceSha256: UI_SOURCE_SHA, unresolved: [] },
    exports: {}, clips: {}, shapes: {}, texts: {}, modifiers: {}, matrices: [], colors: [], textures: {},
  } as unknown as NativeData);
}

function assetsFixture() {
  const ui = new NativeUI(FULL_UI);
  return Reflect.construct(NativeAssets, [ui, ui, ui, null, TEXTS, EMBLEMS, GAME]) as NativeAssets;
}

function brawler(id: string) {
  const found = GAME.roster.find(row => row.id === id);
  assert.ok(found, `fixture roster is missing ${id}`);
  return found;
}

function stubNativeLoad(load: (name?: string) => Promise<NativeUI>) {
  const original = NativeUI.load;
  NativeUI.load = load;
  return () => { NativeUI.load = original; };
}

function stubFetch(fetcher: typeof fetch) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => String(input) === HERO_RIGHT_HUD_BUILD.graph.path
    ? new Response(RIGHT_BYTES) : fetcher(input, init);
  return () => { globalThis.fetch = original; };
}

test('brawler detail acquisition coalesces and waits for both graph and verified data', async () => {
  const assets = assetsFixture();
  let graphCalls = 0, fetchCalls = 0;
  let releaseGraph!: (value: NativeUI) => void;
  let releaseData!: (value: Response) => void;
  const graphResponse = new Promise<NativeUI>(resolve => { releaseGraph = resolve; });
  const dataResponse = new Promise<Response>(resolve => { releaseData = resolve; });
  const restoreLoad = stubNativeLoad(async name => {
    assert.equal(name, 'brawler_info');
    graphCalls++;
    return graphResponse;
  });
  const restoreFetch = stubFetch(async input => {
    assert.equal(String(input), '/assets/brawler-info.json');
    fetchCalls++;
    return dataResponse;
  });

  try {
    assert.equal(assets.game, GAME);
    assert.throws(() => assets.info, /has not been prepared/);
    assert.equal(fetchCalls, 0);

    let firstSettled = false;
    const first = assets.ensureBrawlerDetails().then(value => { firstSettled = true; return value; });
    const second = assets.ensureBrawlerDetails();
    assert.equal(graphCalls, 1);
    assert.equal(fetchCalls, 1);
    await Promise.resolve();
    assert.equal(firstSettled, false);

    releaseGraph(graph());
    await Promise.resolve();
    assert.equal(firstSettled, false, 'detail readiness must wait for the data response as well as the graph');
    assert.throws(() => assets.info, /has not been prepared/);

    releaseData(new Response(INFO_BYTES, { status: 200, headers: { 'content-type': 'application/json' } }));
    const [firstGraph, secondGraph] = await Promise.all([first, second]);
    assert.equal(firstGraph, secondGraph);
    assert.equal(firstGraph, assets.brawlerDetails);
    assert.equal(assets.info.game, GAME);
    assert.equal(assets.heroRightUI.data.exports[HERO_RIGHT_HUD_BUILD.root], HERO_RIGHT_HUD_BUILD.rootId);
    assert.equal(assets.heroRightUI.data.source.sourceSha256, HERO_RIGHT_HUD_BUILD.sourceSha256);
    assert.equal(graphCalls, 1);
    assert.equal(fetchCalls, 1);

    const expected = new BrawlerInfo(GAME, INFO, TEXTS);
    for (const id of ['shelly', 'willow', 'gigi', 'wendy', 'frogwizard']) {
      const actualSummary = assets.info.summary(brawler(id));
      assert.deepEqual(actualSummary, expected.summary(brawler(id)), `${id} summary changed`);
      assert.equal(assets.info.speed(brawler(id)), expected.speed(brawler(id)), `${id} speed changed`);
      for (const isSuper of [false, true]) {
        assert.equal(assets.info.description(brawler(id), isSuper), expected.description(brawler(id), isSuper), `${id} description changed`);
        assert.deepEqual(assets.info.details(brawler(id), isSuper), expected.details(brawler(id), isSuper), `${id} detail rows changed`);
      }
    }
    assert.deepEqual(assets.info.summary(brawler('shelly')), { health: '3900', attack: '5 x 340', superName: 'SUPER SHELL' });
    assert.deepEqual(assets.info.details(brawler('frogwizard'), true), [
      { label: 'Damage', value: '1500' }, { label: 'Critical Damage', value: '1950' },
      { label: 'Uses', value: '3' }, { label: 'Range', value: 'NORMAL' },
    ]);
    assert.deepEqual([...assets.info.unresolved], [...expected.unresolved]);
  } finally {
    restoreFetch();
    restoreLoad();
  }
});

test('detail readiness still waits for the native graph after information data is ready', async () => {
  const assets = assetsFixture();
  let graphCalls = 0, fetchCalls = 0, settled = false;
  let releaseGraph!: (value: NativeUI) => void;
  const graphResponse = new Promise<NativeUI>(resolve => { releaseGraph = resolve; });
  const restoreLoad = stubNativeLoad(async name => {
    assert.equal(name, 'brawler_info');
    graphCalls++;
    return graphResponse;
  });
  const restoreFetch = stubFetch(async input => {
    assert.equal(String(input), '/assets/brawler-info.json');
    fetchCalls++;
    return new Response(INFO_BYTES, { status: 200 });
  });

  try {
    const pending = assets.ensureBrawlerDetails().then(value => { settled = true; return value; });
    let informationReady = false;
    const deadline = performance.now() + 5000;
    while (performance.now() < deadline) {
      try { void assets.info; informationReady = true; break; }
      catch { await new Promise<void>(resolve => setTimeout(resolve, 10)); }
    }
    assert.equal(informationReady, true, 'the real catalogue should finish loading while the graph is held');
    assert.equal(fetchCalls, 1);
    assert.equal(graphCalls, 1);
    assert.equal(settled, false, 'detail readiness must also wait for the native graph');

    releaseGraph(graph());
    assert.equal(await pending, assets.brawlerDetails);
    assert.equal(settled, true);
  } finally {
    restoreFetch();
    restoreLoad();
  }
});

test('a failed lazy data response is not published and a later detail request retries', async () => {
  const assets = assetsFixture();
  let graphCalls = 0, fetchCalls = 0;
  const restoreLoad = stubNativeLoad(async name => {
    assert.equal(name, 'brawler_info');
    graphCalls++;
    return graph();
  });
  const restoreFetch = stubFetch(async input => {
    assert.equal(String(input), '/assets/brawler-info.json');
    fetchCalls++;
    return fetchCalls === 1
      ? new Response('temporarily unavailable', { status: 503 })
      : new Response(INFO_BYTES, { status: 200 });
  });

  try {
    assert.throws(() => assets.info, /has not been prepared/);
    await assert.rejects(assets.ensureBrawlerDetails(), /HTTP 503/);
    assert.equal(assets.brawlerDetails, null);
    assert.throws(() => assets.info, /has not been prepared/);

    const loaded = await assets.ensureBrawlerDetails();
    assert.equal(loaded, assets.brawlerDetails);
    assert.equal(assets.info.summary(brawler('shelly')).attack, '5 x 340');
    assert.equal(fetchCalls, 2);
    assert.equal(graphCalls, 2);
  } finally {
    restoreFetch();
    restoreLoad();
  }
});

test('a catalogue with a mismatched pinned SHA is rejected before publishing info', async () => {
  const assets = assetsFixture();
  let graphCalls = 0, fetchCalls = 0;
  const restoreLoad = stubNativeLoad(async name => {
    assert.equal(name, 'brawler_info');
    graphCalls++;
    return graph();
  });
  const restoreFetch = stubFetch(async input => {
    assert.equal(String(input), '/assets/brawler-info.json');
    fetchCalls++;
    return fetchCalls === 1
      ? new Response(Buffer.concat([INFO_BYTES, Buffer.from(' ')]), { status: 200 })
      : new Response(INFO_BYTES, { status: 200 });
  });

  try {
    await assert.rejects(assets.ensureBrawlerDetails(), /identity changed/);
    assert.equal(assets.brawlerDetails, null);
    assert.throws(() => assets.info, /has not been prepared/);

    await assets.ensureBrawlerDetails();
    assert.equal(assets.info.summary(brawler('shelly')).attack, '5 x 340');
    assert.equal(fetchCalls, 2);
    assert.equal(graphCalls, 2);
  } finally {
    restoreFetch();
    restoreLoad();
  }
});
