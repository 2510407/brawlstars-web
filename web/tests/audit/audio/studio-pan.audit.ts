import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { studioPanMatrix } from '../../../src/platform/audio/studio-pan';

const CONFIG = { root: '../', evidence: '../research/native/studio-pan/' } as const;
const fixtures = JSON.parse(await readFile(CONFIG.evidence + 'native-fixtures.json', 'utf8'));
let coefficients = 0;
for (const row of fixtures.cases) { const matrix = studioPanMatrix(row.guid, row.columns); assert.deepEqual(matrix, row.matrix); coefficients += row.rows * row.columns; }
const files = await Promise.all(['web/src/platform/audio/studio-pan.ts', 'web/src/platform/audio/studio-pan-values.json', 'research/native/studio-pan/native-fixtures.json'].map(async path => ({ path, sha256: createHash('sha256').update(await readFile(CONFIG.root + path)).digest('hex') })));
await writeFile(CONFIG.evidence + 'runtime-audit.json', JSON.stringify({ status: 'passed', bindings: fixtures.cases.length, coefficients, files, scope: 'Resource matrix/binding audit against captured original Core handoffs;browser PCM graph verified separately. Native full mixer/resampler is not executed.' }, null, 2) + '\n');
console.log(`PASS ${fixtures.cases.length} source Pan bindings/${coefficients} exact coefficients`);
