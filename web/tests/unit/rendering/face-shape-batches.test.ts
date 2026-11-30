import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { batchFaceShape, type FaceShapeCommand } from '../../../src/render/actors/face-shape-batches';

interface NativeFaceGraph {
  source: string;
  shapes: Record<string, FaceShapeCommand[]>;
}

const graphPath = fileURLToPath(new URL('../../../public/assets/faces/native/graphs/dc03b70dad70c63d.json', import.meta.url));
const graph = JSON.parse(readFileSync(graphPath, 'utf8')) as NativeFaceGraph;

function sourceTriangles(commands: readonly FaceShapeCommand[]) {
  const triangles: { uv: number[]; position: number[] }[] = [];
  commands.forEach(command => {
    for (let i = 0; i + 2 < command.vertices.length; i++) {
      for (const index of [i, i + 1, i + 2]) {
        const [x, y, u, v] = command.vertices[index]!;
        triangles.push({ uv: [u, v], position: [x, -y, 0] });
      }
    }
  });
  return triangles;
}

function batchedTriangles(commands: readonly FaceShapeCommand[]) {
  const triangles: { uv: number[]; position: number[] }[] = [];
  for (const batch of batchFaceShape(commands)) {
    for (const index of batch.indices) {
      triangles.push({
        uv: batch.uvs.slice(index * 2, index * 2 + 2),
        position: batch.positions.slice(index * 3, index * 3 + 3),
      });
    }
  }
  return triangles;
}

test('every real native face shape preserves exact triangle and UV streams', () => {
  assert.equal(graph.source, 'sc/characters.sc');
  let checkedShapes = 0;
  for (const [shapeId, commands] of Object.entries(graph.shapes)) {
    const batches = batchFaceShape(commands);
    assert.deepEqual(batchedTriangles(commands), sourceTriangles(commands), `shape ${shapeId}`);
    assert.equal(batches.reduce((sum, batch) => sum + batch.commandCount, 0), commands.length, `command count ${shapeId}`);
    for (const batch of batches) {
      assert.equal(batch.texture, commands[batch.firstCommandIndex]?.texture, `texture ${shapeId}`);
      assert.ok(batch.commandCount > 0, `nonempty command run ${shapeId}`);
      assert.ok(commands.slice(batch.firstCommandIndex, batch.firstCommandIndex + batch.commandCount)
        .every(command => command.texture === batch.texture), `contiguous texture run ${shapeId}`);
    }
    checkedShapes++;
  }
  assert.equal(checkedShapes, Object.keys(graph.shapes).length);
});

test('different textures form hard boundaries and nonadjacent textures are not regrouped', () => {
  const commands: FaceShapeCommand[] = [
    { texture: 4, vertices: [[0, 0, 0, 0], [1, 0, 1, 0], [0, 1, 0, 1]] },
    { texture: 4, vertices: [[2, 0, 2, 0], [3, 0, 3, 0], [2, 1, 2, 1]] },
    { texture: 9, vertices: [[4, 0, 4, 0], [5, 0, 5, 0], [4, 1, 4, 1]] },
    { texture: 4, vertices: [[6, 0, 6, 0], [7, 0, 7, 0], [6, 1, 6, 1]] },
  ];
  const result = batchFaceShape(commands);
  assert.deepEqual(result.map(batch => [batch.texture, batch.firstCommandIndex, batch.commandCount]), [[4, 0, 2], [9, 2, 1], [4, 3, 1]]);
  assert.deepEqual(result[0]?.indices, [0, 1, 2, 3, 4, 5]);
});

test('zero, one and two vertex commands are retained and do not disturb per-command offsets', () => {
  const commands: FaceShapeCommand[] = [
    { texture: 2, vertices: [] },
    { texture: 2, vertices: [[1, 2, 0.1, 0.2]] },
    { texture: 2, vertices: [[3, 4, 0.3, 0.4], [5, 6, 0.5, 0.6]] },
    { texture: 2, vertices: [[7, 8, 0.7, 0.8], [9, 10, 0.9, 1], [11, 12, 1.1, 1.2], [13, 14, 1.3, 1.4]] },
    { texture: 2, vertices: [[15, 16, 1.5, 1.6], [17, 18, 1.7, 1.8], [19, 20, 1.9, 2]] },
  ];
  const [batch] = batchFaceShape(commands);
  assert.ok(batch);
  assert.equal(batch.firstCommandIndex, 0);
  assert.equal(batch.commandCount, 5);
  assert.deepEqual(batch.indices, [3, 4, 5, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(batchedTriangles(commands), sourceTriangles(commands));
  assert.equal(batch.positions.length / 3, 10);
  assert.equal(batch.uvs.length / 2, 10);
});
