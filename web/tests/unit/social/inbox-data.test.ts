import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { INBOX_BUILD } from '../../../src/ui/social/inbox-build';
import { INBOX_SCENE, inboxHeaderState, inboxUnavailableState, renderInboxHeader, renderUnavailableInbox } from '../../../src/ui/social/inbox-render';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';


const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const PACKAGE_DIR = join(ROOT, 'research/native/inbox-assets');
const PREPARED_DIR = join(PACKAGE_DIR, 'native/inbox');
const PUBLIC_INBOX = join(ROOT, 'web/public/assets/native/inbox');
const PUBLIC_DIR = join(ROOT, 'web/public');
const MAPMAKER_DIR = join(PUBLIC_DIR, 'assets/native/mapmaker');
const SOURCE_SHA256 = '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812';
const ROOTS = {
  inbox_popup: 33347,
  inbox_entry: 33360,
  inbox_entry_tall: 33356,
  inbox_friend_request_entry: 33352,
  inbox_friend_suggestion_entry: 32846,
  inbox_scid_friend_suggestion_entry: 32844,
} as const;
const ROOT_CHILDREN: Record<keyof typeof ROOTS, readonly string[]> = {
  inbox_popup: ['popup', 'list_bg', '', 'scroll_area', 'list_title_txt', 'tab_0', 'tab_1', 'empty_txt'],
  inbox_entry: ['bg', 'action_button', 'spacer', 'body_txt', 'time_txt', 'sender_txt', 'body_txt_wide', 'new_element'],
  inbox_entry_tall: ['bg', 'spacer', 'time_txt', 'sender_txt', 'new_element', 'body_txt'],
  inbox_friend_request_entry: ['', '', '', 'profile_button', 'accept_button', 'reject_button', 'cancel_invite', 'reason_txt'],
  inbox_friend_suggestion_entry: ['', '', '', 'profile_button', 'games_played_txt', 'accept_button'],
  inbox_scid_friend_suggestion_entry: ['', '', '', 'profile_button', 'games_played_txt', 'accept_button'],
};
const HIDDEN_IN_POPUP = [
  'inbox_popup/empty_txt',
  'inbox_popup/scroll_area',
  'inbox_popup/popup/back_button',
  'inbox_popup/popup/close_button',
  'inbox_popup/popup/title_txt',
  'inbox_popup/list_title_txt',
  'inbox_popup/tab_0/ticker',
  'inbox_popup/tab_1/ticker',
] as const;
const ESTABLISHED = ['TID_INBOX_TITLE', 'TID_INBOX_NO_ENTRIES', 'TID_INBOX_TAB_0', 'TID_INBOX_TAB_1'] as const;
const HEADER_HIDDEN = ['header_brawlers', 'tabs', 'fame_tier_ph', 'button_trophy_road', 'button_season_box', 'title_shop_txt', 'shop_txt'] as const;

interface HashRecord { bytes: number; sha256: string }
interface Publication {
  status: string;
  sourceSha256: string;
  manifestSha256: string;
  graph: { path: string; sha256: string };
  exports: Record<string, number>;
  fileHashes: Record<string, HashRecord>;
  assetHashes: Record<string, HashRecord>;
  sharedImages: Record<string, string>;
  sharedBytesAvoided: number;
  buildModule: { path: string; bytes: number; sha256: string };
  runtimeParityVerified: boolean;
  mailboxState: string;
  goalAchieved: boolean;
}
interface Localization {
  establishedByCapture: {
    keys: string[];
    format: { callsInSubCED3B8: number[]; resolvedKeys: string[]; tab2: string };
  };
  authoredInExportedGraph: { keys: string[]; occurrence: { clipId: number; index: number; childId: number } };
  absentKeys: { EN: string[]; FR: string[] };
  classification: Record<string, string>;
  tids: { EN: Record<string, string>; FR: Record<string, string> };
}
interface Manifest {
  source: { uiScene: string; uiSceneSha256: string; apkSha256: string; elf: { sha256: string } };
  runtimeParityVerified: boolean;
  counts: { roots: number; clips: number; shapes: number; textFields: number };
  verifiedAssetReferences: { referencedAssetFiles: number };
  packageFileHashes: Record<string, HashRecord>;
}
interface CapturedFunction { name: string; bytesHex: string; sha256: string; size: number; pseudocodeC: string }
type GraphNode = { path?: string; tiles?: { path?: string }[]; workTiles?: { path?: string }[] };
type PublishedGraph = NativeData & {
  source: NativeData['source'] & {
    source: string;
    exports: number;
    clips: number;
    shapes: number;
    elements: number;
    matrices: number;
    colors: number;
    runtimeParityVerified: boolean;
  };
};

const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as unknown;
const publication = readJson(join(PACKAGE_DIR, 'web-publication.json')) as Publication;
const manifest = readJson(join(PACKAGE_DIR, 'manifest.json')) as Manifest;
const published = readJson(join(PUBLIC_INBOX, 'ui.json')) as PublishedGraph;
const prepared = readJson(join(PREPARED_DIR, 'ui.json')) as PublishedGraph;
const localization = readJson(join(PUBLIC_INBOX, 'localization.json')) as Localization;
const preparedLocalization = readJson(join(PACKAGE_DIR, 'localization.json')) as Localization;

function walkFiles(dir: string, predicate: (name: string) => boolean = () => true): string[] {
  const out: string[] = [];
  const visit = (current: string, prefix: string) => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      const info = lstatSync(path);
      assert.equal(info.isSymbolicLink(), false, path);
      const relative = prefix ? `${prefix}/${name}` : name;
      if (info.isDirectory()) visit(path, relative);
      else if (predicate(name)) out.push(relative);
    }
  };
  visit(dir, '');
  return out;
}

function referencePaths(graph: NativeData): string[] {
  const nodes = [...Object.values(graph.textures), ...Object.values(graph.sprites ?? {})] as GraphNode[];
  return nodes.flatMap(node => [
    ...node.path ? [node.path] : [],
    ...(node.tiles ?? []).flatMap(tile => tile.path ? [tile.path] : []),
    ...(node.workTiles ?? []).flatMap(tile => tile.path ? [tile.path] : []),
  ]);
}

let mapmakerHashes: Map<string, string> | null = null;
function mapmakerByHash(): Map<string, string> {
  if (mapmakerHashes) return mapmakerHashes;
  const index = new Map<string, string>();
  const relatives = walkFiles(MAPMAKER_DIR, name => name.endsWith('.webp') || name.endsWith('.png')).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  for (const relative of relatives) {
    const hash = sha256(readFileSync(join(MAPMAKER_DIR, relative)));
    if (!index.has(hash)) index.set(hash, relative);
  }
  return mapmakerHashes = index;
}

function publishedUrl(relative: string): string {
  assert.ok(relative && !relative.startsWith('/') && !relative.includes('\\') && !relative.split('/').includes('..'), relative);
  const shared = mapmakerByHash().get(sha256(readFileSync(join(PREPARED_DIR, relative))));
  return shared ? `/assets/native/mapmaker/${shared}` : `/assets/native/inbox/${relative}`;
}

function rewritePaths(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(rewritePaths);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => {
      if (key === 'path' && typeof entry === 'string') return [key, publishedUrl(entry)];
      return [key, rewritePaths(entry)];
    }));
  }
  return value;
}

function withoutPaths(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutPaths);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, key === 'path' ? null : withoutPaths(entry)]));
  }
  return value;
}

function assertSvgIntegrity(svg: string, label: string, allowedImages: ReadonlySet<string> | null) {
  assert.ok(svg.includes('<svg'), label);
  assert.doesNotMatch(svg, /NaN|Infinity/, label);
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, `${label} SVG ids`);
  const idSet = new Set(ids);
  for (const match of svg.matchAll(/(?:href="#|url\(#)([^")\s]+)/g)) {
    assert.ok(idSet.has(match[1]), `${label} missing SVG def #${match[1]}`);
  }
  for (const match of svg.matchAll(/<image href="([^"]+)"/g)) {
    const href = match[1];
    assert.equal(href.includes('..') || href.includes('\\') || !href.startsWith('/assets/native/'), false, href);
    if (allowedImages) assert.ok(allowedImages.has(href), `${label} image outside the Inbox references: ${href}`);
    assert.ok(statSync(join(PUBLIC_DIR, href.slice(1))).isFile(), href);
  }
}

function withViewport<T>(width: number, height: number, render: () => T): T {
  const host = globalThis as typeof globalThis & { innerWidth?: number; innerHeight?: number };
  const priorWidth = Object.getOwnPropertyDescriptor(host, 'innerWidth');
  const priorHeight = Object.getOwnPropertyDescriptor(host, 'innerHeight');
  Object.defineProperty(host, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(host, 'innerHeight', { configurable: true, value: height });
  try { return render(); }
  finally {
    if (priorWidth) Object.defineProperty(host, 'innerWidth', priorWidth);
    else Reflect.deleteProperty(host, 'innerWidth');
    if (priorHeight) Object.defineProperty(host, 'innerHeight', priorHeight);
    else Reflect.deleteProperty(host, 'innerHeight');
  }
}

function reachable(root: keyof typeof ROOTS): Set<number> {
  const ids = new Set<number>();
  const visit = (id: number, seen: Set<number>) => {
    if (seen.has(id)) return;
    seen.add(id);
    ids.add(id);
    for (const child of published.clips[id]?.children ?? []) visit(child, seen);
  };
  visit(published.exports[root], new Set());
  return ids;
}

test('package, public files, and the build module match the published Inbox hashes', () => {
  const manifestBytes = readFileSync(join(PACKAGE_DIR, 'manifest.json'));
  const graphBytes = readFileSync(join(PUBLIC_INBOX, 'ui.json'));
  const localizationBytes = readFileSync(join(PUBLIC_INBOX, 'localization.json'));
  const buildPath = join(ROOT, 'web/src/ui/social/inbox-build.ts');
  const buildBytes = readFileSync(buildPath);
  const sceneBytes = readFileSync(join(ROOT, manifest.source.uiScene));
  const packageFiles = walkFiles(PACKAGE_DIR);
  const publicFiles = walkFiles(PUBLIC_INBOX);
  const ledgerFiles = Object.keys(manifest.packageFileHashes);
  const elements = Object.values(published.clips).reduce((sum, clip) => sum + clip.frames.reduce((count, frame) => count + frame.length, 0), 0);

  assert.equal(publication.status, 'published-static-assets');
  assert.equal(publication.sourceSha256, SOURCE_SHA256);
  assert.equal(INBOX_BUILD.sourceSHA, SOURCE_SHA256);
  assert.equal(INBOX_SCENE.sourceSha256, SOURCE_SHA256);
  assert.equal(sha256(manifestBytes), publication.manifestSha256);
  assert.equal(sha256(sceneBytes), manifest.source.uiSceneSha256);
  assert.equal(manifest.source.uiSceneSha256, SOURCE_SHA256);
  assert.equal(publication.graph.path, 'web/public/assets/native/inbox/ui.json');
  assert.equal(sha256(graphBytes), publication.graph.sha256);
  assert.equal(graphBytes.length, publication.fileHashes['ui.json'].bytes);
  assert.equal(INBOX_BUILD.graph.path, '/assets/native/inbox/ui.json');
  assert.equal(INBOX_BUILD.graph.sha256, publication.graph.sha256);
  assert.equal(sha256(localizationBytes), publication.fileHashes['localization.json'].sha256);
  assert.equal(localizationBytes.length, publication.fileHashes['localization.json'].bytes);
  assert.equal(INBOX_BUILD.localization.path, '/assets/native/inbox/localization.json');
  assert.equal(INBOX_BUILD.localization.sha256, publication.fileHashes['localization.json'].sha256);
  assert.equal(publication.buildModule.path, 'web/src/ui/inbox-build.ts');
  assert.equal(buildBytes.length, publication.buildModule.bytes);
  assert.equal(sha256(buildBytes), publication.buildModule.sha256);
  assert.equal(publication.runtimeParityVerified, false);
  assert.equal(publication.mailboxState, 'unknown');
  assert.equal(publication.goalAchieved, false);
  assert.equal(manifest.runtimeParityVerified, false);

  for (const relative of [...ledgerFiles, 'manifest.json', 'web-publication.json']) assert.ok(packageFiles.includes(relative), relative);
  assert.deepEqual(packageFiles.filter(relative => relative.startsWith('native/inbox/')).sort(), ledgerFiles.filter(relative => relative.startsWith('native/inbox/')).sort());
  for (const [relative, expected] of Object.entries(manifest.packageFileHashes)) {
    const bytes = readFileSync(join(PACKAGE_DIR, relative));
    assert.equal(bytes.length, expected.bytes, relative);
    assert.equal(sha256(bytes), expected.sha256, relative);
  }
  assert.deepEqual(publicFiles.sort(), Object.keys(publication.fileHashes).sort());
  for (const [relative, expected] of Object.entries(publication.fileHashes)) {
    const bytes = readFileSync(join(PUBLIC_INBOX, relative));
    assert.equal(bytes.length, expected.bytes, relative);
    assert.equal(sha256(bytes), expected.sha256, relative);
  }

  assert.equal(published.source.source, 'assets/sc/ui.sc');
  assert.equal(published.source.sourceSha256, SOURCE_SHA256);
  assert.equal(prepared.source.sourceSha256, SOURCE_SHA256);
  assert.equal(published.source.version, 6);
  assert.deepEqual(published.source.unresolved, []);
  assert.equal(published.source.runtimeParityVerified, false);
  assert.deepEqual(published.exports, ROOTS);
  assert.deepEqual(publication.exports, ROOTS);
  assert.deepEqual(INBOX_BUILD.roots, ROOTS);
  assert.deepEqual(INBOX_SCENE.roots, ROOTS);
  assert.equal(new Set(Object.values(published.exports)).size, 6);
  assert.equal(Object.keys(published.clips).length, 42);
  assert.equal(published.source.clips, 42);
  assert.equal(manifest.counts.clips, 42);
  assert.equal(Object.keys(published.shapes).length, 19);
  assert.equal(published.source.shapes, 19);
  assert.equal(manifest.counts.shapes, 19);
  assert.equal(Object.keys(published.texts).length, 32);
  assert.equal(manifest.counts.textFields, 32);
  assert.equal(manifest.counts.roots, 6);
  assert.equal(elements, 115);
  assert.equal(published.source.elements, 115);
  assert.equal(published.matrices.length, 78);
  assert.equal(published.source.matrices, 78);
  assert.equal(published.colors.length, 4);
  assert.equal(published.source.colors, 4);
  assert.equal(published.source.exports, 6);
  for (const field of Object.values(published.texts)) assert.equal(field.text, '');
  assert.deepEqual(readJson(join(PUBLIC_INBOX, 'export-evidence.json')), readJson(join(PREPARED_DIR, 'export-evidence.json')));
  assert.equal('screen_header' in INBOX_BUILD.roots, false);
  assert.equal('screen_header' in INBOX_SCENE.roots, false);
  assert.equal(Object.hasOwn(published.exports, 'screen_header'), false);
});

test('published Inbox graph preserves every non-path field and reuses six byte-identical MapMaker images', () => {
  const preparedPaths = referencePaths(prepared);
  const publishedPaths = referencePaths(published);
  assert.equal(preparedPaths.length, 25);
  assert.equal(new Set(preparedPaths).size, 25);
  assert.deepEqual(preparedPaths.map(publishedUrl), publishedPaths);
  assert.deepEqual(withoutPaths(prepared), withoutPaths(published));
  assert.deepEqual(rewritePaths(structuredClone(prepared)), published);
  assert.equal(manifest.verifiedAssetReferences.referencedAssetFiles, 25);
  assert.equal(Object.keys(publication.assetHashes).length, 25);
  assert.deepEqual([...publishedPaths].sort(), Object.keys(publication.assetHashes).sort());

  const shared: Record<string, string> = {};
  let sharedBytes = 0;
  for (const [index, relative] of preparedPaths.entries()) {
    const url = publishedPaths[index];
    const expected = publication.assetHashes[url];
    const packageBytes = readFileSync(join(PREPARED_DIR, relative));
    const publicBytes = readFileSync(join(PUBLIC_DIR, url.slice(1)));
    assert.ok(expected, url);
    assert.ok(packageBytes.equals(publicBytes), relative);
    assert.equal(packageBytes.length, expected.bytes, relative);
    assert.equal(sha256(packageBytes), expected.sha256, relative);
    assert.equal(publicBytes.subarray(0, 4).toString(), 'RIFF', relative);
    assert.equal(publicBytes.subarray(8, 12).toString(), 'WEBP', relative);
    if (url.startsWith('/assets/native/mapmaker/')) {
      shared[relative] = url;
      sharedBytes += packageBytes.length;
      assert.equal(existsSync(join(PUBLIC_INBOX, relative)), false, relative);
      assert.equal(publication.fileHashes[relative], undefined, relative);
    } else {
      assert.equal(url, `/assets/native/inbox/${relative}`);
      assert.equal(publication.fileHashes[relative]?.sha256, expected.sha256, relative);
    }
  }
  assert.equal(Object.keys(shared).length, 6);
  assert.deepEqual(shared, publication.sharedImages);
  assert.equal(sharedBytes, publication.sharedBytesAvoided);
  assert.deepEqual(Object.keys(shared).sort(), [
    'atlas-5.webp', 'atlas-6.webp', 'atlas-7.webp', 'atlas-8.webp', 'shapes/4423.webp', 'shapes/4913.webp',
  ]);
});

test('English and French use the established Inbox labels and do not construct tab 2', () => {
  assert.deepEqual(localization, preparedLocalization);
  assert.deepEqual(localization.establishedByCapture.keys, [...ESTABLISHED]);
  assert.deepEqual(localization.establishedByCapture.format.callsInSubCED3B8, [1, 0]);
  assert.deepEqual(localization.establishedByCapture.format.resolvedKeys, ['TID_INBOX_TAB_1', 'TID_INBOX_TAB_0']);
  assert.match(localization.establishedByCapture.format.tab2, /no child named tab_2/);
  assert.deepEqual(localization.absentKeys, { EN: ['TID_INBOX_TAB_2'], FR: ['TID_INBOX_TAB_2'] });
  assert.equal(Object.hasOwn(localization.classification, 'TID_INBOX_TAB_2'), false);
  for (const key of ESTABLISHED) assert.equal(localization.classification[key], 'established-by-capture');
  assert.equal(localization.tids.EN.TID_INBOX_TITLE, 'INBOX');
  assert.equal(localization.tids.FR.TID_INBOX_TITLE, 'Boîte de réception');
  assert.equal(localization.tids.EN.TID_INBOX_NO_ENTRIES, 'NO ENTRIES');
  assert.equal(localization.tids.FR.TID_INBOX_NO_ENTRIES, 'Vide');
  assert.equal(localization.tids.EN.TID_INBOX_TAB_0, 'CLUB MAIL');
  assert.equal(localization.tids.FR.TID_INBOX_TAB_0, 'CLUB-MAIL');
  assert.equal(localization.tids.EN.TID_INBOX_TAB_1, 'PERSONAL');
  assert.equal(localization.tids.FR.TID_INBOX_TAB_1, 'PERSONNEL');
  for (const language of ['EN', 'FR'] as const) {
    assert.equal(Object.hasOwn(localization.tids[language], 'TID_INBOX_TAB_2'), false);
    for (const key of ESTABLISHED) assert.ok(localization.tids[language][key].trim(), `${language} ${key}`);
  }
  for (const clip of Object.values(published.clips)) assert.equal(clip.names.includes('tab_2'), false);
  assert.equal(published.exports.inbox_popup && published.clips[published.exports.inbox_popup].names.includes('tab_2'), false);
  const occurrence = localization.authoredInExportedGraph.occurrence;
  assert.deepEqual(localization.authoredInExportedGraph.keys, ['TID_FRIENDS_CANCEL_REQUEST']);
  assert.equal(published.clips[occurrence.clipId].names[occurrence.index], 'TID_FRIENDS_CANCEL_REQUEST');
  assert.notEqual(published.texts[occurrence.childId]?.text, 'TID_FRIENDS_CANCEL_REQUEST');
});

test('header pointer +248 is a separate screen_header that supplies title, back, and home', () => {
  const captures = readJson(join(ROOT, 'research/native/inbox-inputs/popup-layout/captures.json')) as { elfSha256: string; functions: CapturedFunction[] };
  assert.equal(captures.elfSha256, manifest.source.elf.sha256);
  const code = new Map<string, string>();
  for (const fn of captures.functions) {
    const bytes = Buffer.from(fn.bytesHex, 'hex');
    assert.equal(bytes.length, fn.size, fn.name);
    assert.equal(sha256(bytes), fn.sha256, fn.name);
    code.set(fn.name, fn.pseudocodeC);
  }
  const base = code.get('sub_AB675C');
  const chain = code.get('sub_AB695C');
  const loader = code.get('sub_AB6D1C');
  const controls = code.get('sub_AB76E4');
  const removal = code.get('sub_A73CEC');
  assert.ok(base && chain && loader && controls && removal);
  assert.ok(base.includes('sub_6AF294((int)vars0, "screen_header")'));
  assert.ok(base.includes('sub_AB695C(a1, v20)'));
  assert.ok(base.includes('*(_BYTE *)(a1 + 285) = a4 & 1'));
  assert.ok(chain.includes('if ( *(_BYTE *)(a1 + 285) != 0 )\n    sub_AB6D1C(a1, a1 + 400, a1 + 384);'));
  assert.ok(loader.includes('sub_6AF294((int)v21, "screen_header")'));
  assert.ok(loader.includes('*(_QWORD *)(a1 + 248) = v11'));
  assert.ok(loader.includes('sub_64218C(*(_QWORD *)(a1 + 248), "title_txt")'));
  assert.ok(controls.includes('v2 = *(_QWORD *)(a1 + 248)'));
  assert.ok(controls.includes('sub_641F2C(v2, "button_home")'));
  assert.ok(controls.includes('sub_641F2C(*(_QWORD *)(a1 + 248), "button_back")'));
  assert.ok(removal.includes('result = sub_AB76E4(a1)'));
  assert.ok(removal.includes('if ( *(_QWORD *)(a1 + 248) != 0 )'));
  assert.ok(removal.includes('sub_642724(*(_QWORD *)(v3 + 144), "close_button")'));
  assert.ok(removal.includes('return sub_642724(v4, "back_button")'));

  const ui = readJson(join(PUBLIC_DIR, 'assets/native/ui.json')) as PublishedGraph;
  assert.equal(ui.exports.screen_header, 32023);
  assert.equal(ui.source.sourceSha256, SOURCE_SHA256);
  const headerNative = new NativeUI(ui);
  const before = JSON.stringify(ui);
  const english = localization.tids.EN;
  const french = localization.tids.FR;
  assert.throws(() => inboxHeaderState(headerNative, { ...english, TID_INBOX_TITLE: '' }, 1024), /title/);
  const state = inboxHeaderState(headerNative, english, 1024);
  assert.equal(state.frames, undefined);
  assert.deepEqual([...state.actions!], [
    ['screen_header/button_back', 'close'],
    ['screen_header/button_home', 'lobby'],
  ]);
  assert.equal([...state.actions!.values()].includes('inbox:close'), false);
  assert.deepEqual([...state.text!], [
    ['screen_header/title_txt', english.TID_INBOX_TITLE],
    ['screen_header/title2_txt', ''],
  ]);
  assert.deepEqual([...state.hidden!].sort(), HEADER_HIDDEN.map(name => `screen_header/${name}`).sort());
  assert.deepEqual([...state.transforms!.keys()].sort(), ['screen_header/button_back', 'screen_header/button_home', 'screen_header/header_bgr'].sort());

  const markup = withViewport(1024, 576, () => ({
    en: renderInboxHeader(headerNative, english, 1024, 576),
    fr: renderInboxHeader(headerNative, french, 1024, 576),
  }));
  for (const [language, header, title] of [['EN', markup.en, english.TID_INBOX_TITLE], ['FR', markup.fr, french.TID_INBOX_TITLE]] as const) {
    assert.ok(header.startsWith('<div class="inbox-header">'), language);
    assert.match(header, /transform="translate\(512 0\) scale\(1\)"><g data-native-path="screen_header"/);
    assert.ok(header.includes(`>${title}</tspan>`), language);
    assert.match(header, /data-native-path="screen_header\/title_txt"/);
    assert.match(header, /data-native-path="screen_header\/button_back" data-action="close"/);
    assert.match(header, /data-native-path="screen_header\/button_home" data-action="lobby"/);
    assert.match(header, /data-native-path="screen_header\/header_bgr"/);
    assert.equal(header.includes('inbox:close'), false, language);
    assert.equal(header.includes('data-native-path="inbox_popup'), false, language);
    for (const name of HEADER_HIDDEN) assert.equal(header.includes(`data-native-path="screen_header/${name}"`), false, name);
    const actions = [...header.matchAll(/data-action="([^"]+)"/g)].map(match => match[1]);
    assert.deepEqual([...new Set(actions)].sort(), ['close', 'lobby']);
    assertSvgIntegrity(header, `${language} header`, null);
  }
  for (const [path, matrix] of state.transforms!) assert.ok(markup.en.includes(`matrix(${matrix.join(' ')})`), path);
  assert.equal(JSON.stringify(ui), before);
});

test('disconnected Inbox and the six source roots render without invented rows, messages, actions, or a selected tab', () => {
  const native = new NativeUI(published);
  const before = JSON.stringify(published);
  const popupIds = reachable('inbox_popup');
  for (const [name, id] of Object.entries(ROOTS)) {
    assert.deepEqual(published.clips[id].names, [...ROOT_CHILDREN[name as keyof typeof ROOTS]], name);
    if (name !== 'inbox_popup') assert.equal(popupIds.has(id), false, `${name} is not constructed inside the popup`);
  }
  const popup = published.clips[ROOTS.inbox_popup];
  for (const name of ['tab_0', 'tab_1'] as const) {
    const clip = published.clips[popup.children[popup.names.indexOf(name)]];
    assert.deepEqual(clip.labels, {});
    assert.equal(clip.frames.length, 1);
  }
  const images = new Set(referencePaths(published));
  assert.equal(images.size, 25);

  const rendered = withViewport(1024, 576, () => {
    for (const [width, height] of [[0, 576], [1024, -1], [Number.NaN, 576], [1024, Number.POSITIVE_INFINITY]]) {
      assert.throws(() => renderUnavailableInbox(native, localization.tids.EN, width, height), /viewport/);
    }
    return (['EN', 'FR'] as const).map(language => {
      const texts = localization.tids[language];
      const state = inboxUnavailableState(native, texts);
      assert.equal(state.frames, undefined);
      assert.deepEqual([...state.actions!], []);
      assert.deepEqual([...state.hidden!], [...HIDDEN_IN_POPUP]);
      assert.deepEqual([...state.text!], [
        ['inbox_popup/tab_0/bg/txt', texts.TID_INBOX_TAB_0],
        ['inbox_popup/tab_1/bg/txt', texts.TID_INBOX_TAB_1],
      ]);
      assert.equal(state.text!.has('inbox_popup/tab_2/bg/txt'), false);
      assert.equal(state.text!.has(INBOX_SCENE.empty), false);
      assert.equal(state.text!.has(INBOX_SCENE.title), false);
      const svg = renderUnavailableInbox(native, texts, 1024, 576);
      return { language, texts, svg };
    });
  });

  for (const { language, texts, svg } of rendered) {
    assert.ok(svg.startsWith('<svg'), language);
    assert.match(svg, /transform="translate\(512 0\) scale\(1\)"><g data-native-path="inbox_popup"/);
    assert.ok(svg.includes('data-native-path="inbox_popup"'), language);
    assert.ok(svg.includes('data-native-path="inbox_popup/tab_0"'), language);
    assert.ok(svg.includes('data-native-path="inbox_popup/tab_1"'), language);
    assert.ok(svg.includes('data-native-path="inbox_popup/tab_0/bg/txt"'), language);
    assert.ok(svg.includes('data-native-path="inbox_popup/tab_1/bg/txt"'), language);
    assert.deepEqual([...svg.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map(match => match[1]), [texts.TID_INBOX_TAB_0, texts.TID_INBOX_TAB_1]);
    for (const path of HIDDEN_IN_POPUP) assert.equal(svg.includes(`data-native-path="${path}"`), false, path);
    for (const name of Object.keys(ROOTS)) {
      if (name !== 'inbox_popup') assert.equal(svg.includes(`data-native-path="${name}`), false, name);
    }
    assert.equal(svg.includes('data-action'), false, language);
    assert.equal(svg.includes('inbox:close'), false, language);
    assert.equal(svg.includes('data-native-path="screen_header'), false, language);
    assert.equal(svg.includes(`>${texts.TID_INBOX_TITLE}</tspan>`), false, language);
    assert.equal(svg.includes(`>${texts.TID_INBOX_NO_ENTRIES}</tspan>`), false, language);
    assert.equal(svg.includes('aria-selected'), false, language);
    assertSvgIntegrity(svg, `${language} disconnected inbox`, images);
  }

  for (const name of Object.keys(ROOTS) as (keyof typeof ROOTS)[]) {
    const svg = native.render(480, 320, [{ name, x: 0, y: 0 }]);
    assert.ok(svg.includes(`data-native-path="${name}"`), name);
    published.clips[ROOTS[name]].names.forEach((child, index) => {
      assert.ok(svg.includes(`data-native-path="${name}/${child || `@${index}`}"`), `${name}/${child || index}`);
    });
    assert.deepEqual([...svg.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map(match => match[1]).filter(Boolean), []);
    assert.equal(svg.includes('data-action'), false, name);
    assert.equal(svg.includes('inbox:close'), false, name);
    assertSvgIntegrity(svg, name, images);
  }
  assert.equal(JSON.stringify(published), before);
});
