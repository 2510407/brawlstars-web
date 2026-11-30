import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  planTrophyQuickJump,
  selectTrophyQuickTargets,
  TROPHY_QUICK_JUMP_EVIDENCE,
  type TrophyQuickJumpRecord,
  type TrophyRoadInterval,
} from '../../../src/ui/progression/trophy-quick-jump';

const NATIVE_SOURCES = [
  TROPHY_QUICK_JUMP_EVIDENCE.selectionFixture,
  TROPHY_QUICK_JUMP_EVIDENCE.parentComparison,
  TROPHY_QUICK_JUMP_EVIDENCE.kernel,
  TROPHY_QUICK_JUMP_EVIDENCE.clickFixture,
  TROPHY_QUICK_JUMP_EVIDENCE.clickAudit,
] as const;

interface SelectionFixture {
  status: string;
  caseCount: number;
  cases: Array<{
    name: string;
    current: number;
    width: number;
    records: Array<Omit<TrophyQuickJumpRecord, 'rawkind'> & { kind: number }>;
    rightIndex: number | null;
    leftIndex: number | null;
    edges: [number, number];
  }>;
}

interface ClickFixture {
  androidExecution: string;
  cases: Array<{
    name: string;
    current: number;
    target: number | null;
    width: number;
    parts: Array<[number, number]>;
    fixture_callbacks: Array<{
      kind: string;
      s0?: number;
    }>;
  }>;
}

function projectJson<T>(path: string): T {
  const contents = readFileSync(new URL(`../../${path}`, new URL("../../", import.meta.url)), 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(contents) as T;
}

test('evidence files match their recorded SHA-256 values', () => {
  for (const source of NATIVE_SOURCES) {
    const bytes = readFileSync(new URL(`../../${source.source}`, new URL("../../", import.meta.url)));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), source.sha256, source.source);
  }
});

test('selection agrees with all 100 native slice fixtures', () => {
  const fixture = projectJson<SelectionFixture>(TROPHY_QUICK_JUMP_EVIDENCE.selectionFixture.source);
  assert.equal(fixture.status, 'passed');
  assert.equal(fixture.caseCount, 100);
  assert.equal(fixture.cases.length, fixture.caseCount);

  for (const item of fixture.cases) {
    const records = item.records.map(({ kind, ...record }) => ({ ...record, rawkind: kind }));
    const actual = selectTrophyQuickTargets(records, { center: item.current, width: item.width });
    assert.equal(actual.rightIndex, item.rightIndex, item.name);
    assert.equal(actual.leftIndex, item.leftIndex, item.name);
    assert.deepEqual([actual.viewportLeft, actual.viewportRight], item.edges, item.name);
    assert.equal(actual.leftVisible, item.leftIndex !== null, item.name);
    assert.equal(actual.rightVisible, item.rightIndex !== null, item.name);
  }

  const withRightCandidate = fixture.cases.find(item => item.rightIndex !== null);
  assert.ok(withRightCandidate);
  const overlayResult = selectTrophyQuickTargets(
    withRightCandidate.records.map(({ kind, ...record }) => ({ ...record, rawkind: kind })),
    { center: withRightCandidate.current, width: withRightCandidate.width },
    true,
  );
  assert.equal(overlayResult.rightIndex, withRightCandidate.rightIndex);
  assert.equal(overlayResult.rightVisible, false);
});

test('click plan agrees with the available native handler fixtures', () => {
  const fixture = projectJson<ClickFixture>(TROPHY_QUICK_JUMP_EVIDENCE.clickFixture.source);
  assert.equal(fixture.androidExecution, 'unrun');
  assert.equal(fixture.cases.length, 22);

  for (const item of fixture.cases) {
    if (item.target === null) {
      assert.equal(item.fixture_callbacks.filter(callback => callback.kind === '9278FC_receiver_fixture').length, 0, item.name);
      assert.equal(item.fixture_callbacks.filter(callback => callback.kind === 'scroll_vtable+352_update_fixture').length, 0, item.name);
      continue;
    }
    const intervals: TrophyRoadInterval[] = item.parts.map(([start, extent]) => ({
      start,
      end: Math.fround(start + extent),
    }));
    const plan = planTrophyQuickJump(item.current, item.target, item.width, intervals);
    const receivers = item.fixture_callbacks.filter(callback => callback.kind === '9278FC_receiver_fixture');
    const updates = item.fixture_callbacks.filter(callback => callback.kind === 'scroll_vtable+352_update_fixture');
    assert.equal(receivers.length, 1 + Number(plan.stagingCall !== null), item.name);
    assert.equal(receivers.at(-1)?.s0, plan.finalCall.destinationX, `${item.name}: final destination`);
    if (plan.stagingCall !== null) {
      assert.equal(receivers[0]?.s0, plan.stagingCall.destinationX, `${item.name}: staging destination`);
      assert.equal(updates.length, 1, `${item.name}: staging update`);
      assert.equal(updates[0]?.s0, plan.stagingUpdateDelta, `${item.name}: update delta`);
    } else {
      assert.equal(updates.length, 0, `${item.name}: no staging update`);
    }
  }
});

test('public functions reject malformed values and non-finite float32 inputs', () => {
  const validRecord: TrophyQuickJumpRecord = { rawkind: 1, active: true, position: 10, listA: 0, listB: 0 };
  const invalidSelections: Array<() => unknown> = [
    () => selectTrophyQuickTargets({} as TrophyQuickJumpRecord[], { center: 0, width: 10 }),
    () => selectTrophyQuickTargets([null] as unknown as TrophyQuickJumpRecord[], { center: 0, width: 10 }),
    () => selectTrophyQuickTargets([{ ...validRecord, rawkind: -1 }], { center: 0, width: 10 }),
    () => selectTrophyQuickTargets([{ ...validRecord, rawkind: 0x1_0000_0000 }], { center: 0, width: 10 }),
    () => selectTrophyQuickTargets([{ ...validRecord, rawkind: 1.5 }], { center: 0, width: 10 }),
    () => selectTrophyQuickTargets([{ ...validRecord, active: 1 as unknown as boolean }], { center: 0, width: 10 }),
    () => selectTrophyQuickTargets([{ ...validRecord, position: Number.NaN }], { center: 0, width: 10 }),
    () => selectTrophyQuickTargets([{ ...validRecord, listA: -1 }], { center: 0, width: 10 }),
    () => selectTrophyQuickTargets([validRecord], { center: Number.POSITIVE_INFINITY, width: 10 }),
    () => selectTrophyQuickTargets([validRecord], { center: 0, width: -1 }),
    () => selectTrophyQuickTargets([validRecord], { center: 0, width: 10 }, 1 as unknown as boolean),
  ];
  for (const invalid of invalidSelections) assert.throws(invalid);

  const invalidPlans: Array<() => unknown> = [
    () => planTrophyQuickJump(Number.NaN, 1, 1, []),
    () => planTrophyQuickJump(0, Number.MAX_VALUE, 1, []),
    () => planTrophyQuickJump(0, 1, -1, []),
    () => planTrophyQuickJump(0, 1, 1, {} as TrophyRoadInterval[]),
    () => planTrophyQuickJump(0, 1, 1, [null] as unknown as TrophyRoadInterval[]),
    () => planTrophyQuickJump(0, 1, 1, [{ start: 0, end: Number.NaN }]),
  ];
  for (const invalid of invalidPlans) assert.throws(invalid);
});
