import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/particle-inherit',timeout:60000,relativeTolerance:2e-6,curveIterations:64};
const CASES=[['nita_def_atk_soot','nita_def_atk_trail'],['jessie_def_spawncloud_blue','spawnturret'],['ash_def_ground_crack_lv2','ash_def_atk_trail_lv2'],['amber_def_atk_trail_fire','amber_def_atk_trail']];
const manifest=JSON.parse(await readFile('public/assets/effects/manifest.json','utf8'));
const report={status:'running',build:manifest.build,checks:[],emitters:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try {
  page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&/WebGL|shader|THREE/.test(m.text()))report.errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
  await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl;m.step=()=>{};m.time=m.presentationTime=5;
    m.events.length=m.bullets.length=m.areas.length=m.pickups.length=0;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
    r.combatCamera.reset();r.render(0,m,null,false,false);
    window.__inheritRender=r.render.bind(r);r.render=()=>{};
  });
  for(const [name,parent] of CASES) {
    const actual=await page.evaluate(async({name,parent,curveIterations})=>{
      const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics;fx.clear();fx.unresolved.clear();
      const ensure=async key=>{for(const c of fx.manifest.effects[key].components){
        if(c.type==='MovieClip')await fx.ensureGraph(c.sc.split(' | ')[0]);
        if(c.type==='Emitter')for(const clip of fx.manifest.emitters[c.emitter.split(' | ')[0]].movieclip)await fx.ensureGraph(clip.swf);
        if(c.type==='Effect')await ensure(c.effect.split(' | ')[0]);
      }};await ensure(parent);
      m.time=m.presentationTime=5;window.__inheritRender(0,m,null,false,false);fx.clear();
      r.raycaster.setFromCamera({x:0,y:0},r.camera);
      const origin=r.raycaster.ray.intersectPlane(r.ground,r.camera.position.clone());
      if(!origin)throw new Error('Source fixture has no visible ground intersection');
      origin.y=1;const savedRandom=Math.random;Math.random=()=>.5;let id;
      try {
        id=fx.start(parent,m.presentationTime,origin,.37,true,undefined,0,false);fx.update(m,r.camera,r.dynamic);
        m.presentationTime+=fx.manifest.emitters[name].emitter.emitterDelay+.08;fx.update(m,r.camera,r.dynamic);
      }finally{Math.random=savedRandom;}
      const instance=fx.instances.get(id),emitter=instance.emitters.find(e=>e.component.emitter.split(' | ')[0]===name);
      const p=emitter.simulation.particles[0],display=p&&emitter.displays.get(p.id);
      if(!display)throw new Error(JSON.stringify({name,particle:p,displayIds:[...emitter.displays.keys()],component:emitter.component,diagnostics:fx.diagnostics}));
      const root=display.root;
      const before=root.matrix.toArray(),position=root.position.toArray(),quaternion=r.camera.quaternion.clone();
      const fraction=p.age/p.life;
      const source=emitter.source,render=source.render;
      const normal=[before[1]*before[6]-before[2]*before[5],before[2]*before[4]-before[0]*before[6],before[0]*before[5]-before[1]*before[4]];
      const length=Math.hypot(...normal),view=r.camera.matrixWorldInverse.elements;
      const planeAlignment=emitter.component.groundBasis?Math.abs(normal[1]/length):Math.abs((normal[0]*view[2]+normal[1]*view[6]+normal[2]*view[10])/length);
      const curve=(c,t)=>{
        if(typeof c==='number')return c;
        let weight=Math.max(0,Math.min(1,t));
        if(c.length===6&&weight>0&&weight<1){
          const cubic=(v,a,b)=>3*(1-v)*(1-v)*v*a+3*(1-v)*v*v*b+v*v*v;
          let lo=0,hi=1;for(let i=0;i<curveIterations;i++){const middle=(lo+hi)/2;if(cubic(middle,c[0],c[2])<weight)lo=middle;else hi=middle;}
          weight=cubic((lo+hi)/2,c[1],c[3]);
        }
        return c.at(-2)+(c.at(-1)-c.at(-2))*weight;
      };
      const scale=(curve(render.scale,fraction)+p.scaleJitter)*render.globalScale*emitter.component.scale;
      r.camera.rotation.x+=.25;r.camera.updateMatrixWorld(true);fx.update(m,r.camera,r.dynamic);
      const cameraChanged=root.matrix.toArray();r.camera.quaternion.copy(quaternion);r.camera.updateMatrixWorld(true);fx.update(m,r.camera,r.dynamic);
      const paused=root.matrix.toArray(),gl=r.renderer.getContext();
      const pixels=()=>{r.renderer.render(r.arena,r.camera);const a=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,a);return a;};
      root.visible=false;const hidden=pixels();root.visible=true;const shown=pixels();
      let changedPixels=0;for(let i=0;i<shown.length;i+=4)if(shown[i]!==hidden[i]||shown[i+1]!==hidden[i+1]||shown[i+2]!==hidden[i+2]||shown[i+3]!==hidden[i+3])changedPixels++;
      const matrix=r.camera.matrixWorldInverse.clone();r.camera.matrixWorldInverse.elements[0]=NaN;fx.update(m,r.camera,r.dynamic);
      const rejected=!fx.root.visible;r.camera.matrixWorldInverse.copy(matrix);fx.update(m,r.camera,r.dynamic);
      const recovered=fx.root.visible,contextFailures=fx.diagnostics.unresolved.filter(v=>v.startsWith('particle camera context:'));
      contextFailures.forEach(v=>fx.unresolved.delete(v));
      window.__inheritCase={id,display,emitter};
      return {name,parent,ground:emitter.component.groundBasis,oriented:render.orientToDirection,heading:p.heading,scale,stretch:render.stretch,
        position,expectedAltitude:(source.emitter.followEmitter?origin.y:p.origin.y)+instance.source.effectZ/300+p.position.z*emitter.component.scale*.6,
        count:emitter.simulation.particles.length,parts:display.lastParts.length,before,cameraChanged,paused,planeAlignment,changedPixels,
        rejected,recovered,contextFailures,diagnostics:fx.diagnostics,glError:gl.getError()};
    },{name,parent,curveIterations:CONFIG.curveIterations});
    report.pending=actual;
    assert.ok(actual.count>0&&actual.parts>0,name);assert.ok(actual.changedPixels>0,`${name}: no actual framebuffer contribution`);
    assert.ok(Math.abs(actual.planeAlignment-1)<CONFIG.relativeTolerance,`${name}: wrong source plane`);
    assert.ok(Math.abs(actual.position[1]-actual.expectedAltitude)<CONFIG.relativeTolerance,name);
    const length=Math.hypot(...actual.before.slice(0,3));
    assert.ok(Math.abs(length-actual.scale*actual.stretch[0]/48)<CONFIG.relativeTolerance,`${name}: wrong native pixel scale`);
    if(actual.ground)assert.deepEqual(actual.cameraChanged,actual.before,`${name}: floor followed the camera`);
    else assert.notDeepEqual(actual.cameraChanged,actual.before,`${name}: normal basis ignored the camera`);
    assert.deepEqual(actual.paused,actual.before,`${name}: pause changed the source transform`);
    assert.ok(actual.rejected&&actual.recovered,name);assert.equal(actual.contextFailures.length,1,name);
    for(const value of actual.diagnostics.unresolved){
      const trail=/^emitter:([^:]+):native particle trail lifetime\/geometry /.exec(value);
      const follow=/^emitter:([^:]+):followEmitter moving-origin heading$/.exec(value);
      assert.ok(trail&&manifest.emitters[trail[1]]?.render.trailEnabled||follow&&manifest.emitters[follow[1]]?.emitter.followEmitter&&manifest.emitters[follow[1]]?.render.orientToDirection,`Unexpected source gap: ${value}`);
    }
    assert.equal(actual.glError,0);
    await page.screenshot({path:`${CONFIG.output}/${name}.png`});
    const drained=await page.evaluate(inject=>{
      const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,{id,display,emitter}=window.__inheritCase;
      let disposed=0;const materials=[...display.meshes.values()].map(v=>v.material);materials.forEach(m=>m.addEventListener('dispose',()=>disposed++));
      let invalidSnapshot;
      if(inject){
        emitter.simulation.particles[0].position.x=NaN;fx.update(m,r.camera,r.dynamic);
        invalidSnapshot={failed:emitter.failed,particles:emitter.simulation.particles.length,displays:emitter.displays.size,detached:!display.root.parent,
          disposed,diagnostics:fx.diagnostics.unresolved.filter(v=>v.includes('snapshot rejected:'))};
        fx.update(m,r.camera,r.dynamic);
        invalidSnapshot.stillDiscarded=emitter.simulation.particles.length===0&&emitter.displays.size===0;
      }
      fx.stop(id,m.presentationTime);for(let tick=0;tick<9;tick++){m.presentationTime+=1;fx.update(m,r.camera,r.dynamic);}r.renderer.render(r.arena,r.camera);
      return {disposed,materials:materials.length,diagnostics:fx.diagnostics,invalidSnapshot};
    },name==='nita_def_atk_soot');
    assert.equal(drained.disposed,drained.materials);assert.ok(drained.disposed>0);assert.equal(drained.diagnostics.instances,0);assert.equal(drained.diagnostics.particles,0);
    if(drained.invalidSnapshot){const bad=drained.invalidSnapshot;assert.ok(bad.failed&&bad.detached&&bad.stillDiscarded);assert.equal(bad.displays,0);assert.equal(bad.particles,0);assert.equal(bad.disposed,drained.materials);assert.equal(bad.diagnostics.length,1);}
    report.emitters.push({...actual,drained});delete report.pending;
    console.log(`PASS ${name}: ${actual.changedPixels} framebuffer pixels; source plane/scale; camera recovery; disposal`);
  }
  report.checks.push('Four original INHERIT sources: normal/floor bases with and without motion orientation, source 1/48 size and .6 relative altitude, actual GPU pixels, pause/camera response, rejected invalid camera and recovery, disposal');
  report.checks.push('Injected invalid particle position rejects the full emitter snapshot, detaches/disposes its displays and prevents stale re-emission');
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  assert.equal(await page.evaluate(()=>window.__brawl.renderer.effectGraphics.diagnostics.instances),0);
  report.checks.push('Match exit releases effect instances');
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.error=error.stack;if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({status:report.status,checks:report.checks.length,emitters:report.emitters.length,errors:report.errors,failures:report.failures}));}
