import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { GameData } from '../../../src/game/core/types';
import { MAPMAKER_POLICY, MapArchive, MapMakerSession, mapMakerGame, type MapMakerCatalogue } from '../../../src/platform/mapmaker/mapmaker';
import { nativeMapModifierLine, savedMapMakerModifiers } from '../../../src/platform/mapmaker/mapmaker-modifier-selection';

const catalogue = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-local/source-catalogue.json', import.meta.url), 'utf8')) as MapMakerCatalogue;
const base = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const published = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
const game = mapMakerGame(base, catalogue, published.environment);

class StorageFixture {
  values = new Map<string, string>();
  writes = 0;
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.writes++; this.values.set(key, value); }
}

async function locks(run: () => Promise<void>, schedule: (callback: () => unknown) => unknown = callback => callback()) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true,
    value: { locks: { request: (_key: string, callback: () => unknown) => schedule(callback) } } });
  try { await run(); }
  finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
}

test('M-line encoder matches all nine ARM64 formatting fixtures without silently sorting input', () => {
  const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-modifiers-inputs/codec-oracle/native-results.json', import.meta.url), 'utf8'));
  assert.equal(oracle.status, 'passed-bounded-native-encoder-window');
  assert.equal(oracle.fixtureCount, 9);
  assert.equal(oracle.cases.length, 9);
  assert.equal(new Set(oracle.cases.map((row: { name: string }) => row.name)).size, 9);
  for (const row of oracle.cases) {
    const before = [...row.inputIds];
    const encoded = nativeMapModifierLine(row.inputIds);
    assert.equal(Buffer.from(encoded).toString('hex'), row.textBytesHex, row.name);
    assert.deepEqual(row.inputIds, before, row.name);
  }
});

test('legacy maps migrate only on save; modifier selection persists independently from terrain undo and profile', async () => locks(async () => {
  const storage = new StorageFixture(), environment = catalogue.environments[0];
  const legacy = { id: 'legacy', name: 'Legacy', environment: environment.key, rows: catalogue.templates[environment.template].rows };
  const oldBytes = JSON.stringify({ version: 1, build: game.build.sha,
    templates: catalogue.source.csvSha256['csv_logic/map_templates.csv'], records: [legacy] });
  storage.values.set(MAPMAKER_POLICY.storageKey, oldBytes);
  storage.values.set('brawlstars.dev.profile.v1', 'profile sentinel');
  const archive = new MapArchive(game, catalogue, storage);
  const session = new MapMakerSession(game, catalogue, archive);
  session.open(archive.maps[0]);
  assert.deepEqual(session.modifiers, []);
  assert.equal(storage.writes, 0);
  session.toggleModifier(14); session.toggleModifier(1);
  assert.deepEqual(session.modifiers, [1, 14]);
  assert.equal(session.dirty, true);
  assert.equal(session.canUndo, false);
  session.undo(); session.redo();
  assert.deepEqual(session.modifiers, [1, 14]);
  assert.deepEqual(session.arena().modifierIndices, [1, 14]);
  assert.equal(storage.getItem(MAPMAKER_POLICY.storageKey), oldBytes);
  await session.save();
  const saved = storage.getItem(MAPMAKER_POLICY.storageKey)!;
  assert.equal(JSON.parse(saved).version, 2);
  assert.equal(session.dirty, false);
  assert.equal(storage.getItem('brawlstars.dev.profile.v1'), 'profile sentinel');
  const restored = new MapArchive(game, catalogue, storage);
  session.open(restored.maps[0]);
  assert.deepEqual(session.modifiers, [1, 14]);
  session.toggleModifier(68);
  assert.deepEqual(session.modifiers, [1, 14, 68], 'eligible source row 68 must not disappear with its missing icon');
  assert.throws(() => session.toggleModifier(12), /unavailable/);
  session.create('Fresh');
  assert.deepEqual(session.modifiers, []);
}));

test('invalid modifier identities leave archive bytes intact; valid duplicate input normalizes as native insertion does', () => {
  assert.deepEqual(savedMapMakerModifiers([14, 1, 14, 68]), [1, 14, 68]);
  const storage = new StorageFixture(), environment = catalogue.environments[0];
  const bad = JSON.stringify({ version: 2, build: game.build.sha,
    templates: catalogue.source.csvSha256['csv_logic/map_templates.csv'],
    records: [{ id: 'bad', name: 'Bad', environment: environment.key,
      rows: catalogue.templates[environment.template].rows, modifiers: [2147483647] }] });
  storage.values.set(MAPMAKER_POLICY.storageKey, bad);
  assert.throws(() => new MapArchive(game, catalogue, storage), /modifier identity/);
  assert.equal(storage.getItem(MAPMAKER_POLICY.storageKey), bad);
  assert.equal(storage.writes, 0);
});

test('editing selection during a queued save leaves the later change dirty instead of losing it', async () => {
  const pending: (() => void)[] = [];
  await locks(async () => {
    const storage = new StorageFixture();
    const session = new MapMakerSession(game, catalogue, new MapArchive(game, catalogue, storage));
    session.create('Pending'); session.toggleModifier(1);
    const saving = session.save();
    session.toggleModifier(14);
    pending.shift()!(); await saving;
    assert.deepEqual(session.record?.modifiers, [1]);
    assert.deepEqual(session.modifiers, [1, 14]);
    assert.equal(session.dirty, true);
  }, callback => new Promise(resolve => pending.push(() => resolve(callback()))));
});

test('a mismatched template cannot overwrite a readable archive', async () => locks(async () => {
  const storage = new StorageFixture();
  const session = new MapMakerSession(game, catalogue, new MapArchive(game, catalogue, storage));
  session.create('Original'); await session.save();
  const committed = storage.getItem(MAPMAKER_POLICY.storageKey)!;
  const rows = [...session.draft!.rows];
  const other = catalogue.environments.find(row => catalogue.templates[row.template].rows.length !== rows.length)!;
  assert.ok(other, 'fixture has a template with different dimensions');
  session.selectEnvironment(other.key);
  await assert.rejects(session.save(), /row|dimension|source/i);
  assert.equal(storage.getItem(MAPMAKER_POLICY.storageKey), committed, 'validation must precede the storage write');
  assert.deepEqual(new MapArchive(game, catalogue, storage).maps[0].rows, rows);
}));
