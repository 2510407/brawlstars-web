import {PerspectiveCamera,Scene,Color,WebGLRenderTarget,type WebGLRenderer} from 'three';
import {type ActorModel,ModelLibrary} from './models';
import {presentationCamera,profileStartPhase} from './presentation';
import {copyCanvasRGBA,hasVisibleRegion} from '../core/readback-rgba';

const SURFACE={maximumRatio:2,maximumDimension:2048,maximumPixels:1200000,retryFramesPerSecond:10} as const;
export interface IntroActorSurface {key:string;id:string;width:number;height:number;canvas:HTMLCanvasElement|null}

export class CombatIntroActors {
  readonly scene=new Scene();
  private readonly actors=new Map<string,ActorModel>();
  private readonly camera=new PerspectiveCamera();
  private readonly atlas=document.createElement('canvas');
  private target:WebGLRenderTarget|null=null;
  private pixels:Uint8Array|null=null;
  private imageData:ImageData|null=null;
  private elapsed=0;
  private layoutKey='';
  private attemptedLayout='';
  private readonly performance={frames:0,maximumMs:0};
  constructor(private readonly renderer:WebGLRenderer,library:ModelLibrary,configure:(scene:Scene)=>unknown,
    private readonly createActor:(slot:IntroActorSurface)=>ActorModel=slot=>library.presentation(slot.id,'profile'),
    private readonly renderFaces:()=>void=()=>library.renderFaces(renderer)){configure(this.scene);}
  prepare(surfaces:readonly IntroActorSurface[]){
    this.clear();
    try{
      for(const slot of surfaces){
        if(this.actors.has(slot.key))throw new Error('Duplicate introduction actor');
        const actor=this.createActor(slot);
        actor.play(actor.actions.has('lobbyLoop')?'lobbyLoop':'idle');
        for(const member of actor.members)member.update(profileStartPhase());
        actor.root.visible=false;this.scene.add(actor.root);this.actors.set(slot.key,actor);
      }
    }catch(error){this.clear();throw error;}
  }

  private ensureTarget(width:number,height:number,ctx:CanvasRenderingContext2D){
    if(this.target?.width===width&&this.target.height===height)return this.target;
    this.target?.dispose();
    this.target=new WebGLRenderTarget(width,height,{depthBuffer:true,stencilBuffer:false});
    this.target.texture.colorSpace=this.renderer.outputColorSpace;
    this.atlas.width=width;this.atlas.height=height;
    this.pixels=new Uint8Array(width*height*4);
    this.imageData=ctx.createImageData(width,height);
    return this.target;
  }

  render(surfaces:readonly IntroActorSurface[],dt:number,scale:number){
    if(!Number.isFinite(dt)||dt<0||!Number.isFinite(scale)||scale<=0)throw new Error('Invalid introduction actor frame');
    this.elapsed+=dt;
    const active=surfaces.filter(s=>s.canvas);
    if(!active.length){this.layoutKey='';this.attemptedLayout='';return;}
    const columns=Math.ceil(Math.sqrt(active.length)),rows=Math.ceil(active.length/columns);
    const baseWidth=Math.max(...active.map(s=>s.width)),baseHeight=Math.max(...active.map(s=>s.height));
    if(!Number.isFinite(baseWidth)||!Number.isFinite(baseHeight)||baseWidth<=0||baseHeight<=0)throw new Error('Invalid introduction actor bounds');
    const renderer=this.renderer;
    const maxTexture=renderer.capabilities.maxTextureSize;
    const sampling=Math.min(SURFACE.maximumRatio,renderer.getPixelRatio())*scale;
    const ratio=Math.min(sampling, SURFACE.maximumDimension/baseWidth, SURFACE.maximumDimension/baseHeight,
      Math.floor(maxTexture/columns)/baseWidth, Math.floor(maxTexture/rows)/baseHeight,
      Math.sqrt(SURFACE.maximumPixels/(columns*rows*baseWidth*baseHeight)));
    if(!Number.isFinite(ratio)||ratio<=0)throw new Error('Introduction atlas exceeds drawing bounds');
    const cellWidth=Math.max(1,Math.floor(baseWidth*ratio)),cellHeight=Math.max(1,Math.floor(baseHeight*ratio));
    const atlasWidth=columns*cellWidth,atlasHeight=rows*cellHeight;
    const layout=active.map(slot=>({slot,width:Math.min(cellWidth,Math.max(1,Math.round(slot.width*ratio))),height:Math.min(cellHeight,Math.max(1,Math.round(slot.height*ratio)))}));
    const key=JSON.stringify([atlasWidth,atlasHeight,layout.map(({slot,width,height})=>[slot.key,width,height])]);
    // The pre-match roster is a static portrait snapshot. Never repaint
    // already-complete cards every frame, and retry blank readbacks at 10 Hz.
    if(key===this.layoutKey)return;
    if(key===this.attemptedLayout&&this.elapsed<1/SURFACE.retryFramesPerSecond)return;
    this.attemptedLayout=key;
    for(const actor of this.actors.values())actor.update(Math.min(this.elapsed,.1));
    const started=performance.now(),previousTarget=renderer.getRenderTarget(),color=renderer.getClearColor(new Color()),alpha=renderer.getClearAlpha(),autoClear=renderer.autoClear;
    const ctx=this.atlas.getContext('2d');
    if(!ctx)throw new Error('Introduction atlas surface unavailable');
    this.elapsed=0;
    try{
      this.renderFaces();
      const target=this.ensureTarget(atlasWidth,atlasHeight,ctx);
      target.viewport.set(0,0,atlasWidth,atlasHeight);target.scissor.copy(target.viewport);target.scissorTest=false;
      renderer.setRenderTarget(target);renderer.setClearColor(0,0);renderer.autoClear=false;renderer.clear();
      for(const [index,{slot,width,height}] of layout.entries()){
        const actor=this.actors.get(slot.key);if(!actor)throw new Error('Introduction actor is not prepared');
        const x=index%columns*cellWidth,y=(rows-1-Math.floor(index/columns))*cellHeight;
        // Render target viewport coordinates are physical pixels, independent
        // of the device pixel ratio of the main canvas.
        target.viewport.set(x,y,width,height);target.scissor.copy(target.viewport);target.scissorTest=true;
        renderer.setRenderTarget(target);renderer.clearDepth();
        presentationCamera({x:slot.width/2,y:slot.height,width:slot.width,height:slot.height,context:'profile'},slot.width,slot.height,this.camera);
        actor.root.visible=true;
        try{renderer.render(this.scene,this.camera);}
        finally{actor.root.visible=false;}
      }
      renderer.readRenderTargetPixels(target,0,0,atlasWidth,atlasHeight,this.pixels!);
      copyCanvasRGBA(this.pixels!,this.imageData!.data,atlasWidth,atlasHeight);
      ctx.putImageData(this.imageData!,0,0);
      let complete=true;
      for(const [index,{slot,width,height}] of layout.entries()){
        const canvas=slot.canvas;if(!canvas)continue;
        const x=index%columns*cellWidth,y=atlasHeight-((rows-1-Math.floor(index/columns))*cellHeight+height);
        // Resize only after a valid portrait is ready. Keep the last good
        // image on transient empty GPU readbacks instead of flashing blank.
        if(!hasVisibleRegion(this.imageData!.data,atlasWidth,x,y,width,height)){complete=false;continue;}
        if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
        const card=canvas.getContext('2d');if(!card)throw new Error('Introduction actor surface unavailable');
        card.globalCompositeOperation='copy';
        card.drawImage(this.atlas,x,y,width,height,0,0,width,height);
        card.globalCompositeOperation='source-over';
      }
      this.layoutKey=complete?key:'';
    }finally{
      renderer.setRenderTarget(previousTarget);renderer.autoClear=autoClear;renderer.setClearColor(color,alpha);
      this.performance.frames++;this.performance.maximumMs=Math.max(this.performance.maximumMs,performance.now()-started);
    }
  }
  clear(){
    for(const actor of this.actors.values()){actor.stop();actor.root.removeFromParent();}
    this.actors.clear();this.target?.dispose();this.target=null;this.pixels=null;this.imageData=null;
    this.atlas.width=this.atlas.height=1;this.layoutKey='';this.attemptedLayout='';this.elapsed=0;
  }
  get diagnostics(){return {actors:this.actors.size,sourceActors:[...this.actors].map(([key,actor])=>({key,id:actor.members[0]?.root.userData.sourceActorId})),performance:{...this.performance}};}
}
