import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/particle-world',timeout:60000};
const manifest=JSON.parse(await readFile('public/assets/effects/manifest.json','utf8'));
const cases=Object.entries(manifest.emitters).filter(([,e])=>e.render.billboardAlign===2).map(([name,source])=>({name,source,
  parent:name==='nita_def_groundcrack'?'nita_def_ulti_spawn':Object.entries(manifest.effects).find(([,fx])=>fx.components.some(c=>c.type==='Emitter'&&c.emitter.split(' | ')[0]===name))[0]}));
const report={status:'running',build:manifest.build,checks:[],emitters:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try {
  page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&/WebGL|shader|THREE/.test(m.text()))report.errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
  await page.evaluate(()=>{window.__brawl.store.value.selected='nita';});
  await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  const actualSuper=await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl;m.step=()=>{};m.time=m.presentationTime=5;
    m.events.length=m.bullets.length=m.areas.length=m.pickups.length=0;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
    m.fighters.forEach((f,i)=>Object.assign(f,{x:i?2+i:m.grid.width/2,y:i?2:m.grid.height*.65,hp:f.maxHp,shield:0,dash:null}));
    const p=m.player;p.cooldown=0;p.superCharge=1;
    const armed=m.attack(p,{x:p.x+2,y:p.y-1},true);
    r.combatCamera.reset();
    r.render(0,m,null,false,false);m.presentationTime+=.15;r.render(0,m,null,false,false);
    const fx=[...r.effectGraphics.instances.values()].find(i=>i.name==='nita_def_ulti_spawn');
    const emitter=fx.emitters.find(e=>e.component.emitter.split(' | ')[0]==='nita_def_groundcrack');
    const display=[...emitter.displays.values()][0];
    window.__particleRender=r.render.bind(r);r.render=()=>{};
    return {armed,count:emitter.simulation.particles.length,displays:emitter.displays.size,parts:display?.lastParts.length,matrix:display?.root.matrix.toArray(),diagnostics:r.effectGraphics.diagnostics};
  });
  assert.equal(actualSuper.armed,true);assert.equal(actualSuper.count,1);assert.equal(actualSuper.displays,1);assert.ok(actualSuper.parts>0);
  assert.ok(Math.abs(actualSuper.matrix[1])<1e-9&&Math.abs(actualSuper.matrix[5])<1e-9);
  assert.ok(!actualSuper.diagnostics.unresolved.some(v=>/billboard alignment 2/.test(v)));
  report.checks.push({name:'Actual local Nita Super creates and renders the previously absent original groundcrack',actualSuper});
  await page.screenshot({path:`${CONFIG.output}/nita-super.png`});
  const drift=await page.evaluate(async()=>{
    const {match:m,renderer:r}=window.__brawl;
    try {await r.effectGraphics.ensure(m,{...m.data,build:{...m.data.build,version:'changed-fixture'}});return null;}catch(e){return e.message;}
  });assert.match(drift,/Native particle source build mismatch/);report.checks.push({name:'Changed source build fails before cached acquisition can return',drift});

  for(const c of cases) {
    const actual=await page.evaluate(async c=>{
      const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics;
      fx.clear();fx.unresolved.clear();m.events.length=m.bullets.length=m.areas.length=m.pets.length=0;
      const ensure=async name=>{
        for(const part of fx.manifest.effects[name].components) {
          if(part.type==='MovieClip')await fx.ensureGraph(part.sc.split(' | ')[0]);
          if(part.type==='Emitter')for(const clip of fx.manifest.emitters[part.emitter.split(' | ')[0]].movieclip)await fx.ensureGraph(clip.swf);
          if(part.type==='Effect')await ensure(part.effect.split(' | ')[0]);
        }
      };await ensure(c.parent);
      m.time=m.presentationTime=5;window.__particleRender(0,m,null,false,false);fx.clear();
      r.raycaster.setFromCamera({x:0,y:0},r.camera);
      const origin=r.raycaster.ray.intersectPlane(r.ground,r.camera.position.clone());
      if(!origin)throw new Error('Visible ground fixture intersection is missing');
      origin.y=1;
      const random=Math.random;Math.random=()=>.5;
      let id;try{id=fx.start(c.parent,m.presentationTime,origin,0,true,undefined,0,false);fx.update(m,r.camera,r.dynamic);
        m.presentationTime+=c.source.emitter.emitterDelay+.05;fx.update(m,r.camera,r.dynamic);
      }finally{Math.random=random;}
      const instance=fx.instances.get(id),emitter=instance.emitters.find(e=>e.component.emitter.split(' | ')[0]===c.name);
      const display=[...emitter.displays.values()][0],root=display.root;
      const before=root.matrix.toArray(),position=root.position.toArray(),quaternion=r.camera.quaternion.clone();
      r.camera.rotation.set(-.7,.1,.3);r.camera.updateMatrixWorld(true);fx.update(m,r.camera,r.dynamic);
      const cameraChanged=root.matrix.toArray();r.camera.quaternion.copy(quaternion);r.camera.updateMatrixWorld(true);fx.update(m,r.camera,r.dynamic);
      const paused=root.matrix.toArray(),gl=r.renderer.getContext();
      const pixels=()=>{r.renderer.render(r.arena,r.camera);const p=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;};
      root.visible=false;const hidden=pixels();root.visible=true;const shown=pixels();
      let changedPixels=0;for(let i=0;i<shown.length;i+=4)if(shown[i]!==hidden[i]||shown[i+1]!==hidden[i+1]||shown[i+2]!==hidden[i+2]||shown[i+3]!==hidden[i+3])changedPixels++;
      const meshes=[...display.meshes.values()].filter(v=>v.visible),quad=meshes[0],p=quad.geometry.attributes.position;
      const projected=[];for(let i=0;i<p.count;i++)projected.push(origin.clone().set(p.getX(i),p.getY(i),p.getZ(i)).applyMatrix4(quad.matrixWorld).toArray());
      window.__particleDisplay=display;
      return {name:c.name,parent:c.parent,count:emitter.simulation.particles.length,parts:display.lastParts.length,before,cameraChanged,paused,position,
        clip:root.name,meshStates:meshes.map(q=>({visible:q.visible,multiply:q.material.uniforms.multiply.value.toArray(),blend:q.material.uniforms.blendMode.value,depth:q.material.depthTest})),
        changedPixels,worldHeights:projected.map(p=>p[1]),diagnostics:fx.diagnostics,glError:gl.getError()};
    },c);
    report.pending=actual;
    assert.ok(actual.count>0,c.name);assert.ok(actual.parts>0,c.name);assert.ok(actual.changedPixels>0,`${c.name}: WORLD geometry contributed no framebuffer pixels`);
    assert.deepEqual(actual.cameraChanged,actual.before,`${c.name}: WORLD basis followed the camera`);assert.deepEqual(actual.paused,actual.before);
    assert.ok(actual.worldHeights.every(h=>Math.abs(h-actual.position[1])<1e-6),`${c.name}: source plane is not horizontal`);
    assert.equal(actual.glError,0);
    for(const value of actual.diagnostics.unresolved){
      const trail=/^emitter:([^:]+):native particle trail lifetime\/geometry /.exec(value);
      const follow=/^emitter:([^:]+):followEmitter moving-origin heading$/.exec(value);
      assert.ok(trail&&manifest.emitters[trail[1]]?.render.trailEnabled||follow&&manifest.emitters[follow[1]]?.emitter.followEmitter&&manifest.emitters[follow[1]]?.render.orientToDirection,`Unexpected source gap: ${value}`);
    }
    await page.screenshot({path:`${CONFIG.output}/${c.name}.png`});
    const drained=await page.evaluate(()=>{
      const {match:m,renderer:r}=window.__brawl,display=window.__particleDisplay;let disposed=0;
      const materials=[...display.meshes.values()].map(m=>m.material);materials.forEach(m=>m.addEventListener('dispose',()=>disposed++));
      for(let tick=0;tick<9;tick++){m.presentationTime+=1;r.effectGraphics.update(m,r.camera,r.dynamic);}
      r.renderer.render(r.arena,r.camera);
      return {diagnostics:r.effectGraphics.diagnostics,disposed,materials:materials.length};
    });
    assert.equal(drained.diagnostics.instances,0,c.name);assert.equal(drained.diagnostics.particles,0);assert.equal(drained.disposed,drained.materials);assert.ok(drained.disposed>0);
    report.emitters.push({...actual,drained});delete report.pending;console.log(`PASS ${c.name}: ${actual.changedPixels} framebuffer pixels; camera-independent plane; released`);
  }
  report.checks.push('All six original WORLD emitters render horizontal source geometry, hold through camera changes/pause, contribute actual framebuffer pixels and dispose materials after drainage');
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  assert.equal(await page.evaluate(()=>window.__brawl.renderer.effectGraphics.diagnostics.instances),0);
  report.checks.push('Match exit releases the remaining effect instances');
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.error=error.stack;if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({status:report.status,checks:report.checks.length,emitters:report.emitters.length,errors:report.errors,failures:report.failures}));}
