import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

type CsvRow = Record<string, string>;
type Group = {
  typeRaw: string;
  seasonRaw: string;
  rowsRaw: CsvRow[];
  analysis: {
    rowCount: number;
    index: {
      unique: boolean;
      contiguousWithinObservedBounds: boolean;
      minRaw: string | null;
      maxRaw: string | null;
      duplicateValues: string[];
      missingValuesWithinObservedBounds: string[];
      nonNumericRawValues: string[];
    };
    progress: {
      missingProgressStartIndicesRaw: string[];
      missingProgressIndicesRaw: string[];
      nonNumericProgressStartIndicesRaw: string[];
      nonNumericProgressIndicesRaw: string[];
      adjacentThresholdMismatches: Array<{
        indexRaw: string;
        nextIndexRaw: string;
        expectedNextProgressStart: number;
        actualNextProgressStartRaw: string;
        difference: number;
      }>;
    };
    validationStatus: string;
  };
};

const root = new URL('../../../../', import.meta.url);
const csvPath = new URL('research/native/pass-state-inputs/discovered-tables/assets/csv_logic/milestones.csv', root);
const cataloguePath = new URL('research/native/pass-milestone-inputs/catalogue.json', root);
const discoveryPath = new URL('research/native/pass-state-inputs/table-discovery.json', root);
const csvBytes = readFileSync(csvPath);
const catalogue = JSON.parse(readFileSync(cataloguePath, 'utf8')) as {
  format: string;
  source: {
    csvPath: string;
    csvSha256: string;
    apkSha256: string;
    expectedApkSha256: string;
    apkIdentityMatchesExpected: boolean;
    discoveryPath: string;
    discoveredCsvEntriesDecoded: number;
  };
  scope: {
    typeRawValues: string[];
    grouping: string;
    fieldNames: string[];
    selectedNamedRowCount: number;
    groupCount: number;
    rawValuesPreservedAsStrings: boolean;
    emptyFieldsRemainEmptyStrings: boolean;
    activeSeasonSelected: boolean;
    accountStateEstablished: boolean;
  };
  groups: Group[];
};
const discovery = JSON.parse(readFileSync(discoveryPath, 'utf8')) as {
  apkSha256: string;
  csvEntriesDecoded: number;
};

function parseCsv(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"' && cell.length === 0) {
      quoted = true;
    } else if (char === ',') {
      record.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      record.push(cell);
      if (record.some(value => value.length > 0)) records.push(record);
      record = [];
      cell = '';
      if (char === '\r' && text[i + 1] === '\n') i += 1;
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error('Unclosed quoted cell in milestones.csv');
  if (cell.length > 0 || record.length > 0) {
    record.push(cell);
    records.push(record);
  }
  return records;
}

const csvText = csvBytes.toString('utf8').replace(/^\uFEFF/, '');
const [header, ...sourceRecords] = parseCsv(csvText);
assert.ok(header, 'CSV must have a header row');
const sourceRows: CsvRow[] = sourceRecords.map((values, rowIndex) => {
  assert.equal(values.length, header.length, `CSV row ${rowIndex + 2} field count`);
  return Object.fromEntries(header.map((name, index) => [name!, values[index]!])) as CsvRow;
});
const namedRows = sourceRows.filter(row => !(row.Type === 'int' && row.Name === 'string'));
const selectedRows = namedRows.filter(row => ['9', '10', '12'].includes(row.Type));

function int(raw: string): number | null {
  if (!/^[+-]?\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

function groupKey(typeRaw: string, seasonRaw: string): string {
  return JSON.stringify([typeRaw, seasonRaw]);
}

function deriveGroupChecks(rows: CsvRow[]) {
  const indexed = rows.map(row => ({ row, index: int(row.Index) }));
  const numericIndices = indexed.filter(item => item.index !== null).map(item => item.index as number);
  const uniqueSorted = [...new Set(numericIndices)].sort((a, b) => a - b);
  const duplicates = [...new Set(numericIndices.filter((value, i) => numericIndices.indexOf(value) !== i))].sort((a, b) => a - b);
  const invalidIndices = indexed.filter(item => item.index === null).map(item => item.row.Index);
  const missingIndices = uniqueSorted.length
    ? Array.from({ length: uniqueSorted.at(-1)! - uniqueSorted[0]! + 1 }, (_, i) => uniqueSorted[0]! + i)
      .filter(value => !new Set(uniqueSorted).has(value))
    : [];
  const missingStart = rows.filter(row => row.ProgressStart === '').map(row => row.Index);
  const missingProgress = rows.filter(row => row.Progress === '').map(row => row.Index);
  const invalidStart = rows.filter(row => row.ProgressStart !== '' && int(row.ProgressStart) === null).map(row => row.Index);
  const invalidProgress = rows.filter(row => row.Progress !== '' && int(row.Progress) === null).map(row => row.Index);
  const ordered = [...indexed].filter(item => item.index !== null).sort((a, b) => a.index! - b.index!);
  const thresholdMismatches = [];
  for (let i = 0; i + 1 < ordered.length; i += 1) {
    const current = ordered[i]!;
    const next = ordered[i + 1]!;
    if (next.index !== current.index! + 1) continue;
    const start = int(current.row.ProgressStart);
    const amount = int(current.row.Progress);
    const nextStart = int(next.row.ProgressStart);
    if (start === null || amount === null || nextStart === null) continue;
    const expected = start + amount;
    if (expected !== nextStart) thresholdMismatches.push({
      indexRaw: current.row.Index,
      nextIndexRaw: next.row.Index,
      expectedNextProgressStart: expected,
      actualNextProgressStartRaw: next.row.ProgressStart,
      difference: nextStart - expected,
    });
  }
  const hasAnomaly = invalidIndices.length > 0 || duplicates.length > 0 || missingStart.length > 0
    || missingProgress.length > 0 || invalidStart.length > 0 || invalidProgress.length > 0
    || thresholdMismatches.length > 0;
  return {
    rowCount: rows.length,
    index: {
      unique: duplicates.length === 0 && invalidIndices.length === 0 && uniqueSorted.length === rows.length,
      contiguousWithinObservedBounds: missingIndices.length === 0 && invalidIndices.length === 0,
      minRaw: uniqueSorted.length ? String(uniqueSorted[0]) : null,
      maxRaw: uniqueSorted.length ? String(uniqueSorted.at(-1)) : null,
      duplicateValues: duplicates.map(String),
      missingValuesWithinObservedBounds: missingIndices.map(String),
      nonNumericRawValues: invalidIndices,
    },
    progress: {
      missingProgressStartIndicesRaw: missingStart,
      missingProgressIndicesRaw: missingProgress,
      nonNumericProgressStartIndicesRaw: invalidStart,
      nonNumericProgressIndicesRaw: invalidProgress,
      adjacentThresholdMismatches: thresholdMismatches,
    },
    validationStatus: hasAnomaly ? 'anomalies_detected'
      : missingIndices.length ? 'noncontiguous_observed_indices' : 'contiguous_observed_indices',
  };
}

test('catalogue provenance matches the actual CSV and discovery inventory', () => {
  const actualSha256 = createHash('sha256').update(csvBytes).digest('hex');
  assert.equal(catalogue.source.csvSha256, actualSha256);
  assert.equal(catalogue.source.csvPath.replaceAll('\\', '/'), 'research/native/pass-state-inputs/discovered-tables/assets/csv_logic/milestones.csv');
  assert.equal(catalogue.source.apkSha256, discovery.apkSha256);
  assert.equal(catalogue.source.expectedApkSha256, '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88');
  assert.equal(catalogue.source.apkIdentityMatchesExpected, discovery.apkSha256 === catalogue.source.expectedApkSha256);
  assert.equal(catalogue.source.discoveryPath.replaceAll('\\', '/'), 'research/native/pass-state-inputs/table-discovery.json');
  assert.equal(catalogue.source.discoveredCsvEntriesDecoded, discovery.csvEntriesDecoded);
});

test('all extracted raw cells and exact Type/Season groups match independent CSV parsing', () => {
  assert.equal(catalogue.format, 'pass-milestone-raw-catalogue-v1');
  assert.deepEqual(catalogue.scope.fieldNames, header);
  assert.deepEqual(catalogue.scope.typeRawValues, ['9', '10', '12']);
  assert.equal(catalogue.scope.grouping, 'exact raw Type and Season strings');
  assert.equal(catalogue.scope.selectedNamedRowCount, selectedRows.length);
  assert.equal(selectedRows.length, 7120);
  assert.equal(catalogue.scope.rawValuesPreservedAsStrings, true);
  assert.equal(catalogue.scope.emptyFieldsRemainEmptyStrings, true);
  assert.equal(catalogue.scope.activeSeasonSelected, false);
  assert.equal(catalogue.scope.accountStateEstablished, false);

  const expectedGroups = new Map<string, CsvRow[]>();
  for (const row of selectedRows) {
    const key = groupKey(row.Type, row.Season);
    const groupRows = expectedGroups.get(key) ?? [];
    groupRows.push(row);
    expectedGroups.set(key, groupRows);
  }
  assert.equal(expectedGroups.size, 150);
  assert.equal(catalogue.scope.groupCount, expectedGroups.size);
  assert.equal(catalogue.groups.length, expectedGroups.size);
  assert.deepEqual(catalogue.groups.map(group => groupKey(group.typeRaw, group.seasonRaw)), [...expectedGroups.keys()],
    'native group order follows the first source occurrence, without Type/Season sorting');
  assert.equal(new Set(catalogue.groups.map(group => groupKey(group.typeRaw, group.seasonRaw))).size, expectedGroups.size);

  const seen = new Set<string>();
  for (const group of catalogue.groups) {
    const key = groupKey(group.typeRaw, group.seasonRaw);
    const expected = expectedGroups.get(key);
    assert.ok(expected, `unexpected Type/Season group ${key}`);
    assert.ok(!seen.has(key), `duplicate Type/Season group ${key}`);
    seen.add(key);
    assert.deepEqual(group.rowsRaw, expected, `raw cell/source-order mismatch for Type ${group.typeRaw}, Season ${group.seasonRaw}`);
    for (const row of group.rowsRaw) {
      assert.deepEqual(Object.keys(row), header);
      for (const value of Object.values(row)) assert.equal(typeof value, 'string');
    }
  }
  assert.deepEqual(seen, new Set(expectedGroups.keys()));
  assert.ok(selectedRows.some(row => Object.values(row).some(value => value === '')));
});

test('reported group checks are derivable and sparse Type 12 indexes stay observations', () => {
  const mismatchesByGroup: string[] = [];
  for (const group of catalogue.groups) {
    const derived = deriveGroupChecks(group.rowsRaw);
    assert.equal(group.analysis.rowCount, derived.rowCount, `row count for ${group.typeRaw}/${group.seasonRaw}`);
    assert.deepEqual(group.analysis.index, derived.index, `index analysis for ${group.typeRaw}/${group.seasonRaw}`);
    assert.deepEqual({
      missingProgressStartIndicesRaw: group.analysis.progress.missingProgressStartIndicesRaw,
      missingProgressIndicesRaw: group.analysis.progress.missingProgressIndicesRaw,
      nonNumericProgressStartIndicesRaw: group.analysis.progress.nonNumericProgressStartIndicesRaw,
      nonNumericProgressIndicesRaw: group.analysis.progress.nonNumericProgressIndicesRaw,
      adjacentThresholdMismatches: group.analysis.progress.adjacentThresholdMismatches,
    }, {
      missingProgressStartIndicesRaw: derived.progress.missingProgressStartIndicesRaw,
      missingProgressIndicesRaw: derived.progress.missingProgressIndicesRaw,
      nonNumericProgressStartIndicesRaw: derived.progress.nonNumericProgressStartIndicesRaw,
      nonNumericProgressIndicesRaw: derived.progress.nonNumericProgressIndicesRaw,
      adjacentThresholdMismatches: derived.progress.adjacentThresholdMismatches,
    }, `progress analysis for ${group.typeRaw}/${group.seasonRaw}`);
    assert.equal(group.analysis.validationStatus, derived.validationStatus, `status for ${group.typeRaw}/${group.seasonRaw}`);
    if (group.analysis.progress.adjacentThresholdMismatches.length) mismatchesByGroup.push(`${group.typeRaw}/${group.seasonRaw}`);
  }
  assert.deepEqual(mismatchesByGroup, []);

  const type9and10 = catalogue.groups.filter(group => group.typeRaw === '9' || group.typeRaw === '10');
  assert.ok(type9and10.length > 0);
  for (const group of type9and10) {
    assert.equal(group.analysis.index.contiguousWithinObservedBounds, true, `Type ${group.typeRaw} Season ${group.seasonRaw} index continuity`);
    assert.deepEqual(group.analysis.progress.adjacentThresholdMismatches, []);
    assert.deepEqual(group.analysis.progress.missingProgressStartIndicesRaw, []);
    assert.deepEqual(group.analysis.progress.missingProgressIndicesRaw, []);
  }

  const type12Seasons = catalogue.groups.filter(group => group.typeRaw === '12').map(group => Number(group.seasonRaw)).sort((a, b) => a - b);
  assert.deepEqual(type12Seasons, Array.from({ length: 36 }, (_, i) => i + 21));
  for (const group of catalogue.groups.filter(item => item.typeRaw === '12' && Number(item.seasonRaw) >= 21 && Number(item.seasonRaw) <= 44)) {
    assert.equal(group.analysis.validationStatus, 'noncontiguous_observed_indices', `Type 12 Season ${group.seasonRaw}`);
    assert.ok(group.analysis.index.missingValuesWithinObservedBounds.length > 0);
  }
});
