import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/particle-tail',timeout:60000,delta:[.03,.02,.01]};
const manifest=JSON.parse(await readFile('public/assets/effects/manifest.json','utf8'));
const ends=c=>typeof c==='number'?[c]:c.slice(-2);
const cases=Object.entries(manifest.emitters).filter(([,e])=>ends(e.render.tailLength).some(v=>v>0)).map(([name])=>({name,parent:Object.entries(manifest.effects).find(([,fx])=>fx.components.some(c=>c.type==='Emitter'&&c.emitter.split(' | ')[0]===name))[0]}));
const report={status:'running',build:manifest.build,allocationKind:'synthetic test motion inside actual local match',checks:[],emitters:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
  page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&/WebGL|shader|THREE/.test(m.text()))report.errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
  await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl;window.__tailStep=m.step.bind(m);m.step=()=>{};m.time=m.presentationTime=5;
    m.events.length=m.bullets.length=m.areas.length=m.pickups.length=m.pets.length=0;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
    r.render(0,m,null,false,false);window.__tailRender=r.render.bind(r);r.render=()=>{};
  });
  for(const c of cases){
    const actual=await page.evaluate(async({c,delta})=>{
      const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics;fx.clear();fx.unresolved.clear();
      const ensure=async name=>{for(const p of fx.manifest.effects[name].components){
        if(p.type==='MovieClip')await fx.ensureGraph(p.sc.split(' | ')[0]);
        if(p.type==='Emitter')for(const clip of fx.manifest.emitters[p.emitter.split(' | ')[0]].movieclip)await fx.ensureGraph(clip.swf);
        if(p.type==='Effect')await ensure(p.effect.split(' | ')[0]);
      }};await ensure(c.parent);
      m.presentationTime=5;window.__tailRender(0,m,null,false,false);fx.clear();
      r.raycaster.setFromCamera({x:0,y:0},r.camera);const origin=r.raycaster.ray.intersectPlane(r.ground,r.camera.position.clone());
      if(!origin)throw new Error('No visible source test origin');origin.y=1;
      const random=Math.random;Math.random=()=>.5;let id,emitter;
      try{
        id=fx.start(c.parent,m.presentationTime,origin,.37,true,undefined,0,false);
        fx.update(m,r.camera,r.dynamic);
        emitter=fx.instances.get(id).emitters.find(e=>e.component.emitter.split(' | ')[0]===c.name);
        for(let i=0;i<60&&!emitter.simulation.particles.length;i++){m.presentationTime+=1/60;fx.update(m,r.camera,r.dynamic);}
        m.presentationTime+=3/60;fx.update(m,r.camera,r.dynamic);
      }finally{Math.random=random;}
      const p=emitter.simulation.particles[0],d=p&&emitter.displays.get(p.id);
      if(!d)throw new Error(`${c.name}: no source particle ${JSON.stringify(fx.diagnostics)}`);
      const naturalDelta=p.position.clone().sub(p.previousPosition).toArray();
      p.previousPosition.set(p.position.x-delta[0],p.position.y-delta[1],p.position.z-delta[2]);
      fx.update(m,r.camera,r.dynamic);const tailMatrix=d.root.matrix.toArray(),position=d.root.position.toArray();
      const sourceTail=emitter.source.render.tailLength;
      emitter.source.render.tailLength=0;
      try{fx.update(m,r.camera,r.dynamic);}finally{emitter.source.render.tailLength=sourceTail;}
      const ordinaryMatrix=d.root.matrix.toArray();fx.update(m,r.camera,r.dynamic);
      const gl=r.renderer.getContext(),pixels=()=>{r.renderer.render(r.arena,r.camera);const a=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,a);return a;};
      d.root.visible=false;const hidden=pixels();d.root.visible=true;const shown=pixels();
      let changedPixels=0;for(let i=0;i<shown.length;i+=4)if(shown[i]!==hidden[i]||shown[i+1]!==hidden[i+1]||shown[i+2]!==hidden[i+2]||shown[i+3]!==hidden[i+3])changedPixels++;
      const paused=d.root.matrix.toArray();fx.update(m,r.camera,r.dynamic);const pausedAgain=d.root.matrix.toArray();
      const camera=r.camera.quaternion.clone();r.camera.rotation.x+=.2;r.camera.updateMatrixWorld(true);fx.update(m,r.camera,r.dynamic);
      const cameraChanged=d.root.matrix.toArray();r.camera.quaternion.copy(camera);r.camera.updateMatrixWorld(true);fx.update(m,r.camera,r.dynamic);
      let disposed=0;const materials=[...d.meshes.values()].map(m=>m.material);materials.forEach(m=>m.addEventListener('dispose',()=>disposed++));
      const diagnostics=fx.diagnostics;fx.stop(id,m.presentationTime);
      for(let i=0;i<7;i++){m.presentationTime+=1;fx.update(m,r.camera,r.dynamic);}
      return {name:c.name,parent:c.parent,naturalDelta,tailMatrix,ordinaryMatrix,position,paused,pausedAgain,cameraChanged,changedPixels,parts:d.lastParts.length,diagnostics,disposed,materials:materials.length,drained:fx.diagnostics,glError:gl.getError()};
    },{c,delta:CONFIG.delta});
    report.pending=actual;
    assert.ok(actual.parts>0);assert.ok(actual.changedPixels>0,`${c.name}: no framebuffer contribution`);
    assert.notDeepEqual(actual.tailMatrix,actual.ordinaryMatrix,`${c.name}: tail ignored`);
    assert.deepEqual(actual.paused,actual.pausedAgain,`${c.name}: paused tail drift`);
    assert.notDeepEqual(actual.cameraChanged,actual.tailMatrix,`${c.name}: camera normal ignored`);
    assert.ok(actual.tailMatrix.every(Number.isFinite));assert.equal(actual.glError,0);
    assert.ok(!actual.diagnostics.unresolved.some(v=>/native tail geometry|snapshot rejected/.test(v)),JSON.stringify(actual.diagnostics));
    assert.equal(actual.disposed,actual.materials);assert.ok(actual.disposed>0);
    assert.equal(actual.drained.instances,0);assert.equal(actual.drained.particles,0);
    if(c.name==='piper_def_atk_trail_smoke'||c.name==='maisie_def_atk_trail_line')await page.screenshot({path:`${CONFIG.output}/${c.name}.png`});
    report.emitters.push(actual);delete report.pending;
    console.log(`PASS ${c.name}: ${actual.changedPixels} framebuffer pixels; tail/camera/pause/disposal`);
  }
  report.checks.push('All 19 source positive-tail emitters: controlled 3D displacement, real GPU pixels, ordinary/tail matrices differ, pause stable, camera normal updates, stop/drain/material disposal');
  const failures=await page.evaluate(async()=>{
    const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics;fx.clear();fx.unresolved.clear();
    m.presentationTime=5;const id=fx.start('piper_def_atk_trail',5,r.camera.position.clone(),0,true,undefined,0,false);
    fx.update(m,r.camera,r.dynamic);m.presentationTime+=.08;fx.update(m,r.camera,r.dynamic);
    const e=fx.instances.get(id).emitters.find(e=>e.component.emitter.startsWith('piper_def_atk_trail_line | ')),p=e.simulation.particles[0],d=e.displays.get(p.id);
    const root=d.timeline.root,saved=d.library.particleWidths.get(root);p.previousPosition.x-=.01;
    d.library.particleWidths.set(root,0);fx.update(m,r.camera,r.dynamic);const hidden=!d.root.visible;
    d.library.particleWidths.set(root,saved);fx.update(m,r.camera,r.dynamic);const recovered=d.root.visible;
    let disposed=0;const materials=[...d.meshes.values()].map(m=>m.material);materials.forEach(m=>m.addEventListener('dispose',()=>disposed++));
    d.library.particleWidths.set(root,NaN);fx.update(m,r.camera,r.dynamic);d.library.particleWidths.set(root,saved);
    const result={hidden,recovered,failed:e.failed,displays:e.displays.size,particles:e.simulation.particles.length,detached:!d.root.parent,disposed,materials:materials.length,errors:fx.diagnostics.unresolved.filter(v=>v.includes('snapshot rejected:'))};
    fx.clear();return result;
  });
  assert.ok(failures.hidden&&failures.recovered&&failures.failed&&failures.detached);
  assert.equal(failures.displays,0);assert.equal(failures.particles,0);assert.equal(failures.disposed,failures.materials);assert.equal(failures.errors.length,1);
  report.checks.push({name:'Zero source width hides instead of dividing; recovery restores visibility; corrupt width rejects/disposes the complete emitter snapshot',...failures});
  const shots=await page.evaluate(async()=>{
    const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,data=await(await fetch('/assets/game-data.json')).json(),shots=[];
    for(const id of ['piper','maisie','willow']){
      fx.clear();fx.unresolved.clear();m.bullets.length=m.areas.length=m.events.length=0;m.time=m.presentationTime=5;
      for(const f of m.fighters)Object.assign(f,{x:2,y:2,hp:1e6,maxHp:1e6,cooldown:9999,nextThink:Infinity,path:[],shield:0,statuses:[],burst:null,dash:null,lastCombat:5});
      const brawler=data.roster.find(b=>b.id===id),enemy=m.fighters[3];
      Object.assign(m.player,{brawler,x:m.grid.width/2-3,y:m.grid.height-10,cooldown:0,ammo:3,superCharge:1});
      Object.assign(enemy,{brawler,x:m.player.x+8,y:m.player.y,cooldown:0,ammo:3});
      await fx.ensure(m,data);
      if(!m.attack(m.player,enemy,false)||!m.attack(enemy,m.player,false))throw new Error(`${id}: normal attack rejected`);
      const names=new Set(),teams=new Set(),moving=new Set();let displays=0;
      for(let tick=0;tick<30;tick++){
        window.__tailStep(1/60);
        const positions=new Map(m.bullets.map(b=>[b.id,{position:r.camera.position.clone().set(b.x,.65,b.y)}]));
        fx.update(m,r.camera,positions);
        for(const instance of fx.instances.values())for(const e of instance.emitters){
          const tail=e.source.render.tailLength,positive=typeof tail==='number'?tail>0:tail.slice(-2).some(v=>v>0);
          if(!positive)continue;names.add(e.component.emitter.split(' | ')[0]);teams.add(instance.friendly);
          for(const p of e.simulation.particles){const d=e.displays.get(p.id);if(!d)continue;
            if(!d.root.matrix.elements.every(Number.isFinite))throw new Error(`${id}: nonfinite actual-shot transform`);
            displays++;if(p.position.distanceToSquared(p.previousPosition)>0)moving.add(e.component.emitter.split(' | ')[0]);
          }
        }
      }
      shots.push({id,names:[...names],teams:[...teams],moving:[...moving],displays,diagnostics:fx.diagnostics});fx.clear();
    }
    return shots;
  });
  for(const shot of shots){assert.ok(shot.displays>0&&shot.moving.length>0,`${shot.id}: missing actual shot tail`);assert.deepEqual(shot.teams.sort(),[false,true]);assert.ok(!shot.diagnostics.unresolved.some(v=>/native tail geometry|snapshot rejected/.test(v)));}
  report.checks.push({name:'Normal allied/enemy Piper, Maisie and Willow attacks through actual local simulation and FX anchor dispatch, without injected particle motion',shots});
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();}
