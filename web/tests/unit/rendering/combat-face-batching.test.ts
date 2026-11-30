import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, OrthographicCamera, Texture, type BufferGeometry } from 'three';
import { CombatClip, CombatGraphLibrary, type CombatGraph, type ClipPart } from '../../../src/render/combat/combat-clip';

function fixture() {
  const quad = (texture: number, x: number) => ({ texture, vertices: [[x, 0, 0, 0], [x + 1, 0, 1, 0], [x, 1, 0, 1], [x + 1, 1, 1, 1]] });
  const graph = {
    source: 'isolated-fixture', sourceSha256: '', exports: { root: 10 },
    clips: { 10: { children: [0], blending: [0], frames: [[[0, 0, 0]]], fps: 30, labels: {} } },
    shapes: { 0: [quad(0, 0), quad(0, 2), quad(1, 4), { texture: 1, vertices: [[8, 0, 0, 0], [9, 0, 1, 0]] }], 1: [quad(0, 10)] },
    matrices: [[1, 0, 0, 1, 0, 0]], colors: [[255, 255, 255, 255, 0, 0, 0]], texts: {}, modifiers: {}, textures: [],
  } as unknown as CombatGraph;
  return { graph, textures: [new Texture(), new Texture()] };
}

function triangles(geometry: BufferGeometry) {
  const result: number[] = [], indices = geometry.index!, positions = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
  for (let i = 0; i < indices.count; i++) {
    const index = indices.getX(i);
    result.push(positions.getX(index), positions.getY(index), positions.getZ(index), uv.getX(index), uv.getY(index));
  }
  return result;
}

test('isolated face mode preserves triangle attributes and shared-scene mode retains every command', () => {
  const { graph, textures } = fixture(), original = JSON.stringify(graph);
  const ordinary = new CombatGraphLibrary(graph, textures), face = new CombatGraphLibrary(graph, textures, false, 'isolated-face-target');
  try {
    assert.equal(ordinary.geometries.size, 5); assert.equal(face.geometries.size, 3);
    assert.deepEqual(ordinary.commandsFor(0).map(command => command.commandCount), [1, 1, 1, 1]);
    assert.deepEqual(face.commandsFor(0).map(command => [command.geometryKey, command.commandCount]), [['0/0', 2], ['0/2', 2]]);
    const expand = (library: CombatGraphLibrary) => library.commandsFor(0).flatMap(command => triangles(library.geometries.get(command.geometryKey)!));
    assert.deepEqual(expand(face), expand(ordinary));
    assert.equal(JSON.stringify(graph), original);
  } finally { ordinary.dispose(); face.dispose(); textures.forEach(texture => texture.dispose()); }
});

test('batched render ordering retains original command offsets across consecutive parts', () => {
  const { graph, textures } = fixture(), library = new CombatGraphLibrary(graph, textures, false, 'isolated-face-target');
  const clip = new CombatClip(library, 'root');
  try {
    const parts: ClipPart[] = [0, 1].map(shape => ({ path: `part-${shape}`, shape, matrix: [1, 0, 0, 1, 0, 0], color: [255, 255, 255, 255, 0, 0, 0], blend: 0 }));
    clip.setParts(parts, new OrthographicCamera(), 1, 0, 1);
    const meshes = clip.root.children as Mesh[];
    assert.equal(meshes.length, 3);
    const base = meshes[0].renderOrder;
    assert.deepEqual(meshes.map(mesh => mesh.renderOrder - base), [0, 2, 4]);
    assert.equal(meshes[0].geometry, library.geometries.get('0/0'));
    assert.equal(meshes[1].geometry, library.geometries.get('0/2'));
  } finally { clip.dispose(); library.dispose(); textures.forEach(texture => texture.dispose()); }
});

test('isolated batching rejects masked use and releases each owned geometry once', () => {
  const { graph, textures } = fixture();
  assert.throws(() => new CombatGraphLibrary(graph, textures, true, 'isolated-face-target'), /does not support masks/);
  const library = new CombatGraphLibrary(graph, textures, false, 'isolated-face-target');
  let disposed = 0;
  for (const geometry of library.geometries.values()) geometry.addEventListener('dispose', () => disposed++);
  library.dispose(); library.dispose();
  assert.equal(disposed, 3); assert.equal(library.geometries.size, 0);
  assert.throws(() => library.commandsFor(0), /missing/);
  textures.forEach(texture => texture.dispose());
});
