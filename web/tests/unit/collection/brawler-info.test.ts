import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BrawlerInfo, type BrawlerInfoData, scaleNativeStat } from '../../../src/ui/collection/brawler-info';
import type { GameData } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const SOURCE = JSON.parse(readFileSync(new URL('../../../public/assets/brawler-info.json', import.meta.url), 'utf8')) as BrawlerInfoData;
const TEXTS = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8')) as Record<string, string>;
const hero = (id: string) => DATA.roster.find(brawler => brawler.id === id)!;

test('native summary keeps projectile count separate and names the Super', () => {
  const info = new BrawlerInfo(DATA, SOURCE, TEXTS);
  assert.deepEqual(info.summary(hero('shelly')), { health: '3900', attack: '5 x 340', superName: 'SUPER SHELL' });
  assert.equal(info.summary(hero('colt')).attack, '6 x 360');
  assert.equal(info.summary(hero('colette')).attack, '39% (min 500)');
  assert.equal(info.summary(hero('bolt')).attack, '1480');
  assert.equal(info.summary(hero('attractor')).attack, '1000');
  assert.equal(scaleNativeStat(349, 2), 383);
});

test('custom information rows preserve component slots, damage formulas and character Super uses', () => {
  const info = new BrawlerInfo(DATA, SOURCE, TEXTS);
  assert.deepEqual(info.details(hero('frogwizard'), true), [
    { label: 'Damage', value: '1500' }, { label: 'Critical Damage', value: '1950' },
    { label: 'Uses', value: '3' }, { label: 'Range', value: 'NORMAL' }
  ]);
  assert.equal(info.speed(hero('shelly')), 'FAST');
  assert.equal(info.speed(hero('bolt')), 'VERY SLOW');
  assert.equal(info.unresolved.size, 0);
});

test('native description substitutions use their source units and variant skill strings', () => {
  const info = new BrawlerInfo(DATA, SOURCE, TEXTS);
  assert.match(info.description(hero('willow'), true)!, />4<\/c> seconds/);
  assert.match(info.description(hero('willow'), true)!, />30%<\/c> HP/);
  assert.match(info.description(hero('gigi'), true)!, />0\.8<\/c> sec/);
  assert.match(info.description(hero('gigi'), true)!, />3<\/c> sec/);
  assert.match(info.description(hero('clancy'), true)!, /16% additional damage/);
  assert.match(info.description(hero('kaze'), false)!, />200%<\/c> damage/);
  assert.match(info.description(hero('wendy'), false)!, />300<\/c> shield/);
  assert.match(info.description(hero('wendy'), false)!, />760<\/c> shield/);
  assert.match(info.description(hero('wendy'), true)!, />60%<\/c>/);
  assert.match(info.description(hero('chester'), true)!, /exploding candy popper/);
  assert.equal(info.unresolved.size, 0);
});

test('the full roster produces finite information and exposes the missing source slot explicitly', () => {
  const info = new BrawlerInfo(DATA, SOURCE, TEXTS);
  for (const brawler of DATA.roster) {
    const values = [info.summary(brawler), info.speed(brawler), info.description(brawler, false), info.description(brawler, true), info.details(brawler, false), info.details(brawler, true)];
    assert.doesNotMatch(JSON.stringify(values), /NaN|Infinity|<VALUE\d*>|<!/);
  }
  assert.deepEqual([...info.unresolved.values()], [{ id: 'stella', field: 'description.super', reason: 'Native expression index is unresolved: value[0]' }]);
  assert.throws(() => new BrawlerInfo(DATA, { ...SOURCE, build: { ...SOURCE.build, sha: 'different' } }, TEXTS), /different APK build/);
});
