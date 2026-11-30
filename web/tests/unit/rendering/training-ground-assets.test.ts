import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { TRAINING_GROUND_LAYOUT } from '../../../src/game/modes/training-layout-build';
import { loadTrainingGroundLayout } from '../../../src/platform/data/training-ground-assets';

const source = new URL('../public' + TRAINING_GROUND_LAYOUT.path, new URL("../../", import.meta.url));

test('Training launcher reads the pinned world layout and retains its source arena', async t => {
  const raw = await readFile(source, 'utf8');
  t.mock.method(globalThis, 'fetch', async (path: string | URL | Request) => {
    assert.equal(path, TRAINING_GROUND_LAYOUT.path);
    return new Response(raw);
  });
  const layout = await loadTrainingGroundLayout();
  assert.equal(layout.sourceArena.Name, 'Training');
  assert.equal(layout.sourceArena.LocationTheme, 'OldTownTutorial');
  assert.equal(layout.sourceArena.GameModeVariation, 'Training');
  assert.equal(layout.mapRows.length, 33);
  assert.ok(layout.mapRows.every(row => row.length === 17));
  assert.equal(layout.targets.length, 4);
});

test('Training launcher rejects modified bytes before using their world coordinates', async t => {
  const raw = await readFile(source, 'utf8');
  t.mock.method(globalThis, 'fetch', async () => new Response(raw + ' '));
  await assert.rejects(loadTrainingGroundLayout(), /identity changed/);
});

test('Training launcher reports an unavailable pinned layout', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  await assert.rejects(loadTrainingGroundLayout(), /HTTP 503/);
});
