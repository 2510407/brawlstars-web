import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/particle-frames',timeout:60000,epsilon:3e-5};
const manifest=JSON.parse(await readFile('public/assets/effects/manifest.json','utf8'));
const wanted=new Set(Object.entries(manifest.emitters).filter(([,e])=>e.emitter.followEmitter&&(e.render.orientToDirection||e.emitter.components.some(c=>c.__class==='Ground'))).map(([n])=>n));
for(const name of ['angelo_def_ulti_ground','angelo_def_ulti_ground_red','angelo_def_ulti_front','angelo_def_ulti_front_red','draco_def_atk_hit_note','draco_def_atk_hit_note_red'])wanted.add(name);
const cases=[...wanted].map(name=>({name,parent:Object.entries(manifest.effects).find(([,e])=>e.components.some(c=>c.type==='Emitter'&&c.emitter.split(' | ')[0]===name))[0]}));
const report={status:'running',build:manifest.build,scenario:'Synthetic moving parent poses inside actual local match; original source emitters and clocks',checks:[],emitters:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
  page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/WebGL|shader|THREE/.test(m.text()))report.errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl;window.__frameStep=m.step.bind(m);m.step=()=>{};m.time=m.presentationTime=5;
    m.events.length=m.bullets.length=m.areas.length=m.pickups.length=m.pets.length=0;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;r.render(0,m,null,false,false);
    window.__frameRender=r.render.bind(r);r.render=()=>{};
  });
  for(const c of cases){
    const actual=await page.evaluate(async c=>{
      const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics;fx.clear();fx.unresolved.clear();
      const ensure=async name=>{for(const p of fx.manifest.effects[name].components){if(p.type==='MovieClip')await fx.ensureGraph(p.sc.split(' | ')[0]);if(p.type==='Emitter')for(const clip of fx.manifest.emitters[p.emitter.split(' | ')[0]].movieclip)await fx.ensureGraph(clip.swf);if(p.type==='Effect')await ensure(p.effect.split(' | ')[0]);}};await ensure(c.parent);
      m.presentationTime=5;window.__frameRender(0,m,null,false,false);fx.clear();r.raycaster.setFromCamera({x:0,y:0},r.camera);
      const origin=r.raycaster.ray.intersectPlane(r.ground,r.camera.position.clone());if(!origin)throw new Error('Missing test ground');origin.y=1.5;
      const random=Math.random;Math.random=()=>.5;let id,instance,e;
      try{
        id=fx.start(c.parent,5,origin,.37,true,undefined,0,false);fx.update(m,r.camera,r.dynamic);instance=fx.instances.get(id);
        e=instance.emitters.find(e=>e.component.emitter.split(' | ')[0]===c.name);
        for(let tick=0;tick<180&&!e.simulation.particles.length;tick++){m.presentationTime+=1/60;fx.update(m,r.camera,r.dynamic);}
        m.presentationTime+=3/60;fx.update(m,r.camera,r.dynamic);
      }finally{Math.random=random;}
      const p=e.simulation.particles[0],d=p&&e.displays.get(p.id);if(!d)throw new Error(`${c.name}: no live source display ${JSON.stringify(fx.diagnostics)}`);
      const materials=new Set();let disposed=0;
      const own=()=>{for(const display of e.displays.values())for(const mesh of display.meshes.values())if(!materials.has(mesh.material)){materials.add(mesh.material);mesh.material.addEventListener('dispose',()=>disposed++);}};own();
      const samples=[];
      for(const [dx,dz] of [[.2,.1],[.4,.2],[.4,.2],[.1,-.1]]){
        instance.position.set(origin.x+dx,origin.y,origin.z+dz);m.presentationTime+=1/60;fx.update(m,r.camera,r.dynamic);own();
        const p=e.simulation.particles[0],d=p&&e.displays.get(p.id);if(!d)throw new Error(`${c.name}: lost live particle during motion`);
        const o=e.source.emitter.spawnPointOffset,cos=Math.cos(instance.angle),sin=Math.sin(instance.angle),scale=e.component.scale;
        const expected=[instance.position.x+(o.x*cos-o.y*sin)*scale,instance.position.y+instance.source.effectZ/300+o.z*scale*.6,instance.position.z+(o.x*sin+o.y*cos)*scale];
        const delta=p.position.clone().sub(p.previousPosition),heading=Math.fround(delta.x*delta.x+delta.y*delta.y)>0?Math.fround(Math.atan2(Math.fround(delta.y),Math.fround(delta.x))):p.heading;
        samples.push({position:d.root.position.toArray(),expected,heading:p.heading,expectedHeading:heading,matrix:d.root.matrix.toArray(),delta:delta.toArray()});
      }
      const live=e.simulation.particles[0],display=e.displays.get(live.id),before=display.root.matrix.toArray();
      instance.position.x+=.3;fx.update(m,r.camera,r.dynamic);const held=display.root.matrix.toArray();
      const gl=r.renderer.getContext(),pixels=()=>{r.renderer.render(r.arena,r.camera);const a=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,a);return a;};
      display.root.visible=false;const hidden=pixels();display.root.visible=true;const shown=pixels();let changedPixels=0;
      for(let i=0;i<shown.length;i+=4)if(shown[i]!==hidden[i]||shown[i+1]!==hidden[i+1]||shown[i+2]!==hidden[i+2]||shown[i+3]!==hidden[i+3])changedPixels++;
      const diagnostics=fx.diagnostics;fx.stop(id,m.presentationTime);for(let i=0;i<10;i++){m.presentationTime+=1;fx.update(m,r.camera,r.dynamic);own();}
      return {name:c.name,parent:c.parent,oriented:e.source.render.orientToDirection,scale:e.component.scale,samples,before,held,changedPixels,materials:materials.size,disposed,diagnostics,drained:fx.diagnostics,glError:gl.getError()};
    },c);
    report.pending=actual;
    for(const s of actual.samples){s.position.forEach((v,i)=>assert.ok(Math.abs(v-s.expected[i])<CONFIG.epsilon,`${c.name}: origin ${s.position} != ${s.expected}`));assert.ok(s.matrix.every(Number.isFinite));if(actual.oriented)assert.ok(Math.abs(s.heading-s.expectedHeading)<CONFIG.epsilon,`${c.name}: world heading missing`);}
    assert.deepEqual(actual.before,actual.held,`${c.name}: zero-step parent movement changed particle world position`);
    assert.ok(actual.changedPixels>0,`${c.name}: no framebuffer contribution`);assert.equal(actual.glError,0);
    assert.ok(!actual.diagnostics.unresolved.some(v=>/moving-origin heading|native particle trail lifetime|snapshot rejected/.test(v)),JSON.stringify(actual.diagnostics));
    assert.equal(actual.disposed,actual.materials);assert.ok(actual.disposed>0);assert.equal(actual.drained.instances,0);assert.equal(actual.drained.particles,0);
    report.emitters.push(actual);delete report.pending;console.log(`PASS ${c.name}: ${actual.changedPixels} pixels; world pose/heading/clock/disposal`);
  }
  report.checks.push('All16 oriented following sources, four constrained sources, four Angelo planes and two nonunit-scale sources: actual pixels, moving/held/reversed world pose, heading, zero-step hold and destruction');
  const invalid=await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics;fx.clear();fx.unresolved.clear();m.presentationTime=5;
    const id=fx.start('meeple_def_atk_trail',5,r.camera.position.clone(),0,true,undefined,0,false);fx.update(m,r.camera,r.dynamic);m.presentationTime+=.05;fx.update(m,r.camera,r.dynamic);
    const instance=fx.instances.get(id),e=instance.emitters.find(e=>e.source.emitter.followEmitter),displays=[...e.displays.values()];let disposed=0,count=0;
    for(const d of displays)for(const mesh of d.meshes.values()){count++;mesh.material.addEventListener('dispose',()=>disposed++);}
    instance.position.x=1e300;m.presentationTime+=1/60;fx.update(m,r.camera,r.dynamic);
    const result={failed:e.failed,particles:e.simulation.particles.length,displays:e.displays.size,disposed,count,detached:displays.every(d=>!d.root.parent),reasons:fx.diagnostics.unresolved.filter(v=>v.includes('snapshot rejected:'))};fx.clear();return result;
  });
  assert.ok(invalid.failed&&invalid.detached&&invalid.count>0);assert.equal(invalid.particles,0);assert.equal(invalid.displays,0);assert.equal(invalid.disposed,invalid.count);assert.ok(invalid.reasons.some(v=>v.includes('Invalid particle world origin')));
  report.checks.push({name:'Unrepresentable world origin rejects and disposes the complete emitter snapshot',invalid});
  const shots=await page.evaluate(async()=>{
    const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,data=await(await fetch('/assets/game-data.json')).json(),result=[];
    for(const id of ['meeple','grom','pearl']){
      fx.clear();fx.unresolved.clear();m.bullets.length=m.areas.length=m.events.length=0;m.time=m.presentationTime=5;
      for(const f of m.fighters)Object.assign(f,{x:2,y:2,hp:1e6,maxHp:1e6,cooldown:9999,nextThink:Infinity,path:[],shield:0,statuses:[],burst:null,dash:null,lastCombat:5});
      const brawler=data.roster.find(b=>b.id===id),enemy=m.fighters[3];
      Object.assign(m.player,{brawler,x:m.grid.width/2-3,y:m.grid.height-10,cooldown:0,ammo:3,superCharge:1});
      Object.assign(enemy,{brawler,x:m.player.x+8,y:m.player.y,cooldown:0,ammo:3});await fx.ensure(m,data);
      if(!m.attack(m.player,enemy,false)||!m.attack(enemy,m.player,false))throw new Error(`${id}: attack rejected`);
      const teams=new Set(),names=new Set(),disagreements=[];let moving=0,headingsAgree=true,positionsAgree=true;
      for(let tick=0;tick<90;tick++){
        window.__frameStep(1/60);const positions=new Map(m.bullets.map(b=>[b.id,{position:r.camera.position.clone().set(b.x,.65,b.y)}]));fx.update(m,r.camera,positions);
        for(const instance of fx.instances.values())for(const e of instance.emitters){
          if(!e.source.emitter.followEmitter||!e.source.render.orientToDirection)continue;
          for(const p of e.simulation.particles){
            const d=e.displays.get(p.id),delta=p.position.clone().sub(p.previousPosition);if(!d||delta.x*delta.x+delta.y*delta.y===0)continue;
            moving++;teams.add(instance.friendly);names.add(e.component.emitter.split(' | ')[0]);
            const headingOK=Math.abs(p.heading-Math.fround(Math.atan2(Math.fround(delta.y),Math.fround(delta.x))))<1e-6;
            const positionOK=d.root.position.distanceTo(r.camera.position.clone().set(p.position.x*e.component.scale,p.position.z*e.component.scale*.6,p.position.y*e.component.scale))<1e-6;
            headingsAgree&&=headingOK;positionsAgree&&=positionOK;
            if((!headingOK||!positionOK)&&disagreements.length<5)disagreements.push({tick,name:e.component.emitter,heading:p.heading,delta:delta.toArray(),position:d.root.position.toArray(),native:p.position.toArray(),scale:e.component.scale,headingOK,positionOK});
          }
        }
      }
      const projectile=fx.manifest.projectiles[brawler.projectile.Name];
      result.push({id,normalTrail:projectile.TrailEffect,specialTrail:projectile.SpecialTrailEffect,teams:[...teams],names:[...names],moving,headingsAgree,positionsAgree,disagreements,diagnostics:fx.diagnostics});fx.clear();
    }
    return result;
  });
  report.pendingShots=shots;
  for(const shot of shots){
    if(shot.id==='pearl'){
      assert.equal(shot.normalTrail,'dummy_effect');assert.equal(shot.specialTrail,'cooker_def_atk_trail_fire');assert.equal(shot.moving,0);
      shot.openScope='Normal attack retains native zero state and the supplied dummy effect. SpecialTrailEffect presentation is supported separately; activation/consumption of next_attack_change gadgets23/24 remains unimplemented. Heat is not the special-trail selector.';
    }else{
      assert.ok(shot.moving>0&&shot.headingsAgree&&shot.positionsAgree,`${shot.id}: actual anchored motion disagrees`);assert.deepEqual(shot.teams.sort(),[false,true]);
    }
    assert.ok(!shot.diagnostics.unresolved.some(v=>/moving-origin heading|native particle trail lifetime|snapshot rejected/.test(v)));
  }
  delete report.pendingShots;
  report.checks.push({name:'Actual local Meeple/Grom attacks on both teams retain projectile-anchored world positions/headings without particle injection; separate Pearl probe preserves the unfinished special-state path',shots});
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();}
