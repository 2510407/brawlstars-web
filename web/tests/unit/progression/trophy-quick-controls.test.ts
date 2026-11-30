import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { TROPHY_BUILD, type TrophyWorldData } from '../../../src/ui/progression/trophy-world-data';
import { nativeTrophyQuickControls, TROPHY_QUICK_CONTROLS, type TrophyControlTarget } from '../../../src/ui/progression/trophy-quick-controls';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/trophy_world_common/ui.json', import.meta.url), 'utf8')) as NativeData;
const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/trophy_world_common/data.json', import.meta.url), 'utf8')) as TrophyWorldData;
const publishedBindings = JSON.parse(readFileSync(new URL('../../../../research/native/trophy-world-next-audit/control-bindings.json', import.meta.url), 'utf8')) as {
  controls: Array<{ export: string; exportClipId: number; buttonClipId: number; buttonPose: { matrixId: number; transform: number[] }; buttonLayers: Array<{ name: string; clipId: number; matrixId: number; transform: number[] }> }>;
};
const parentLayout = JSON.parse(readFileSync(new URL('../../../../research/native/trophy-world-next-audit/native/parent-true-layout.json', import.meta.url), 'utf8')) as {
  elfSha256: string; start: string; end: string; observation: string;
};
const targetConsumers = JSON.parse(readFileSync(new URL('../../../../research/native/trophy-world-next-audit/native/parent-target-consumers.json', import.meta.url), 'utf8')) as {
  functions: Array<{ start: string; c: string }>;
};

function assetsFor(native = new NativeUI(graph), worldData = data) {
  const state = NativeAssets.prototype.state;
  const assets = {
    trophyWorld: { native, minimap: native, data: worldData },
    state: (scene: NativeUI, name: string) => state.call({ texts: {} } as NativeAssets, scene, name),
  } as unknown as NativeAssets;
  return assets;
}

function target(milestoneIndex: number, rawkind: number, selected = false): TrophyControlTarget {
  return { rawkind, active: true, position: 0, listA: 0, listB: 0, milestoneIndex, selected };
}

function indexForOffer(offer: number, predicate: (row: TrophyWorldData['milestones'][number]) => boolean = () => true) {
  const index = data.milestones.findIndex(row => data.rewardArt[row.RewardType]?.OfferType === String(offer) && predicate(row));
  assert.notEqual(index, -1, `published Trophy World data has offer ${offer}`);
  return index;
}

function withViewport<T>(width: number, height: number, render: () => T): T {
  const host = globalThis as typeof globalThis & { innerWidth?: number; innerHeight?: number };
  const widthDescriptor = Object.getOwnPropertyDescriptor(host, 'innerWidth');
  const heightDescriptor = Object.getOwnPropertyDescriptor(host, 'innerHeight');
  Object.defineProperty(host, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(host, 'innerHeight', { configurable: true, value: height });
  try { return render(); }
  finally {
    if (widthDescriptor) Object.defineProperty(host, 'innerWidth', widthDescriptor); else Reflect.deleteProperty(host, 'innerWidth');
    if (heightDescriptor) Object.defineProperty(host, 'innerHeight', heightDescriptor); else Reflect.deleteProperty(host, 'innerHeight');
  }
}

function assertSvgReferencesResolve(svg: string) {
  const ids = new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
  for (const [, reference] of svg.matchAll(/(?:href="#|url\(#)([^"\)]+)/g)) assert.ok(ids.has(reference), `unresolved SVG reference ${reference}`);
  assert.doesNotMatch(svg, /NaN|Infinity/);
}

function assertStableIds(svg: string) {
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(ids.length, new Set(ids).size, 'SVG IDs are unique');
  assert.ok(ids.every(id => id.startsWith('trophy-quick-')), 'SVG IDs use the stable scene prefix');
}

function assertRenderedText(svg: string, path: string, value: string) {
  const marker = `data-native-path="${path}"`;
  const start = svg.indexOf(marker);
  assert.notEqual(start, -1, `native text object exists: ${path}`);
  assert.ok(svg.slice(start, start + 1200).includes(value), `${path} renders ${value}`);
}

test('renders native trophy quick controls from published graph/data with source-backed layout and reward states', () => {
  assert.equal(data.build.sha, TROPHY_BUILD.sha);
  assert.equal(graph.source.sourceSha256, data.sceneHashes.trophy_world_common);
  assert.deepEqual(graph.source.unresolved, []);
  assert.equal(publishedBindings.controls.length, 2);
  assert.match(parentLayout.observation, /Right takes S8=W\/2/);
  assert.match(parentLayout.observation, /left takesS9=W times-\.5/);
  const de7094 = targetConsumers.functions.find(fn => fn.start === '0xde7094');
  assert.ok(de7094, 'retained native target consumer DE7094 is present');
  for (const evidence of ['"starrdrop_icon"', '"credits_icon"', '"trophy_next_big_reward"', '"amount_txt"', '"splitting_star"', '"hypercharge"']) {
    assert.ok(de7094.c.includes(evidence), `DE7094 evidence includes ${evidence}`);
  }

  const native = new NativeUI(graph);
  const matrixIds = [...new Set(publishedBindings.controls.flatMap(control => [control.buttonPose.matrixId, ...control.buttonLayers.map(layer => layer.matrixId)]))];
  const authoredMatrices = new Map(matrixIds.map(id => [id, structuredClone(graph.matrices[id])]));
  for (const control of publishedBindings.controls) {
    assert.equal(graph.exports[control.export], control.exportClipId);
    const root = graph.clips[control.exportClipId]!;
    const buttonIndex = root.names.indexOf('button');
    assert.notEqual(buttonIndex, -1);
    assert.equal(root.children[buttonIndex], control.buttonClipId);
    const button = graph.clips[control.buttonClipId]!;
    for (const layer of control.buttonLayers) {
      const index = button.names.indexOf(layer.name);
      assert.notEqual(index, -1, `${control.export}/${layer.name} keeps its source name`);
      assert.equal(button.children[index], layer.clipId);
      assert.deepEqual(graph.matrices[layer.matrixId], layer.transform, `${control.export}/${layer.name} authored transform`);
    }
    assert.deepEqual(graph.matrices[control.buttonPose.matrixId], control.buttonPose.transform, `${control.export} authored pose`);
  }

  const creditsIndex = indexForOffer(38, row => Number(row.RewardCount) >= 150);
  const credits = data.milestones[creditsIndex]!;
  const splittingIndex = indexForOffer(83);
  const legendaryIndex = indexForOffer(49, row => Number(row.RewardExtraData) >= 5);
  const hyperchargeIndex = indexForOffer(47);
  const w = 1024, h = 576;
  const render = (left: TrophyControlTarget | null, right: TrophyControlTarget | null) => withViewport(w, h, () => nativeTrophyQuickControls(assetsFor(native), w, h, left, right));

  const empty = render(null, null);
  assert.doesNotMatch(empty, /data-action="trophy-quick:/);
  assert.doesNotMatch(empty, /data-native-path="trophy_quick_button_(?:left|right)/);

  const plain = render(target(creditsIndex, 1), null);
  assert.match(plain, /translate\(0 0\)/);
  assert.doesNotMatch(plain, /data-native-path="trophy_quick_button_left\/button\/(?:credits_icon|starrdrop_icon|trophy|trophy_icon|brawler_icon|brawler_icon_ph|trophy_world_icon_ph)/);
  assert.doesNotMatch(plain, /data-native-path="trophy_quick_button_left\/button\/trophy_next_big_reward/);

  for (const selected of [false, true]) {
    const svg = render(null, target(creditsIndex, 5, selected));
    assert.match(svg, new RegExp(`data-native-path="trophy_quick_button_right/button/credits_icon"`));
    assertRenderedText(svg, 'trophy_quick_button_right/button/credits_icon/amount_txt', credits.RewardCount);
    assertRenderedText(svg, 'trophy_quick_button_right/button/trophy/txt', credits.TrophyCount);
    assert.equal(svg.includes('data-native-path="trophy_quick_button_right/button/trophy_next_big_reward"'), selected);
    assert.ok(svg.includes(`translate(${w} 0)`));
    assertSvgReferencesResolve(svg);
    assertStableIds(svg);
  }

  const iconCases = [
    { milestone: hyperchargeIndex, kind: 3 },
    { milestone: legendaryIndex, kind: 3 },
    { milestone: splittingIndex, kind: 4 },
  ];
  for (const item of iconCases) {
    const row = data.milestones[item.milestone]!;
    const offer = Number(data.rewardArt[row.RewardType]?.OfferType);
    const button = graph.clips[publishedBindings.controls[1]!.buttonClipId]!;
    const icon = graph.clips[button.children[button.names.indexOf('starrdrop_icon')]]!;
    const rarity = data.containers.find(container => container.IsRarityOfferContainer.toLowerCase() === 'true' && container.Rarity === row.RewardExtraData);
    const expectedFrame = offer === 83 ? 'splitting_star' : offer === 47 ? (icon.labels.overcharge === undefined ? 'hypercharge' : 'overcharge') : rarity?.Rarity ? TROPHY_QUICK_CONTROLS.rarityLabels[Number(rarity.Rarity) - 1] : rarity?.VisualType.toLowerCase();
    assert.ok(expectedFrame && icon.labels[expectedFrame] !== undefined, `published graph has ${expectedFrame} artwork`);
    const svg = render(null, target(item.milestone, item.kind));
    assert.ok(svg.includes(`data-native-path="trophy_quick_button_right/button/starrdrop_icon"`));
    assertRenderedText(svg, 'trophy_quick_button_right/button/trophy/txt', row.TrophyCount);
    assert.ok(!TROPHY_QUICK_CONTROLS.hiddenIcons.some(name => svg.includes(`data-native-path="trophy_quick_button_right/button/${name}"`) && name !== 'starrdrop_icon' && name !== 'trophy'));
    assert.equal(svg.includes('NEXT BIG REWARD'), false);
    assertSvgReferencesResolve(svg);
    assertStableIds(svg);
  }

  const unresolvedGraph = structuredClone(graph);
  const rightButton = unresolvedGraph.clips[publishedBindings.controls[1]!.buttonClipId]!;
  const starDropId = rightButton.children[rightButton.names.indexOf('starrdrop_icon')]!;
  delete unresolvedGraph.clips[starDropId]!.labels.splitting_star;
  assert.throws(() => withViewport(w, h, () => nativeTrophyQuickControls(
    assetsFor(new NativeUI(unresolvedGraph)), w, h, null, target(splittingIndex, 4),
  )), /Trophy shortcut artwork is unresolved/);

  for (const [id, matrix] of authoredMatrices) assert.deepEqual(graph.matrices[id], matrix, `source matrix ${id} remains authored`);
});
