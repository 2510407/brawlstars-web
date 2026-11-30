import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { BrawlerData } from '../../../src/game/core/types';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { nativeBrawlerCard } from '../../../src/ui/core/native-screens';

interface MilestoneOracle {
  status: string;
  target: { elfSha256: string };
  fixtureSource: {
    rowCount: number;
    fixtureRows: { name: string; index: number; boundary: number }[];
  };
  cases: { progress: number; actualIndex: number; expectedIndex: number; returnPC: string }[];
  limits: { returnPC: string };
}

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/current_collection/ui.json', import.meta.url), 'utf8')) as NativeData;
const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/brawler-selector-audit/current-owner/trophy-card/milestone-oracle.json', import.meta.url), 'utf8')) as MilestoneOracle;
const graphBefore = JSON.stringify(graph);
const native = new NativeUI(graph);
const assets = {
  brawlerSelector: native,
  state: NativeAssets.prototype.state,
  texts: {},
} as unknown as NativeAssets;
const brawler: BrawlerData = {
  id: 'shelly', name: 'Shelly', model: 'shelly', character: {}, weapon: {}, super: {},
  projectile: {}, superProjectile: {}, rarityIndex: 0, order: 0,
};
const scorePath = 'brawler_list/score_container';
const scoreEntry = native.describe('brawler_list', 16).find(entry => entry.path === scorePath)!;
const scoreClip = graph.clips[scoreEntry.id];
const milestoneRows = oracle.fixtureSource.fixtureRows;

function oracleIndex(trophies: number) {
  return milestoneRows.reduce((index, row) => row.boundary <= trophies ? row.index : index, -1);
}

function hasNativePath(svg: string, path: string) {
  return svg.includes(`data-native-path="${path}"`);
}

function textAtPath(svg: string, path: string): string | null {
  const start = svg.indexOf(`data-native-path="${path}"`);
  if (start < 0) return null;
  const end = svg.indexOf('</g>', start);
  const element = svg.slice(start, end < 0 ? undefined : end);
  return [...element.matchAll(/<tspan\b[^>]*>(.*?)<\/tspan>/gs)].map(match => match[1]).join('');
}

function svgGroupAtPath(svg: string, path: string) {
  const start = svg.indexOf(`<g data-native-path="${path}">`);
  assert.notEqual(start, -1, `rendered source path ${path}`);
  const tags = /<\/?g\b[^>]*>/g;
  tags.lastIndex = start;
  let depth = 0;
  for (let match = tags.exec(svg); match; match = tags.exec(svg)) {
    depth += match[0].startsWith('</g') ? -1 : 1;
    if (depth === 0) return svg.slice(start, tags.lastIndex);
  }
  assert.fail(`unterminated SVG group for ${path}`);
}

function normalizeRenderIds(svg: string) {
  return svg.replace(/sc-\d+-/g, 'sc-render-').replace(/slice-\d+/g, 'slice-N').replace(/mask-\d+/g, 'mask-N');
}

function sourceFrameChildren(svg: string, frame: number) {
  const clip = scoreClip;
  const expectedIndices = new Set(clip.frames[frame].map(([childIndex]) => childIndex));
  const actualIndices = clip.children.map((_, childIndex) => childIndex).filter(childIndex => {
    const name = clip.names[childIndex] || `@${childIndex}`;
    return hasNativePath(svg, `${scorePath}/${name}`);
  });
  assert.deepEqual(actualIndices, clip.children.map((_, childIndex) => childIndex).filter(childIndex => expectedIndices.has(childIndex)), `score-container art frame ${frame}`);
}

test('nativeBrawlerCard emits the seven source emblem frames, correct progress tracks and oracle-index tier text', () => {
  assert.equal(oracle.status, 'passed-bounded-milestone-lookup');
  assert.equal(oracle.fixtureSource.rowCount, 54);
  assert.equal(oracle.target.elfSha256, 'ec549efe54b89a06c11a11e48f89bae109c954aa4871aad8611d5a850102ca74');
  assert.ok(oracle.cases.length >= 164);
  assert.ok(oracle.cases.every(item => item.actualIndex === item.expectedIndex && item.returnPC === oracle.limits.returnPC));
  assert.equal(scoreClip.frames.length, 7);
  assert.deepEqual(scoreClip.labels, { wood: 0, bronze: 1, silver: 2, gold: 3, prestige1: 4, prestige2: 5, prestige3: 6 });

  const trophiesToCheck = [249, 250, 500, 750, 1000, 1250, 1750, 2000, 3000, 4000, 51000, 52000];
  const observedFrames = new Set<number>();
  for (const trophies of trophiesToCheck) {
    const store = new ProfileStore();
    store.value.trophies[brawler.id] = trophies;
    const storeBefore = JSON.stringify(store);
    const index = oracleIndex(trophies);
    const expectedEmblemFrame = Math.min(scoreClip.frames.length - 1, Math.max(0, index + 1));
    const progress = trophies % 1000;
    const expectedProgressFrame = Math.trunc(progress * 99 / 1000);
    const svg = nativeBrawlerCard(assets, brawler, store, 'data:image/png;base64,AA==', 'nita');
    observedFrames.add(expectedEmblemFrame);

    sourceFrameChildren(svg, expectedEmblemFrame);
    assert.ok(hasNativePath(svg, scorePath), `${trophies}: score container root`);
    assert.equal(hasNativePath(svg, `${scorePath}/progress_bar`), expectedEmblemFrame < 4, `${trophies}: normal track visibility`);
    assert.equal(hasNativePath(svg, `${scorePath}/progress_bar_prestige`), expectedEmblemFrame >= 4, `${trophies}: Prestige track visibility`);
    assert.equal(textAtPath(svg, `${scorePath}/tropycount/progress_txt`), String(progress), `${trophies}: progress text`);

    const expectedCount = index - 2;
    const tierTextPath = `${scorePath}/tier/txt`;
    if (expectedEmblemFrame < 4) assert.equal(textAtPath(svg, tierTextPath), null, `${trophies}: tier text hidden on normal frame`);
    else assert.equal(textAtPath(svg, tierTextPath), String(expectedCount), `${trophies}: tier text from oracle Index`);

    const trackName = expectedEmblemFrame < 4 ? 'progress_bar' : 'progress_bar_prestige';
    const trackPath = `${scorePath}/${trackName}`;
    const trackEntry = native.describe('brawler_list', 16).find(entry => entry.path === trackPath)!;
    const trackClip = graph.clips[trackEntry.id];
    assert.equal(trackClip.frames.length, 100, `${trackName}: source frame count`);
    assert.ok(hasNativePath(svg, `${trackPath}/@5`), `${trackName}: source progress-art path`);
    const expectedState = assets.state(native, 'brawler_list');
    expectedState.frames.set('brawler_list', 'unlocked');
    expectedState.frames.set(scorePath, expectedEmblemFrame);
    expectedState.frames.set(`${scorePath}/progress_bar`, expectedProgressFrame);
    expectedState.frames.set(`${scorePath}/progress_bar_prestige`, expectedProgressFrame);
    expectedState.text.set(`${scorePath}/tropycount/progress_txt`, String(progress));
    expectedState.text.set(tierTextPath, String(expectedCount));
    const expectedSvg = native.render(512, 512, [{ name: 'brawler_list', x: 99, y: 68.25 }], expectedState);
    assert.equal(normalizeRenderIds(svgGroupAtPath(svg, scorePath)), normalizeRenderIds(svgGroupAtPath(expectedSvg, scorePath)), `${trophies}: source-rendered score art`);

    assert.equal(JSON.stringify(store), storeBefore, `${trophies}: whole ProfileStore remains unchanged`);
    assert.equal(JSON.stringify(graph), graphBefore, `${trophies}: published NativeUI graph remains unchanged`);
  }
  assert.deepEqual([...observedFrames].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(oracleIndex(3000), 5);
  assert.equal(oracleIndex(4000), 6);
  assert.equal(oracleIndex(51000), 53);
  assert.equal(oracleIndex(52000), 53, 'the final Index remains capped above the last 51000 threshold');
});
