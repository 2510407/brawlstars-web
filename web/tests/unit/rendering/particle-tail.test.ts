import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Object3D, Vector3 } from 'three';
import { nativeParticleClipWidth, nativeParticleTailDuration, PARTICLE_TAIL, setParticleTailMatrix } from '../../../src/render/effects/particle-tail';
import { type CombatGraph } from '../../../src/render/combat/combat-clip';
import { type ParticleContext } from '../../../src/render/effects/particle-inherit';

const FIXTURE=JSON.parse(readFileSync(new URL('../../../../research/native/particle-tail/native-fixtures.json',import.meta.url),'utf8'));
const POLICY={epsilon:5e-6,points:[[0,0],[40,0],[-13,29],[11,-21]]};

test('sprite tails match 90 original ARM64 executions on 360 transformed points',()=>{
  assert.deepEqual(PARTICLE_TAIL.build,FIXTURE.build);assert.equal(FIXTURE.cases.length,90);
  for(const row of FIXTURE.cases){
    const root=new Object3D(),context={ground:row.basis,normal:row.basis} as ParticleContext;
    root.position.set(row.current[0],row.current[2]*.6,row.current[1]);
    assert.equal(setParticleTailMatrix(root,context,row.delta,row.age,row.tail,row.width,0,row.scale,[1,1],row.ground),true);
    for(const [x,y] of POLICY.points){
      const m=row.matrix,sourceX=x*row.scale,sourceY=y*row.scale;
      const native=[m[0]*sourceX+m[4]*sourceY+m[12],m[1]*sourceX+m[5]*sourceY+m[13],m[2]*sourceX+m[6]*sourceY+m[14]];
      const expected=[native[0]/300,native[2]/300,-native[1]/300];
      const actual=new Vector3(x,-y,0).applyMatrix4(root.matrix).toArray();
      actual.forEach((value,i)=>assert.ok(Math.abs(value-expected[i])<POLICY.epsilon,`${JSON.stringify({delta:row.delta,ground:row.ground,age:row.age,tail:row.tail,point:[x,y],actual,expected})}`));
    }
  }
});

test('source frame-zero width survives animated changes, nested transforms, transparent and singular placements',()=>{
  const graph={source:'synthetic',sourceSha256:'synthetic',exports:{root:1},textures:[],modifiers:{},texts:{},
    clips:{1:{children:[2,3,4],names:[],blending:[0,0,0],frames:[[[0,0,0],[1,1,1],[2,2,0]],[[1,0,0]]],fps:30,labels:{}},2:{children:[3],blending:[0],frames:[[[0,3,0]],[[0,0,0]]],fps:30,labels:{}}},
    shapes:{3:[{texture:0,vertices:[[0,0,0,0],[10,0,0,0],[10,5,0,0],[0,5,0,0]]}],4:[{texture:0,vertices:[[-1000,0,0,0],[1000,0,0,0],[1000,1,0,0]]}]},
    matrices:[[2,0,0,3,4,5],[1,0,0,1,500,0],[0,0,0,0,0,0],[1,0,1,1,7,8]],colors:[[255,255,255,255,0,0,0],[255,255,255,0,0,0,0]]} as CombatGraph;
  assert.equal(nativeParticleClipWidth(graph,1),30);
  graph.clips[1].frames[0]=[];assert.equal(nativeParticleClipWidth(graph,1),0);
});

test('all authored positive-tail clip widths agree with original ARM64 bounds traversal',()=>{
  assert.ok(FIXTURE.sourceWidths.length>=19);
  const graphs=new Map<string,CombatGraph>();
  for(const row of FIXTURE.sourceWidths){
    let graph=graphs.get(row.graph);
    if(!graph){graph=JSON.parse(readFileSync(new URL(`../../${row.graph}`,new URL("../../", import.meta.url)),'utf8'));graphs.set(row.graph,graph!);}
    const width=nativeParticleClipWidth(graph!,row.root);
    assert.ok(Math.abs(width-row.width)<1e-4,`${row.emitter}/${row.export}: ${width} != ${row.width}`);
  }
});

test('stationary, clamped-jitter, zero-width, parallel and failed acquisition branches',()=>{
  const root=new Object3D(),context={ground:[[6.25,0,0],[0,-6.25,0],[0,0,-39.0625]],normal:[[6.25,0,0],[0,-6.25,0],[0,0,-39.0625]]} as ParticleContext;
  assert.equal(setParticleTailMatrix(root,context,[0,0,0],.1,.5,0,37,1,[1,1],false),true);
  assert.equal(setParticleTailMatrix(root,context,[.01,0,0],.1,.5,0,37,1,[1,1],false),false);
  assert.equal(nativeParticleTailDuration(.1,.5,-1),0);
  assert.equal(nativeParticleTailDuration(0,1,1),0);
  assert.equal(nativeParticleTailDuration(.1,0,1),Math.fround(.1));
  assert.equal(FIXTURE.jitterCases.length,30);
  for(const row of FIXTURE.jitterCases)assert.equal(nativeParticleTailDuration(row.base,row.jitter,row.unit),row.duration);
  assert.equal(setParticleTailMatrix(root,context,[0,0,.02],.1,.5,40,0,1,[1,1],true),true);
  assert.ok(root.matrix.elements.every(Number.isFinite));assert.equal(root.matrixAutoUpdate,false);
  assert.throws(()=>setParticleTailMatrix(root,context,[NaN,0,0],.1,.5,40,0,1,[1,1],true),/Invalid native particle tail snapshot/);
  assert.throws(()=>nativeParticleTailDuration(.1,NaN,0),/Invalid native particle tail duration/);
});
