import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Grid } from '../../../src/game/arena/grid';
import type { GameData } from '../../../src/game/core/types';
import { decodeTileByte } from '../../../src/game/arena/tile-decoder';

const game = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
test('empty grid cells use Open instead of the last dot-coded special catalogue row', () => {
  const grid = new Grid(['.'], game.tiles);
  assert.equal(grid.tile(0, 0)?.Name, 'Open');
  assert.equal(grid.blocked(0, 0), false);
  assert.equal(grid.forest(0, 0), false);
});
test('source special byte identities resolve without conflating the catalogue dot values', () => {
  const codes = 'GHKLOPUZcdefgy';
  const grid = new Grid([codes], game.tiles);
  for (const [index, code] of [...codes].entries()) {
    const decoded = decodeTileByte(code.charCodeAt(0));
    assert.equal(decoded.status, 'resolved');
    if (decoded.status !== 'resolved') throw new Error('Fixture mismatch');
    assert.equal(grid.tile(index, 0)?.Name, decoded.identity === 'Teleport' ? `Teleport${decoded.variant}` : decoded.identity);
  }
  assert.equal(game.tiles.filter(row => row.TileCode === '.').length, 17);
});
test('grid dispatch identities agree with the retained original ARM64 decoder cases', () => {
  const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-native-placement/tile-decode-oracle/native-results.json', import.meta.url), 'utf8'));
  const supported = new Set(['Open', 'SpringBoard', 'Teleport1', 'Teleport2', 'Teleport3', 'Teleport4', 'SiegeBolt', 'Healing']);
  const cases = oracle.decoderCases.filter((row: { returnedIdentity: string; category: string }) => supported.has(row.returnedIdentity) && (row.returnedIdentity !== 'Open' || row.category === 'source_digit_or_open'));
  assert.ok(cases.length >= 15);
  for (const row of cases) {
    const grid = new Grid([String.fromCharCode(row.inputByte)], game.tiles);
    assert.equal(grid.tile(0, 0)?.Name, row.returnedIdentity, `${row.inputByte}/${row.x1Flag}`);
  }
  const spawns = new Grid(['0.3'], game.tiles);
  assert.deepEqual(spawns.spawns.get('3'), [{ x: 2.5, y: 0.5 }]);
});
