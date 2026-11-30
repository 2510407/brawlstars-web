import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Vector3} from 'three';
import {nativeCurlForce,nativeNoiseGradient} from '../../../src/render/effects/particle-curl';
import {normalizeEffectBone,nativeEffectBonePoint} from '../../../src/render/effects/effect-attachment';
import {nativeVerletForceStep} from '../../../src/render/effects/particle-simulation';

const PATH={root:new URL('../../../../',import.meta.url),fixture:new URL('../../../../research/native/effect-dynamics/native-fixtures.json',import.meta.url),report:new URL('../../../../research/native/effect-dynamics/runtime-audit.json',import.meta.url)};
const fixture=JSON.parse(readFileSync(PATH.fixture,'utf8'));
const policy={gradient:0,force:0,bone:0,integration:0};
const maxima={gradient:0,force:0,bone:0,integration:0};let bitIdenticalGradients=0,bitIdenticalForces=0;
const bits=(n:number)=>{const data=new DataView(new ArrayBuffer(4));data.setFloat32(0,n,true);return data.getUint32(0,true);};
const compare=(actual:readonly number[],expected:readonly number[],kind:keyof typeof maxima)=>actual.forEach((n,i)=>{const error=Math.abs(n-expected[i]);maxima[kind]=Math.max(maxima[kind],error);assert.ok(error<=policy[kind],`${kind}:${n} != ${expected[i]}`);});
for(const row of fixture.noise){const actual=nativeNoiseGradient(row.point,row.seed);compare(actual,row.gradient,'gradient');if(actual.every((n,i)=>bits(n)===bits(row.gradient[i])))bitIdenticalGradients++;}
for(const row of fixture.curl){const actual=nativeCurlForce(row.point,row.frequency,row.strength,row.initial);compare(actual,row.force,'force');if(actual.every((n,i)=>bits(n)===bits(row.force[i])))bitIdenticalForces++;}
for(const row of fixture.bones){const normalized=normalizeEffectBone(row.inputRoot,row.inputBone);compare(normalized,row.query.bone,'bone');const result=nativeEffectBonePoint(normalized,row.forced,row.forcedZ);compare([...result.client,result.scale],[...row.result.position,row.result.scale],'bone');}
for(const row of fixture.integration){const p={position:new Vector3(...row.position.map(Math.fround)),previousPosition:new Vector3(...row.previous.map(Math.fround))};for(const native of row.steps){const force=nativeCurlForce(p.position.toArray(),row.frequency,row.strength),gravity=row.gravity.map((n:number)=>Math.fround(Math.fround(n)*Math.fround(row.mass)));compare(force,native.componentForce,'force');compare(gravity,native.gravityForce,'force');nativeVerletForceStep(p,gravity,row.mass,force);compare(p.position.toArray(),native.position,'integration');compare(p.previousPosition.toArray(),native.previous,'integration');}}
const files=['web/src/render/generated/native-noise.ts','web/src/render/effects/particle-curl.ts','web/src/render/effects/effect-dynamics-values.json','web/src/render/effects/effect-attachment.ts','web/src/render/effects/particle-simulation.ts','research/native/effect-dynamics/native-fixtures.json'].map(path=>({path,sha256:createHash('sha256').update(readFileSync(new URL(path,PATH.root))).digest('hex')}));
const report={status:'passed',noiseCases:fixture.noise.length,curlCases:fixture.curl.length,boneCases:fixture.bones.length,integratedFrames:fixture.integration.reduce((n:number,r:{steps:unknown[]})=>n+r.steps.length,0),bitIdenticalGradients,bitIdenticalForces,maxAbsoluteErrors:maxima,comparisonTolerances:policy,files,nativeAndroidExecution:'unrun',nativeAndroidComparison:'unrun'};
writeFileSync(PATH.report,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
