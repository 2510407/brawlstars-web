import { layoutNativeText, type NativeData, type NativeUI } from '../core/native';
import type { NativeAssets } from '../shell/native-assets';
import { TROPHY_BUILD, validateTrophyWorld, type TrophyPart, type TrophySlot, type TrophyWorldData } from './trophy-world-data';
import { trophyMarkerFrame } from './trophy-marker-frame';

export const TROPHY_MARKER_SOURCE = {
  export: 'rankup_progress_pointer', max: 'max', indicator: 'trophy_indicator_position',
  referenceText: '99', font: 'Lilita',
  initialChildPosition: [0,0] as readonly [number,number],
} as const;
type Matrix = NativeData['matrices'][number];
export interface TrophyPeakSegment { part:TrophyPart; slot:TrophySlot; peak:number; start:number; end:number }
export type TrophyMarkerGeometry = { resolved:true; x:number; y:number; frame:number|null; positionSource:'authored-frame'|'fresh-instance'|'missing-optional-clip' } | { resolved:false; reason:'max-frame-placement-unresolved' };
const f=Math.fround;

export function selectTrophyPeakSegment(data:TrophyWorldData,peak:number|null):TrophyPeakSegment|null{
  if(peak===null)return null;
  if(!Number.isSafeInteger(peak)||peak<0||peak>0x7fff_ffff)throw new Error('Invalid Trophy World peak');
  validateTrophyWorld(data,TROPHY_BUILD.sha);
  let selected:TrophyPeakSegment|null=null;
  for(const part of data.parts)for(const slot of part.milestones){
    const row=data.milestones[slot.index],previous=slot.index?data.milestones[slot.index-1]:row;
    if(!row||!previous||Number(row.Index)!==slot.index)throw new Error('Trophy marker segment is incomplete');
    const start=Number(previous.TrophyCount),end=Number(row.TrophyCount);
    if(![start,end].every(Number.isSafeInteger)||start<0||end<start)throw new Error('Trophy marker interval is invalid');
    if(!selected||peak>start)selected={part,slot,peak,start,end};
  }
  return selected;
}

function namedPlacement(graph:NativeData,id:number,name:string,frame=0){
  const clip=graph.clips[id];if(!clip)throw new Error('Trophy marker clip is missing');
  const index=clip.names.indexOf(name);if(index<0)return null;
  const element=clip.frames[frame]?.find(e=>e[0]===index);if(!element)return null;
  const matrix=graph.matrices[element[1]];if(!matrix||matrix.length!==6||!matrix.every(Number.isFinite))throw new Error('Trophy marker matrix is invalid');
  return {id:clip.children[index],matrix};
}
function point(matrix:Matrix,x:number,y:number):[number,number]{
  return [f(matrix[0]*x+matrix[2]*y+matrix[4]),f(matrix[1]*x+matrix[3]*y+matrix[5])];
}

export function trophyPeakGeometry(native:NativeUI,segment:TrophyPeakSegment):TrophyMarkerGeometry{
  const graph=native.data,root=graph.exports[segment.part.export];
  const expected=(TROPHY_BUILD.scenes as Readonly<Record<string,string>>)[segment.part.source];
  if(!expected||graph.source.sourceSha256!==expected)throw new Error('Trophy marker scene identity mismatch');
  if(root===undefined)throw new Error('Trophy marker root is missing');
  const slot=namedPlacement(graph,root,segment.slot.name);if(!slot)throw new Error('Trophy marker slot is missing');
  const max=namedPlacement(graph,slot.id,TROPHY_MARKER_SOURCE.max);
  if(!max&&graph.clips[slot.id].names.includes(TROPHY_MARKER_SOURCE.max))return {resolved:false,reason:'max-frame-placement-unresolved'};
  let frame:number|null=null,local:[number,number]=[0,0],positionSource:Extract<TrophyMarkerGeometry,{resolved:true}>['positionSource']='missing-optional-clip';
  if(max&&graph.clips[max.id]){
    const clip=graph.clips[max.id];
    const indicator=clip.names.indexOf(TROPHY_MARKER_SOURCE.indicator);
    if(indicator>=0&&graph.clips[clip.children[indicator]]){
      frame=trophyMarkerFrame(segment.peak,segment.start,segment.end,clip.frames.length);
      const placement=namedPlacement(graph,max.id,TROPHY_MARKER_SOURCE.indicator,frame);
      const initial=placement??namedPlacement(graph,max.id,TROPHY_MARKER_SOURCE.indicator,0);
      const [x,y]=initial?[initial.matrix[4],initial.matrix[5]]:TROPHY_MARKER_SOURCE.initialChildPosition;
      local=point(max.matrix,x,y);positionSource=placement?'authored-frame':'fresh-instance';
    }
  }
  const [x,y]=point(slot.matrix,...local);
  return {resolved:true,x:f(segment.part.originX+x),y,frame,positionSource};
}

let textMeasure:CanvasRenderingContext2D|null|undefined;
function markerTextWidths(field:NativeData['texts'][number],text:string){
  if(typeof document==='undefined')return null;
  textMeasure??=document.createElement('canvas').getContext('2d');if(!textMeasure)return null;
  const measure=(value:string,size:number)=>{textMeasure!.font=`${size}px ${TROPHY_MARKER_SOURCE.font}`;return textMeasure!.measureText(value).width;};
  const width=(value:string)=>{const layout=layoutNativeText(field,value,measure);return measure(layout.lines[0],layout.size);};
  return {reference:width(TROPHY_MARKER_SOURCE.referenceText),current:width(text)};
}

export function nativeTrophyPeakMarker(assets:NativeAssets,segment:TrophyPeakSegment,geometry:Extract<TrophyMarkerGeometry,{resolved:true}>,width:number,height:number,scroll:number,roadTop:number){
  const {native}=assets.trophyWorld!,root=TROPHY_MARKER_SOURCE.export,state=assets.state(native,root),graph=native.data;
  const clip=graph.clips[graph.exports[root]],value=String(segment.peak);state.text.set(root+'/txt',value);
  const text=namedPlacement(graph,graph.exports[root],'txt'),icon=namedPlacement(graph,graph.exports[root],'icon');
  if(!text||!icon||!graph.texts[text.id]||!clip)throw new Error('Trophy marker text/icon binding is missing');
  const field=graph.texts[text.id],widths=markerTextWidths(field,value);
  if(widths&&(field.align===0||field.align===2)){
    const delta=f(f(f(widths.reference)-f(widths.current))*.5),matrix=[...icon.matrix]as Matrix;matrix[4]=f(f(matrix[4])+delta);state.transforms.set(root+'/icon',matrix);
    if(field.align===0){const matrix=[...text.matrix]as Matrix;matrix[4]=f(f(matrix[4])+delta);state.transforms.set(root+'/txt',matrix);}
  }
  return native.renderViewport(width,height,[{name:root,x:f(segment.part.left+geometry.x-scroll),y:f(roadTop+geometry.y)}],state,'trophy-peak-');
}
