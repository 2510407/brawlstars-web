import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { STUDIO_AUDIO, studioModulation, studioRandom, type StudioEvent } from '../../../src/platform/audio/studio-audio-source';

const CONFIG = { folder: '../research/native/studio-audio/', tolerance: 0 };
const fixture = JSON.parse(readFileSync(`${CONFIG.folder}native-fixtures.json`, 'utf8'));
let randomSteps = 0, cases = 0;
const maximumErrors = { scalar: 0, conversion: 0 };
for (const row of fixture.random) {
  const state = [...row.initial];
  for (const expected of row.steps) {
    assert.deepEqual(studioRandom(state), { word: expected.word, unit: expected.unit });
    assert.deepEqual(state, expected.state); randomSteps++;
  }
}
for (const row of fixture.cases) {
  const event = STUDIO_AUDIO.events[row.guid as keyof typeof STUDIO_AUDIO.events] as StudioEvent;
  const actual = studioModulation(event, row.unit, row.unit);
  const pairs = { volumeValue: row.volume.value, pitchValue: row.pitch.value, normalizedBase: row.normalizedBase, normalizedDelta: row.normalizedDelta, volumeDb: row.gainInput, semitones: row.rateInput, gain: row.gain, rate: row.rate };
  for (const [field, expected] of Object.entries(pairs)) {
    const value = actual[field as keyof typeof actual], error = Math.abs(value - (expected as number));
    const group = field === 'gain' || field === 'rate' ? 'conversion' : 'scalar';
    maximumErrors[group] = Math.max(maximumErrors[group], error);
    assert.ok(error <= CONFIG.tolerance, `${row.guid}:${field} ${value} != ${expected}`);
  }
  cases++;
}
const paths = ['web/src/platform/audio/studio-audio-source.ts', 'web/src/platform/audio/studio-audio-values.json', 'research/native/studio-audio/native-fixtures.json'];
const files = paths.map(path => ({ path, sha256: createHash('sha256').update(readFileSync(`../${path}`)).digest('hex') }));
const report = { status: 'passed', randomSteps, cases, maximumErrors, tolerance: CONFIG.tolerance, files, scope: fixture.scope };
writeFileSync(`${CONFIG.folder}runtime-audit.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
