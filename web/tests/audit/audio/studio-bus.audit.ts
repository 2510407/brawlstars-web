import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { studioBusVolume } from '../../../src/platform/audio/studio-bus';

const CONFIG = { root: '../', evidence: '../research/native/studio-spatial/', tolerance: 0 } as const;
const fixtures = JSON.parse(await readFile(CONFIG.evidence + 'native-fixtures.json', 'utf8'));
const mismatches: unknown[] = [], errors = { curve: 0, db: 0, gain: 0 };
for (const row of fixtures.cases) {
  if (row.input < 0 || row.input > 1) continue;
  const actual = studioBusVolume(row.input);
  for (const key of ['curve', 'db', 'gain'] as const) {
    const error = Math.abs(actual[key] - row[key]); errors[key] = Math.max(errors[key], error);
    if (error > CONFIG.tolerance) mismatches.push({ input: row.input, key, expected: row[key], actual: actual[key], error });
  }
}
const files = await Promise.all(['web/src/platform/audio/studio-bus.ts', 'web/src/platform/audio/studio-bus-values.json', 'research/native/studio-spatial/native-fixtures.json'].map(async path => ({ path, sha256: createHash('sha256').update(await readFile(CONFIG.root + path)).digest('hex') })));
await writeFile(CONFIG.evidence + 'runtime-audit.json', JSON.stringify({ status: mismatches.length ? 'failed' : 'passed', cases: fixtures.cases.filter((row: { input: number }) => row.input >= 0 && row.input <= 1).length, maximumErrors: errors, mismatches, files, scope: fixtures.scope }, null, 2) + '\n');
assert.deepEqual(mismatches, []);
console.log('PASS source SFX bus curve/mapping/gain against original ARM64; errors', errors);
