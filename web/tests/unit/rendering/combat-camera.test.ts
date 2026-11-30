import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Matrix4, PerspectiveCamera, Vector3} from 'three';
import {advanceCombatFocus, applyCombatCamera, CombatCamera, combatFocus, combatPerspective, combatViewport, COMBAT_CAMERA_BUILD as BUILD} from '../../../src/render/combat/combat-camera';

const fixtures=JSON.parse(readFileSync(new URL('../../../../research/native/combat-camera/native-fixtures.json',import.meta.url),'utf8'));
const close=(actual:number,expected:number,tolerance:number,label:string)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} != ${expected}`);

test('normal camera agrees with 45 unpatched ARM64 pose and perspective fixtures',()=>{
  assert.equal(fixtures.nativeBytesPatched,false);assert.deepEqual(fixtures.build,BUILD.build);assert.equal(fixtures.cases.length,45);
  for(const row of fixtures.cases){
    const camera=new PerspectiveCamera(),target=applyCombatCamera(camera,row.width,row.height,{x:row.focus[0],y:row.focus[1]},new Vector3(),row.zoom);
    const eye=[camera.position.x*300,-camera.position.z*300,camera.position.y*300],look=[target.x*300,-target.z*300,target.y*300];
    eye.forEach((v,i)=>close(v,row.eye[i],.006,'native eye'));look.forEach((v,i)=>close(v,row.target[i],.003,'native target'));
    camera.projectionMatrix.elements.forEach((value,index)=>close(value,index===14?row.projection[index]/300:row.projection[index],1e-6,'native projection'));
    const nativePV=new Matrix4().fromArray(row.projectionView);
    for(const point of [[0,0,0],[10,0,15],[12,1.65,30],[30,2,40]]){
      const browser=new Vector3(...point).project(camera),native=new Vector3(point[0]*300,-point[2]*300,point[1]*300).applyMatrix4(nativePV);
      [browser.x,browser.y,browser.z].forEach((v,i)=>close(v,[native.x,native.y,native.z][i],2e-5,'native world projection'));
    }
  }
});

test('source perspective keeps width in tall canvases and expands width on ultrawide canvases',()=>{
  assert.equal(combatPerspective(1280,720).fov,15);assert.equal(combatPerspective(2560,1080).fov,15);
  assert.ok(combatPerspective(390,844).fov>50);assert.ok(combatPerspective(1440,900).fov>15);
  const wide=combatViewport(2560,1080,60),narrow=combatViewport(2560,1080,21);
  assert.ok(wide.sideInset>0);assert.equal(narrow.sideInset,0);
  assert.ok(combatViewport(390,844,60).topInset>0);
});

test('source viewport/clamp and normal follow agree with 90 and 270 executed ARM64 block cases',()=>{
  assert.equal(fixtures.followers.length,90);
  for(const row of fixtures.followers){
    const stage=combatViewport(row.width,row.height,row.mapWidth);assert.deepEqual([stage.width,stage.height],row.stage);
    close(stage.sideInset,row.sideInset,1e-4,'native side inset');close(stage.topInset,row.topInset,1e-4,'native top inset');
    const focus=combatFocus({point:{x:row.point[0],y:row.point[1]},mapWidth:row.mapWidth,mapHeight:row.mapHeight},stage);
    close(focus.x,row.focus[0],.0003,'native clamped X');close(focus.y,row.focus[1],.0003,'native clamped Y');
    for(const step of row.steps){
      const next=advanceCombatFocus({x:step.previous[0],y:step.previous[1]},{x:row.focus[0],y:row.focus[1]},Math.fround(step.retentionBefore),Math.fround(1/60));
      close(next.x,step.focus[0],1e-5,'native followed X');close(next.y,step.focus[1],1e-5,'native followed Y');close(next.retention,step.retention,1e-7,'native retention');
    }
  }
});

test('source follow bounds preserve narrow-map center and keep edge spawns in frame',()=>{
  for(const [width,height]of [[1280,720],[844,390],[390,844],[2560,1080]])for(const [mapWidth,mapHeight]of [[21,33],[60,60],[15,15]]){
    const stage=combatViewport(width,height,mapWidth);
    for(const point of [{x:.5,y:.5},{x:mapWidth-.5,y:mapHeight-.5},{x:mapWidth*.5,y:mapHeight*.5}]){
      const focus=combatFocus({point,mapWidth,mapHeight},stage);assert.ok([focus.x,focus.y].every(Number.isFinite));
      const camera=new PerspectiveCamera();applyCombatCamera(camera,width,height,focus);
      const screen=new Vector3(point.x,0,point.y).project(camera);assert.ok(Math.abs(screen.x)<1&&Math.abs(screen.y)<1,JSON.stringify({width,height,mapWidth,mapHeight,point,screen}));
    }
  }
});

test('follow clock is stable across frame rates, paused frames hold, resize and invalid snapshot recover',()=>{
  const run=(hz:number)=>{const c=new CombatCamera(new PerspectiveCamera(),BUILD.build);c.resize(1280,720);const s={point:{x:15,y:15},mapWidth:60,mapHeight:60};assert.equal(c.update(s,0),true);s.point.x=20;
    for(let i=0;i<hz;i++)assert.equal(c.update(s,1/hz),true);return c;};
  const a=run(30),b=run(60),c=run(144);assert.deepEqual(a.diagnostics.focus,b.diagnostics.focus);assert.deepEqual(b.diagnostics.focus,c.diagnostics.focus);
  const before=b.diagnostics.focus;b.update({point:{x:30,y:30},mapWidth:60,mapHeight:60},0);assert.deepEqual(b.diagnostics.focus,before);
  assert.equal(b.update({point:{x:NaN,y:10},mapWidth:60,mapHeight:60},.016),false);assert.equal(b.diagnostics.focus,null);assert.match(b.diagnostics.failure!,/snapshot/);
  b.recover();assert.equal(b.update({point:{x:5,y:5},mapWidth:60,mapHeight:60},0),true);assert.equal(b.diagnostics.failure,null);
  assert.equal(b.resize(0,720),false);b.resize(390,844);assert.equal(b.update({point:{x:5,y:5},mapWidth:60,mapHeight:60},0),true);
  assert.throws(()=>new CombatCamera(new PerspectiveCamera(),{version:'unknown',sha:'unknown'}),/different APK/);
  for(const [width,height,zoom]of [[0,720,.88],[1280,Infinity,.88],[1280,720,5]])assert.throws(()=>combatPerspective(width,height,zoom),/invalid|outside/);
});
