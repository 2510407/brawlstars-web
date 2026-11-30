import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/particle-emission',timeout:60000,frames:150};
const manifest=JSON.parse(await readFile('public/assets/effects/manifest.json','utf8'));
const names=Object.entries(manifest.emitters).filter(([,e])=>e.emitter.emitterLoop).map(([name])=>name);
names.push('angelo_def_ulti_ground');
const cases=names.map(name=>({name,parent:Object.entries(manifest.effects).find(([,fx])=>fx.components.some(c=>c.type==='Emitter'&&c.emitter.split(' | ')[0]===name))[0]}));
const report={status:'running',build:manifest.build,checks:[],emitters:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&/WebGL|shader|THREE/.test(m.text()))report.errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
  await page.evaluate(()=>window.__brawl.store.value.selected='nita');
  await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl;m.step=()=>{};m.time=m.presentationTime=5;
    m.events.length=m.bullets.length=m.areas.length=m.pickups.length=m.pets.length=0;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
    window.__particleRender=r.render.bind(r);r.render=()=>{};
    window.__particleRender(0,m,null,false,false);
  });
  for(const c of cases){
    const actual=await page.evaluate(async({c,frames})=>{
      const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics;fx.clear();fx.unresolved.clear();
      const ensure=async name=>{for(const p of fx.manifest.effects[name].components){
        if(p.type==='MovieClip')await fx.ensureGraph(p.sc.split(' | ')[0]);
        if(p.type==='Emitter')for(const clip of fx.manifest.emitters[p.emitter.split(' | ')[0]].movieclip)await fx.ensureGraph(clip.swf);
        if(p.type==='Effect')await ensure(p.effect.split(' | ')[0]);
      }};await ensure(c.parent);
      r.raycaster.setFromCamera({x:0,y:0},r.camera);const origin=r.raycaster.ray.intersectPlane(r.ground,r.camera.position.clone());
      if(!origin)throw new Error('Missing visible ground');origin.y=1;m.presentationTime=5;
      const random=Math.random;Math.random=()=>.5;
      try{
        const id=fx.start(c.parent,m.presentationTime,origin,0,true);fx.update(m,r.camera,r.dynamic);
        const instance=fx.instances.get(id),emitter=instance.emitters.find(e=>e.component.emitter.split(' | ')[0]===c.name);
        const ids=new Set(),ordinals=new Set();let firstCount,visiblePixels=0,paused;
        const materials=new Set();let disposed=0;
        for(let i=0;i<frames;i++){
          m.presentationTime=5+(i+1)/60;fx.update(m,r.camera,r.dynamic);
          if(i===0)firstCount=emitter.simulation.particles.length;
          for(const p of emitter.simulation.particles){ids.add(p.id);ordinals.add(p.ordinal);}
          for(const d of emitter.displays.values())for(const mesh of d.meshes.values())if(!materials.has(mesh.material)){materials.add(mesh.material);mesh.material.addEventListener('dispose',()=>disposed++);}
          if(i===10){
            const before=JSON.stringify({state:emitter.simulation.emissionState,particles:emitter.simulation.particles});
            fx.update(m,r.camera,r.dynamic);paused=before===JSON.stringify({state:emitter.simulation.emissionState,particles:emitter.simulation.particles});
            const gl=r.renderer.getContext(),pixels=()=>{r.renderer.render(r.arena,r.camera);const p=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;};
            instance.root.visible=false;const hidden=pixels();instance.root.visible=true;const shown=pixels();
            for(let n=0;n<shown.length;n+=4)if(shown[n]!==hidden[n]||shown[n+1]!==hidden[n+1]||shown[n+2]!==hidden[n+2])visiblePixels++;
          }
        }
        fx.stop(id,m.presentationTime);for(let tick=0;tick<9;tick++){m.presentationTime+=1;fx.update(m,r.camera,r.dynamic);}
        return {firstCount,ids:[...ids],ordinals:[...ordinals],paused,visiblePixels,disposed,materials:materials.size,diagnostics:fx.diagnostics,glError:r.renderer.getContext().getError()};
      }finally{Math.random=random;}
    },{c,frames:CONFIG.frames});
    report.pending={...c,...actual};assert.ok(actual.firstCount>0,c.name);assert.ok(actual.paused,c.name);assert.ok(actual.visiblePixels>0,c.name);assert.equal(actual.glError,0);
    if(manifest.emitters[c.name].emitter.emitterLoop){assert.ok(actual.ids.length>=3,c.name);assert.deepEqual(actual.ordinals,[0]);}
    assert.equal(actual.diagnostics.instances,0);assert.equal(actual.diagnostics.particles,0);
    for(const gap of actual.diagnostics.unresolved){
      const trail=/^emitter:([^:]+):native particle trail lifetime\/geometry /.exec(gap);
      assert.ok(trail&&manifest.emitters[trail[1]]?.render.trailEnabled,`Unexpected source gap: ${gap}`);
    }
    assert.ok(actual.materials>0);assert.equal(actual.disposed,actual.materials);
    report.emitters.push({...c,...actual});delete report.pending;console.log(`PASS ${c.name}: ${actual.ids.length} births; ${actual.visiblePixels} framebuffer pixels; released`);
  }
  const rejected=await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,key='angelo_def_ulti_ground',source=fx.manifest.emitters[key];
    const component=source.emitter.components.find(c=>c.__class==='SpawnBurst'),saved=component.bursts;
    component.bursts=[{t:0,c:-1}];fx.clear();fx.unresolved.clear();let id;
    try{id=fx.start('angelo_def_ulti',m.presentationTime,r.camera.position.clone(),0,true);}finally{component.bursts=saved;}
    const diagnostics=fx.diagnostics,accepted=fx.instances.get(id).emitters.map(e=>e.component.emitter.split(' | ')[0]);fx.clear();return {diagnostics,id,accepted};
  });
  assert.ok(rejected.id!==null);assert.ok(rejected.diagnostics.unresolved.some(s=>/^emitter:angelo_def_ulti_ground:source rejected: Invalid native Burst entry$/.test(s)));
  assert.deepEqual(rejected.accepted,manifest.effects.angelo_def_ulti.components.filter(p=>p.type==='Emitter'&&p.emitter.split(' | ')[0]!=='angelo_def_ulti_ground').map(p=>p.emitter.split(' | ')[0]));
  report.checks.push('Five supplied source effects: first-step Burst, four repeated loops, unique display IDs/cycle ordinal reset, paused clock, framebuffer contribution, stop/drain/material disposal', {name:'Malformed Burst rejected at emitter construction without aborting independent effect setup',rejected});
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();}
