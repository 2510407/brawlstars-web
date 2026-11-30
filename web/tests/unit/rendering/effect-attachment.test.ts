import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Group,Object3D,Vector3} from 'three';
import {EFFECT_DYNAMICS,normalizeEffectBone,nativeEffectBonePoint,sampleEffectAttachment,validateEffectActorModel} from '../../../src/render/effects/effect-attachment';
import type {NativeEffect} from '../../../src/render/effects/effects-source';
import type {ActorModel} from '../../../src/render/actors/models';

const FIXTURE=JSON.parse(readFileSync(new URL('../../../../research/native/effect-dynamics/native-fixtures.json',import.meta.url),'utf8'));
const POLICY={tolerance:0.000002};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<=POLICY.tolerance,`${a} != ${b}`);
test('48 bone fixtures match original root-axis normalization, placement, scale and forced-Z paths',()=>{
  for(const row of FIXTURE.bones){
    const normalized=normalizeEffectBone(row.inputRoot,row.inputBone);normalized.forEach((n,i)=>close(n,row.query.bone[i]));
    const result=nativeEffectBonePoint(normalized,row.forced,row.forcedZ);result.client.forEach((n,i)=>close(n,row.result.position[i]));close(result.scale,row.result.scale);
  }
  assert.equal(FIXTURE.missingBone.found,false);
});

test('attachment uses the actual animated node and rejects missing, ambiguous, changed or nonfinite snapshots',()=>{
  const source=EFFECT_DYNAMICS.actors.fury,root=new Group(),model=new Object3D(),bone=new Object3D();model.name=source.root;bone.name='sphere_out_0_s';model.add(bone);root.add(model);root.scale.setScalar(.2);root.position.set(1,2,3);bone.position.set(3,4,5);
  root.userData.sourceActorId='fury';root.userData.sourceModelSha256=source.modelSha256;
  const actor={root} as ActorModel,fx=EFFECT_DYNAMICS.effects.ziggy_def_atk as NativeEffect;
  validateEffectActorModel('fury',root,source.modelSha256);const first=sampleEffectAttachment(actor,'fury',fx);const point=bone.getWorldPosition(new Vector3());first.position.toArray().forEach((n,i)=>close(n,point.getComponent(i)));close(first.scale,1);
  bone.position.x+=2;const moved=sampleEffectAttachment(actor,'fury',fx);assert.ok(moved.position.x>first.position.x);
  assert.throws(()=>sampleEffectAttachment(undefined,'fury',fx),/identity changed/);
  root.userData.sourceModelSha256='changed';assert.throws(()=>sampleEffectAttachment(actor,'fury',fx),/identity changed/);root.userData.sourceModelSha256=source.modelSha256;
  const duplicate=bone.clone();model.add(duplicate);assert.throws(()=>sampleEffectAttachment(actor,'fury',fx),/missing or ambiguous/);duplicate.removeFromParent();
  bone.position.x=NaN;assert.throws(()=>sampleEffectAttachment(actor,'fury',fx),/Invalid effect bone matrix/);bone.position.x=5;
  root.scale.setScalar(0);assert.throws(()=>sampleEffectAttachment(actor,'fury',fx),/Degenerate/);root.scale.setScalar(.2);
  bone.removeFromParent();assert.throws(()=>validateEffectActorModel('fury',root,source.modelSha256),/missing or ambiguous/);
});
