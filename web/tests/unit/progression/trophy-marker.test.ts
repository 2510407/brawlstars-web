import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { selectTrophyPeakSegment, trophyPeakGeometry } from '../../../src/ui/progression/trophy-marker';
import type { TrophyPart, TrophyWorldData } from '../../../src/ui/progression/trophy-world-data';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/trophy_world_common/data.json', import.meta.url), 'utf8')) as TrophyWorldData;
const review = JSON.parse(readFileSync(new URL('../../../../research/native/trophy-world-marker/independent-review.json', import.meta.url), 'utf8').replace(/^\uFEFF/, '')) as {
  recomputedExamples: { trophies: number; milestone: string; slotName: string; rangeInclusive: [number, number]; selectedFrame: number; binary32RoundedPoint: [number, number] }[];
  runtimeParityVerified: boolean;
};
const graphs = new Map<string, NativeUI>();

function graphFor(source: string): NativeUI {
  let graph = graphs.get(source);
  if (!graph) {
    const nativeData = JSON.parse(readFileSync(new URL(`../public/assets/native/${source}/ui.json`, new URL("../../", import.meta.url)), 'utf8')) as NativeData;
    graph = new NativeUI(nativeData);
    graphs.set(source, graph);
  }
  return graph;
}

function matrixPoint(matrix: NativeData['matrices'][number], x: number, y: number): [number, number] {
  return [Math.fround(matrix[0] * x + matrix[2] * y + matrix[4]), Math.fround(matrix[1] * x + matrix[3] * y + matrix[5])];
}

function partFor(index: number): TrophyPart {
  const part = data.parts.find(candidate => candidate.milestones.some(slot => slot.index === index));
  assert.ok(part, `source part for milestone ${index}`);
  return part;
}

test('native review samples select their own milestone intervals and graph-authored frame 99 point', () => {
  assert.equal(review.runtimeParityVerified, false);
  assert.deepEqual(review.recomputedExamples.map(({ trophies, milestone, slotName, rangeInclusive, selectedFrame }) => ({ trophies, milestone, slotName, rangeInclusive, selectedFrame })), [
    { trophies: 30, milestone: 'TM_5', slotName: 'part_5', rangeInclusive: [20, 30], selectedFrame: 99 },
    { trophies: 75, milestone: 'TM_10', slotName: 'part_10', rangeInclusive: [65, 75], selectedFrame: 99 },
    { trophies: 105, milestone: 'TM_15', slotName: 'part_15', rangeInclusive: [100, 105], selectedFrame: 99 },
  ]);

  for (const example of review.recomputedExamples) {
    const row = data.milestones.find(candidate => candidate.Name === example.milestone);
    assert.ok(row, example.milestone);
    const peak = Number(row.TrophyCount);
    assert.equal(peak, example.trophies);
    const segment = selectTrophyPeakSegment(data, peak);
    assert.ok(segment);
    assert.equal(segment.slot.name, example.slotName);
    assert.deepEqual([segment.start, segment.end], example.rangeInclusive);
    const geometry = trophyPeakGeometry(graphFor(segment.part.source), segment);
    assert.equal(geometry.resolved, true);
    if (!geometry.resolved) continue;
    assert.equal(geometry.frame, example.selectedFrame);
    const graph = graphFor(segment.part.source), rootId = graph.data.exports[segment.part.export], root = graph.data.clips[rootId];
    assert.ok(root);
    const slotNameIndex = root.names.indexOf(segment.slot.name);
    assert.ok(slotNameIndex >= 0);
    const slotElement = root.frames[0]?.find(([childIndex]) => childIndex === slotNameIndex);
    assert.ok(slotElement);
    const matrix = graph.data.matrices[slotElement[1]];
    assert.ok(matrix);
    const [localX, localY] = example.binary32RoundedPoint;
    const expectedX = Math.fround(segment.part.originX + Math.fround(matrix[0] * localX + matrix[2] * localY + matrix[4]));
    const expectedY = Math.fround(matrix[1] * localX + matrix[3] * localY + matrix[5]);
    assert.ok(Math.abs((geometry.x - expectedX)) < 0.0001);
    assert.ok(Math.abs(geometry.y - expectedY) < 0.0001);
    assert.ok(Number.isFinite(geometry.x) && Number.isFinite(geometry.y));
  }
});

test('peak boundaries stay on the preceding bar; marker input is the peak value', () => {
  const currentCount = 15;
  const highestCount = 30;
  const currentSegment = selectTrophyPeakSegment(data, currentCount);
  const peakSegment = selectTrophyPeakSegment(data, highestCount);
  assert.equal(currentSegment?.slot.index, 3);
  assert.equal(peakSegment?.slot.index, 5);
  assert.equal(selectTrophyPeakSegment(data, 20)?.slot.index, 4);
  assert.equal(selectTrophyPeakSegment(data, 30)?.slot.index, 5);
  assert.equal(selectTrophyPeakSegment(data, null), null);
});

test('all source rows across 45 parts select by Index/TrophyCount and yield finite geometry', () => {
  assert.equal(data.parts.length, 45);
  assert.equal(data.parts.flatMap(part => part.milestones).length, 771);
  let previousCount = -1;
  for (const part of data.parts) {
    for (const slot of part.milestones) {
      const row = data.milestones[slot.index];
      assert.ok(row, `missing milestone row ${slot.index}`);
      assert.equal(Number(row.Index), slot.index);
      const peak = Number(row.TrophyCount);
      assert.ok(Number.isSafeInteger(peak) && peak > previousCount, `TrophyCount order at Index ${slot.index}`);
      previousCount = peak;
      const selected = selectTrophyPeakSegment(data, peak);
      assert.ok(selected, `no segment for Index ${slot.index}`);
      assert.equal(selected.slot.index, slot.index, `selected Index at TrophyCount ${peak}`);
      assert.equal(selected.part.name, part.name);
      const geometry = trophyPeakGeometry(graphFor(part.source), selected);
      assert.equal(geometry.resolved, true, `unresolved geometry for ${part.name}/${slot.name}`);
      if (geometry.resolved) assert.ok(Number.isFinite(geometry.x) && Number.isFinite(geometry.y), `${part.name}/${slot.name}`);
    }
  }
  assert.equal(previousCount, Number(data.milestones.at(-1)?.TrophyCount));
});

test('zero peak with slot 0 and no max child keeps the native zero point', () => {
  const part = partFor(0), slot = part.milestones.find(candidate => candidate.index === 0);
  assert.ok(slot);
  const graph = graphFor(part.source), rootId = graph.data.exports[part.export], root = graph.data.clips[rootId];
  assert.ok(root);
  const slotNameIndex = root.names.indexOf(slot.name);
  assert.ok(slotNameIndex >= 0);
  const slotElement = root.frames[0]?.find(([childIndex]) => childIndex === slotNameIndex);
  assert.ok(slotElement);
  const slotClip = graph.data.clips[root.children[slotNameIndex]];
  assert.ok(slotClip);
  assert.equal(slotClip.names.includes('max'), false);
  const slotMatrix = graph.data.matrices[slotElement[1]];
  assert.ok(slotMatrix);

  const selected = selectTrophyPeakSegment(data, 0);
  assert.ok(selected);
  assert.equal(selected.slot.index, 0);
  const geometry = trophyPeakGeometry(graph, selected);
  assert.deepEqual(geometry, { resolved: true, x: Math.fround(part.originX + Math.fround(slotMatrix[4])), y: Math.fround(slotMatrix[5]), frame: null, positionSource: 'missing-optional-clip' });
});

test('a fresh indicator uses frame-zero placement or its proven initial origin', () => {
  const part = partFor(1), slot = part.milestones.find(candidate => candidate.index === 1);
  assert.ok(slot);
  const graph = graphFor(part.source), rootId = graph.data.exports[part.export], root = graph.data.clips[rootId];
  assert.ok(root);
  const slotNameIndex = root.names.indexOf(slot.name);
  assert.ok(slotNameIndex >= 0);
  const slotElement = root.frames[0]?.find(([childIndex]) => childIndex === slotNameIndex);
  assert.ok(slotElement);
  const slotClip = graph.data.clips[root.children[slotNameIndex]];
  assert.ok(slotClip);
  const maxNameIndex = slotClip.names.indexOf('max');
  assert.ok(maxNameIndex >= 0);
  const maxElement = slotClip.frames[0]?.find(([childIndex]) => childIndex === maxNameIndex);
  assert.ok(maxElement);
  const maxClip = graph.data.clips[slotClip.children[maxNameIndex]];
  assert.ok(maxClip);
  const indicatorIndex = maxClip.names.indexOf('trophy_indicator_position');
  assert.ok(indicatorIndex >= 0);
  assert.equal(maxClip.frames[0]?.some(([childIndex]) => childIndex === indicatorIndex), false);

  const frameZero = { part, slot, peak: 0, start: 0, end: Number(data.milestones[1].TrophyCount) };
  const fresh = trophyPeakGeometry(graph, frameZero);
  assert.equal(fresh.resolved, true);
  if (fresh.resolved) {
    assert.equal(fresh.frame, 0);
    assert.equal(fresh.positionSource, 'fresh-instance');
    const maxParentElement = slotClip.frames[0]?.find(([childIndex]) => childIndex === maxNameIndex);
    assert.ok(maxParentElement);
    const maxParentMatrix = graph.data.matrices[maxParentElement[1]];
    assert.ok(maxParentMatrix);
    const localX = Math.fround(maxParentMatrix[4]);
    const localY = Math.fround(maxParentMatrix[5]);
    const expectedPoint = matrixPoint(graph.data.matrices[slotElement[1]], localX, localY);
    const expectedX = Math.fround(part.originX + expectedPoint[0]);
    const expectedY = expectedPoint[1];
    assert.ok(Math.abs(fresh.x - expectedX) < 0.0001);
    assert.ok(Math.abs(fresh.y - expectedY) < 0.0001);
  }

  const frameZeroPlacementData = structuredClone(graph.data);
  const mutableMax = frameZeroPlacementData.clips[slotClip.children[maxNameIndex]];
  assert.ok(mutableMax);
  const nextFrameIndicator = mutableMax.frames[1]?.find(([childIndex]) => childIndex === indicatorIndex);
  assert.ok(nextFrameIndicator);
  mutableMax.frames[0] = [...(mutableMax.frames[0] ?? []), [indicatorIndex, nextFrameIndicator[1], nextFrameIndicator[2]]];
  const authoredAtZero = trophyPeakGeometry({ data: frameZeroPlacementData } as NativeUI, frameZero);
  assert.equal(authoredAtZero.resolved, true);
  if (authoredAtZero.resolved) {
    assert.equal(authoredAtZero.frame, 0);
    assert.equal(authoredAtZero.positionSource, 'authored-frame');
  }

  const missingMaxParentData = structuredClone(graph.data);
  const mutableSlot = missingMaxParentData.clips[root.children[slotNameIndex]];
  assert.ok(mutableSlot);
  mutableSlot.frames[0] = mutableSlot.frames[0]!.filter(([childIndex]) => childIndex !== maxNameIndex);
  assert.deepEqual(trophyPeakGeometry({ data: missingMaxParentData } as NativeUI, frameZero), { resolved: false, reason: 'max-frame-placement-unresolved' });
});

test('invalid intervals, missing milestone rows, and incomplete graphs fail transparently', () => {
  const badInterval = structuredClone(data);
  badInterval.milestones[5].TrophyCount = '19';
  assert.throws(() => selectTrophyPeakSegment(badInterval, 30), /invalid/);
  const missingRow = structuredClone(data);
  missingRow.milestones.splice(5, 1);
  assert.throws(() => selectTrophyPeakSegment(missingRow, 30), /incomplete/);

  const segment = selectTrophyPeakSegment(data, 30);
  assert.ok(segment);
  const graphData = structuredClone(graphFor(segment.part.source).data);
  assert.throws(() => trophyPeakGeometry({ data: { ...graphData, exports: {} } } as NativeUI, segment), /root is missing/);
  const missingRootClip = { ...graphData, clips: { ...graphData.clips } };
  delete missingRootClip.clips[missingRootClip.exports[segment.part.export]];
  assert.throws(() => trophyPeakGeometry({ data: missingRootClip } as NativeUI, segment), /clip is missing/);
  const missingSlot = { ...graphData, clips: { ...graphData.clips, [graphData.exports[segment.part.export]]: { ...graphData.clips[graphData.exports[segment.part.export]], names: [] } } };
  assert.throws(() => trophyPeakGeometry({ data: missingSlot } as NativeUI, segment), /slot is missing/);
});
