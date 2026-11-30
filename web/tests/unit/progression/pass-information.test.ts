import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

const readJson = <T>(path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8')) as T;
const graphBytes = readFileSync(new URL('../../../public/assets/native/vault_information/ui.json', import.meta.url));
const graph = JSON.parse(graphBytes.toString('utf8')) as NativeData;
const publication = readJson<{ source_sha256: string; published_url: string }>('../../research/native/pass-information-inputs/web-publication.json');
const TIDS = [
  'TID_INFO_BUTTON_GOTIT', 'TID_VAULT_INFO_POPUP_INFO1', 'TID_VAULT_INFO_POPUP_INFO2',
  'TID_VAULT_INFO_POPUP_INFO3', 'TID_VAULT_INFO_POPUP_INFO4', 'TID_VAULT_INFO_POPUP_SUBTITLE',
  'TID_VAULT_INFO_POPUP_TITLE', 'TID_VAULT_PLUS_EXCLUSIVE', 'TID_VAULT_TYPE_BRAWLER',
  'TID_VAULT_TYPE_BUDDY', 'TID_VAULT_TYPE_CURRENCY', 'TID_VAULT_TYPE_SKIN'
] as const;
const ROOT = 'vault_pass_info_screen_center';

test('published Pass information graph matches the verified source and raster inventory', () => {
  assert.equal(createHash('sha256').update(graphBytes).digest('hex'), '18398feb57fff949ad2b8cb5fab225afcc6d72086e9e5454956673a098237fea');
  assert.equal(publication.source_sha256, 'b18637de41b817123ee3084770021aa9966f0dd007e02cc263dc7eec611487a2');
  assert.equal(graph.source.sourceSha256, publication.source_sha256);
  assert.equal(graph.source.sourceSha256, 'b18637de41b817123ee3084770021aa9966f0dd007e02cc263dc7eec611487a2');
  assert.deepEqual(graph.source.unresolved, []);
  assert.equal(Object.keys(graph.clips).length, 44);
  assert.equal(Object.keys(graph.shapes).length, 27);
  assert.equal(Object.keys(graph.sprites ?? {}).length, 27);
  assert.equal(Object.keys(graph.textures).length, 3);
  assert.equal(publication.published_url, '/assets/native/vault_information');
});

test('all 12 Pass information TIDs are bound in the authored source graph', () => {
  const native = new NativeUI(graph), entries = native.describe(ROOT, 16);
  const leaves = new Set(entries.map(entry => entry.path.split('/').at(-1)));
  assert.equal(TIDS.length, 12);
  for (const tid of TIDS) assert.ok(leaves.has(tid), `missing source localization binding ${tid}`);
  assert.ok(entries.some(entry => entry.path === `${ROOT}/ok_button/TID_INFO_BUTTON_GOTIT`));
  assert.ok(entries.some(entry => entry.path === `${ROOT}/ok_button`));
});

test('settled source render uses frame 199 and preserves normalized paragraph newlines', () => {
  const native = new NativeUI(graph), rootId = graph.exports[ROOT], clip = graph.clips[rootId];
  assert.equal(rootId, 3584);
  assert.equal(clip.frames.length, 200);
  assert.equal(clip.fps, 60);
  assert.deepEqual(clip.frames[199], clip.frames[34]);
  const infoPath = native.describe(ROOT, 16).find(entry => entry.path.endsWith('/TID_VAULT_INFO_POPUP_INFO2'))!.path;
  const text = 'First paragraph\n\nSecond paragraph';
  const svg = native.render(1136, 720, [{ name: ROOT, x: 568, y: 360 }], {
    frames: new Map([[ROOT, 199]]), text: new Map([[infoPath, text]])
  });
  assert.ok(svg.includes('First paragraph'));
  assert.ok(svg.includes('Second paragraph'));
  assert.equal((svg.match(/<tspan x=/g) ?? []).length, 3, 'the blank paragraph remains a separate baseline');
  assert.ok(!svg.includes('\\n'), 'escaped newline markers are normalized before rendering');
});

test('published sprite URLs are rooted at the publication directory and unique', () => {
  const paths = Object.values(graph.sprites ?? {}).map(sprite => sprite.path);
  assert.equal(paths.length, 27);
  assert.equal(new Set(paths).size, 27);
  for (const path of paths) assert.ok(path?.startsWith(`${publication.published_url}/shapes/`), String(path));
});
