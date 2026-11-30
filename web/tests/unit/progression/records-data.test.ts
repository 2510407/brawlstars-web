import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { buildRecordsCatalogue } from '../../../src/ui/progression/records-catalogue';
import { RECORDS_BUILD, recordsItemMarkup, validateRecords, type RecordsData } from '../../../src/ui/progression/native-records';
import type { Profile } from '../../../src/platform/profile/profile';
import type { Row } from '../../../src/game/core/types';

const publicRoot = new URL('../../../public/', import.meta.url);
const graphPath = new URL('../../../public/assets/native/records/ui.json', import.meta.url);
const dataPath = new URL('../../../public/assets/native/records/data.json', import.meta.url);
const evidencePath = new URL('../../../../research/native/trophy-world-records-inputs/evidence.json', import.meta.url);
const sourceAuditPath = new URL('../../../../research/native/trophy-world-records-inputs/source-audit.json', import.meta.url);
const bindingsEvidencePath = new URL('../../../../research/native/trophy-world-records-inputs/parent-records-bindings.json', import.meta.url);
const graph = JSON.parse(readFileSync(graphPath, 'utf8')) as NativeData;
const data = JSON.parse(readFileSync(dataPath, 'utf8')) as RecordsData;
const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as {
  apk: { path: string; sha256: string };
  scenes: Record<string, { sha256: string }>;
};
const sourceAudit = JSON.parse(readFileSync(sourceAuditPath, 'utf8')) as { elfSha256: string };
const bindingsEvidence = JSON.parse(readFileSync(bindingsEvidencePath, 'utf8')) as { elfSha256: string };
const native = new NativeUI(graph);
const en = data.texts.EN;
const fr = data.texts.FR;

function sha256(path: URL): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function reachableTextTids(ui: NativeUI): string[] {
  const roots = ['records_center', 'records_item', 'records_screen_header', 'records_info_screen_center', 'records_hud_top_left'];
  return [...new Set(roots.flatMap(name => ui.describe(name, 32)
    .map(entry => entry.path.split('/').at(-1)!)
    .filter(name => name.startsWith('TID_'))))];
}

function dataTextTids(records: readonly Row[], modes: readonly Row[]): string[] {
  const referencedModes = new Set(records.map(row => row.TargetGameModes).filter(Boolean));
  return [...new Set([
    ...records.flatMap(row => [row.TitleTID, row.DescriptionTID]).filter((tid): tid is string => !!tid?.trim()).map(tid => tid.trim()),
    ...modes.filter(mode => referencedModes.has(mode.Name)).map(mode => mode.TID).filter((tid): tid is string => !!tid?.trim()).map(tid => tid.trim()),
    'TID_RECORDS_PROGRESS_BAR_TOOLTIP',
  ])].sort();
}

function missingTexts(tids: readonly string[]): { locale: string; tid: string }[] {
  return (['EN', 'FR'] as const).flatMap(locale => tids
    .filter(tid => typeof data.texts[locale]?.[tid] !== 'string' || !data.texts[locale][tid]!.trim())
    .map(tid => ({ locale, tid })));
}

function localAssetPath(asset: string): string {
  assert.match(asset, /^\/assets\/native\/records\//, `raster must stay under the published records asset root: ${asset}`);
  const publicPath = resolve(fileURLToPath(publicRoot));
  const resolvedPath = resolve(publicPath, asset.replace(/^\/+/, ''));
  const escaped = relative(publicPath, resolvedPath);
  assert.ok(escaped && !escaped.startsWith('..') && !isAbsolute(escaped), `raster path escapes the public asset root: ${asset}`);
  return resolvedPath;
}

test('published graph and data hashes match RECORDS_BUILD and existing source evidence', () => {
  assert.equal(sha256(graphPath), RECORDS_BUILD.graph.sha256);
  assert.equal(sha256(dataPath), RECORDS_BUILD.data.sha256);
  assert.equal(graph.source.sourceSha256, RECORDS_BUILD.source);
  assert.equal(data.source.sceneSha256, RECORDS_BUILD.source);
  assert.equal(evidence.scenes['assets/sc/ui_achievements.sc']?.sha256, RECORDS_BUILD.source);
  assert.match(sourceAudit.elfSha256, /^[a-f0-9]{64}$/);
  assert.equal(bindingsEvidence.elfSha256, sourceAudit.elfSha256);
  assert.match(evidence.apk.sha256, /^[a-f0-9]{64}$/);
  assert.equal(RECORDS_BUILD.graph.path, '/assets/native/records/ui.json');
  assert.equal(RECORDS_BUILD.data.path, '/assets/native/records/data.json');
});

test('published records package validates exports, bindings, tables, and tooltip text', () => {
  const assets = validateRecords(graph, data);
  assert.equal(assets.native.data.exports.records_center, RECORDS_BUILD.roots.center);
  assert.equal(assets.native.data.exports.records_item, RECORDS_BUILD.roots.item);
  assert.equal(assets.native.data.exports.records_screen_header, RECORDS_BUILD.roots.header);
  assert.equal(assets.native.data.exports.records_info_screen_center, RECORDS_BUILD.roots.information);
  assert.equal(data.records.length, 977);
  assert.equal(data.levels.length, 13);
  assert.ok(Object.hasOwn(data, 'modes'), 'the published package includes its game-mode rows');
  assert.ok(en.TID_RECORDS_PROGRESS_BAR_TOOLTIP?.trim(), 'published EN data includes TooltipTID text');
  assert.ok(fr.TID_RECORDS_PROGRESS_BAR_TOOLTIP?.trim(), 'published FR data includes TooltipTID text');
  assert.equal(data.records[0]?.Name, 'ArcadeWins1', 'the published table begins with a source record row');
});

test('source-reachable record and native text TIDs have non-empty published strings', () => {
  const rowTids = dataTextTids(data.records, data.modes);
  const graphTids = reachableTextTids(native);
  const tids = [...new Set([...rowTids, ...graphTids])].sort();
  const missing = missingTexts(tids);
  assert.deepEqual(missing, [], `Missing/empty published TID strings (${missing.length}): ${JSON.stringify(missing)}`);
  console.log(`TID counters: record/mode/tooltip=${rowTids.length}, native graph=${graphTids.length}, union=${tids.length}, missing EN/FR=${missing.length}`);
});

test('all published native raster assets exist and sprite tiles stay within the records asset tree', () => {
  const paths = new Set<string>();
  for (const texture of Object.values(graph.textures)) paths.add(texture.path);
  for (const sprite of Object.values(graph.sprites ?? {})) {
    if (sprite.path) paths.add(sprite.path);
    for (const tile of sprite.tiles ?? []) {
      paths.add(tile.path);
      assert.ok(Number.isFinite(tile.x) && Number.isFinite(tile.y), `tile has finite placement: ${tile.path}`);
      assert.ok(Number.isFinite(tile.width) && tile.width > 0 && Number.isFinite(tile.height) && tile.height > 0,
        `tile has positive finite size: ${tile.path}`);
    }
  }
  let uvVertices = 0;
  for (const [shapeId, commands] of Object.entries(graph.shapes)) for (const [commandIndex, command] of commands.entries()) {
    assert.ok(graph.textures[command.texture], `shape ${shapeId} command ${commandIndex} references a published texture`);
    for (const vertex of command.vertices) {
      uvVertices += 1;
      assert.ok(vertex[2] >= 0 && vertex[2] <= 65535 && vertex[3] >= 0 && vertex[3] <= 65535,
        `shape ${shapeId} UV vertex ${vertex[2]},${vertex[3]} escapes the atlas`);
    }
  }
  const missing = [...paths].filter(asset => !existsSync(localAssetPath(asset))).sort();
  assert.deepEqual(missing, [], `Missing published native raster assets (${missing.length}): ${JSON.stringify(missing)}`);
  console.log(`Raster counters: paths=${paths.size}, missing=${missing.length}, sprite tiles=${Object.values(graph.sprites ?? {}).reduce((sum, sprite) => sum + (sprite.tiles?.length ?? 0), 0)}, checked UV vertices=${uvVertices}`);
});

test('8-BIT record renders with resolved value, five tabs, and no claim action', () => {
  const catalogue = buildRecordsCatalogue(data.records, en, JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')).roster, data.modes);
  const eightBit = catalogue.find(group => group.heroId === '8bit' && group.tracker === 'hero_wins');
  assert.ok(eightBit, 'catalogue has the 8-BIT hero-wins chain');
  assert.equal(eightBit.tiers[0]?.title, 'BEGINNER 8-BIT');
  assert.equal(eightBit.tiers[0]?.description.includes('<VALUE>'), false);
  assert.match(eightBit.tiers[0]?.description ?? '', /\b20\b/);
  assert.doesNotMatch(eightBit.tiers[0]?.title ?? '', /Arcade/i);

  const profile = {
    played: 20,
    wins: 20,
    history: Array.from({ length: 20 }, () => ({ brawler: '8bit', victory: true })),
  } as Profile;
  const markup = recordsItemMarkup(native, en, eightBit, profile, 0);
  assert.ok(markup.includes('BEGINNER 8-BIT'), 'the rendered title names 8-BIT');
  assert.ok(!/Arcade/i.test(markup), 'the rendered card does not show the source identifier Arcade');
  assert.ok(markup.includes('data-native-path="records_item/achievement_progress"'), 'the complete local profile renders progress');
  assert.equal([...markup.matchAll(/data-action="records-tier:/g)].length, 5, 'the native row exposes exactly five tier tabs');
  assert.ok(!/data-action="(?:records-)?claim(?:[:"])/i.test(markup), 'the local profile has no native claim action');
});

test('incomplete profile keeps the whole progress control hidden', () => {
  const roster = (JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as { roster: Parameters<typeof buildRecordsCatalogue>[2] }).roster;
  const eightBit = buildRecordsCatalogue(data.records, en, roster, data.modes).find(group => group.heroId === '8bit' && group.tracker === 'hero_wins');
  assert.ok(eightBit);
  const incomplete = { played: 1, wins: 1, history: [] } as unknown as Profile;
  const markup = recordsItemMarkup(native, en, eightBit, incomplete, 0);
  assert.ok(!markup.includes('data-native-path="records_item/achievement_progress"'), 'the full progress subtree is omitted');
  assert.ok(!markup.includes('20 / 300'), 'the incomplete profile does not show guessed progress');
});
