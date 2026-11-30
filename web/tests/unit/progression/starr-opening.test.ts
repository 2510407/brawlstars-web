import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI } from '../../../src/ui/core/native';
import { STARR_OPENING_BUILD, StarrOpeningController, validateStarrOpening, type StarrOpeningData } from '../../../src/ui/progression/starr-opening-controller';

const data: StarrOpeningData = JSON.parse(readFileSync(new URL('../../../public/assets/native/starr_opening/data.json', import.meta.url), 'utf8'));
const native = new NativeUI(JSON.parse(readFileSync(new URL('../../../public/assets/native/starr_opening/ui.json', import.meta.url), 'utf8')));

test('source normal opening validates and its final permitted tap always reaches the supplied final container', () => {
  validateStarrOpening(data, native, STARR_OPENING_BUILD);
  for (const name of data.orderedContainers) {
    let randomCalls = 0;
    const c = new StarrOpeningController(data, name, -1, () => { randomCalls++; return 0; });
    assert.equal(c.container, 'RareStar');
    for (let i = 0; i < 3; i++) assert.equal(c.tap()?.kind, 'miss');
    const final = c.tap()!; assert.equal(c.container, name); assert.equal(final.ready, true);
    assert.equal(randomCalls, name === 'RareStar' ? 0 : 3);
    c.update(0.75); const open = c.tap()!; assert.equal(open.kind, 'open'); assert.ok(open.sounds.includes('UI_Meta_Star_Tap_Explode'));
    assert.equal(c.tap(), null); assert.equal(c.finish(), true); assert.equal(c.finish(), false);
  }
});

test('native maximum-rarity jump skips remaining taps and enforces exactly its source cooldown', () => {
  const c = new StarrOpeningController(data, 'LegendaryStar', 4, () => 4);
  const event = c.tap()!; assert.equal(event.kind, 'upgrade'); assert.equal(event.ready, true);
  assert.equal(c.diagnostics.taps, 4); assert.equal(c.tap(), null);
  assert.deepEqual(event.sounds, ['UI_Meta_Star_Tap_Upgrade', 'UI_Meta_Star_Legendary_VO', 'Reveal_legendary']);
  c.update(0.74); assert.equal(c.tap(), null); c.update(0.01); assert.equal(c.tap()?.kind, 'open');
});

test('zero configured taps starts on the supplied final container; malformed inputs cannot advance the presentation', () => {
  const c = new StarrOpeningController(data, 'MythicStar', 0);
  assert.equal(c.container, 'MythicStar'); assert.equal(c.tap()?.kind, 'open');
  for (const count of [-2, 1.5, 5]) assert.throws(() => new StarrOpeningController(data, 'RareStar', count));
  assert.throws(() => new StarrOpeningController(data, 'missing'));
  const bad = new StarrOpeningController(data, 'EpicStar', 4, () => NaN), before = bad.diagnostics;
  assert.throws(() => bad.tap()); assert.deepEqual(bad.diagnostics, before);
  const changed = structuredClone(data); changed.containers.LegendaryStar.GroupType = '1'; assert.throws(() => validateStarrOpening(changed, native, STARR_OPENING_BUILD));
});
