import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { compileNativeLoop } from '../../../src/ui/core/native-motion';
import { LOBBY_BACKGROUNDS, lobbyBackgroundLoops, lobbyBackgroundHidden, lobbyThemeMusic, validateLobbyBackground, type LobbyTheme } from '../../../src/ui/lobby/lobby-background';

const read = (theme: LobbyTheme) => JSON.parse(readFileSync(new URL(`../public/assets/native/${LOBBY_BACKGROUNDS[theme].package}/ui.json`, new URL("../../", import.meta.url)), 'utf8')) as NativeData;

test('lobby themes reject a different source build or missing source root', () => {
  for (const theme of ['Default', 'Thunderfrogs'] as const) {
    const data = read(theme);
    validateLobbyBackground(data, theme);
    assert.throws(() => validateLobbyBackground(data, theme === 'Default' ? 'Thunderfrogs' : 'Default'), /source changed/);
    const incomplete = structuredClone(data);
    delete incomplete.exports[LOBBY_BACKGROUNDS[theme].root];
    assert.throws(() => validateLobbyBackground(incomplete, theme), /source changed/);
    const unresolved = structuredClone(data);
    unresolved.source.unresolved.push('fixture');
    assert.throws(() => validateLobbyBackground(unresolved, theme), /source changed/);
  }
});

test('Thunderfrogs retains nested skull and four prop timelines with every authored sample', () => {
  const data = read('Thunderfrogs'), native = new NativeUI(data);
  const loops = lobbyBackgroundLoops(native, 'Thunderfrogs');
  const entries = native.describe('bgr_thunderfrogs', 10).filter(entry => loops.has(entry.path));
  assert.equal(entries.length, 436);
  assert.deepEqual([...new Set(entries.map(entry => entry.id))].sort((a, b) => a - b), [17, 21, 22, 23, 24]);
  assert.deepEqual([17, 21, 22, 23, 24].map(id => data.clips[id].frames.length), [600, 520, 482, 481, 840]);
  for (const id of new Set(entries.map(entry => entry.id))) {
    const clip = data.clips[id], tracks = compileNativeLoop(data, id, {});
    assert.equal(clip.fps, 60);
    clip.frames.forEach((frame, time) => frame.forEach(([, matrix, color], index) => {
      assert.equal(tracks[index].samples[time].transform, `matrix(${data.matrices[matrix].join(' ')})`);
      assert.equal(tracks[index].samples[time].color, color);
    }));
  }
  const hidden = lobbyBackgroundHidden(native, 'Thunderfrogs');
  assert.deepEqual([...hidden], [98, 207, 316, 425].map(index => `bgr_thunderfrogs/@8/@${index}`));
  const svg = native.render(1024, 576, [{ name: 'bgr_thunderfrogs', x: 512, y: 288 }], { loops, hidden });
  assert.equal([...svg.matchAll(/data-native-motion=/g)].length, 436);
  for (const path of hidden) assert.ok(!svg.includes(`data-native-path="${path}"`));
  assert.ok(svg.includes('/assets/native/background_thunderfrogs/atlas-0-straight.webp'));
  assert.equal(lobbyBackgroundLoops(new NativeUI(read('Default')), 'Default').size, 432);
});

test('published lobby graphs and the explicit SVG alpha adapter retain their pinned identities', () => {
  const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
  for (const theme of ['Default', 'Thunderfrogs'] as const) {
    const source = LOBBY_BACKGROUNDS[theme];
    assert.equal(sha(readFileSync(new URL(`../public/assets/native/${source.package}/ui.json`, new URL("../../", import.meta.url)))), source.graphSha256);
  }
  const data = read('Thunderfrogs');
  const adapter = data.textures[0].straightAlpha!;
  assert.equal(sha(readFileSync(new URL(`../public${adapter.path}`, new URL("../../", import.meta.url)))), adapter.sha256);
  assert.notEqual(adapter.path, data.textures[0].path);
  const music = lobbyThemeMusic('Thunderfrogs')!;
  assert.equal(sha(readFileSync(new URL(`../public${music.path}`, new URL("../../", import.meta.url)))), music.sha256);
  assert.equal(music.volume, 0.6); assert.equal(music.loop, true);
  assert.equal(lobbyThemeMusic('Default'), null);
});

test('constant-UV source primitives retain solid fills and the opaque pattern mask', () => {
  const data = read('Thunderfrogs'), native = new NativeUI(data);
  const publication = JSON.parse(readFileSync(new URL('../../../../research/native/lobby-background-current-source/solid-primitives.json', import.meta.url), 'utf8'));
  assert.equal(publication.samples.length, 10);
  for (const sample of publication.samples) {
    const command = data.shapes[sample.shape][sample.command];
    assert.deepEqual(command.solidColor, sample.rgba);
    assert.ok(command.vertices.every(vertex => vertex[2] === sample.uv[0] && vertex[3] === sample.uv[1]));
  }
  assert.deepEqual(data.shapes[2][0].solidColor, [255, 255, 255, 255]);
  assert.ok(native.render(1024, 576, [{ name: 'bgr_thunderfrogs', x: 512, y: 288 }]).includes('fill="rgba(255,255,255,1)"'));
  assert.ok(native.render(1, 1, [{ name: 'bgr_thunderfrogs', x: 0, y: 0 }]).includes('fill="rgba(102,51,0,1)"'));
});
