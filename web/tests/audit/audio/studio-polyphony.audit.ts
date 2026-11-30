import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { studioVictims, studioReleaseWindow } from '../../../src/platform/audio/studio-polyphony';

const CONFIG = { folder: '../research/native/studio-polyphony/' };
const fixtures = JSON.parse(readFileSync(`${CONFIG.folder}native-fixtures.json`, 'utf8'));
let stops = 0;
for (const row of fixtures.scenarios) {
  const voices = row.rows.filter(Boolean), before = JSON.stringify(voices), victims = studioVictims(voices, row.maximum, fixtures.policy);
  assert.equal(voices.filter((v: { state: number }) => v.state >= 1 && v.state <= 4).length, row.nativeCount);
  assert.equal(row.admitted, true); assert.deepEqual(victims.map(v => v.id), row.stopped.map((s: { id: string }) => s.id));
  assert.ok(row.stopped.every((s: { mode: number; flags: number }) => s.mode === 1 && s.flags === 0));
  assert.equal(JSON.stringify(voices), before); stops += victims.length;
}
const files = ['web/src/platform/audio/studio-polyphony.ts', 'web/src/platform/audio/studio-polyphony-values.json', 'research/native/studio-polyphony/native-fixtures.json'].map(path => ({ path, sha256: createHash('sha256').update(readFileSync(`../${path}`)).digest('hex') }));
for (const row of fixtures.releaseScenarios) for (const rate of [24000, 48000, 96000]) {
  const window = studioReleaseWindow(row.clock / rate, rate, row.blockFrames);
  assert.equal(Math.round(window.end * rate), row.deadline); assert.equal(Math.round(window.begin * rate), row.deadline - 64); assert.equal(row.state, 5);
}
const result = { status: 'passed', scenarios: fixtures.scenarios.length, releaseScenarios: fixtures.releaseScenarios.length, releaseClockComparisons: fixtures.releaseScenarios.length * 3, stops, mismatches: [], files, scope: fixtures.scope };
writeFileSync(`${CONFIG.folder}runtime-audit.json`, JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result));
