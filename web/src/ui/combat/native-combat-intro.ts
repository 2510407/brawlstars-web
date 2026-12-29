import type {GameData,Fighter,Mode} from '../../game/core/types';
import type {Match} from '../../game/core/match';
import type {NativeAssets} from '../shell/native-assets';
import {viewport} from '../shell/native-assets';
import type {NativeUI} from '../core/native';
import {loadPackage,type CombatHudData} from './native-combat-hud';
import {COMBAT_INTRO,CombatIntroClock} from './combat-intro-controller';
import type {IntroActorSurface} from '../../render/actors/combat-intro-actors';
import {introStage, introCountdown} from './intro-timeline-frame';

const ROOT='battle_intro';
const PATH='/assets/native/combat_intro/';
const SOURCE={nameWindowPixels:20} as const;
const MODES:Mode[]=['GemGrab','Bounty','BrawlBall','Showdown'];
interface IntroData extends CombatHudData {frameCount:number;fps:number;labels:Record<string,number>;emitterPlaceholders:string[]}
interface Member {fighter:Fighter;card:string;path:string;rect:{left:number;top:number;right:number;bottom:number};surface:IntroActorSurface}

export function introChild(native:NativeUI,path:string){
  const parts=path.split('/');let id=native.data.exports[parts[0]];
  if(id===undefined)throw new Error(`Introduction export missing: ${parts[0]}`);
  for(const name of parts.slice(1)){
    const clip=native.data.clips[id],index=/^@\d+$/.test(name)?Number(name.slice(1)):clip?.names.indexOf(name)??-1;
    if(index<0||clip.children[index]===undefined)throw new Error(`Introduction child missing: ${path}`);
    id=clip.children[index];
  }
  return id;
}

export class CombatIntroLibrary {
  private constructor(readonly packageData:Awaited<ReturnType<typeof loadPackage<IntroData>>>){ }
  get native(){return this.packageData.native;}
  get data(){return this.packageData.data;}
  static async load(game:GameData){
    const pack=await loadPackage<IntroData>(game,PATH,'assets/sc/ui.sc',COMBAT_INTRO.sourceSha256);
    try{
      const root=pack.native.data.clips[pack.native.data.exports[ROOT]];
      if(root.frames.length!==COMBAT_INTRO.frameCount||root.fps!==COMBAT_INTRO.fps||Object.entries(COMBAT_INTRO.labels).some(([name,frame])=>root.labels[name]!==frame)||pack.data.emitterPlaceholders.length)throw new Error('Introduction source timeline changed');
      for(const mode of MODES){const row=pack.data.modes[mode]?.source;if(!row||row.Name!==mode||!row.IntroText||!row.IntroDescText||pack.native.data.exports[row.GameModeIconName]===undefined)throw new Error(`Introduction mode is unresolved: ${mode}`);}
      for(const path of [`${ROOT}/layouts/team_versus_team/team_blue/three/brawler_1/shake/hero_item/hero_area/hero_ph`,`${ROOT}/layouts/showdown/brawler_10/shake/hero_item/hero_area/hero_ph`])if(!pack.native.data.texts[introChild(pack.native,path)])throw new Error('Introduction actor viewport missing');
      return new CombatIntroLibrary(pack);
    }catch(error){pack.dispose();throw error;}
  }
  dispose(){this.packageData.dispose();}
}

export function introMembers(library:CombatIntroLibrary,match:Match):Member[]{
  const native=library.native,solo=match.mode==='Showdown';
  if(match.fighters.length!==(solo?10:6)||new Set(match.fighters.map(f=>f.id)).size!==match.fighters.length)throw new Error('Invalid introduction team snapshot');
  const grouped=solo?match.fighters.map((fighter,i)=>({fighter,card:`${ROOT}/layouts/showdown/brawler_${i+1}`})):
    ['blue','red'].flatMap((team,index)=>match.fighters.filter(f=>index===0?f.team===match.player.team:f.team!==match.player.team).map((fighter,i)=>({fighter,card:`${ROOT}/layouts/team_versus_team/team_${team}/three/brawler_${i+1}`})));
  return grouped.map(({fighter,card})=>{
    if(!fighter.brawler.id||!fighter.name)throw new Error('Invalid introduction actor binding');
    const path=`${card}/shake/hero_item/hero_area/hero_ph`,rect=native.data.texts[introChild(native,path)];
    if(!rect||![rect.left,rect.top,rect.right,rect.bottom].every(Number.isFinite)||rect.right<=rect.left||rect.bottom<=rect.top)throw new Error('Invalid introduction actor bounds');
    return {fighter,card,path,rect,surface:{key:String(fighter.id),id:fighter.brawler.id,width:rect.right-rect.left,height:rect.bottom-rect.top,canvas:null}};
  });
}

/** One permanent HTML tree. The portraits are plain canvas elements, never
 * embedded in masked/filtered SVG foreignObjects or moved between parents. */
export class CombatIntroView {
  readonly clock:CombatIntroClock;
  readonly members:Member[];
  private readonly abort=new AbortController();
  private readonly canvases=new Map<string,HTMLCanvasElement>();
  private readonly names=new Map<string,HTMLElement>();
  private readonly overview:HTMLElement;
  private readonly roster:HTMLElement;
  private readonly status:HTMLElement;
  private showBrawlerNames=false;
  private pointer:{x:number;y:number}|null=null;
  private stage='';
  private ended=false;
  private readonly performance={updates:0,maximumUpdateMs:0,maximumDelta:0};

  constructor(readonly host:HTMLElement,readonly library:CombatIntroLibrary,assets:NativeAssets,readonly match:Match,private readonly sound:(name:string)=>void){
    if(match.mode==='Training')throw new Error('Training Grounds does not use a versus introduction');
    this.clock=new CombatIntroClock(library.data.modes[match.mode].variation);
    this.members=introMembers(library,match);
    const elem=<K extends keyof HTMLElementTagNameMap>(tag:K,className:string,text?:string):HTMLElementTagNameMap[K]=>{
      const node=document.createElement(tag);node.className=className;if(text!==undefined)node.textContent=text;return node;
    };
    const layout=elem('div','intro-stable');
    const row=library.data.modes[match.mode].source;
    layout.append(elem('h1','intro-stable-title',assets.texts[row.IntroText]||match.mode));
    this.overview=elem('div','intro-stable-overview', (assets.texts[row.IntroDescText]||'').replaceAll('\\n','\n'));
    this.roster=elem('div','intro-stable-roster');
    const solo=match.mode==='Showdown';
    this.roster.dataset.solo=String(solo);
    const groups=solo?[{label:'PLAYERS',members:this.members}]:[
      {label:'YOUR TEAM',members:this.members.filter(m=>m.fighter.team===match.player.team)},
      {label:'OPPONENTS',members:this.members.filter(m=>m.fighter.team!==match.player.team)}
    ];
    for(const [index,group] of groups.entries()){
      const section=elem('section','intro-stable-team');
      section.dataset.team=solo?'solo':index===0?'ally':'opponent';
      section.append(elem('h2','intro-stable-team-title',group.label));
      const list=elem('div','intro-stable-cards');
      for(const member of group.members){
        const card=elem('article','intro-stable-card');
        card.dataset.introSelf=String(member.fighter.id===match.player.id);
        const portrait=elem('div','intro-stable-portrait');
        portrait.dataset.introSurface=member.surface.key;
        const canvas=elem('canvas','intro-stable-canvas');
        canvas.dataset.introActor=member.surface.key;
        canvas.setAttribute('aria-hidden','true');
        portrait.append(canvas);
        this.canvases.set(member.surface.key,canvas);
        const name=elem('div','intro-stable-name',member.fighter.name);
        this.names.set(member.surface.key,name);
        card.append(portrait,name);list.append(card);
      }
      section.append(list);this.roster.append(section);
    }
    this.status=elem('div','intro-stable-status');
    this.status.setAttribute('role','status');
    layout.append(this.overview,this.roster,this.status);
    this.roster.hidden=true;
    host.replaceChildren(layout);
    host.addEventListener('pointerdown',e=>{this.pointer={x:e.clientX,y:e.clientY};},{signal:this.abort.signal});
    host.addEventListener('pointercancel',()=>{this.pointer=null;},{signal:this.abort.signal});
    host.addEventListener('pointerup',e=>{
      const start=this.pointer;this.pointer=null;const {scale}=viewport();
      if(start&&Math.abs(start.x-e.clientX)/scale<SOURCE.nameWindowPixels&&Math.abs(start.y-e.clientY)/scale<SOURCE.nameWindowPixels&&this.clock.snapshot.nameWindow){
        this.showBrawlerNames=!this.showBrawlerNames;this.sound('ButtonClick2');
        for(const member of this.members)this.names.get(member.surface.key)!.textContent=this.showBrawlerNames?member.fighter.brawler.name:member.fighter.name;
        this.host.dataset.names=this.showBrawlerNames?'brawler':'player';
      }
    },{signal:this.abort.signal});
  }

  update(dt:number){
    const started=performance.now();
    if(this.ended)throw new Error('Introduction view is disposed');
    const sample=this.clock.advance(dt);for(const name of sample.sounds)this.sound(name);
    const stage=introStage(sample.frame,COMBAT_INTRO.labels.Brawler_intro,COMBAT_INTRO.labels.brawl_sound);
    if(stage!==this.stage){
      this.stage=stage;this.host.dataset.introPhase=stage;
      this.overview.hidden=stage!=='overview';this.roster.hidden=stage!=='roster';
      for(const member of this.members)member.surface.canvas=stage==='roster'?this.canvases.get(member.surface.key)!:null;
    }
    const status=stage==='overview'?'GET READY':stage==='roster'?`MATCH STARTS IN ${introCountdown(sample.remaining)}`:'GO';
    if(this.status.textContent!==status)this.status.textContent=status;
    this.host.dataset.frame=String(sample.frame);this.host.dataset.names=this.showBrawlerNames?'brawler':'player';
    this.performance.updates++;this.performance.maximumUpdateMs=Math.max(this.performance.maximumUpdateMs,performance.now()-started);this.performance.maximumDelta=Math.max(this.performance.maximumDelta,dt);
    return sample;
  }
  get surfaces(){return this.members.map(m=>m.surface);}
  dispose(){this.abort.abort();this.canvases.clear();this.names.clear();for(const member of this.members)member.surface.canvas=null;this.host.replaceChildren();this.ended=true;}
  get diagnostics(){return {...this.clock.snapshot,stage:this.stage,performance:{...this.performance},actors:this.members.map(m=>({id:m.fighter.brawler.id,key:m.surface.key,path:m.path,visible:!!m.surface.canvas})),showBrawlerNames:this.showBrawlerNames};}
}
