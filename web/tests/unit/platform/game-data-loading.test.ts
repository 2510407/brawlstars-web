import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { GameData } from '../../../src/game/core/types';
import { ensureCombatData, loadGameData } from '../../../src/platform/data/game-data';
import { applyEffectiveCombatPatch } from '../../../src/platform/data/effective-combat-patch';
import { GAME_DATA_BUILD } from '../../../src/platform/data/game-data-build';

const publicBytes = (path: string) => readFileSync(new URL(`../public/${path.replace(/^\//, '')}`, new URL("../../", import.meta.url)));
const sourceBytes = publicBytes('/assets/game-data.json');
const sourceGameData = JSON.parse(sourceBytes.toString('utf8')) as GameData;
function effectiveGameData() {
  const game = structuredClone(sourceGameData);
  applyEffectiveCombatPatch(game);
  return game;
}
const partitionBytes = {
  core: publicBytes(GAME_DATA_BUILD.core.path),
  combat: publicBytes(GAME_DATA_BUILD.combat.path),
};

test('unmanaged incomplete data is rejected without inventing combat defaults or making a request', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('Unexpected network request'); };
  try {
    await assert.rejects(ensureCombatData({ ...sourceGameData, areas: [] }), /incomplete/);
    await assert.rejects(ensureCombatData({ ...sourceGameData, schemas: undefined }), /incomplete/);
  } finally { globalThis.fetch = originalFetch; }
});

function response(bytes: Uint8Array) {
  const body = new Uint8Array(bytes.byteLength);
  body.set(bytes);
  return new Response(body.buffer);
}

test('boot fetches only verified core data and combat fields remain gated until preparation', async () => {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async input => {
    requests.push(String(input));
    assert.equal(String(input), GAME_DATA_BUILD.core.path);
    return response(partitionBytes.core);
  };
  try {
    const game = await loadGameData();
    assert.deepEqual(requests, [GAME_DATA_BUILD.core.path]);
    assert.equal(game.build.sha, sourceGameData.build.sha);
    assert.ok(game.roster.length > 0);
    assert.throws(() => game.areas, /not been prepared/);
    assert.throws(() => game.schemas, /not been prepared/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('concurrent preparation coalesces and publishes both combat fields atomically', async () => {
  const originalFetch = globalThis.fetch;
  let resolveResponse!: (value: Response) => void;
  let requests = 0;
  globalThis.fetch = async input => {
    if (String(input) === GAME_DATA_BUILD.core.path) return response(partitionBytes.core);
    requests++;
    assert.equal(String(input), GAME_DATA_BUILD.combat.path);
    return new Promise<Response>(resolve => { resolveResponse = resolve; });
  };
  try {
    const game = await loadGameData();
    const first = ensureCombatData(game);
    const second = ensureCombatData(game);
    assert.equal(requests, 1);
    assert.throws(() => game.areas, /not been prepared/);
    assert.throws(() => game.schemas, /not been prepared/);

    resolveResponse(response(partitionBytes.combat));
    await Promise.all([first, second]);
    assert.equal(requests, 1);
    assert.deepEqual(game, effectiveGameData());
    assert.equal(game.roster.find(brawler => brawler.id === 'amber')?.weapon.Damage, '180');
    const areas = game.areas, schemas = game.schemas;
    await ensureCombatData(game);
    assert.strictEqual(game.areas, areas);
    assert.strictEqual(game.schemas, schemas);
    assert.equal(requests, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('HTTP and hash failures leave combat unavailable and allow a later retry', async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async input => {
    if (String(input) === GAME_DATA_BUILD.core.path) return response(partitionBytes.core);
    requests++;
    assert.equal(String(input), GAME_DATA_BUILD.combat.path);
    if (requests === 1) return new Response('', { status: 503 });
    if (requests === 2) {
      const corrupted = Buffer.from(partitionBytes.combat);
      corrupted[0] ^= 1;
      return response(corrupted);
    }
    return response(partitionBytes.combat);
  };
  try {
    const game = await loadGameData();
    await assert.rejects(ensureCombatData(game), /HTTP 503/);
    assert.throws(() => game.areas, /not been prepared/);
    assert.throws(() => game.schemas, /not been prepared/);
    await assert.rejects(ensureCombatData(game), /identity changed/);
    assert.throws(() => game.areas, /not been prepared/);
    assert.throws(() => game.schemas, /not been prepared/);
    await ensureCombatData(game);
    assert.deepEqual(game, effectiveGameData());
    assert.equal(requests, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('complete static GameData fixtures need no network acquisition', async () => {
  const originalFetch = globalThis.fetch;
  const fixture = structuredClone(sourceGameData);
  globalThis.fetch = async () => { throw new Error('unexpected game-data request'); };
  try {
    await ensureCombatData(fixture);
    assert.deepEqual(fixture, effectiveGameData());
    assert.equal(fixture.schemas?.skills.FireDudeOverchargedWeapon.Damage, '180');
    assert.equal(fixture.areas.length, sourceGameData.areas.length);
    assert.deepEqual(fixture.schemas, effectiveGameData().schemas);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('published partition bytes match their generated identities', () => {
  for (const key of ['core', 'combat'] as const) {
    const spec = GAME_DATA_BUILD[key];
    const bytes = partitionBytes[key];
    assert.equal(bytes.byteLength, spec.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), spec.sha256);
  }
});
