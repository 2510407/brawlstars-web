import type { ProfileStore } from '../../platform/profile/profile';
import { nextTrophyReward, readProgression } from '../../platform/progression/progression';
import type { Row } from '../../game/core/types';
import { escape } from '../core/icons';
import { NativeAssets, viewport } from '../shell/native-assets';
import { NativeUI, type NativeState } from '../core/native';
import type { TrophyPart } from './trophy-world-data';
import { planTrophyQuickJump, selectTrophyQuickTargets } from './trophy-quick-jump';
import { buildTrophyQuickRecordSnapshot } from './trophy-quick-records';
import { nativeTrophyQuickControls, type TrophyControlTarget } from './trophy-quick-controls';
import { stepTrophyQuickTween, type TrophyQuickTweenInput } from './trophy-quick-tween';
import { passHeaderSide } from './pass-screen-layout';
import { nativeTrophyPeakMarker, selectTrophyPeakSegment, trophyPeakGeometry, TROPHY_MARKER_SOURCE } from './trophy-marker';

export const TROPHY_LAYOUT = { headerY: 0, headerHeight: 94, roadTop: 120, preloadScreens: 1 } as const;
type Matrix = [number, number, number, number, number, number];
const multiply = (a: Matrix, b: Matrix): Matrix => [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]];
function inverse(a: Matrix): Matrix {
  const d = a[0]*a[3]-a[1]*a[2]; if (!Number.isFinite(d) || Math.abs(d)<1e-10) throw new Error('Trophy World placement is singular');
  return [a[3]/d,-a[1]/d,-a[2]/d,a[0]/d,(a[2]*a[5]-a[3]*a[4])/d,(a[1]*a[4]-a[0]*a[5])/d];
}
export function trophyPlacement(native: NativeUI, root: string, names: string[]) {
  let id = native.data.exports[root], matrix: Matrix = [1,0,0,1,0,0];
  for (const name of names) {
    const clip = native.data.clips[id], index = clip?.names.indexOf(name), element = clip?.frames[0].find(e => e[0] === index);
    if (!element || index === undefined) throw new Error(`Trophy World placement is missing: ${root}/${names.join('/')}`);
    matrix = multiply(matrix, native.data.matrices[element[1]]); id = clip.children[index];
  }
  return { id, matrix };
}
export function trophyFrame(value: number, start: number, end: number, frames: number) {
  return Math.floor(Math.max(0, Math.min(1, end > start ? (value-start)/(end-start) : value >= end ? 1 : 0)) * (frames-1));
}
export function trophyPosition(assets: NativeAssets, value: number) {
  const data = assets.trophyWorld!.data;
  for (const part of data.parts) for (const slot of part.milestones) if (Number(data.milestones[slot.index].TrophyCount) >= value) return part.left + slot.x;
  const part = data.parts.at(-1)!; return part.left + part.milestones.at(-1)!.x;
}
function rewardExport(assets: NativeAssets, row: Row) {
  const data = assets.trophyWorld!.data;
  const source = row.RewardType === 'EventSlot' ? data.eventSlots.find(slot => slot.Slot === row.RewardExtraData)?.TrophyWorldIconExportPath : data.rewardArt[row.RewardType]?.TrophyWorldReward;
  if (!source?.startsWith('sc/trophy_world_common.sc#')) throw new Error(`Trophy World reward artwork is unresolved: ${row.RewardType}`);
  return source.split('#')[1];
}

export function nativeTrophyPart(assets: NativeAssets, store: ProfileStore, part: TrophyPart, native: NativeUI) {
  const { native: common, data } = assets.trophyWorld!, root = part.export, state: NativeState = assets.state(native, root);
  state.fragments = new Map();
  for (const name of ['view_area','hero_ph']) state.hidden!.add(`${root}/${name}`);
  const rewardLayer = trophyPlacement(native,root,[part.rewardsParent]), rewards: string[] = [], ledger=readProgression(store.value.progression), next=nextTrophyReward(ledger), peak=store.value.statistics.highestTrophies;
  for (const slot of part.milestones) {
    const row=data.milestones[slot.index], path=`${root}/${slot.name}`, end=Number(row.TrophyCount), start=slot.index ? Number(data.milestones[slot.index-1].TrophyCount) : 0;
    const placement=trophyPlacement(native,root,[slot.name]), clip=native.data.clips[placement.id];
    if (clip.names.includes('txt')) state.text!.set(path+'/txt',String(end));
    for (const [name,value] of [['current',store.trophies],['max',peak]] as const) {
      if (!clip.names.includes(name)) continue;
      const object=trophyPlacement(native,root,[slot.name,name]);
      if (value===null) state.hidden!.add(path+'/'+name);
      else state.frames!.set(path+'/'+name,trophyFrame(value,start,end,native.data.clips[object.id].frames.length));
      if(name==='max')state.hidden!.add(path+'/max/trophy_indicator_position');
    }
    if (!row.RewardType) continue;
    const ph=trophyPlacement(native,root,[slot.name,'reward_item_ph']);state.hidden!.add(path+'/reward_item_ph');
    const exportName=rewardExport(assets,row), reward=assets.state(common,exportName), labels=assets.state(common,'trophy_track_reward_labels');
    const item=data.rewardArt[row.RewardType],iconFrames=item?data.iconFrames[item.Name]:undefined;
    if(iconFrames?.length && common.data.clips[common.data.exports[exportName]].names.includes('icon_ph')){
      const value=Number(row.RewardCount),chosen=iconFrames.find(frame=>frame.max===-1||frame.max!==null&&frame.max>=value)??iconFrames[0];
      const icon=trophyPlacement(common,exportName,['icon_ph']),count=common.data.clips[icon.id].frames.length;
      reward.frames.set(exportName+'/icon_ph',Math.min(chosen.frame,count-1));
    }
    if(row.RewardType==='RandomStarrDrop') reward.frames.set(exportName,'wild');
    if(row.RewardType==='RandomSplittingStar') reward.frames.set(exportName,'splitting_star');
    if(row.RewardType==='OverchargeStarrDrop') reward.frames.set(exportName,'hypercharge');
    if(row.RewardType==='StarrDropContainer') {
      const container=data.containers.find(item=>item.IsRarityOfferContainer.toLowerCase()==='true' && item.Rarity===row.RewardExtraData);
      const labels=['rare','super_rare','epic','mythic','legendary'];
      const label=container?.Rarity ? labels[Number(container.Rarity)-1] : container?.VisualType.toLowerCase();
      if(!label || common.data.clips[common.data.exports[exportName]].labels[label]===undefined)throw new Error(`Trophy World container artwork is unresolved: ${row.RewardExtraData}`);
      reward.frames.set(exportName,label);
    }
    for(const entry of common.describe(exportName,12)) {
      if(entry.path.endsWith('/amount_txt')) reward.text.set(entry.path,row.RewardCount || '');
    }
    const claimed=ledger?.claimed.includes(slot.index), eligible=peak!==null && peak>=end;
    for(const name of ['icon_check','next_goal','collect']) labels.hidden.add('trophy_track_reward_labels/'+name);
    if(claimed)labels.hidden.delete('trophy_track_reward_labels/icon_check');
    else if(next===slot.index && eligible)labels.hidden.delete('trophy_track_reward_labels/collect');
    else if(next===slot.index)labels.hidden.delete('trophy_track_reward_labels/next_goal');
    const transform=multiply(inverse(rewardLayer.matrix),[1,0,0,1,ph.matrix[4],ph.matrix[5]]);
    const content=common.fragment(exportName,reward)+common.fragment('trophy_track_reward_labels',labels);
    rewards.push(`<g data-action="trophy-reward:${slot.index}" data-milestone="${slot.index}" role="button" tabindex="0" aria-label="${escape(`${end} trophies: ${row.RewardCount} ${row.RewardType}`)}" class="native-action" transform="matrix(${transform.join(' ')})"><rect x="-65" y="-100" width="130" height="205" fill="transparent"/>${content}</g>`);
  }
  state.fragments.set(root+'/'+part.rewardsParent,rewards.join(''));
  for(const component of part.components) {
    if(component.type!=='CLIP_STRETCH')throw new Error(`Trophy World component is unresolved: ${component.type}`);
    const name=component.value.split('#').at(-1)!, place=trophyPlacement(native,root,[component.name]);
    const target=native.sourceBounds(place.id), bounds=common.sourceBounds(common.data.exports[name]);
    const sx=(target[2]-target[0])/(bounds[2]-bounds[0]),sy=(target[3]-target[1])/(bounds[3]-bounds[1]);
    state.fragments.set(`${root}/${component.name}`,`<g transform="translate(${target[0]-bounds[0]*sx} ${target[1]-bounds[1]*sy}) scale(${sx} ${sy})">${common.fragment(name)}</g>`);
  }
  return native.render(part.width,viewport().height,[{name:root,x:part.originX,y:TROPHY_LAYOUT.roadTop}],state);
}
export function nativeTrophyHeader(assets: NativeAssets, store: ProfileStore, map=false) {
  const {native}=assets.trophyWorld!,root='trophy_track_screen_header',state=assets.state(native,root),{width}=viewport();
  state.text.set(root+'/header_trophy/value_txt',String(store.trophies));state.hidden.add(root+'/blingbox_progress');
  state.actions.set(root+'/button_back',map?'trophy-road':'close');state.actions.set(root+'/button_home','lobby');state.actions.set(root+'/button_map',map?'trophy-road':'trophy-map');state.actions.set(root+'/button_records','trophy-records');
  for(const [name,side]of[['button_back','left'],['button_home','right']]as const){const p=trophyPlacement(native,root,[name]).matrix;[p[4],p[5]]=passHeaderSide(width,p[4],p[5],side);state.transforms.set(root+'/'+name,p);}
  const bg=trophyPlacement(native,root,['header_bgr']),b=native.sourceBounds(bg.id);bg.matrix[0]=width/(b[2]-b[0]);bg.matrix[4]=-(b[0]+b[2])*bg.matrix[0]/2;state.transforms.set(root+'/header_bgr',bg.matrix);
  return `<div class="native-header">${native.renderViewport(width,TROPHY_LAYOUT.headerHeight,[{name:root,x:width/2,y:TROPHY_LAYOUT.headerY}],state)}</div>`;
}
export class TrophyRoadView {
  private abort=new AbortController(); private generation=0;private loading=new Set<string>();private rendered=new Set<string>();
  private quickRecords:TrophyControlTarget[]=[];
  private quickLeft:TrophyControlTarget|null=null;
  private quickRight:TrophyControlTarget|null=null;
  private quickSignature='';
  private quickFrame:number|null=null;
  private peakMarker:{node:SVGElement;x:number;y:number}|null=null;
  private peakRequest=0;
  scroll=0;map=false;
  constructor(readonly container:HTMLElement,readonly assets:NativeAssets,readonly store:ProfileStore,initial?:number){this.scroll=initial??Math.max(0,trophyPosition(assets,store.trophies)-viewport().width/2);this.render();}
  dispose(){this.cancelQuickJump();this.abort.abort();this.generation++;this.peakRequest++;this.peakMarker=null;}
  render(){
    this.cancelQuickJump();this.abort.abort();this.abort=new AbortController();this.generation++;this.peakRequest++;this.peakMarker=null;this.loading.clear();this.rendered.clear();this.quickSignature='';
    const {width,height,scale}=viewport(),data=this.assets.trophyWorld!.data;
    this.container.style.setProperty('--ui-scale',String(scale));
    if(this.map){
      const {minimap}=this.assets.trophyWorld!,root='map_info_screen_center',hud='map_info_screen_hud_bottom_right';
      const state=this.assets.state(minimap,root),controls=this.assets.state(minimap,hud);
      for(const [path,text] of controls.text)state.text.set(path,text);
      state.frames.set(hud,minimap.data.clips[minimap.data.exports[hud]].frames.length-1);
      const peak=this.store.value.statistics.highestTrophies??this.store.trophies;
      const world=data.worlds.find(world=>peak<world.thresholds.at(-1)!)??data.worlds.at(-1)!;
      state.frames.set(root+'/map_island/clouds',`${world.number}_ani_end`);
      state.actions.set(hud+'/ok_button','trophy-road');state.actions.set(hud+'/watch_button','trophy-video');
      this.container.innerHTML=`<div class="native-trophy-map-art">${minimap.renderViewport(width,height,[{name:root,x:width/2,y:height/2},{name:hud,x:width,y:height}],state)}</div>`;return;
    }
    const snapshot=buildTrophyQuickRecordSnapshot(data,this.store.value.progression,this.store.value.statistics.highestTrophies);
    this.quickRecords=snapshot.candidates;this.quickLeft=null;this.quickRight=null;
    this.container.innerHTML=`<div class="native-trophy-scroll" aria-label="Trophy Road" tabindex="0"><div class="native-trophy-track" style="width:${data.width*scale}px">${data.parts.map(p=>`<section class="native-trophy-part" data-part="${p.name}" aria-label="${escape(this.assets.texts[data.worlds[p.world-1].tid])}" style="left:${p.left*scale}px;width:${p.width*scale}px"></section>`).join('')}</div></div><div class="native-trophy-peak" data-marker-state="loading"></div><div class="native-trophy-shortcuts" data-shortcut-state="${snapshot.available?'ready':'unavailable'}"></div>${nativeTrophyHeader(this.assets,this.store)}`;
    const area=this.container.querySelector<HTMLElement>('.native-trophy-scroll')!;area.scrollLeft=this.scroll*scale;
    this.scroll=area.scrollLeft/scale;this.updateQuickControls();
    area.addEventListener('scroll',()=>{this.scroll=area.scrollLeft/scale;this.updateQuickControls();this.positionPeakMarker();void this.visible();},{signal:this.abort.signal});
    area.addEventListener('wheel',e=>{this.cancelQuickJump();if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();area.scrollLeft+=e.deltaY;}},{passive:false,signal:this.abort.signal});
    this.container.addEventListener('pointerdown',e=>{if(!(e.target as Element).closest('[data-action^="trophy-quick:"]'))this.cancelQuickJump();},{capture:true,signal:this.abort.signal});
    this.container.addEventListener('keydown',e=>{if(!['Enter',' '].includes(e.key)||!(e.target as Element).closest('[data-action^="trophy-quick:"]'))this.cancelQuickJump();},{capture:true,signal:this.abort.signal});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.cancelQuickJump();},{signal:this.abort.signal});
    let drag:{x:number;left:number;moved:boolean}|null=null;
    area.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button===0)drag={x:e.clientX,left:area.scrollLeft,moved:false};},{signal:this.abort.signal});
    area.addEventListener('pointermove',e=>{if(!drag||!(e.buttons&1))return;if(Math.abs(e.clientX-drag.x)>5){drag.moved=true;area.scrollLeft=drag.left+drag.x-e.clientX;}},{signal:this.abort.signal});
    area.addEventListener('click',e=>{if(drag?.moved){e.preventDefault();e.stopPropagation();}drag=null;},{capture:true,signal:this.abort.signal});
    this.container.addEventListener('click',e=>{const button=(e.target as Element).closest<HTMLElement>('[data-trophy-retry]');if(button){void this.visible();void this.preparePeakMarker();}if((e.target as Element).closest('[data-shortcut-retry]'))this.updateQuickControls();if((e.target as Element).closest('[data-peak-retry]')){void this.preparePeakMarker();void this.visible();}},{signal:this.abort.signal});
    void this.preparePeakMarker();
    void this.visible();
  }
  cancelQuickJump(){
    if(this.quickFrame!==null)cancelAnimationFrame(this.quickFrame);
    this.quickFrame=null;delete this.container.dataset.quickAnimating;
  }
  private positionPeakMarker(){
    if(this.peakMarker)this.peakMarker.node.setAttribute('transform',`translate(${Math.fround(this.peakMarker.x-this.scroll)} ${this.peakMarker.y}) scale(1)`);
  }
  private async preparePeakMarker(){
    const host=this.container.querySelector<HTMLElement>('.native-trophy-peak');if(!host||this.map)return;
    const generation=this.generation,request=++this.peakRequest;this.peakMarker=null;host.replaceChildren();host.dataset.markerState='loading';
    for(const field of ['markerMilestone','markerPeak','markerWorldX','markerPositionSource'])delete host.dataset[field];
    try{
      const segment=selectTrophyPeakSegment(this.assets.trophyWorld!.data,this.store.value.statistics.highestTrophies);
      if(!segment){host.dataset.markerState='unavailable';return;}
      const native=await this.assets.ensureTrophyScene(segment.part.source);
      if(generation!==this.generation||request!==this.peakRequest||!host.isConnected)return;
      const geometry=trophyPeakGeometry(native,segment);
      if(!geometry.resolved){host.dataset.markerState=geometry.reason;return;}
      const {width,height}=viewport();
      host.innerHTML=nativeTrophyPeakMarker(this.assets,segment,geometry,width,height,this.scroll,TROPHY_LAYOUT.roadTop);
      host.dataset.markerState='ready';host.dataset.markerMilestone=String(segment.slot.index);host.dataset.markerPeak=String(segment.peak);host.dataset.markerWorldX=String(Math.fround(segment.part.left+geometry.x));host.dataset.markerPositionSource=geometry.positionSource;
      const node=host.querySelector(`[data-native-path="${TROPHY_MARKER_SOURCE.export}"]`)?.parentElement;
      if(!(node instanceof SVGElement))throw new Error('Trophy marker display root is missing');
      this.peakMarker={node,x:Math.fround(segment.part.left+geometry.x),y:Math.fround(TROPHY_LAYOUT.roadTop+geometry.y)};this.positionPeakMarker();
    }catch(error){if(generation===this.generation&&request===this.peakRequest&&host.isConnected)this.peakMarkerFailure(host,error);}
  }
  private peakMarkerFailure(host:HTMLElement,error:unknown){
    this.peakMarker=null;host.dataset.markerState='error';host.innerHTML='<div class="native-trophy-marker-error" role="alert">Progress marker unavailable. <button data-peak-retry>RETRY</button></div>';
    console.error('Trophy progress marker acquisition failed',error);
  }
  private updateQuickControls(){
    const host=this.container.querySelector<HTMLElement>('.native-trophy-shortcuts');if(!host)return;
    const {width,height}=viewport(),selection=selectTrophyQuickTargets(this.quickRecords,{center:Math.fround(this.scroll+width/2),width});
    this.quickLeft=selection.leftVisible?this.quickRecords[selection.leftIndex!]!:null;
    this.quickRight=selection.rightVisible?this.quickRecords[selection.rightIndex!]!:null;
    const signature=[this.quickLeft?.milestoneIndex,this.quickRight?.milestoneIndex,this.quickRight?.selected,width,height].join(':');
    if(signature===this.quickSignature)return;
    const active=document.activeElement,focus=active instanceof Element&&host.contains(active)?active.closest<HTMLElement>('[data-action]')?.dataset.action:undefined;
    try{
      host.innerHTML=nativeTrophyQuickControls(this.assets,width,height,this.quickLeft,this.quickRight);this.quickSignature=signature;
      for(const [side,target]of[['left',this.quickLeft],['right',this.quickRight]]as const){
        const button=host.querySelector<HTMLElement>(`[data-action="trophy-quick:${side}"]`);
        if(button&&target){button.dataset.targetMilestone=String(target.milestoneIndex);button.dataset.targetPosition=String(target.position);button.setAttribute('aria-label',`${side==='left'?'Previous':'Next'} Trophy Road shortcut: ${this.assets.trophyWorld!.data.milestones[target.milestoneIndex].TrophyCount} trophies`);}
      }
      if(focus)(host.querySelector<HTMLElement>(`[data-action="${focus}"]`)??this.container.querySelector<HTMLElement>('.native-trophy-scroll'))?.focus({preventScroll:true});
    }catch(error){this.quickRenderFailure(host,error);}
  }
  private quickRenderFailure(host:HTMLElement,error:unknown){
    this.cancelQuickJump();this.quickLeft=null;this.quickRight=null;host.dataset.shortcutState='unavailable';
    host.innerHTML='<div class="native-trophy-shortcut-error" role="alert">Shortcuts unavailable. <button data-shortcut-retry>RETRY</button></div>';
    console.error('Trophy shortcut rendering failed',error);
  }
  quickJump(side:'left'|'right'){
    if(this.map)return;
    this.updateQuickControls();const target=side==='left'?this.quickLeft:this.quickRight;if(!target)return;
    const area=this.container.querySelector<HTMLElement>('.native-trophy-scroll');if(!area)return;
    this.cancelQuickJump();
    const {width,scale}=viewport(),data=this.assets.trophyWorld!.data;
    const center=()=>Math.fround(area.scrollLeft/scale+width/2);
    const move=(value:number)=>{area.scrollLeft=(value-width/2)*scale;this.scroll=area.scrollLeft/scale;this.updateQuickControls();this.positionPeakMarker();void this.visible();};
    const plan=planTrophyQuickJump(center(),target.position,width,data.parts.map(part=>({start:Math.fround(part.left),end:Math.fround(part.left+part.width)})));
    if(plan.stagingCall)move(plan.stagingCall.destinationX);
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){move(plan.finalCall.destinationX);return;}
    let tween:TrophyQuickTweenInput={start:[center(),0,0],target:[plan.finalCall.destinationX,0,0],duration:plan.finalCall.duration,elapsed:0},last=performance.now();
    const generation=this.generation;this.container.dataset.quickAnimating=side;
    const tick=(now:number)=>{
      this.quickFrame=null;if(generation!==this.generation||!area.isConnected)return;
      const step=stepTrophyQuickTween(tween,Math.max(0,(now-last)/1000));last=now;tween={...tween,elapsed:step.elapsed};move(step.position[0]);
      if(step.active)this.quickFrame=requestAnimationFrame(tick);else delete this.container.dataset.quickAnimating;
    };
    this.quickFrame=requestAnimationFrame(tick);
  }
  async visible(){
    const {width}=viewport(),generation=this.generation;
    for(const part of this.assets.trophyWorld!.data.parts){
      const element=this.container.querySelector<HTMLElement>(`[data-part="${part.name}"]`);if(!element)return;
      const visible=part.left+part.width>=this.scroll-width*TROPHY_LAYOUT.preloadScreens&&part.left<=this.scroll+width*(1+TROPHY_LAYOUT.preloadScreens);
      if(!visible){if(this.rendered.delete(part.name))element.replaceChildren();continue;}
      if(this.rendered.has(part.name)||this.loading.has(part.name))continue;
      this.loading.add(part.name);element.innerHTML='<span class="native-trophy-loading" role="status">LOADING…</span>';
      void this.assets.ensureTrophyScene(part.source).then(native=>{
        if(generation!==this.generation||!element.isConnected)return;
        const {width}=viewport();
        if(part.left+part.width<this.scroll-width*TROPHY_LAYOUT.preloadScreens||part.left>this.scroll+width*(1+TROPHY_LAYOUT.preloadScreens)){element.replaceChildren();return;}
        element.innerHTML=nativeTrophyPart(this.assets,this.store,part,native);this.rendered.add(part.name);
      }).catch(error=>{if(generation===this.generation&&element.isConnected)element.innerHTML=`<div class="native-trophy-loading" role="alert">${escape(String(error))}<button data-trophy-retry="${part.name}">RETRY</button></div>`;}).finally(()=>{if(generation===this.generation)this.loading.delete(part.name);});
    }
  }
}
