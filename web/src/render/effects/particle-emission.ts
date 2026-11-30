import VALUES from './particle-emission-values.json';
import { PARTICLE_SIMULATION } from './particle-simulation';

export const PARTICLE_EMISSION = VALUES;
const f = Math.fround;
const DOMAIN = { maximumCount: 0xffffffff } as const;
export interface NativeBurstEntry { readonly t: number; readonly c: number }

export function nativeBurstTable(entries: readonly NativeBurstEntry[]): readonly NativeBurstEntry[] {
  if(!Array.isArray(entries))throw new Error('Invalid native Burst table');
  return entries.map(({t,c})=>{
    if(!Number.isFinite(f(t))||!Number.isSafeInteger(c)||c<0||c>DOMAIN.maximumCount)throw new Error('Invalid native Burst entry');
    return Object.freeze({t:f(t),c});
  });
}

export function nativeBurstCount(entries: readonly NativeBurstEntry[],elapsed: number,delay: number,dt: number = PARTICLE_SIMULATION.step) {
  if(![elapsed,delay,dt].every(Number.isFinite)||dt<0)throw new Error('Invalid native Burst time');
  const first=f(f(elapsed)-f(delay)),end=f(first+f(dt));
  let count=0;
  for(const {t,c} of entries)if(first<=t&&end>t)count=(count+c)>>>0;
  return count;
}

export function nativeBurstDuration(entries: readonly NativeBurstEntry[],dt: number = PARTICLE_SIMULATION.step) {
  let last=0;for(const {t} of entries)if(t>=last)last=t;
  return f(f(dt)+last);
}

export function nativeEmissionAllowed(elapsed: number,delay: number,limit: number,enabled: boolean) {
  return enabled&&(limit<0||f(f(delay)+f(elapsed))<=f(limit));
}

export function nativeEmitterPhase(elapsed: number,delay: number,duration: number,infinite: boolean,enabled: boolean,limit: number = VALUES.defaultDurationLimit) {
  if(![elapsed,delay,duration,limit].every(Number.isFinite)||duration<0)throw new Error('Invalid native emitter phase');
  elapsed=f(elapsed);delay=f(delay);duration=f(duration);limit=f(limit);
  if(!enabled)return 1;
  if(infinite)return limit<0||elapsed<f(delay+limit)?0:1;
  if(elapsed<delay)return 0;
  const local=f(elapsed-delay),end=limit<0?duration:Math.min(limit,duration);
  if(local>end||end===0)return 1;
  return Math.max(0,Math.min(1,f(local/end)));
}
