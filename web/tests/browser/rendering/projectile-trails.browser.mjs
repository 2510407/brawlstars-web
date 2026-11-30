import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/projectile-trails',timeout:60000,ticks:15};
const fixture=JSON.parse(await readFile('../research/native/projectile-special/native-fixtures.json','utf8'));
const manifest=JSON.parse(await readFile('public/assets/effects/manifest.json','utf8'));
const report={status:'running',build:fixture.build,scope:'Actual local shots receive explicitly supplied presentation words before their first rendered frame. Gadget activation/consumption and Piper talent trigger are not simulated by this test.',checks:[],cases:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
  page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
  page.on('console',m=>{if(m.type()==='error'&&/WebGL|shader|THREE/.test(m.text()))report.errors.push(m.text());});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl;window.__trailStep=m.step.bind(m);m.step=()=>{};window.__trailRender=r.render.bind(r);r.render=()=>{};
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
  });
  for(const id of ['pearl','piper'])for(const state of [0,1,2])for(const friendly of [true,false]){
    const actual=await page.evaluate(async({id,state,friendly,ticks})=>{
      const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,data=await(await fetch('/assets/game-data.json')).json();
      fx.clear();fx.unresolved.clear();m.time=m.presentationTime=5;m.bullets.length=m.events.length=m.areas.length=m.pets.length=m.pickups.length=0;
      for(const f of m.fighters)Object.assign(f,{x:2,y:2,hp:1e6,maxHp:1e6,cooldown:9999,nextThink:Infinity,path:[],shield:0,statuses:[],burst:null,dash:null,lastCombat:5});
      Object.assign(m.player,{x:m.grid.width/2,y:m.grid.height/2+3});
      r.combatCamera.reset();
      const f=friendly?m.player:m.fighters[3];Object.assign(f,{x:m.player.x+(friendly?0:2),y:m.player.y,brawler:data.roster.find(b=>b.id===id),cooldown:0,ammo:3});
      await fx.ensure(m,data);if(!m.attack(f,{x:f.x,y:f.y-10},false))throw new Error('Attack rejected');
      window.__trailStep(1/60);for(const fighter of m.fighters){fighter.burst=null;fighter.cooldown=9999;}
      const b=m.bullets.find(b=>b.owner===f.id);if(!b)throw new Error('Actual attack emitted no bullet');m.bullets.splice(0,m.bullets.length,b);
      const defaultState=b.specialTrailState;b.specialTrailState=state;
      const dispatched=[],start=fx.start;
      fx.start=function(...args){const result=start.apply(this,args);if(args[5]?.kind==='projectile'&&args[5].id===b.id)dispatched.push({name:args[0],id:result});return result;};
      try{window.__trailRender(0,m,null,false,false);}finally{fx.start=start;}
      const keys=[...fx.anchors.keys()].filter(k=>k.startsWith(`projectile:${b.id}`)),instances=keys.map(k=>fx.instances.get(fx.anchors.get(k))).filter(Boolean);
      const initial=instances.map(i=>({name:i.name,friendly:i.friendly,born:i.born,anchor:i.anchor})),names=[];let count=0;
      const owned=new Set();let disposed=0;
      const own=()=>{for(const i of instances)for(const e of i.emitters)for(const d of e.displays.values())for(const mesh of d.meshes.values())if(!owned.has(mesh.material)){owned.add(mesh.material);mesh.material.addEventListener('dispose',()=>disposed++);}};
      for(let t=0;t<ticks;t++){window.__trailStep(1/60);window.__trailRender(0,m,null,false,false);own();}
      for(const i of instances)for(const e of i.emitters){names.push(e.component.emitter.split(' | ')[0]);count+=e.displays.size;}
      const gl=r.renderer.getContext(),pixels=()=>{r.renderer.render(r.arena,r.camera);const p=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;};
      const special=instances.find(i=>i.name.includes('_special')||i.name.includes('cooker_def_atk_trail_'));
      if(special)special.root.visible=false;const hidden=pixels();if(special)special.root.visible=true;const shown=pixels();let changedPixels=0;
      for(let n=0;n<shown.length;n+=4)if(shown[n]!==hidden[n]||shown[n+1]!==hidden[n+1]||shown[n+2]!==hidden[n+2]||shown[n+3]!==hidden[n+3])changedPixels++;
      const capture=special&&friendly?r.canvas.toDataURL('image/png'):null;
      const anchorIds=keys.map(k=>fx.anchors.get(k));b.specialTrailState=state===1?2:1;window.__trailRender(0,m,null,false,false);
      const latched=keys.every((k,n)=>fx.anchors.get(k)===anchorIds[n])&&[...fx.anchors.keys()].filter(k=>k.startsWith(`projectile:${b.id}`)).length===keys.length;
      const tracked=instances.filter(i=>fx.instances.has(i.id));m.bullets.length=0;fx.update(m,r.camera,r.dynamic);
      const stopped=tracked.every(i=>i.stoppedAt===m.presentationTime),remainingAnchors=[...fx.anchors.keys()].filter(k=>k.startsWith(`projectile:${b.id}`));
      for(let t=0;t<12;t++){m.presentationTime+=.5;fx.update(m,r.camera,r.dynamic);own();}
      const diagnostics=fx.diagnostics,drained=instances.every(i=>!fx.instances.has(i.id));fx.clear();
      return {id,state,friendly,defaultState,dispatched,keys,initial,names,count,changedPixels,capture,latched,stopped,remainingAnchors,drained,materials:owned.size,disposed,diagnostics,glError:gl.getError()};
    },{id,state,friendly,ticks:CONFIG.ticks});
    if(actual.capture){const path=`${CONFIG.output}/${id}-${state}-ally.png`;await writeFile(path,Buffer.from(actual.capture.split(',')[1],'base64'));actual.capture=path;}
    report.pending=actual;assert.equal(actual.defaultState,0);assert.ok(actual.latched&&actual.stopped&&actual.drained);assert.equal(actual.remainingAnchors.length,0);assert.equal(actual.glError,0);assert.equal(actual.disposed,actual.materials);
    const source=fixture.selections.find(s=>s.state===state&&s.row.SpecialTrailEffect===(id==='pearl'?'cooker_def_atk_trail_fire':'sniper_trail_special')).created;
    assert.deepEqual(actual.dispatched.map(i=>i.name),source);assert.ok(actual.initial.every(i=>i.friendly===friendly));
    assert.deepEqual(actual.initial.map(i=>i.name),source.filter(n=>n!=='dummy_effect').map(n=>!friendly&&manifest.effects[n].enemy?manifest.effects[n].enemy.split(' | ')[0]:n));
    if(source.length===2){assert.ok(actual.changedPixels>0,`${id}/${state}/${friendly}: no special framebuffer contribution`);assert.ok(actual.count>0&&actual.materials>0);}
    else assert.equal(actual.changedPixels,0);
    assert.ok(!actual.diagnostics.unresolved.some(v=>/trail snapshot rejected|source missing|snapshot rejected/.test(v)),JSON.stringify(actual.diagnostics));
    report.cases.push(actual);delete report.pending;console.log(`PASS ${id}/${state}/${friendly?'ally':'enemy'}: ${actual.changedPixels} special pixels; latch/stop/drain/disposal`);
  }
  const failures=await page.evaluate(async()=>{
    const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,data=await(await fetch('/assets/game-data.json')).json(),results=[];
    const shot=()=>{
      fx.clear();fx.unresolved.clear();m.bullets.length=m.events.length=0;m.time=m.presentationTime=5;
      for(const f of m.fighters)Object.assign(f,{burst:null,cooldown:9999,nextThink:Infinity});
      Object.assign(m.player,{brawler:data.roster.find(b=>b.id==='pearl'),cooldown:0,ammo:3});m.attack(m.player,{x:m.player.x,y:m.player.y-10},false);window.__trailStep(1/60);m.player.burst=null;
      const b=m.bullets[0];m.bullets.splice(0,m.bullets.length,b);b.specialTrailState=1;return b;
    };
    let b=shot();window.__trailRender(0,m,null,false,false);for(let i=0;i<4;i++){window.__trailStep(1/60);window.__trailRender(0,m,null,false,false);}
    const resources=[];let disposed=0;for(const i of fx.instances.values())if(i.anchor?.id===b.id)for(const e of i.emitters)for(const d of e.displays.values())for(const mesh of d.meshes.values())if(!resources.includes(mesh.material)){resources.push(mesh.material);mesh.material.addEventListener('dispose',()=>disposed++);}
    b.specialTrailState=NaN;fx.update(m,r.camera,r.dynamic);results.push({name:'invalid-word',anchors:[...fx.anchors.keys()].filter(k=>k.startsWith(`projectile:${b.id}`)),instances:[...fx.instances.values()].filter(i=>i.anchor?.id===b.id).length,resources:resources.length,disposed,reasons:fx.diagnostics.unresolved});
    b.specialTrailState=2;fx.update(m,r.camera,r.dynamic);results.push({name:'recover-whole-snapshot',names:[...fx.instances.values()].filter(i=>i.anchor?.id===b.id).map(i=>i.name),keys:[...fx.anchors.keys()].filter(k=>k.startsWith(`projectile:${b.id}`))});
    b=shot();const row=fx.manifest.projectiles[b.source.Name],name=row.SpecialTrailEffect,saved=fx.manifest.effects[name];delete fx.manifest.effects[name];
    try{fx.update(m,r.camera,r.dynamic);results.push({name:'missing-special-resource',instances:[...fx.instances.values()].filter(i=>i.anchor?.id===b.id).length,reasons:fx.diagnostics.unresolved});}finally{fx.manifest.effects[name]=saved;}
    fx.clear();return results;
  });
  report.pendingFailures=failures;assert.equal(failures[0].instances,0);assert.equal(failures[0].anchors.length,0);assert.ok(failures[0].resources>0);assert.equal(failures[0].disposed,failures[0].resources);assert.ok(failures[0].reasons.some(s=>s.includes('Invalid projectile trail state word')));
  assert.deepEqual(failures[1].names,['cooker_def_atk_trail_heal']);assert.equal(failures[1].keys.length,2);assert.equal(failures[2].instances,0);assert.ok(failures[2].reasons.some(s=>s.includes('Projectile trail source missing')));
  report.checks.push({name:'Invalid live word discards both instances/materials; complete valid snapshot recovers; absent special resource prevents partial normal creation',failures});delete report.pendingFailures;
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();}
