import VALUES from './combat-intro-values.json';

export const COMBAT_INTRO = VALUES;
const DOMAIN={maximumMilliseconds:0x7fffffff,minimumMilliseconds:-0x80000000} as const;
const f=Math.fround;

export function nativeIntroCountdownFrame(remaining:number,count=VALUES.countdownFrames){
  if(!Number.isFinite(remaining)||!Number.isInteger(count)||count<1)throw new Error('Invalid introduction countdown');
  return Math.max(0,Math.min(count-1,Math.trunc(f(f(f(remaining)*VALUES.countdownSlope+1)*f(count)))));
}

export function nativeIntroFrame(milliseconds:number,variation:number,autobattle=false,count=VALUES.frameCount){
  if(!Number.isSafeInteger(milliseconds)||milliseconds<DOMAIN.minimumMilliseconds||milliseconds>DOMAIN.maximumMilliseconds||!Number.isInteger(variation)||!Number.isInteger(count)||count<1)throw new Error('Invalid native introduction clock');
  const duration=autobattle?0:(variation&~1)===12?VALUES.trainingDuration:VALUES.duration;
  const remaining=f(f(milliseconds)*VALUES.millisecondsSlope+duration);
  const phase=f(remaining*VALUES.phaseSlope+1),frame=Math.min(count-1,Math.max(0,Math.trunc(f(phase*f(count)))));
  const nameTime=f(phase*VALUES.duration);
  return {remaining,phase,frame,nameWindow:nameTime>=3&&nameTime<=8};
}

export class CombatIntroClock {
  private elapsed=0;
  private brawlerSound=false;
  private goSound=false;
  private begun=false;
  private sampled=0;
  private sampledEnd=false;
  constructor(readonly variation:number){}
  advance(dt:number){
    if(!Number.isFinite(dt)||dt<0)throw new Error('Invalid introduction frame delta');
    this.elapsed+=dt;
    const milliseconds=Math.trunc(this.elapsed*1000),sample=nativeIntroFrame(milliseconds,this.variation),sounds:string[]=[];
    if(!this.begun){sounds.push('Brawl_intro');this.begun=true;}
    const finished=sample.frame===VALUES.frameCount-1;
    while(!this.sampledEnd&&this.sampled/VALUES.fps<=this.elapsed){
      const tick=nativeIntroFrame(Math.trunc(this.sampled++*1000/VALUES.fps),this.variation);
      if(tick.frame===VALUES.frameCount-1){this.sampledEnd=true;break;}
      if(!this.brawlerSound&&tick.frame>=VALUES.labels.Brawler_intro&&tick.frame<=VALUES.labels.Brawler_intro+10){sounds.push('Brawler_intro');this.brawlerSound=true;}
      if(!this.goSound&&tick.frame>=VALUES.labels.brawl_sound){sounds.push('Slugfest_go');this.goSound=true;}
    }
    return {...sample,milliseconds,time:this.elapsed,finished,sounds};
  }
  get snapshot(){return {...nativeIntroFrame(Math.trunc(this.elapsed*1000),this.variation),time:this.elapsed,milliseconds:Math.trunc(this.elapsed*1000)};}
}
