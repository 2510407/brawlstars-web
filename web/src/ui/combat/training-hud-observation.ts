export const TRAINING_HUD_OBSERVATION = {
  apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
  sourceSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  evidence: 'research/native/android-target-observation/root-training-hud-scalars/hud-matrices.json',
  evidenceSha256: '60f558ee05a7062666af58f561756fc4037a3429852a867a2465806628f8014f',
  logicalViewport: [1024, 576],
  raidMatrix: [1, 0, 0, 1, 0, -20],
} as const;

export function observedTrainingHudMatrix(width: number, height: number, sourceSha256: string): [number, number, number, number, number, number] | null {
  if (sourceSha256 !== TRAINING_HUD_OBSERVATION.sourceSha256) throw new Error('Training HUD observation belongs to another UI source');
  if (width !== TRAINING_HUD_OBSERVATION.logicalViewport[0] || height !== TRAINING_HUD_OBSERVATION.logicalViewport[1]) return null;
  return [...TRAINING_HUD_OBSERVATION.raidMatrix];
}
