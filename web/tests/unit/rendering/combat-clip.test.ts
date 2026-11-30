import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CombatTimeline, type CombatGraph } from '../../../src/render/combat/combat-clip';

const ASSETS = new URL('../../../public', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('./assets/projectiles/manifest.json', ASSETS + '/'), 'utf8'));
function graph(source: string): CombatGraph { return JSON.parse(readFileSync(new URL('.' + manifest.graphs[source].path, ASSETS + '/'), 'utf8')); }

test('every projectile source export resolves complete animated display lists with finite transforms and colors', () => {
  let exports = 0, animated = 0;
  for (const source of Object.keys(manifest.graphs)) {
    const data = graph(source);
    assert.deepEqual(data.modifiers, {}); assert.deepEqual(data.texts, {});
    for (const root of Object.values(data.exports)) {
      const player = new CombatTimeline(data, root), clip = data.clips[root];
      const states = new Set<string>();
      for (let tick = 0; tick <= 90; tick += 3) {
        const time = tick / 60, frame = Math.floor(time * clip.fps + 1e-7) % clip.frames.length;
        const parts = player.sample(time, frame);
        for (const part of parts) {
          assert.ok(part.matrix.every(Number.isFinite)); assert.ok(part.color.every(Number.isFinite));
          assert.ok(data.shapes[part.shape]); assert.ok([0, 3, 4, 8].includes(part.blend));
        }
        states.add(JSON.stringify(parts));
      }
      if (states.size > 1) animated++;
      exports++;
    }
  }
  assert.equal(exports, 316);
  assert.ok(animated > 200, `Unexpectedly frozen exports: ${animated}/${exports}`);
});

test('compressed native frames contain the source placements missing from the previous flattened rasters', () => {
  const data = graph('sc/effects_brawler.sc');
  const crow = data.clips[data.exports.crow_def_atk_projectile];
  assert.equal(crow.frames.length, 13);
  assert.equal(new Set(crow.frames.map(frame => JSON.stringify(frame))).size, 13);
  const shelly = new CombatTimeline(data, data.exports.bullet_shotgun_def_blue_long);
  assert.notDeepEqual(shelly.sample(0, 0), shelly.sample(0.1, 0), 'A fixed root must not freeze its child animation');
});

test('a disappearing child restarts its own clock when it returns while persistent children keep advancing', () => {
  const data: CombatGraph = {
    source: 'fixture', sourceSha256: '', exports: { root: 1 }, textures: [], modifiers: {}, texts: {},
    matrices: [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 10, 0]], colors: [[255, 255, 255, 255, 0, 0, 0]],
    shapes: { 3: [] }, clips: {
      1: { children: [2], blending: [0], fps: 2, labels: {}, frames: [[[0, 0, 0]], []] },
      2: { children: [3], blending: [0], fps: 2, labels: {}, frames: [[[0, 0, 0]], [[0, 1, 0]]] },
    },
  };
  const player = new CombatTimeline(data, 1);
  assert.equal(player.sample(0, 0)[0].matrix[4], 0);
  assert.equal(player.sample(0.5, 0)[0].matrix[4], 10);
  assert.deepEqual(player.sample(0.75, 1), []);
  assert.equal(player.sample(0.9, 0)[0].matrix[4], 0);
  assert.equal(player.sample(1.4, 0)[0].matrix[4], 10);
  assert.equal(player.sample(0, 0)[0].matrix[4], 0, 'Rewinding restarts the instance timeline');
});

test('native random-start modes distinguish playback and a held variant; named normal/special containers stay on their normal root frame', () => {
  const data = graph('sc/effects_brawler.sc');
  const root = data.exports.crow_def_atk_projectile;
  const playing = new CombatTimeline(data, root, 1, () => 0.5);
  const held = new CombatTimeline(data, root, 2, () => 0.5);
  assert.equal(playing.rootStart, 6); assert.equal(playing.rootFrozen, false);
  assert.equal(held.rootStart, 6); assert.equal(held.rootFrozen, true);
  const groups = Object.entries(data.clips).filter(([, clip]) => (clip.names ?? []).includes('normal') && (clip.names ?? []).includes('special') && [2, 3].includes(clip.frames.length));
  assert.ok(groups.length > 0);
  for (const [id] of groups) {
    const player = new CombatTimeline(data, Number(id), 2, () => 0.5);
    assert.equal(player.grouped, true); assert.equal(player.rootStart, 0); assert.equal(player.rootFrozen, true);
  }
});
