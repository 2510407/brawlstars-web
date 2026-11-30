import {Matrix4,type Object3D,Vector3} from 'three';
import VALUES from './effect-dynamics-values.json';
import type {NativeEffect,EffectManifest} from './effects-source';
import type {ActorModel} from '../actors/models';

export const EFFECT_DYNAMICS=VALUES;
const f=Math.fround;
const AXES={count:3,width:3,matrixSize:12} as const;
const ACTORS:Record<string,{path:string;modelSha256:string;root:string;bones:Record<string,number>}>=VALUES.actors;
type NativeMatrix=readonly number[];

export function normalizeEffectBone(root:NativeMatrix,bone:NativeMatrix) {
  if(root.length!==AXES.matrixSize||bone.length!==AXES.matrixSize||![...root,...bone].every(Number.isFinite))throw new Error('Invalid effect bone matrix');
  const result=bone.map(f);
  for(let column=0;column<AXES.count;column++){
    const offset=column*AXES.width,a=f(root[offset]),b=f(root[offset+1]),c=f(root[offset+2]);
    const squared=column===2?f(f(f(a*a)+f(b*b))+f(c*c)):f(f(f(a*a)+b*b)+c*c);
    const length=f(Math.sqrt(squared));
    if(!(length>0))throw new Error('Degenerate effect actor basis');
    const inverse=f(1/length);for(let i=0;i<AXES.width;i++)result[offset+i]=f(result[offset+i]*inverse);
  }
  return result;
}

export function nativeEffectBonePoint(bone:NativeMatrix,forced:boolean,forcedZ:number) {
  if(bone.length!==AXES.matrixSize||![...bone,forcedZ].every(Number.isFinite))throw new Error('Invalid effect attachment snapshot');
  const lengths=[];
  for(let i=0;i<3;i++){const n=i*3,a=f(bone[n]),b=f(bone[n+1]),c=f(bone[n+2]);lengths.push(f(Math.sqrt(f(f(f(a*a)+f(b*b))+f(c*c)))));}
  const product=f(f(lengths[0]*lengths[1])*lengths[2]);
  const scale=f(Math.cbrt(product)),unit=f(1/VALUES.bone.worldUnits),height=f(1/VALUES.bone.heightProjection);
  const client=[f(f(bone[9])*unit),f(f(bone[10])*-unit),f(f(forced?forcedZ:bone[11])*f(unit*(forced?1:height)))];
  if(![scale,...client].every(Number.isFinite))throw new Error('Effect attachment result is outside the float range');
  return{client,scale};
}

function nativeMatrix(matrix:Matrix4) {
  const a=matrix.elements,result=[];const units=VALUES.bone.worldUnits;
  for(let column=0;column<4;column++)result.push(f(a[column*4]*units),f(-a[column*4+2]*units),f(a[column*4+1]*units));
  return result;
}

export function sampleEffectAttachment(actor:ActorModel|undefined,id:string,source:NativeEffect) {
  const binding=ACTORS[id];
  if(!actor||!binding||actor.root.userData.sourceActorId!==id||actor.root.userData.sourceModelSha256!==binding.modelSha256)throw new Error(`Effect attachment actor identity changed: ${id}`);
  if(!Object.hasOwn(binding.bones,source.followBone)||source.space!==0)throw new Error(`Effect attachment source is unresolved: ${id}/${source.followBone}/${source.space}`);
  const find=(name:string)=>{const nodes:Object3D[]=[];actor.root.traverse(node=>{if(node.name===name)nodes.push(node);});if(nodes.length!==1)throw new Error(`Effect attachment node missing or ambiguous: ${id}/${name}`);return nodes[0];};
  const root=find(binding.root),bone=find(source.followBone);
  actor.root.updateWorldMatrix(true,true);
  const normalized=normalizeEffectBone(nativeMatrix(root.matrixWorld),nativeMatrix(bone.matrixWorld));
  const result=nativeEffectBonePoint(normalized,source.useForcedZ,source.forcedZ);
  return{position:new Vector3(result.client[0],f(result.client[2]*VALUES.bone.heightProjection),result.client[1]),scale:result.scale};
}

export function validateEffectDynamics(manifest:EffectManifest) {
  if(manifest.build.version!==VALUES.build.version||manifest.build.sha!==VALUES.build.sha)throw new Error('Effect dynamics source build mismatch');
  for(const [name,source]of Object.entries(VALUES.effects))if(JSON.stringify(manifest.effects[name])!==JSON.stringify(source))throw new Error(`Effect attachment binding changed: ${name}`);
  for(const [name,source]of Object.entries(VALUES.curlEmitters))if(JSON.stringify(manifest.emitters[name])!==JSON.stringify(source))throw new Error(`CurlNoise source binding changed: ${name}`);
}

export function validateEffectActorModel(id:string,object:Object3D,modelSha256?:string) {
  const source=ACTORS[id];if(!source)return;
  if(source.modelSha256!==modelSha256)throw new Error(`Effect attachment model identity changed: ${id}`);
  for(const name of [source.root,...Object.keys(source.bones)]){
    let count=0;object.traverse(node=>{if(node.name===name)count++;});
    if(count!==1)throw new Error(`Effect attachment node missing or ambiguous: ${id}/${name}`);
  }
}
