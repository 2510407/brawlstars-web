export function springBoardPose(cell96: number) {
  if (!Number.isInteger(cell96) || cell96 < -0x80000000 || cell96 > 0x7fffffff) {
    throw new RangeError('SpringBoard cell96 must be a signed 32-bit integer');
  }
  const adjusted = cell96 < 0 ? cell96 + 1 : cell96;
  const angleInt32 = Math.imul(adjusted >> 1, -90);
  return {
    angleInt32,
    angleDegrees: Math.fround(angleInt32),
    diagonalNameRequested: (cell96 & 0x80000001) === 1,
    anchorOffset: 1 as const,
    nativeZ: -30 as const,
  };
}
