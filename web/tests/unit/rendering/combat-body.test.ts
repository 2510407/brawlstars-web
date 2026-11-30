import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Group, Vector3 } from 'three';
import { CombatBody, combatBodyScale, normalBodyTransform, COMBAT_BODY_BUILD as BUILD } from '../../../src/render/combat/combat-body';
import type { GameData } from '../../../src/game/core/types';

const fixtures = JSON.parse(readFileSync(new URL('../../../../research/native/combat-body/native-fixtures.json', import.meta.url), 'utf8'));
const evidence = JSON.parse(readFileSync(new URL('../../../../research/native/combat-body/literal-evidence.json', import.meta.url), 'utf8'));
const game: GameData = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const close = (a: number, b: number, label: string) => assert.ok(Math.abs(a-b) < 2e-6, `${label}: ${a} != ${b}`);

test('ordinary body matrix preserves source axes and anchor against thirty original ARM64 matrix/adapter executions', () => {
  assert.equal(fixtures.nativeBytesPatched, false); assert.deepEqual(fixtures.build, BUILD.build); assert.equal(fixtures.matrixCases.length, 30);
  assert.deepEqual(fixtures.nodeOriginBytes, [255,255,0,0]);
  for (const row of fixtures.matrixCases) {
    const v = row.input, m = row.afterAdapter;
    const t = normalBodyTransform(v.scale, v.x + v.offsetX * 5, v.y + v.offsetY * 5, v.z, v.angle);
    const root = new Group(); root.position.set(t.x, t.y, t.z); root.scale.setScalar(t.scale); root.rotation.y = t.angle; root.updateMatrixWorld(true);
    for (const point of [[0,0,0], [1,0,0], [0,1,0], [0,0,1], [-2.5,12.7,.25]]) {
      const native = [0,1,2].map(i => m[i]*point[0]+m[i+3]*point[1]+m[i+6]*point[2]+m[i+9]);
      const actual = new Vector3(...point).applyMatrix4(root.matrixWorld).toArray();
      [native[0]/300, native[2]/300, -native[1]/300].forEach((value, i) => close(actual[i], value, 'source body point'));
    }
  }
});

test('all 111 current body scales use the bound APK Scale and keep per-character dimensions', () => {
  assert.equal(game.roster.length, 111); assert.equal(Object.keys(evidence.bindings).length, 111);
  for (const b of game.roster) {
    assert.equal(b.character.Scale, evidence.bindings[b.id].Scale);
    const scale = combatBodyScale(b.character);
    close(scale, Math.fround(BUILD.modelUnits*Math.fround(Number(b.character.Scale)*BUILD.percent)), b.id);
  }
  for (const row of fixtures.scaleCases.filter((v: {counter716: number; counter720: number}) => !v.counter716 && !v.counter720)) {
    close(combatBodyScale({Scale: String(row.percent)}), row.nativeScale, 'native base scale');
  }
});

test('body rejects changed identity and invalid snapshots, hides the full actor, recovers and keeps source child transforms', () => {
  const b = structuredClone(game.roster[0]), root = new Group(), child = new Group();
  child.position.set(1,2,3); child.rotation.set(.1,.2,.3); child.scale.set(2,3,4); root.add(child);
  const local = {position:child.position.toArray(),rotation:child.rotation.toArray(),scale:child.scale.toArray()};
  const body = new CombatBody(root,b,BUILD.build), s = {x:10,y:12,height:0,angle:0};
  assert.equal(body.update(s,true),true); assert.equal(body.diagnostics.visible,true);
  assert.deepEqual(body.diagnostics.position,[10,0,12]); close(root.scale.x, combatBodyScale(b.character)/300, 'base body scale');
  body.update({...s,height:1},true); close(root.position.y,BUILD.heightProjection,'source height projection'); assert.ok(root.scale.x>combatBodyScale(b.character)/300);
  assert.equal(body.update({...s,angle:NaN},true),false); assert.equal(root.visible,false); assert.match(body.diagnostics.failure!,/snapshot/);
  assert.equal(body.update(s,true),true); assert.equal(body.diagnostics.failure,null);
  body.update(s,false); assert.equal(root.visible,false);
  b.character.Scale='999'; assert.equal(body.update(s,true),false); assert.match(body.diagnostics.failure!,/changed/);
  assert.deepEqual({position:child.position.toArray(),rotation:child.rotation.toArray(),scale:child.scale.toArray()},local);
  assert.throws(()=>new CombatBody(new Group(),game.roster[0],{version:'wrong',sha:'wrong'}),/different APK/);
  for(const text of ['', '0', '-1', 'NaN', '1.2']) assert.throws(()=>combatBodyScale({Scale:text}),/invalid/);
  assert.throws(()=>normalBodyTransform(1,0,0,NaN,0),/snapshot/);
  assert.throws(()=>normalBodyTransform(1,1e100,0,0,0),/float range/);
  assert.throws(()=>normalBodyTransform(1,0,0,0,1e100),/float range/);
});
