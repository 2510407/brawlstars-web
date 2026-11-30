import VALUES from './effect-dynamics-values.json';
import type {Triple} from './effects-source';
import {sourceNoiseGradient} from '../generated/native-noise';

export const PARTICLE_CURL = VALUES;
const f=Math.fround,H=VALUES.noise;
const DOMAIN={minimum:-0x80000000,exclusiveMaximum:0x80000000} as const;
const mul=(a:number,b:number)=>f(f(a)*f(b));

export function nativeNoiseGradient(point:readonly number[],seed=H.seed):Triple {
  if(point.length!==3||!point.every(v=>Number.isFinite(v)&&f(v)>=DOMAIN.minimum&&f(v)<DOMAIN.exclusiveMaximum)||!Number.isSafeInteger(seed))throw new Error('Invalid native noise input');
  const result=sourceNoiseGradient(point,seed);
  if(!result.every(Number.isFinite))throw new Error('Native noise result is outside the float range');
  return result;
}

export function nativeCurlForce(point:readonly number[],frequency:number,strength:number,initial:readonly number[]=[0,0,0]):Triple {
  if(![frequency,strength,...initial].every(Number.isFinite)||initial.length!==3)throw new Error('Invalid native CurlNoise force');
  const d=nativeNoiseGradient(point.map(v=>mul(v,frequency))),v=[f(d[1]-d[2]),f(d[2]-d[0]),f(d[0]-d[1])];
  const length=f(Math.sqrt(f(f(mul(v[0],v[0])+v[1]*v[1])+v[2]*v[2])));
  if(length!==0){const inverse=f(1/length);for(let i=0;i<3;i++)v[i]=mul(v[i],inverse);}
  const result=v.map((value,i)=>f(value*f(strength)+f(initial[i]))) as Triple;
  if(!result.every(Number.isFinite))throw new Error('Native CurlNoise force is outside the float range');
  return result;
}
