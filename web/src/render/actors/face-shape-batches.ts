export interface FaceShapeCommand {
  texture: number;
  vertices: readonly (readonly [number, number, number, number])[];
}

export interface FaceShapeBatch {
  texture: number;
  firstCommandIndex: number;
  commandCount: number;
  positions: number[];
  uvs: number[];
  indices: number[];
}

export function batchFaceShape(commands: readonly FaceShapeCommand[]): FaceShapeBatch[] {
  const batches: FaceShapeBatch[] = [];
  let batch: FaceShapeBatch | undefined;

  const flush = () => {
    if (batch) batches.push(batch);
    batch = undefined;
  };

  commands.forEach((command, commandIndex) => {
    if (!batch || batch.texture !== command.texture) {
      flush();
      batch = {
        texture: command.texture,
        firstCommandIndex: commandIndex,
        commandCount: 0,
        positions: [],
        uvs: [],
        indices: [],
      };
    }

    const vertexOffset = batch.positions.length / 3;
    batch.commandCount++;
    for (const [x, y, u, v] of command.vertices) {
      batch.positions.push(x, -y, 0);
      batch.uvs.push(u, v);
    }
    for (let i = 0; i + 2 < command.vertices.length; i++) {
      batch.indices.push(vertexOffset + i, vertexOffset + i + 1, vertexOffset + i + 2);
    }
  });

  flush();
  return batches;
}
