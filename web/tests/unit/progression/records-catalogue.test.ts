import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildRecordsCatalogue, recordGroupProgress } from '../../../src/ui/progression/records-catalogue';
import type { BrawlerData, Row } from '../../../src/game/core/types';
import type { Profile } from '../../../src/platform/profile/profile';
import type { HistoryEntry } from '../../../src/platform/profile/history';

const root = new URL('../../../../', import.meta.url);
const csvPath = new URL('research/native/trophy-world-records-inputs/apk/csv_logic/records.csv', root);
const publishedPath = new URL('../../../public/assets/native/records/data.json', import.meta.url);
const rosterPath = new URL('../../../public/assets/game-data.json', import.meta.url);

function parseCsv(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.length === 0) quoted = true;
    else if (char === ',') { record.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      record.push(cell);
      if (record.some(value => value.length > 0)) records.push(record);
      record = []; cell = '';
      if (char === '\r' && text[i + 1] === '\n') i += 1;
    } else cell += char;
  }
  if (quoted) throw new Error('Unclosed quoted cell in records.csv');
  if (cell.length > 0 || record.length > 0) { record.push(cell); records.push(record); }
  return records;
}

const csvRecords = parseCsv(readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, ''));
const csvHeader = csvRecords[0]!;
const csvRows = csvRecords.slice(2).map((cells, index) => {
  assert.equal(cells.length, csvHeader.length, `records.csv row ${index + 3} field count`);
  return Object.fromEntries(csvHeader.map((key, i) => [key!, cells[i]!])) as Row;
});
const published = JSON.parse(readFileSync(publishedPath, 'utf8')) as {
  records: Row[];
  texts: { EN: Record<string, string>; FR: Record<string, string> };
};
const gameData = JSON.parse(readFileSync(rosterPath, 'utf8')) as { roster: BrawlerData[] };

const realRows = csvRows;
const realTexts = published.texts.EN;
const realRoster = gameData.roster;

function row(name: string, fields: Partial<Row> = {}): Row {
  return {
    Name: name, Disabled: '', Tracker: 'hero_wins', TrackerValue: '1', GameplayGoal: '',
    TargetHero: 'ShotgunGirl', TargetGameModes: '', PreviousTier: '', Groupings: '',
    TitleTID: 'TITLE', DescriptionTID: '', ...fields,
  };
}

const hero = realRoster.find(item => item.character.Name === 'ShotgunGirl');
assert.ok(hero, 'the public roster must include ShotgunGirl');
const fixtureRoster = [hero];
const fixtureTexts = {
  TITLE: 'Record <BRAWLER> <TrackerValue>',
  DESCRIPTION: 'Win <GameplayGoal> matches with <BRAWLER>',
  SHARED: 'Shared <TrackerValue>',
};

function historyEntry(brawler: string, victory: boolean): HistoryEntry {
  return { brawler, date: '2026-01-01T00:00:00.000Z', victory, trophyChange: 0, kills: 0, duration: 1, rank: 1, mode: 'GemGrab', team: 0, ranked: true };
}

function progressProfile(history: HistoryEntry[], played = history.length, wins = history.filter(item => item.victory).length): Profile {
  return { history, played, wins } as Profile;
}

test('builds the catalogue from the actual 977-row CSV and the published roster/localization', () => {
  assert.equal(realRows.length, 977);
  assert.equal(published.records.length, 977);
  assert.deepEqual(realRows, published.records, 'the public records resource must match the source CSV rows');
  assert.equal(realRoster.length, 111);

  const before = JSON.stringify({ rows: realRows, texts: realTexts, roster: realRoster });
  const catalogue = buildRecordsCatalogue(realRows, realTexts, realRoster);
  assert.equal(catalogue.length, 299);
  assert.equal(catalogue.reduce((sum, group) => sum + group.tiers.length, 0), 802);
  assert.equal(new Set(catalogue.flatMap(group => group.tiers.map(tier => tier.row.Name))).size, 802);
  assert.ok(catalogue.some(group => group.heroId && group.heroName));
  assert.ok(catalogue.some(group => group.heroId === null));
  for (const group of catalogue) {
    assert.ok(group.tiers.length > 0);
    assert.equal(group.tiers[0]!.row.PreviousTier?.trim() ?? '', '');
    for (let i = 0; i < group.tiers.length; i += 1) {
      const tier = group.tiers[i]!;
      assert.notEqual(tier.row.Disabled?.trim().toLowerCase(), 'true');
      assert.ok(Number.isFinite(tier.target));
      assert.equal(tier.row, realRows.find(source => source.Name === tier.row.Name));
      if (i > 0) assert.equal(tier.row.PreviousTier, group.tiers[i - 1]!.row.Name);
    }
  }
  const arcade = catalogue.find(group => group.heroId === '8bit' && group.tracker === 'hero_wins');
  assert.ok(arcade);
  assert.deepEqual(arcade.tiers.map(tier => tier.target), [20, 50, 100, 200, 300]);
  assert.equal(arcade.tiers[0]!.title, 'BEGINNER 8-BIT');
  assert.equal(arcade.tiers[0]!.description, 'Win 20 Games with 8-BIT');
  assert.deepEqual(arcade.tiers[0]!.unresolved, []);
  assert.equal(JSON.stringify({ rows: realRows, texts: realTexts, roster: realRoster }), before, 'catalogue construction must not mutate caller-owned inputs');
});

test('excludes disabled rows, headers, invalid targets, and unresolved hero identifiers', () => {
  const rows = [
    row('Enabled'), row('Disabled', { Disabled: 'TRUE' }), row('Name'), row('TypeRow', { Name: 'string' }),
    row('NoTarget', { TrackerValue: '' }), row('BadNumber', { TrackerValue: 'Infinity' }), row('Zero', { TrackerValue: '0' }), row('Negative', { TrackerValue: '-2' }),
    row('UnknownHero', { TargetHero: 'MissingBrawler' }),
  ];
  const catalogue = buildRecordsCatalogue(rows, fixtureTexts, fixtureRoster);
  assert.deepEqual(catalogue.flatMap(group => group.tiers.map(tier => tier.row.Name)), ['Enabled']);
});

test('inherits the first non-empty description TID and resolves each tier with its own values', () => {
  const rows = [
    row('First', { TrackerValue: '1', GameplayGoal: '3', DescriptionTID: 'DESCRIPTION' }),
    row('Second', { TrackerValue: '2', GameplayGoal: '8', DescriptionTID: '', PreviousTier: 'First' }),
  ];
  const [group] = buildRecordsCatalogue(rows, fixtureTexts, fixtureRoster);
  assert.ok(group);
  assert.deepEqual(group.tiers.map(tier => tier.description), ['Win 3 matches with SHELLY', 'Win 8 matches with SHELLY']);
  assert.deepEqual(group.tiers.map(tier => tier.unresolved), [[], []]);
});

test('keeps Groupings families separate by concrete game mode', () => {
  const rows = [
    row('Gem1', { Groupings: 'mode-family', TargetGameModes: 'GemGrab' }),
    row('Gem2', { Groupings: 'mode-family', TargetGameModes: 'GemGrab', PreviousTier: 'Gem1', TrackerValue: '2' }),
    row('Ball1', { Groupings: 'mode-family', TargetGameModes: 'BrawlBall' }),
    row('Solo1', { Groupings: 'mode-family', TargetGameModes: 'Showdown' }),
    row('Duo1', { Groupings: 'mode-family', TargetGameModes: 'DuoShowdown' }),
  ];
  const catalogue = buildRecordsCatalogue(rows, fixtureTexts, fixtureRoster);
  assert.equal(catalogue.length, 4);
  assert.deepEqual(catalogue.map(group => group.tiers.length).sort(), [1, 1, 1, 2]);
  assert.equal(new Set(catalogue.map(group => group.id)).size, 4);
});

test('rejects unknown links and cycles without emitting partial tiers', () => {
  const rows = [
    row('MissingParentChild', { PreviousTier: 'Absent' }),
    row('CycleA', { PreviousTier: 'CycleB' }), row('CycleB', { PreviousTier: 'CycleA' }),
    row('Independent', { TargetHero: '', Tracker: 'account_wins' }),
  ];
  const catalogue = buildRecordsCatalogue(rows, fixtureTexts, fixtureRoster);
  assert.deepEqual(catalogue.map(group => group.tiers.map(tier => tier.row.Name)), [['Independent']]);
});

test('drops an entire branched tier chain because its order is ambiguous', () => {
  const rows = [
    row('Root'), row('Left', { PreviousTier: 'Root' }), row('LeftChild', { PreviousTier: 'Left' }),
    row('Right', { PreviousTier: 'Root' }),
    row('OtherRoot', { TargetHero: '', Tracker: 'account_wins' }),
  ];
  const catalogue = buildRecordsCatalogue(rows, fixtureTexts, fixtureRoster);
  assert.deepEqual(catalogue.map(group => group.tiers.map(tier => tier.row.Name)), [['OtherRoot']]);
});

test('reports null progress for incomplete or internally inconsistent history', () => {
  const [group] = buildRecordsCatalogue([
    row('One', { TrackerValue: '1' }), row('Two', { TrackerValue: '2', PreviousTier: 'One' }),
  ], fixtureTexts, fixtureRoster);
  assert.ok(group);
  const partial = progressProfile([historyEntry(hero.id, true)], 2, 1);
  const wrongWinCount = progressProfile([historyEntry(hero.id, true)], 1, 0);
  assert.deepEqual(recordGroupProgress(group, partial), { value: null, target: 2, completed: null });
  assert.deepEqual(recordGroupProgress(group, wrongWinCount), { value: null, target: 2, completed: null });
});

test('counts only matching hero wins when history and profile totals agree, without mutation', () => {
  const [group] = buildRecordsCatalogue([
    row('One', { TrackerValue: '1' }), row('Two', { TrackerValue: '2', PreviousTier: 'One' }),
  ], fixtureTexts, fixtureRoster);
  assert.ok(group);
  const profile = progressProfile([historyEntry(hero.id, true), historyEntry('colt', false), historyEntry('colt', true)], 3, 2);
  const before = JSON.stringify(profile);
  assert.deepEqual(recordGroupProgress(group, profile), { value: 1, target: 2, completed: 1 });
  assert.equal(JSON.stringify(profile), before);
  assert.deepEqual(group.tiers.map(tier => tier.row.Name), ['One', 'Two']);
});
