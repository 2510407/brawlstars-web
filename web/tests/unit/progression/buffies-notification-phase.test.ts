import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { clawNotificationActions, ClawNotificationLifecycle, type BuffiesNotificationAction } from '../../../src/platform/progression/buffies-notification-phase';
import { finishLocalBuffies, localBuffiesNotificationState, prepareLocalBuffies, readLocalBuffies, recordLocalBuffiesNotification } from '../../../src/platform/progression/buffies-local';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { encodeBuffiesNotification, type BuffiesDeliveryCatalogue } from '../../../src/platform/progression/buffies-delivery';
const load = (path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8'));
const catalogue = load('../public/assets/native/buffies/delivery.json') as BuffiesDeliveryCatalogue;
const actions = [{ type: 528, notificationId: 0, expectedType: 0 }, { type: 514, notificationId: 0, expectedType: 0 }] as const;

test('phase actions match176 original ARM64 slice cases with original command constructors', () => {
  const fixture = load('../../research/native/buffies-lifecycle/phase-audit.json'); assert.equal(fixture.status, 'passed'); assert.equal(fixture.cases.length, 176);
  for (const row of fixture.cases) assert.deepEqual(clawNotificationActions({ identifier: row.identifier, viewed: row.viewed, removed: row.removed }, row.phase), row.result.events);
  assert.throws(() => clawNotificationActions({ identifier: 0, viewed: false, removed: false }, NaN));
});

test('local notification log preserves original bytes and keeps completion separate from view/removal', () => {
  const plan = prepareLocalBuffies(undefined, catalogue.machines[0].name, catalogue, () => 0), before = JSON.stringify(plan.account), source = plan.account.draws[0].source;
  assert.throws(() => finishLocalBuffies(plan.account, source, catalogue), /not recorded/);
  assert.throws(() => recordLocalBuffiesNotification(plan.account, source, actions[1], catalogue), /out of order/);
  const viewed = recordLocalBuffiesNotification(plan.account, source, actions[0], catalogue);
  assert.equal(JSON.stringify(plan.account), before); assert.equal(viewed.draws[0].presented, false); assert.equal(viewed.draws[0].source, source);
  assert.deepEqual(recordLocalBuffiesNotification(viewed, source, actions[0], catalogue), viewed);
  const removed = recordLocalBuffiesNotification(viewed, source, actions[1], catalogue);
  assert.deepEqual(localBuffiesNotificationState(removed, source, catalogue), { identifier: 0, viewed: true, removed: true });
  assert.equal(removed.draws[0].presented, false); assert.equal(finishLocalBuffies(removed, source, catalogue).draws[0].presented, true);
  const legacy = structuredClone(plan.account); legacy.draws[0].presented = true;
  assert.equal(readLocalBuffies(legacy)!.draws[0].notificationCommands, undefined, 'old completion never fabricates past commands');
  for (const commands of [Array(1), [actions[1]], [actions[0], actions[0]], [{ ...actions[0], notificationId: 1 }], [{ ...actions[0], expectedType: 100 }]]) {
    assert.equal(readLocalBuffies({ ...plan.account, draws: [{ ...plan.account.draws[0], notificationCommands: commands }] }), null);
  }
});

test('a failed phase commit retains the exact retry point and resumes without repeating the view action', async () => {
  const lifecycle = new ClawNotificationLifecycle({ identifier: 0, viewed: false, removed: false }), log: number[] = [];
  await assert.rejects(lifecycle.enter(8, async action => { if (action.type === 514) throw new Error('quota'); log.push(action.type); }), /quota/);
  assert.deepEqual(log, [528]); assert.equal(lifecycle.needs(4), false); assert.equal(lifecycle.needs(8), true);
  await lifecycle.enter(8, async action => { log.push(action.type); }); assert.deepEqual(log, [528, 514]);
  await lifecycle.enter(15, async action => { log.push(action.type); }); assert.deepEqual(log, [528, 514]);
});

test('overlapping phase requests serialize once and callback mutation cannot change the recorded transition', async () => {
  const lifecycle = new ClawNotificationLifecycle({ identifier: 0, viewed: false, removed: false }), log: number[] = [];
  const persist = async (action: BuffiesNotificationAction) => { log.push(action.type); action.type = 514; };
  await Promise.all([lifecycle.enter(4, persist), lifecycle.enter(8, persist), lifecycle.enter(15, persist)]);
  assert.deepEqual(log, [528, 514]); assert.equal(lifecycle.needs(15), false);
});

test('profile phase records survive reload,quota failure and mutable caller inputs without touching grants or the native inbox', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), memory = new Map<string, string>(); let fail = false;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { if (fail) throw new Error('quota'); memory.set(key, value); } } });
  try {
    new ProfileStore().save(); const store = new ProfileStore(); store.save();
    const result = await store.beginLocalBuffiesDraw(catalogue, catalogue.machines[0].name, async () => {});
    const bytes = encodeBuffiesNotification(result.notification), before = JSON.stringify(store.value), disk = [...memory];
    fail = true; await assert.rejects(store.recordLocalBuffiesNotification(catalogue, bytes, actions[0]), /Could not save/); fail = false;
    assert.equal(JSON.stringify(store.value), before); assert.deepEqual([...memory], disk);
    const mutable: BuffiesNotificationAction = { ...actions[0] }, callerBytes = bytes.slice(), saving = store.recordLocalBuffiesNotification(catalogue, callerBytes, mutable);
    mutable.notificationId = 99; callerBytes.fill(255); await saving;
    const reload = new ProfileStore(); assert.deepEqual(reload.value.localBuffies!.draws[0].notificationCommands, [actions[0]]);
    await reload.recordLocalBuffiesNotification(catalogue, bytes, actions[0]); await reload.recordLocalBuffiesNotification(catalogue, bytes, actions[1]);
    const after = { ...reload.value }; delete after.localBuffies; const prior = JSON.parse(before); delete prior.localBuffies; assert.deepEqual(after, prior);
    assert.equal(reload.value.localBuffies!.draws.length, 1); assert.equal(reload.value.localBuffies!.draws[0].presented, false);
    await reload.finishLocalBuffiesDraw(catalogue, bytes); assert.equal(new ProfileStore().value.localBuffies!.draws[0].presented, true);
  } finally { if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor); else Reflect.deleteProperty(globalThis, 'localStorage'); }
});
