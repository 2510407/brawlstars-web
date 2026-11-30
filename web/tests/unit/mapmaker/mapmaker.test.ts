import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createMapDraft, setMapDraftTile } from '../../../src/platform/mapmaker/map-draft';
import { MAPMAKER_POLICY, MapArchive, MapMakerSession, mapMakerGame, type MapMakerCatalogue } from '../../../src/platform/mapmaker/mapmaker';
import type { GameData } from '../../../src/game/core/types';

const catalogue = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-local/source-catalogue.json', import.meta.url), 'utf8')) as MapMakerCatalogue;
const gameData = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const originalGameData = structuredClone(gameData);
const published = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));

test('two queued writes on one archive cannot overwrite a record using a stale pre-lock collection', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const queued: (() => void)[] = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    locks: { request: (_name: string, callback: () => unknown) => new Promise(resolve => queued.push(() => resolve(callback()))) },
  } });
  try {
    const archive = new MapArchive(templateGameData, catalogue, new FakeStorage());
    const session = sessionFor(archive); session.create('Queued map');
    const record = { id: 'first', name: session.name, environment: session.environment.key, rows: [...session.draft!.rows] };
    const first = archive.save(record);
    const second = archive.save({ ...record, id: 'second' });
    const rejected = assert.rejects(second, /changed during this operation/i);
    assert.equal(queued.length, 2);
    queued.shift()!(); await first;
    queued.shift()!(); await rejected;
    assert.deepEqual(archive.maps.map(row => row.id), ['first']);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
});

test('published scenery preserves base identities and supplies every source palette field in all four environments', () => {
  const combined = mapMakerGame(gameData, catalogue, published.environment);
  for (const row of catalogue.environments) {
    const theme = combined.themes.find(theme => theme.source.Name === row.theme)!;
    for (const field of ['ClutterModel', 'FenceModel', 'RopeFenceModel', 'WaterTileModel']) {
      const id = theme.models[field];
      assert.ok(id && combined.environmentModels[id], `${row.key}/${field} is published`);
      assert.equal(published.environment.modelSources[id].source.apkEntry, 'assets/' + theme.source[field]);
    }
  }
  for (const theme of gameData.themes) {
    const updated = combined.themes.find(row => row.source.Name === theme.source.Name)!;
    assert.deepEqual(updated.source, theme.source);
    for (const [field, id] of Object.entries(theme.models)) assert.equal(updated.models[field], id);
  }
  assert.deepEqual(gameData, originalGameData);
});

const templateGameData = mapMakerGame(gameData, catalogue, {
  themes: ['Default', 'DefaultShowdown'].map(Name => ({ source: { Name }, models: {} })),
  environmentModels: {},
});

class FakeStorage {
  values = new Map<string, string>();
  failWrites = false;
  writes = 0;
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error('quota');
    this.values.set(key, value);
    this.writes += 1;
  }
}

async function withFakeLocks<T>(run: () => Promise<T>): Promise<T> {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { locks: { request: async (_name: string, callback: () => unknown) => callback() } },
  });
  try { return await run(); }
  finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
}

function sessionFor(archive: MapArchive) {
  const session = new MapMakerSession(templateGameData, catalogue, archive);
  session.beginCreate();
  session.selectEnvironment(catalogue.environments[0]!.key);
  return session;
}

function paintCell(rows: readonly string[]) {
  for (let y = 0; y < rows.length; y += 1) {
    for (let x = 0; x < rows[y]!.length; x += 1) {
      if (!/^\d$/.test(rows[y]![x]!)) return { x, y };
    }
  }
  throw new Error('Fixture template has no paintable cell');
}

test('uses the pinned catalogue, real GameData and a separate template GameData', () => {
  assert.equal(catalogue.source.build.sha, gameData.build.sha);
  assert.equal(catalogue.environments.length, 4);
  assert.deepEqual(new Set(catalogue.environments.map(row => row.template)), new Set([
    'Template_Gemgrab', 'Template_Survival', 'Template_Bounty', 'Template_Laserball',
  ]));
  assert.notStrictEqual(templateGameData, gameData);
  assert.notStrictEqual(templateGameData.maps, gameData.maps);
  assert.notStrictEqual(templateGameData.themes, gameData.themes);
  assert.notStrictEqual(templateGameData.environmentModels, gameData.environmentModels);
  assert.deepEqual(templateGameData.maps.slice(-4).map(row => row.Name), catalogue.environments.map(row => catalogue.templates[row.template]!.name));
  assert.equal(gameData.maps.some(row => row.Name.startsWith('Template_')), false);

  const changedCatalogue = structuredClone(catalogue);
  changedCatalogue.source.build.sha = 'different-build';
  assert.throws(() => mapMakerGame(gameData, changedCatalogue, { themes: [], environmentModels: {} }), /different build/i);
});

test('draft painting groups a stroke, preserves source spawns and detects source drift', () => {
  const environment = catalogue.environments[0]!;
  const sourceTemplate = catalogue.templates[environment.template]!;
  const sourceGame = templateGameData;
  const draft = createMapDraft(sourceGame, sourceTemplate.name);
  const snapshotBefore = JSON.stringify(sourceGame);
  const cell = paintCell(draft.rows);
  const original = draft.rows[cell.y]![cell.x]!;
  const replacement = original === 'M' ? '.' : 'M';
  const changed = setMapDraftTile(sourceGame, draft, cell.x, cell.y, replacement);
  assert.equal(changed.rows[cell.y]![cell.x], replacement);
  assert.equal(draft.rows[cell.y]![cell.x], original);

  const session = sessionFor(new MapArchive(sourceGame, catalogue, new FakeStorage()));
  session.create('Fifteen chars!!');
  assert.equal(session.name.length, 15);
  const sessionCell = paintCell(session.draft!.rows);
  const sessionOriginal = session.draft!.rows[sessionCell.y]![sessionCell.x]!;
  session.tile = sessionOriginal === 'M' ? '.' : 'M';
  session.beginStroke();
  session.paint(sessionCell.x, sessionCell.y);
  let other: { x: number; y: number } | undefined;
  for (let y = 0; y < session.draft!.rows.length && !other; y += 1) {
    for (let x = 0; x < session.draft!.rows[y]!.length; x += 1) {
      if ((x !== sessionCell.x || y !== sessionCell.y) && !/^\d$/.test(session.draft!.rows[y]![x]!) && session.draft!.rows[y]![x] !== session.tile) { other = { x, y }; break; }
    }
  }
  assert.ok(other, 'template provides a second paintable cell');
  const spawnPositions = session.draft!.rows.flatMap((row, y) => [...row].flatMap((code, x) => /^\d$/.test(code) ? [{ x, y, code }] : []));
  session.paint(other!.x, other!.y);
  session.endStroke();
  assert.equal(session.canUndo, true);
  session.undo();
  assert.deepEqual(session.draft!.rows, sourceTemplate.rows);
  session.redo();
  assert.equal(session.draft!.rows[sessionCell.y]![sessionCell.x], session.tile);
  for (const spawn of spawnPositions) assert.equal(session.draft!.rows[spawn.y]![spawn.x], spawn.code);
  const spawn = spawnPositions[0]!;
  session.tile = 'M';
  assert.equal(session.paint(spawn.x, spawn.y), false);
  assert.equal(JSON.stringify(sourceGame), snapshotBefore);
  assert.deepEqual(gameData, originalGameData);

  const driftedGame = structuredClone(sourceGame);
  const driftArena = driftedGame.maps.find(row => row.Name === sourceTemplate.name)!;
  driftArena.LocationTheme = `${driftArena.LocationTheme}_drift`;
  assert.throws(() => setMapDraftTile(driftedGame, draft, cell.x, cell.y, replacement), /source arena changed/i);
});

test('session validates names and archive create, stroke, save, reload and remove', async () => withFakeLocks(async () => {
  const storage = new FakeStorage();
  const archive = new MapArchive(templateGameData, catalogue, storage);
  const session = sessionFor(archive);
  assert.throws(() => session.create(''), /map name/i);
  assert.equal(session.draft, null);
  assert.throws(() => session.create('1234567890123456'), /map name/i);
  assert.equal(session.draft, null);
  session.create('Map test');
  assert.equal(session.phase, 'edit');
  assert.equal(session.dirty, true);
  const cell = paintCell(session.draft!.rows);
  session.tile = 'M';
  session.beginStroke();
  session.paint(cell.x, cell.y);
  session.endStroke();
  session.undo();
  session.redo();
  const saved = await session.save();
  assert.equal(saved.name, 'Map test');
  assert.equal(archive.maps.length, 1);
  assert.equal(session.dirty, false);
  assert.equal(storage.writes, 1);

  const reloadedArchive = new MapArchive(templateGameData, catalogue, storage);
  assert.deepEqual(reloadedArchive.maps[0], saved);
  const loaded = sessionFor(reloadedArchive);
  loaded.open(reloadedArchive.maps[0]!);
  assert.equal(loaded.name, 'Map test');
  assert.deepEqual(loaded.draft!.rows, saved.rows);
  await reloadedArchive.remove(saved.id);
  assert.equal(reloadedArchive.maps.length, 0);
  assert.equal(new MapArchive(templateGameData, catalogue, storage).maps.length, 0);
}));

test('storage failure and stale two-tab compare-and-swap do not commit session state', async () => withFakeLocks(async () => {
  const storage = new FakeStorage();
  const firstArchive = new MapArchive(templateGameData, catalogue, storage);
  const secondArchive = new MapArchive(templateGameData, catalogue, storage);
  const first = sessionFor(firstArchive);
  const stale = sessionFor(secondArchive);
  first.create('First');
  stale.create('Stale');

  storage.failWrites = true;
  await assert.rejects(first.save(), /quota/);
  assert.equal(first.record, null);
  assert.equal(firstArchive.maps.length, 0);
  assert.equal(storage.getItem(MAPMAKER_POLICY.storageKey), null);

  storage.failWrites = false;
  await first.save();
  const committed = storage.getItem(MAPMAKER_POLICY.storageKey);
  const staleRowsBefore = stale.draft!.rows;
  await assert.rejects(stale.save(), /changed during this operation/i);
  assert.equal(storage.getItem(MAPMAKER_POLICY.storageKey), committed);
  assert.equal(secondArchive.maps.length, 0);
  assert.equal(stale.record, null);
  assert.strictEqual(stale.draft!.rows, staleRowsBefore);
  assert.equal(storage.writes, 1);

  const removalArchive = new MapArchive(templateGameData, catalogue, storage);
  const record = removalArchive.maps[0]!;
  storage.failWrites = true;
  await assert.rejects(removalArchive.remove(record.id), /quota/);
  assert.equal(removalArchive.maps.length, 1);
  assert.equal(storage.getItem(MAPMAKER_POLICY.storageKey), committed);
}));

test('archive rejects a changed template source fingerprint without rewriting stored data', () => {
  const storage = new FakeStorage();
  const staleEnvelope = JSON.stringify({
    version: MAPMAKER_POLICY.version,
    build: templateGameData.build.sha,
    templates: 'stale-template-source',
    records: [],
  });
  storage.values.set(MAPMAKER_POLICY.storageKey, staleEnvelope);
  assert.throws(() => new MapArchive(templateGameData, catalogue, storage), /another build|invalid data/i);
  assert.equal(storage.getItem(MAPMAKER_POLICY.storageKey), staleEnvelope);
});
