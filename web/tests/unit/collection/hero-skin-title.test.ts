import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { heroSkinTitleTid, decodeHeroSkinTitle } from '../../../src/ui/collection/hero-skin-title';
import { layoutNativeText } from '../../../src/ui/core/native';
import { SKIN_ACTOR_PACKAGES } from '../../../src/render/actors/skin-actor-packages';

const texts = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8'));

test('hero skin titles select the source ShopTID independently of catalogue TID', () => {
  const pin = SKIN_ACTOR_PACKAGES.ShamanPanda;
  const data = JSON.parse(readFileSync(new URL('../public' + pin.path, new URL("../../", import.meta.url)), 'utf8'));
  assert.equal(heroSkinTitleTid(data.sourceRows.skin), 'TID_SHAMAN_PANDA_SKIN_SHOP');
  assert.equal(texts[data.sourceRows.skin.TID], 'PANDA NITA');
  assert.equal(heroSkinTitleTid({ ShopTID: '', TID: 'catalogue-title' }), undefined);
});

test('source-escaped hero title breaks survive layout even when both words fit one line', () => {
  const field = { left: 0, right: 1000, top: 0, bottom: 88, font_size: 38, styles: 114 };
  for (const [tid, expected] of [['TID_SHAMAN_PANDA_SKIN_SHOP', ['PANDA', 'NITA']],
    ['TID_SKIN_FOOTBULL_SHOP', ['TOUCHDOWN', 'BULL']]] as const) {
    assert.ok(texts[tid].includes('\\n'));
    const decoded = decodeHeroSkinTitle(texts[tid]);
    assert.deepEqual(layoutNativeText(field, decoded, text => text.length).lines, expected);
    assert.equal(decodeHeroSkinTitle(decoded), decoded);
  }
  assert.equal(decodeHeroSkinTitle('one\nline  two'), 'one\nline  two');
  assert.equal(decodeHeroSkinTitle('literal\\tvalue'), 'literal\\tvalue');
});
