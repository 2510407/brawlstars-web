import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { NativeUI } from '../../../src/ui/core/native';
import { MAPMAKER_BANNER_BUILD } from '../../../src/ui/mapmaker/mapmaker-banner-build';
import { MAPMAKER_THEME_BANNERS, mapMakerBannerBounds, mapMakerBannerFragment } from '../../../src/ui/mapmaker/mapmaker-banner';
import { mapMakerCard, mapMakerCreate, mapMakerCreateCard } from '../../../src/ui/mapmaker/mapmaker-chrome';
import type { NativeAssets } from '../../../src/ui/shell/native-assets';
import type { MapMakerCatalogue } from '../../../src/platform/mapmaker/mapmaker';

const graphBytes = readFileSync(new URL('../../../public/assets/native/mapmaker_banners/ui.json', import.meta.url));
const banners = new NativeUI(JSON.parse(graphBytes.toString('utf8')));
const native = new NativeUI(JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/ui.json', import.meta.url), 'utf8')));
const catalogue = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8')).catalogue as MapMakerCatalogue;

test('published banner identity, source pairs and all image references are valid', () => {
  assert.equal(createHash('sha256').update(graphBytes).digest('hex'), MAPMAKER_BANNER_BUILD.graph.sha256);
  assert.equal(banners.data.source.sourceSha256, MAPMAKER_BANNER_BUILD.sourceSHA);
  assert.deepEqual(banners.data.source.unresolved, []);
  assert.deepEqual(banners.data.exports, MAPMAKER_BANNER_BUILD.roots);
  assert.deepEqual(MAPMAKER_THEME_BANNERS, MAPMAKER_BANNER_BUILD.THEME_BANNERS);
  const images = new Set(Object.values(banners.data.textures).map(texture => texture.path));
  for (const sprite of Object.values(banners.data.sprites ?? {})) {
    if (sprite.path) images.add(sprite.path);
    for (const tile of sprite.tiles ?? []) images.add(tile.path);
  }
  assert.equal(images.size, 99);
  for (const image of images) assert.ok(existsSync(new URL('../public' + image, new URL("../../", import.meta.url))), image);
});

test('banner fit uses the authored outer mask rather than art outside it', () => {
  for (const name of Object.values(MAPMAKER_THEME_BANNERS)) {
    const bounds = mapMakerBannerBounds(banners, name), raw = banners.sourceBounds(banners.data.exports[name]);
    assert.ok(bounds[0] > -156 && bounds[2] < 156 && bounds[1] > -43 && bounds[3] < 43, name);
    assert.ok(raw[2] - raw[0] > bounds[2] - bounds[0], name + ' has authored artwork outside the mask');
  }
  assert.throws(() => mapMakerBannerFragment(banners, 'unknown', 310, 84));
  assert.throws(() => mapMakerBannerFragment(banners, 'Default', 0, 84));
});

test('creation, saved cards and popup bind original banner fragments with unique definitions', () => {
  const assets = { mapMaker: { banners } } as NativeAssets;
  const create = mapMakerCreateCard(native, catalogue, banners);
  assert.ok(create.includes('data-mapmaker-banner="event_canyon_banner"'));
  for (const environment of catalogue.environments) {
    const card = mapMakerCard(native, assets, catalogue, { id: 'fixture', name: 'Fixture Map', environment: environment.key, rows: [] }, environment);
    assert.ok(card.includes(`data-mapmaker-banner="${MAPMAKER_THEME_BANNERS[environment.theme]}"`));
    const old = { width: Reflect.get(globalThis, 'innerWidth'), height: Reflect.get(globalThis, 'innerHeight') };
    Object.assign(globalThis, { innerWidth: 1280, innerHeight: 720 });
    let popup: string;
    try { popup = mapMakerCreate(native, assets, catalogue, environment, 'Fixture Map'); }
    finally {
      if (old.width === undefined) Reflect.deleteProperty(globalThis, 'innerWidth'); else Reflect.set(globalThis, 'innerWidth', old.width);
      if (old.height === undefined) Reflect.deleteProperty(globalThis, 'innerHeight'); else Reflect.set(globalThis, 'innerHeight', old.height);
    }
    const ids = [...(create + card + popup).matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, 'separate fragments do not alias SVG definitions');
    assert.ok(popup.includes('data-mapmaker-banner='));
    assert.doesNotMatch(card + popup, /NaN|Infinity|undefined/);
  }
});
