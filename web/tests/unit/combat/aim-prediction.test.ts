import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Match } from '../../../src/game/core/match';
import type { Arena, GameData } from '../../../src/game/core/types';
import { aimPrediction } from '../../../src/render/combat/aim-prediction';
import { aimConeGeometry } from '../../../src/render/combat/aim-geometry';
import { aimConeRenderBounds, createAimConeMaterial } from '../../../src/render/combat/aim-material';
import { CircleGeometry, Group, Mesh, PlaneGeometry, Vector3 } from 'three';
import { GameRenderer } from '../../../src/render/core/renderer';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const arena: Arena = { Name: 'aim-test', Map: '', displayName: 'Aim test', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 40 }, () => '.'.repeat(40)) };
const aim = { x: 12, y: 8 };

test('turning a straight aim line preserves its vertices while reusing its GPU resources', () => {
  const id = data.roster.find(row => aimPrediction(new Match(data, arena, row.id, 'Normal', 1), aim, false).form === 'line')!.id;
  const match = new Match(data, arena, id, 'Normal', 1), host = { aimGroup: new Group() };
  const update = (GameRenderer.prototype as unknown as { updateAim: (match: Match, aim: { x: number; y: number }, show: boolean, ultimate: boolean) => void }).updateAim;
  update.call(host, match, aim, true, false);
  const line = host.aimGroup.children[0] as Mesh;
  let disposed = 0; line.geometry.addEventListener('dispose', () => disposed++);
  for (let frame = 0; frame < 120; frame++) {
    match.player.x = 10 + frame / 20;
    const target = { x: match.player.x + Math.cos(frame / 10) * 12, y: match.player.y + Math.sin(frame / 10) * 12 };
    const prediction = aimPrediction(match, target, false);
    update.call(host, match, target, true, false);
    assert.equal(host.aimGroup.children[0], line);
    line.updateMatrix();
    const reference = new PlaneGeometry(0.12, prediction.range);
    reference.rotateX(Math.PI / 2); reference.rotateY(Math.PI / 2 - prediction.angle);
    const offset = new Vector3(match.player.x + Math.cos(prediction.angle) * prediction.range / 2, 0.09, match.player.y + Math.sin(prediction.angle) * prediction.range / 2);
    for (let vertex = 0; vertex < reference.getAttribute('position').count; vertex++) {
      const before = new Vector3().fromBufferAttribute(reference.getAttribute('position'), vertex).add(offset);
      const after = new Vector3().fromBufferAttribute(line.geometry.getAttribute('position'), vertex).applyMatrix4(line.matrix);
      assert.ok(before.distanceTo(after) < 0.00001);
    }
    reference.dispose();
  }
  assert.equal(disposed, 0);
  update.call(host, match, aim, true, true);
  assert.equal(disposed, 1);
  for (const child of host.aimGroup.children as Mesh[]) {
    child.geometry.dispose(); (Array.isArray(child.material) ? child.material : [child.material]).forEach(material => material.dispose());
  }
});

test('moving a cone reuses GPU geometry/material; switching attack to Super releases the old pair', () => {
  const match = new Match(data, arena, 'shelly', 'Normal', 1);
  const host = {aimGroup:new Group()};
  const update = (GameRenderer.prototype as unknown as {updateAim: (match:Match,aim:{x:number,y:number},show:boolean,ultimate:boolean)=>void}).updateAim;
  update.call(host,match,aim,true,false);
  const first=host.aimGroup.children[0] as Mesh;
  let geometryDisposals=0,materialDisposals=0;
  first.geometry.addEventListener('dispose',()=>geometryDisposals++);
  const material=Array.isArray(first.material)?first.material[0]:first.material;
  material.addEventListener('dispose',()=>materialDisposals++);
  for(let frame=0;frame<30;frame++) update.call(host,match,{x:aim.x+frame*.1,y:aim.y},true,false);
  assert.equal(host.aimGroup.children[0],first);
  assert.equal(geometryDisposals,0);
  assert.equal(materialDisposals,0);
  update.call(host,match,aim,true,true);
  assert.notEqual(host.aimGroup.children[0],first);
  assert.equal(first.parent,null);
  assert.equal(geometryDisposals,1);
  assert.equal(materialDisposals,1);
  const second=host.aimGroup.children[0] as Mesh;
  second.geometry.dispose();
  (Array.isArray(second.material)?second.material:[second.material]).forEach(value=>value.dispose());
});

test('every source roster cone supports its authored spread, including Bibi and other wide sectors', () => {
  for (const brawler of data.roster) {
    const match = new Match(data, arena, brawler.id, 'Normal', 1);
    for (const ultimate of [false, true]) {
      const prediction = aimPrediction(match, aim, ultimate);
      if (prediction.form !== 'cone') continue;
      const bounds = aimConeRenderBounds(prediction.range, prediction.halfAngle);
      const geometry = aimConeGeometry(bounds.range, bounds.halfAngle);
      assert.ok(geometry.getAttribute('position').count > 0, brawler.id);
      geometry.dispose();
    }
  }
});

test('Shelly attack and Super use their own source Spread values', () => {
  const match = new Match(data, arena, 'shelly', 'Normal', 1);
  const attack = aimPrediction(match, aim, false), superAim = aimPrediction(match, aim, true);
  assert.equal(attack.form, 'cone');
  assert.equal(superAim.form, 'cone');
  assert.equal(attack.halfAngle, 60 * Math.PI / 360);
  assert.equal(superAim.halfAngle, 100 * Math.PI / 360);
  assert.notEqual(attack.halfAngle, superAim.halfAngle);
});

test('Shelly cone mesh uses exact source Spread boundaries for attack and Super', () => {
  const match = new Match(data, arena, 'shelly', 'Normal', 1);
  for (const ultimate of [false, true]) {
    const prediction = aimPrediction(match, aim, ultimate);
    const geometry = aimConeGeometry(prediction.range, prediction.halfAngle);
    const positions = geometry.getAttribute('position');
    assert.equal(positions.count, 34, 'center plus 32 arc intervals and both ends');
    assert.deepEqual([positions.getX(0), positions.getY(0)], [0, 0]);
    const first = Math.atan2(positions.getY(1), positions.getX(1));
    const last = Math.atan2(positions.getY(positions.count - 1), positions.getX(positions.count - 1));
    assert.ok(Math.abs(first - (Math.PI / 2 - prediction.halfAngle)) < 1e-6);
    assert.ok(Math.abs(last - (Math.PI / 2 + prediction.halfAngle)) < 1e-6);
    assert.ok(Math.abs(Math.hypot(positions.getX(1), positions.getY(1)) - prediction.range) < 1e-5);
    geometry.dispose();
  }
});

test('soft cone perimeter is a local material adapter around unchanged sourced bounds', () => {
  const match = new Match(data, arena, 'shelly', 'Normal', 1);
  const attack = aimPrediction(match, aim, false);
  const bounds = aimConeRenderBounds(attack.range, attack.halfAngle);
  assert.ok(bounds.range > attack.range);
  assert.ok(bounds.halfAngle > attack.halfAngle);
  assert.ok(Math.abs(bounds.range - attack.range - bounds.feather) < 1e-12);
  assert.ok(bounds.feather >= 0.12 && bounds.feather <= 0.24);

  const geometry = new CircleGeometry(bounds.range, 32, Math.PI / 2 - bounds.halfAngle, bounds.halfAngle * 2);
  geometry.setAttribute('aimLocalPosition', geometry.getAttribute('position').clone());
  const material = createAimConeMaterial(attack.range, attack.halfAngle, '#ffffff');
  let shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>' } as any;
  material.onBeforeCompile(shader, {} as any);
  assert.match(shader.vertexShader, /vAimLocalPosition = aimLocalPosition\.xy/);
  assert.match(shader.fragmentShader, /aimGlowWindow/);
  assert.match(shader.fragmentShader, /diffuseColor\.a \*= min\(0\.94/);
  assert.equal(material.transparent, true);
  assert.equal(material.depthWrite, false);
  assert.equal(material.side, 2, 'soft sector is visible from both sides');
  material.dispose(); geometry.dispose();
});

test('Poco cone opening follows Poco skill rows rather than brawler-name widths', () => {
  const match = new Match(data, arena, 'poco', 'Normal', 1);
  assert.equal(aimPrediction(match, aim, false).halfAngle, 130 * Math.PI / 360);
  assert.equal(aimPrediction(match, aim, true).halfAngle, 130 * Math.PI / 360);
});

test('direct zero-spread attacks are lines; indirect projectiles are lob paths with sourced impact radius', () => {
  const shelly = new Match(data, arena, 'shelly', 'Normal', 1);
  shelly.player.brawler.weapon = { ...shelly.player.brawler.weapon, Spread: '0' };
  assert.equal(aimPrediction(shelly, aim, false).form, 'line');
  const dynamike = new Match(data, arena, 'dynamike', 'Normal', 1);
  const lob = aimPrediction(dynamike, aim, false);
  assert.equal(lob.form, 'lob');
  assert.ok(lob.impactRadius > 0);
});

test('skills without a source-qualified directional form do not receive a universal band', () => {
  const rosa = new Match(data, arena, 'rosa', 'Normal', 1);
  assert.equal(aimPrediction(rosa, aim, true).form, 'none');
});
