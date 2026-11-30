import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { shopPassActorTransform, shopPassBuffieTitle, shopPassRasterWindow } from '../../../src/render/shop/shop-pass-portraits';
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Vector3 } from 'three';
import type { BuffiesDeliveryCatalogue } from '../../../src/platform/progression/buffies-delivery';
import type { GameData } from '../../../src/game/core/types';

const texts = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8'));
const catalogue = JSON.parse(readFileSync(new URL('../../../public/assets/native/buffies/delivery.json', import.meta.url), 'utf8')) as BuffiesDeliveryCatalogue;
const game = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;

test('the two source Pass cards bind their full localized Buffie offer titles', () => {
  for (const [skinIndex, expected] of [[1436, "SHELLY'S HYPER BUFFIE"], [1437, "COLT'S GADGET BUFFIE"]] as const) {
    const card = catalogue.cards.find(row => row.skinIndex === skinIndex)!;
    const character = game.roster.find(row => row.character.Name === card.character)!.character;
    const title = shopPassBuffieTitle(card.metaType, texts[character.TID], texts);
    assert.equal(title.replace(/\s+/g, ' ').toUpperCase(), expected);
    assert.ok(!title.includes('<NAME>'));
  }
});

test('an unresolved localized offer title cannot degrade into a raw category/name pair', () => {
  assert.throws(() => shopPassBuffieTitle(13, 'COLT', {}), /unresolved/);
  assert.throws(() => shopPassBuffieTitle(16, '', texts), /unresolved/);
});

test('standalone Pass actors select home scale and do not inherit paired Hero offsets', () => {
  const actor = shopPassActorTransform({ HomeScreenScale: '160', FitToBoxScale: '999', HeroScreenXOffset: '800', HeroScreenZOffset: '650' });
  assert.deepEqual(actor, { scale: Math.fround(Math.fround(160) * Math.fround(0.01)), x: 0, y: 0, z: 0 });
  assert.equal(shopPassActorTransform({ HomeScreenScale: '' }).scale, 1);
  assert.throws(() => shopPassActorTransform({ HomeScreenScale: 'invalid' }), /unresolved/);
});

test('raster allocation retains geometry below the TextField without changing its projection', () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  camera.setViewOffset(320, 322, 0, 0, 320, 322);
  const root = new Group(), mesh = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial());
  mesh.position.y = -4; root.add(mesh);
  const point = new Vector3(0, -4, 0).project(camera);
  const before = [(point.x + 1) * 160, (1 - point.y) * 161];
  const window = shopPassRasterWindow(root, camera, 320, 322);
  assert.ok(window.height > 322);
  camera.setViewOffset(320, 322, window.left, window.top, window.width, window.height);
  point.set(0, -4, 0).project(camera);
  const after = [(point.x + 1) * window.width / 2 + window.left, (1 - point.y) * window.height / 2 + window.top];
  for (let i = 0; i < 2; i++) assert.ok(Math.abs(before[i] - after[i]) < 1e-10);
  mesh.geometry.dispose(); mesh.material.dispose();
});

test('raster allocation rejects a depth-plane crossing rather than dropping triangle coverage', () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.z = 5; camera.updateMatrixWorld(true);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 4.95, 1, 0, 0, 0, 1, 0], 3));
  const material = new MeshBasicMaterial(), mesh = new Mesh(geometry, material);
  assert.throws(() => shopPassRasterWindow(mesh, camera, 320, 322), /depth plane/);
  geometry.dispose(); material.dispose();
});
