import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/effect-dynamics',timeout:120000,dt:1/60};
const report={status:'running',checks:[],errors:[],failures:[],scope:'Actual local Fury/Mender weapon inputs and source GLB poses. Enemy and Draco Super-use effects are isolated source presentation fixtures. Full native skill clocks,Draco transformation and Android comparison remain unproved.'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
  for(const id of ['fury','mender','draco']){
    const context=await browser.newContext({viewport:{width:1280,height:720}});
    await context.addInitScript(id=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:id,mode:'GemGrab',name:'Source dynamics'})),id);
    page=await context.newPage();page.setDefaultTimeout(CONFIG.timeout);page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
    await page.goto(CONFIG.url);await page.waitForSelector('.native-home');await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
    await page.evaluate(()=>{
      const {match:m,renderer:r}=window.__brawl;window.__dynamicsStep=m.step.bind(m);m.step=(_dt,input)=>{if(input?.shoot)window.__dynamicsInput=structuredClone(input);};
      m.time=m.presentationTime=5;m.events.length=m.bullets.length=m.areas.length=m.pickups.length=0;for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
      for(const f of m.fighters)Object.assign(f,{x:2+f.id,y:2,hp:10000,maxHp:10000,shield:0,statuses:[],cooldown:9999,nextThink:Infinity,path:[],target:null,lastCombat:5,burst:null,dash:null});
      Object.assign(m.player,{x:m.grid.width/2-2,y:m.grid.height*.65,cooldown:0,superCharge:1});r.effectGraphics.clear();r.effectGraphics.unresolved.clear();r.combatCamera.reset();r.render(0,m,null,false,false);
    });
    if(id!=='draco'){await page.mouse.click(800,280,{delay:100});await page.waitForFunction(()=>!!window.__dynamicsInput);}
    const first=await page.evaluate(({id,dt})=>{
      const {match:m,renderer:r}=window.__brawl,p=m.player,fx=r.effectGraphics,actor=r.actors.get(p.id);
      if(id==='draco')m.emit('effect',p,0,p.team,{kind:'attack',name:id,role:'super',trigger:'UseEffect',angle:0,entityId:p.id});
      else window.__dynamicsStep(dt,window.__dynamicsInput);
      const prefix=id==='fury'?'ziggy_def_atk':id==='mender'?'glowbert_def_atk':'draco_def_ulti_use',boneName=id==='fury'?'sphere_out_0_s':'beam_fx_s';
      const poses=[];let maxParts=0,maxPixels=0;
      const pixels=()=>{const gl=r.renderer.getContext();r.renderer.render(r.arena,r.camera);const data=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,data);return data;};
      for(let tick=0;tick<12;tick++){
        window.__dynamicsStep(dt);r.render(dt,m,null,false,false);
        const current=[...fx.instances.values()].filter(i=>i.name===prefix);maxParts=Math.max(maxParts,fx.diagnostics.graphParts);
        if(id!=='draco')for(const instance of current){const bone=actor.root.getObjectByName(boneName),point=bone.getWorldPosition(instance.position.clone());poses.push({time:m.presentationTime,instance:instance.id,position:instance.position.toArray(),bone:point.toArray(),scale:instance.attachment?.scale,parts:fx.diagnostics.graphParts});}
        if(tick===4||tick===9){fx.root.visible=false;const hidden=pixels();fx.root.visible=true;const shown=pixels();let changed=0;for(let n=0;n<shown.length;n+=4)if(shown[n]!==hidden[n]||shown[n+1]!==hidden[n+1]||shown[n+2]!==hidden[n+2])changed++;maxPixels=Math.max(maxPixels,changed);}
      }
      const inspect=()=>[...fx.instances.values()].map(i=>({id:i.id,name:i.name,position:i.position.toArray(),scale:i.attachment?.scale,particles:i.emitters.map(e=>e.simulation.particles.map(p=>({id:p.id,age:p.age,point:p.position.toArray()})))}));
      const before=inspect();r.render(0,m,null,false,false);const paused=inspect();
      return{id,prefix,poses,maxParts,maxPixels,before,paused,glError:r.renderer.getContext().getError(),diagnostics:fx.diagnostics};
    },{id,dt:CONFIG.dt});
    report.pending=first;assert.ok(first.maxParts>0,id);assert.ok(first.maxPixels>0,id);assert.equal(first.glError,0);assert.deepEqual(first.before,first.paused);assert.deepEqual(first.diagnostics.unresolved,[]);
    if(id!=='draco'){assert.ok(first.poses.length>0,id);for(const pose of first.poses){assert.ok(Number.isFinite(pose.scale)&&pose.scale>=0);pose.position.forEach((n,i)=>assert.ok(Math.abs(n-pose.bone[i])<.0001,`${id}: native bone point differs`));}}
    report.checks.push({name:id==='draco'?'Source Super-use CurlNoise presentation/GPU fixture':'Real weapon input with original animated bone position, scale and GPU output',...first});delete report.pending;await page.screenshot({path:`${CONFIG.output}/${id}-active.png`});
    if(id!=='draco'){
      const failure=await page.evaluate(({id,dt})=>{
        const {match:m,renderer:r}=window.__brawl,p=m.player,fx=r.effectGraphics,actor=r.actors.get(p.id),name=id==='fury'?'sphere_out_0_s':'beam_fx_s',bone=actor.root.getObjectByName(name),parent=bone.parent;
        m.bullets.length=0;p.burst=null;p.cooldown=0;p.ammo=3;fx.clear();fx.unresolved.clear();m.events.length=0;
        if(!m.attack(p,{x:p.x+3,y:p.y},false))throw new Error('Controlled retry rejected');for(let i=0;i<4;i++){window.__dynamicsStep(dt);r.render(dt,m,null,false,false);}
        let disposed=0;fx.root.traverse(n=>{if(n.isMesh)for(const material of Array.isArray(n.material)?n.material:[n.material])material.addEventListener('dispose',()=>disposed++);});
        bone.removeFromParent();fx.update(m,r.camera,r.dynamic,r.actors);const rejected={disposed,remaining:[...fx.instances.values()].filter(i=>i.source.followBone).length,diagnostics:fx.diagnostics.unresolved};parent.add(bone);
        p.burst=null;p.cooldown=0;p.ammo=3;fx.unresolved.clear();m.events.length=0;if(!m.attack(p,{x:p.x+3,y:p.y},false))throw new Error('Restored bone retry rejected');for(let i=0;i<4;i++){window.__dynamicsStep(dt);r.render(dt,m,null,false,false);}
        const restored={names:[...fx.instances.values()].map(i=>i.name),diagnostics:fx.diagnostics.unresolved};
        const identity=actor.root.userData.sourceModelSha256;actor.root.userData.sourceModelSha256='induced identity failure';fx.update(m,r.camera,r.dynamic,r.actors);const identityFailure={remaining:[...fx.instances.values()].filter(i=>i.source.followBone).length,diagnostics:fx.diagnostics.unresolved};actor.root.userData.sourceModelSha256=identity;fx.unresolved.clear();
        return{rejected,restored,identityFailure};
      },{id,dt:CONFIG.dt});
      report.pending=failure;assert.ok(failure.rejected.disposed>0);assert.equal(failure.rejected.remaining,0);assert.ok(failure.rejected.diagnostics.some(x=>x.includes('node missing or ambiguous')));assert.ok(failure.restored.names.some(n=>n===first.prefix));assert.deepEqual(failure.restored.diagnostics,[]);assert.equal(failure.identityFailure.remaining,0);assert.ok(failure.identityFailure.diagnostics.some(x=>x.includes('identity changed')));report.checks.push({name:`${id}: complete attachment rejection/disposal, correct retry and actor identity guard`,...failure});delete report.pending;
    }
    const enemy=await page.evaluate(async({id,dt})=>{
      const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,p=m.player,enemy=m.fighters[3],oldData=enemy.brawler,oldActor=r.actors.get(enemy.id),oldVisibility=oldActor.root.visible;
      const render=r.render;r.render=()=>{};const actor=r.library.combatActor(id);actor.root.position.set(p.x+2,0,p.y);actor.root.rotation.y=Math.PI/2;actor.play('attack');actor.update(.1);r.world.add(actor.root);oldActor.root.visible=false;enemy.brawler=p.brawler;enemy.x=p.x+2;enemy.y=p.y;
      fx.clear();fx.unresolved.clear();m.events.length=m.bullets.length=0;for(const f of m.fighters)f.burst=f.dash=null;
      const actors=new Map(r.actors);actors.set(enemy.id,actor);m.emit('effect',enemy,0,enemy.team,{kind:'attack',name:id,role:id==='draco'?'super':'weapon',trigger:id==='draco'?'UseEffect':'AttackEffect',angle:0,entityId:enemy.id});
      let maxParts=0;for(let i=0;i<8;i++){m.presentationTime+=dt;actor.update(dt);fx.update(m,r.camera,r.dynamic,actors);maxParts=Math.max(maxParts,fx.diagnostics.graphParts);}
      const snapshot={names:[...fx.instances.values()].map(i=>i.name),maxParts,unresolved:fx.diagnostics.unresolved};
      fx.clear();m.events.length=0;enemy.brawler=oldData;actor.stop();actor.root.removeFromParent();oldActor.root.visible=oldVisibility;r.render=render;return snapshot;
    },{id,dt:CONFIG.dt});
    report.pending=enemy;assert.ok(enemy.names.some(n=>n.endsWith('_red')),id);assert.ok(enemy.maxParts>0,id);assert.deepEqual(enemy.unresolved,[]);report.checks.push({name:`${id}: isolated opposing-owner source variant with the actual source GLB`,...enemy});delete report.pending;
    await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');assert.equal(await page.evaluate(()=>window.__brawl.renderer.effectGraphics.diagnostics.instances),0);await context.close();console.log(`PASS ${id}: ${first.maxPixels} changed GPU pixels, ${first.poses.length} bone poses, source enemy variant, cleanup`);
  }
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);await page?.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();}
