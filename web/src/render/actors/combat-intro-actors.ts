import {PerspectiveCamera,Scene,Vector2,Vector4,Color,type WebGLRenderer} from 'three';
import {type ActorModel,ModelLibrary} from './models';
import {presentationCamera,profileStartPhase} from './presentation';

const SURFACE={maximumRatio:2,maximumDimension:2048} as const;
export interface IntroActorSurface {key:string;id:string;width:number;height:number;canvas:HTMLCanvasElement|null}

export class CombatIntroActors {
  readonly scene=new Scene();
  private readonly actors=new Map<string,ActorModel>();
  private readonly camera=new PerspectiveCamera();
  private readonly atlas=document.createElement('canvas');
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
  render(surfaces:readonly IntroActorSurface[],dt:number,scale:number){
    const started=performance.now();
    if(!Number.isFinite(dt)||dt<0||!Number.isFinite(scale)||scale<=0)throw new Error('Invalid introduction actor frame');
    const renderer=this.renderer,size=renderer.getSize(new Vector2()),ratio=renderer.getPixelRatio(),color=renderer.getClearColor(new Color()),alpha=renderer.getClearAlpha();
    const scissor=renderer.getScissor(new Vector4()),scissorTest=renderer.getScissorTest(),autoClear=renderer.autoClear;
    try{
      for(const actor of this.actors.values())actor.update(dt);
      const sampling=Math.min(SURFACE.maximumRatio,devicePixelRatio)*scale;
      const active=surfaces.filter(s=>s.canvas),columns=Math.ceil(Math.sqrt(active.length)),rows=Math.ceil(active.length/columns);
      if(!active.length)return;
      const cellWidth=Math.max(...active.map(s=>s.width)),cellHeight=Math.max(...active.map(s=>s.height));
      renderer.setClearColor(0,0);
      this.renderFaces();
      renderer.setDrawingBufferSize(columns*cellWidth,rows*cellHeight,sampling);renderer.setScissorTest(false);renderer.clear();renderer.autoClear=false;
      const cells:{slot:IntroActorSurface;x:number;y:number}[]=[];
      for(const [index,slot] of active.entries()){
        const actor=this.actors.get(slot.key);if(!actor)throw new Error('Introduction actor is not prepared');
        if(!slot.canvas)continue;
        const width=Math.ceil(slot.width*sampling),height=Math.ceil(slot.height*sampling);
        if(width<1||height<1||width>SURFACE.maximumDimension||height>SURFACE.maximumDimension)throw new Error('Introduction actor surface exceeds bounds');
        if(slot.canvas.width!==width||slot.canvas.height!==height){slot.canvas.width=width;slot.canvas.height=height;}
        const x=index%columns*cellWidth,y=(rows-1-Math.floor(index/columns))*cellHeight;
        renderer.setViewport(x,y,slot.width,slot.height);renderer.setScissor(x,y,slot.width,slot.height);renderer.setScissorTest(true);renderer.clearDepth();
        presentationCamera({x:slot.width/2,y:slot.height,width:slot.width,height:slot.height,context:'profile'},slot.width,slot.height,this.camera);
        actor.root.visible=true;
        try{renderer.render(this.scene,this.camera);cells.push({slot,x,y:Math.floor(index/columns)*cellHeight});}
        finally{actor.root.visible=false;}
      }
      if(this.atlas.width!==renderer.domElement.width||this.atlas.height!==renderer.domElement.height){this.atlas.width=renderer.domElement.width;this.atlas.height=renderer.domElement.height;}
      const atlas=this.atlas.getContext('2d');if(!atlas)throw new Error('Introduction atlas surface unavailable');
      atlas.clearRect(0,0,this.atlas.width,this.atlas.height);atlas.drawImage(renderer.domElement,0,0);
      for(const {slot,x,y} of cells){
        const ctx=slot.canvas!.getContext('2d');if(!ctx)throw new Error('Introduction actor surface unavailable');
        ctx.clearRect(0,0,slot.canvas!.width,slot.canvas!.height);ctx.drawImage(this.atlas,x*sampling,y*sampling,slot.width*sampling,slot.height*sampling,0,0,slot.canvas!.width,slot.canvas!.height);
      }
    }finally{if(renderer.getPixelRatio()!==ratio||renderer.getSize(new Vector2()).x!==size.x||renderer.getSize(new Vector2()).y!==size.y)renderer.setDrawingBufferSize(size.x,size.y,ratio);renderer.setScissor(scissor);renderer.setScissorTest(scissorTest);renderer.autoClear=autoClear;renderer.setClearColor(color,alpha);this.performance.frames++;this.performance.maximumMs=Math.max(this.performance.maximumMs,performance.now()-started);}
  }
  clear(){for(const actor of this.actors.values()){actor.stop();actor.root.removeFromParent();}this.actors.clear();this.atlas.width=this.atlas.height=1;}
  get diagnostics(){return {actors:this.actors.size,sourceActors:[...this.actors].map(([key,actor])=>({key,id:actor.members[0]?.root.userData.sourceActorId})),performance:{...this.performance}};}
}
