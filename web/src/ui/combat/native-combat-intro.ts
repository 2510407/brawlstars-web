import type {GameData,Fighter,Mode} from '../../game/core/types';
import type {Match} from '../../game/core/match';
import type {NativeAssets} from '../shell/native-assets';
import {viewport} from '../shell/native-assets';
import {NativeUI,type NativeState} from '../core/native';
import {loadPackage,type CombatHudData} from './native-combat-hud';
import {COMBAT_INTRO,CombatIntroClock,nativeIntroCountdownFrame} from './combat-intro-controller';
import type {IntroActorSurface} from '../../render/actors/combat-intro-actors';
import {updateNativeScene} from '../core/native-scene-update';
import {introNestedFrame} from './intro-timeline-frame';

const ROOT='battle_intro';
const PATH='/assets/native/combat_intro/';
const SOURCE={nameWindowPixels:20,countdownFirstRemaining:6,countdownLastRemaining:1} as const;
const MODES:Mode[]=['GemGrab','Bounty','BrawlBall','Showdown'];
let nextScene=0;
const EMPTY_CARD=['rank_icon','mastery','frame_ph','frame_front_ph','frame_front_levels_ph','fame_tier_ph','fame_tier_top_ph','player_image_1_ph','player_image_2_ph','player_title','player_title_prestige','emblem_icon','emote','collab_item_lobby'] as const;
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

export class CombatIntroView {
  readonly clock:CombatIntroClock;
  readonly members:Member[];
  private readonly abort=new AbortController();
  private readonly canvases=new Map<string,HTMLCanvasElement>();
  private readonly base:NativeState;
  private readonly born=new Map<string,number>();
  private countdown:{time:number;frame:number}|null=null;
  private showBrawlerNames=false;
  private pointer:{x:number;y:number}|null=null;
  private key='';
  private ended=false;
  private readonly performance={updates:0,maximumUpdateMs:0,maximumDelta:0};
  private readonly scenePrefix=`combat-intro-${++nextScene}-`;
  constructor(readonly host:HTMLElement,readonly library:CombatIntroLibrary,assets:NativeAssets,readonly match:Match,private readonly sound:(name:string)=>void){
    if(match.mode==='Training')throw new Error('Training Grounds does not use a versus introduction');
    this.clock=new CombatIntroClock(library.data.modes[match.mode].variation);this.members=introMembers(library,match);
    this.base=assets.state(library.native,ROOT);this.base.fragments=new Map();this.base.symbols=new Map();
    const hidden=this.base.hidden!,frames=this.base.frames!,texts=this.base.text!,native=library.native,solo=match.mode==='Showdown';
    for(const name of ['modifiers_container','modifiers_text','underdog','underdog_fx','ranked_round','search_destroy_banner','go_text'])hidden.add(`${ROOT}/${name}`);
    for(const name of native.data.clips[introChild(native,`${ROOT}/layouts`)].names)if(name!==(solo?'showdown':'team_versus_team'))hidden.add(`${ROOT}/layouts/${name}`);
    hidden.add(`${ROOT}/brawl/cns`);hidden.add(`${ROOT}/brawl/cnt`);hidden.add(`${ROOT}/brawl/roguelite`);
    if(!solo){
      for(const team of ['blue','red']){
        const path=`${ROOT}/layouts/team_versus_team/team_${team}`;frames.set(path,'three');
        texts.set(`${path}/title/txt`,assets.texts[team==='blue'?'TID_BATTLE_INTRO_OWN_TEAM':'TID_BATTLE_INTRO_ENEMY_TEAM']);
      }
      hidden.add(`${ROOT}/vs_showdown_text`);hidden.add(`${ROOT}/layouts/team_versus_team/vs/cns`);
    }else texts.set(`${ROOT}/vs_showdown_text`,assets.texts.TID_VS_SHOWDOWN);
    const row=library.data.modes[match.mode].source;
    texts.set(`${ROOT}/mode_text`,assets.texts[row.IntroText]);texts.set(`${ROOT}/description_text`,assets.texts[row.IntroDescText].replaceAll('\\n','\n'));
    this.base.symbols.set(`${ROOT}/game_mode/game_mode_icon_ph`,row.GameModeIconName);
    for(const [word,n] of [['one',1],['two',2],['three',3],['four',4],['five',5]] as const)texts.set(`${ROOT}/countdown/${word}/txt`,String(n));
    for(const member of this.members){
      frames.set(member.card,'default');frames.set(`${member.card}/shake`,member.fighter.id===match.player.id?'you':solo||member.fighter.team!==match.player.team?'enemy':'teammate');
      for(const name of EMPTY_CARD)hidden.add(`${member.card}/shake/${name}`);
      hidden.add(`${member.card}/shake/hero_item/skin_source_icon`);
      const r=member.rect;
      this.base.fragments.set(member.path,`<foreignObject x="${r.left}" y="${r.top}" width="${r.right-r.left}" height="${r.bottom-r.top}" style="overflow:visible"><div xmlns="http://www.w3.org/1999/xhtml" data-intro-surface="${member.surface.key}" style="width:100%;height:100%;pointer-events:none"></div></foreignObject>`);
      const canvas=document.createElement('canvas');canvas.dataset.introActor=member.surface.key;canvas.style.cssText='width:100%;height:100%;display:block';this.canvases.set(member.surface.key,canvas);
    }
    host.addEventListener('pointerdown',e=>{this.pointer={x:e.clientX,y:e.clientY};},{signal:this.abort.signal});
    host.addEventListener('pointercancel',()=>{this.pointer=null;},{signal:this.abort.signal});
    host.addEventListener('pointerup',e=>{
      const start=this.pointer;this.pointer=null;const {scale}=viewport();
      if(start&&Math.abs(start.x-e.clientX)/scale<SOURCE.nameWindowPixels&&Math.abs(start.y-e.clientY)/scale<SOURCE.nameWindowPixels&&this.clock.snapshot.nameWindow){this.showBrawlerNames=!this.showBrawlerNames;this.key='';this.sound('ButtonClick2');this.update(0);}
    },{signal:this.abort.signal});
  }
  private isProfilePath(path:string){return this.members.some(member=>path===member.card||path.startsWith(member.card+'/'));}
  private nested(time:number,state:NativeState){
    const native=this.library.native,visited=new Set<string>();
    const walk=(id:number,path:string,ancestors:Set<number>)=>{
      if(state.hidden?.has(path)||state.fragments?.has(path))return;
      const symbol=state.symbols?.get(path);if(symbol)id=native.data.exports[symbol];
      const clip=native.data.clips[id];if(!clip)return;
      if(ancestors.has(id))throw new Error('Cyclic introduction graph');
      let frame=state.frames?.get(path);
      if(frame===undefined){
        if(!this.born.has(path))this.born.set(path,time);
        visited.add(path);frame=introNestedFrame(time-this.born.get(path)!,clip.fps,clip.frames.length,this.isProfilePath(path));state.frames!.set(path,frame);
      }
      const n=typeof frame==='string'?clip.labels[frame]:frame;
      if(n===undefined||!clip.frames[n])throw new Error(`Invalid introduction frame: ${path}`);
      const next=new Set(ancestors).add(id);
      for(const [i] of clip.frames[n])walk(clip.children[i],`${path}/${clip.names[i]||`@${i}`}`,next);
    };
    walk(native.data.exports[ROOT],ROOT,new Set());
    for(const path of this.born.keys())if(!visited.has(path)&&!this.isProfilePath(path))this.born.delete(path);
  }
  update(dt:number){
    const started=performance.now();
    if(this.ended)throw new Error('Introduction view is disposed');
    const sample=this.clock.advance(dt);for(const name of sample.sounds)this.sound(name);
    // Keep the profile phase on a stable, opaque backdrop even if optional
    // SVG layers disappear for a timeline frame.
    this.host.dataset.cardPhase=String(sample.frame>=COMBAT_INTRO.labels.Brawler_intro&&sample.frame<COMBAT_INTRO.labels.brawl_sound);
    const {width,height}=viewport(),state:NativeState={...this.base,hidden:new Set(this.base.hidden),frames:new Map(this.base.frames),text:new Map(this.base.text),transforms:new Map(this.base.transforms)};
    const solo=this.match.mode==='Showdown';
    state.frames!.set(ROOT,sample.frame);state.frames!.set(`${ROOT}/layouts/${solo?'showdown':'team_versus_team'}`,sample.frame);state.frames!.set(`${ROOT}/game_mode`,sample.frame);
    state.transforms!.set(`${ROOT}/game_mode`,[1,0,0,1,-width/2,-height/2]);
    const countdownPath=`${ROOT}/countdown`,count=this.library.native.data.clips[introChild(this.library.native,countdownPath)].frames.length;
    if(sample.remaining>SOURCE.countdownFirstRemaining||sample.remaining<=SOURCE.countdownLastRemaining)state.hidden!.add(countdownPath);
    else{
      if(!this.countdown)this.countdown={time:sample.time,frame:nativeIntroCountdownFrame(sample.remaining,count)};
      state.frames!.set(countdownPath,Math.min(count-1,this.countdown.frame+Math.floor((sample.time-this.countdown.time)*COMBAT_INTRO.fps)));
      state.transforms!.set(countdownPath,[1,0,0,1,width/2,height/2]);
    }
    for(const member of this.members)state.text!.set(`${member.card}/shake/player_name/txt`,this.showBrawlerNames?member.fighter.brawler.name:member.fighter.name);
    this.nested(sample.time,state);
    const key=JSON.stringify([width,height,this.showBrawlerNames,[...state.frames!]]);
    if(key!==this.key){
      updateNativeScene(this.host,this.library.native.renderViewport(width,height,[{name:ROOT,x:width/2,y:height/2}],state,this.scenePrefix));this.key=key;
      for(const member of this.members){
        const parent=this.host.querySelector<HTMLElement>(`[data-intro-surface="${member.surface.key}"]`),canvas=this.canvases.get(member.surface.key)!;
        if(parent&&canvas.parentElement!==parent)parent.append(canvas);member.surface.canvas=parent?canvas:null;
      }
    }
    this.host.dataset.frame=String(sample.frame);this.host.dataset.names=this.showBrawlerNames?'brawler':'player';
    this.performance.updates++;this.performance.maximumUpdateMs=Math.max(this.performance.maximumUpdateMs,performance.now()-started);this.performance.maximumDelta=Math.max(this.performance.maximumDelta,dt);
    return sample;
  }
  get surfaces(){return this.members.map(m=>m.surface);}
  dispose(){this.abort.abort();this.canvases.clear();for(const member of this.members)member.surface.canvas=null;this.host.replaceChildren();this.ended=true;}
  get diagnostics(){return {...this.clock.snapshot,performance:{...this.performance},actors:this.members.map(m=>({id:m.fighter.brawler.id,key:m.surface.key,path:m.path,visible:!!m.surface.canvas})),showBrawlerNames:this.showBrawlerNames};}
}
