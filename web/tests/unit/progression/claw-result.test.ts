import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ClawResultClock, clawPlaceholderBounds } from '../../../src/ui/progression/native-claw-result';
import { NativeUI, type NativeState } from '../../../src/ui/core/native';
import { ClawPresentation, unresolvedClawText } from '../../../src/ui/progression/claw-presentation';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { Matrix4 } from 'three';
import { clawActorCamera, clawInitialScale } from '../../../src/render/actors/claw-actors';
import { buffiesUnlockSettings } from '../../../src/render/actors/buffies-actors';
import { finishLocalBuffies, localBuffiesSnapshot, prepareLocalBuffies, readLocalBuffies, recordLocalBuffiesNotification, uniformBuffiesChoice } from '../../../src/platform/progression/buffies-local';
import type { BuffiesDeliveryCatalogue } from '../../../src/platform/progression/buffies-delivery';
const load = (path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8'));
const scene = load('../public/assets/native/buffies/ui.json');
const catalogue = load('../public/assets/native/buffies/delivery.json') as BuffiesDeliveryCatalogue;
const root = scene.clips[scene.exports.claw_machine_screen_center], inner = scene.clips[root.children[root.names.indexOf('inner')]];
test('after-unlock transforms match36 original ARM64 cases; camera composition matches native postmultiplication', () => {
  const fixtures = load('../../research/native/claw-result/source-audit.json');
  assert.equal(fixtures.afterUnlockingCases.length, 36);
  for (const fixture of fixtures.afterUnlockingCases) if (fixture.row) assert.deepEqual(buffiesUnlockSettings(fixture.row, 'afterUnlocking'), fixture.result);
  assert.equal(fixtures.matrixCases.length, 8);
  for (const fixture of fixtures.matrixCases) assert.deepEqual(new Matrix4().fromArray(fixture.left).multiply(new Matrix4().makeTranslation(...fixture.offset as [number, number, number])).elements, fixture.result);
  const baseline = clawActorCamera(256, 256, 768, 768, [0, 0, 0]);
  for (const offset of [[0, -16, 0], [7.5, -19.5, 3], [-8, 12, -2]]) {
    const camera = clawActorCamera(256, 256, 768, 768, offset), expected = baseline.matrixWorldInverse.clone().multiply(new Matrix4().makeTranslation(...offset as [number, number, number]));
    camera.matrixWorldInverse.elements.forEach((v, index) => assert.ok(Math.abs(v - expected.elements[index]) < 1e-12));
    assert.deepEqual(camera.projectionMatrix.elements, baseline.projectionMatrix.elements);
  }
});
test('66 original scale-setter slices replace the home scale instead of multiplying it', () => {
  const fixtures = load('../../research/native/claw-result/source-audit.json'); assert.equal(fixtures.scaleSetterCases.length, 66);
  for (const fixture of fixtures.scaleSetterCases) {
    assert.equal(fixture.stoppedBeforeVirtualRefresh, true);
    assert.equal(clawInitialScale(fixture.home, fixture.requested), fixture.result[0]);
    assert.deepEqual(fixture.result, [fixture.requested, fixture.requested, fixture.requested]);
  }
  assert.equal(clawInitialScale(1.6, 1), 1.6, 'initial unit scale leaves the native home context intact');
  assert.throws(() => clawInitialScale(NaN, 6.5), /scale/);
});

test('all four original category timelines reach15 only after the source gates and completed intervals', () => {
  for (const category of ['gadget', 'starr_power', 'hypercharge', 'skin']) {
    const clip = scene.clips[inner.children[inner.names.indexOf(category)]], c = new ClawResultClock(clip);
    c.descend(clip.labels.drop_end); assert.equal(c.phase, 3);
    c.update(0.1, false, false); assert.equal(c.phase, 3);
    c.update(0, false, true); assert.equal(c.phase, 4);
    c.update(0, false, true); assert.equal(c.phase, 5);
    c.update((clip.labels.lift_end - clip.labels.lift_start) / clip.fps, false, true); assert.equal(c.phase, 6);
    c.update(0, false, true); assert.equal(c.phase, 7);
    c.update(100, false, true); assert.equal(c.phase, 7, 'no automatic opening');
    c.update(0.01, true, true); assert.equal(c.phase, 8);
    c.update((clip.labels.open_capsule_end - clip.labels.open_capsule_start) / clip.fps, false, true); assert.equal(c.phase, 11);
    c.update(0, false, true); assert.equal(c.phase, 12);
    c.update(100, false, true); assert.equal(c.phase, 12, 'description requires a press');
    c.update(0, true, true); assert.equal(c.phase, 13);
    c.update(0, false, true); assert.equal(c.phase, 14);
    c.update(0.01, true, true); assert.equal(c.phase, 14, 'press does not skip uncompleted fusion');
    c.update(100, false, true); assert.equal(c.phase, 14);
    c.update(0.01, true, true); assert.equal(c.phase, 15); assert.equal(c.frame, clip.labels.show_info_2_end);
  }
});
test('claw labels and invalid snapshots fail explicitly', () => {
  assert.throws(() => new ClawResultClock({ fps: 60, labels: {} }), /label/);
  const clip = scene.clips[inner.children[0]], c = new ClawResultClock(clip);
  assert.throws(() => c.update(NaN, false, true), /delta/); assert.throws(() => c.descend(Infinity), /descent/);
  assert.deepEqual(clawPlaceholderBounds(scene, 114), [-128, -128, 128, 128]);
  assert.deepEqual(clawPlaceholderBounds(scene, 690), [-2, -2, 318, 320]);
});
test('all99 card presentations bind165 exact icons and214 original ARM64 descriptions', () => {
  const graph = new NativeUI(scene), icons = new NativeUI(load('../public/assets/native/buffies_equipment/ui.json'));
  const data = load('../public/assets/native/buffies/presentation.json'), copy = load('../public/assets/native/buffies/presentation-text.json');
  const presentation = new ClawPresentation(icons, data, copy);
  const fixtures = load('../../research/native/claw-text/expression-audit.json').fields;
  assert.equal(fixtures.length, 214); assert.ok(fixtures.every((field: { status: string }) => field.status === 'resolved'));
  const cards = load('../public/assets/native/buffies/data.json').cards, texts = load('../public/assets/native/texts.json');
  const bindings = new Map(graph.describe('claw_machine_screen_center', 12).map(entry => [entry.path, entry.id]));
  let count = 0; const checked = new Set<string>();
  for (const source of catalogue.cards) {
    const body = 'claw_machine_screen_center/inner/' + source.kind, state: NativeState = { frames: new Map(), text: new Map(), hidden: new Set(), fragments: new Map() };
    presentation.apply(cards[source.name], body, state, bindings, texts);
    for (const [index, slot] of presentation.data.slots[source.name].entries()) {
      assert.ok(state.fragments!.has(`${body}/item_${index + 1}_ph/icon_ph`), source.name); count++;
      if (!unresolvedClawText(texts[slot.difference] ?? '') && texts[slot.difference]) assert.equal(state.text!.get(`${body}/buff_description_${index + 1}/description_txt`), texts[slot.difference].replaceAll('\\n', '\n'));
      for (const [key, path] of [[slot.description, `description_${index + 1}`], [slot.difference, `buff_description_${index + 1}`]]) {
        const fixture = fixtures.find((field: { card: string; key: string }) => field.card === slot.card.Name && field.key === key);
        if (fixture) { assert.equal(state.text!.get(`${body}/${path}/description_txt`), fixture.text.replaceAll('\\n', '\n')); checked.add(slot.card.Name + '/' + key); }
      }
    }
  }
  assert.equal(count, 165); assert.equal(checked.size, 214); assert.equal(presentation.unresolved.size, 0);
  const state: NativeState = { frames: new Map(), text: new Map(), hidden: new Set() }, card = cards[catalogue.cards[0].name];
  const body = 'claw_machine_screen_center/inner/' + catalogue.cards[0].kind;
  assert.throws(() => presentation.apply(card, body, state, bindings, texts, 2), /Power level/);
  assert.throws(() => new ClawPresentation(icons, data, { ...copy, fields: 213 }), /incomplete or different/);
  const corrupted = structuredClone(copy), name = Object.keys(copy.equipment)[0], key = Object.keys(copy.equipment[name])[0];
  corrupted.equipment[name][key].text = '<VALUE1>';
  assert.throws(() => new ClawPresentation(icons, data, corrupted), /source binding/);
  const changed = { ...texts, [key]: texts[key] + ' changed' };
  const selected = Object.entries(data.slots).find(([, slots]) => (slots as { card: { Name: string } }[]).some(slot => slot.card.Name === name))![0];
  assert.throws(() => presentation.apply(cards[selected], body, state, bindings, changed), /context changed/);
});
test('free grant is atomic across preload/quota failure,cancellation,concurrent requests,reload and stale tabs', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), memory = new Map<string, string>(); let fail = false;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { if (fail) throw new Error('QuotaExceededError'); memory.set(key, value); } } });
  try {
    const store = new ProfileStore(); store.save(); const stale = new ProfileStore();
    const before = JSON.stringify(store.value), snapshot = [...memory.entries()], machine = catalogue.machines[0].name;
    await assert.rejects(store.beginLocalBuffiesDraw(catalogue, machine, async () => { throw new Error('model unavailable'); }), /model unavailable/);
    assert.equal(JSON.stringify(store.value), before); assert.deepEqual([...memory.entries()], snapshot);
    await assert.rejects(store.beginLocalBuffiesDraw(catalogue, machine, async () => {}, () => false), /cancelled/);
    assert.equal(JSON.stringify(store.value), before);
    fail = true; await assert.rejects(store.beginLocalBuffiesDraw(catalogue, machine, async () => {}), /Could not save/); fail = false;
    assert.equal(JSON.stringify(store.value), before); assert.deepEqual([...memory.entries()], snapshot);
    const plans = await Promise.allSettled([store.beginLocalBuffiesDraw(catalogue, machine, async () => {}), store.beginLocalBuffiesDraw(catalogue, machine, async () => {})]);
    assert.equal(plans.filter(p => p.status === 'fulfilled').length, 1); assert.equal(plans.filter(p => p.status === 'rejected').length, 1);
    assert.equal(store.value.localBuffies!.draws.length, 1);
    const durable = [...memory.entries()]; stale.value.name = 'Stale'; assert.equal(stale.save(), false); assert.deepEqual([...memory.entries()], durable);
    const reload = new ProfileStore(), resumed = await reload.beginLocalBuffiesDraw(catalogue, catalogue.machines[1].name, async () => {});
    assert.equal(resumed.machine, machine); assert.deepEqual(reload.value.localBuffies, store.value.localBuffies);
    const { encodeBuffiesNotification } = await import('../../../src/platform/progression/buffies-delivery');
    for (const type of [528, 514] as const) await reload.recordLocalBuffiesNotification(catalogue, encodeBuffiesNotification(resumed.notification), { type, notificationId: 0, expectedType: 0 });
    fail = true; await assert.rejects(reload.finishLocalBuffiesDraw(catalogue, encodeBuffiesNotification(resumed.notification)), /Could not save/); fail = false;
    assert.equal(reload.value.localBuffies!.draws[0].presented, false);
    await reload.finishLocalBuffiesDraw(catalogue, encodeBuffiesNotification(resumed.notification));
    assert.equal(new ProfileStore().value.localBuffies!.draws[0].presented, true);
    assert.deepEqual(reload.value.progression, JSON.parse(before).progression);
  } finally { if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor); else Reflect.deleteProperty(globalThis, 'localStorage'); }
});
test('local free-pull policy samples every machine card and discards biased tail samples', () => {
  for (const machine of catalogue.machines) for (let index = 0; index < 9; index++) {
    const plan = prepareLocalBuffies(undefined, machine.name, catalogue, () => index);
    assert.equal(plan.result.card!.name, catalogue.cards.filter(c => c.machine === machine.name)[index].name);
    const saved = structuredClone(plan.account), resumed = prepareLocalBuffies(saved, 'ignored-on-resume', catalogue, () => { throw new Error('must not reroll'); });
    assert.deepEqual(resumed.account, saved); assert.equal(resumed.result.dataId, plan.result.dataId);
    let acknowledged = saved;
    for (const type of [528, 514] as const) acknowledged = recordLocalBuffiesNotification(acknowledged, saved.draws[0].source, { type, notificationId: 0, expectedType: 0 }, catalogue);
    const finished = finishLocalBuffies(acknowledged, saved.draws[0].source, catalogue);
    assert.equal(saved.draws[0].presented, false, 'never mutate caller state'); assert.equal(finished.draws[0].presented, true);
    assert.equal(localBuffiesSnapshot(finished, catalogue).cards.size, 1);
    assert.throws(() => prepareLocalBuffies(finished, machine.name, catalogue, () => 0), /free pull/);
  }
  const samples = [0xffffffff, 0xfffffffe, 8]; assert.equal(uniformBuffiesChoice(() => samples.shift()!, 9), 8);
  assert.throws(() => uniformBuffiesChoice(() => -1, 9), /random/); assert.equal(readLocalBuffies(null), null);
});
