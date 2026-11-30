import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/effect-shake',timeout:120000,dt:1/60};
const report={status:'running',checks:[],errors:[],failures:[],scope:'Local browser bots;actual8-Bit input then isolated source FX ownership/loop/camera/failure fixtures. Android comparison unrun.'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
  const context=await browser.newContext({viewport:{width:1280,height:720}});
  await context.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'8bit',mode:'GemGrab',name:'Shake source'})));
  page=await context.newPage();page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
  await page.route('**/assets/effects/manifest.json',async route=>{const response=await route.fetch(),body=await response.json();body.effects.arcade_def_atk.shakeOwn++;await route.fulfill({json:body});},{times:1});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(),/COULD NOT LOAD/);
  const rejected=await page.evaluate(()=>({match:window.__brawl.match,fx:window.__brawl.renderer.effectGraphics.diagnostics}));assert.equal(rejected.match,null);assert.equal(rejected.fx.instances,0);assert.equal(rejected.fx.shake.pending,0);
  report.checks.push({name:'Source shake drift rejects entry before match commit',rejected});
  await page.locator('dialog[open] [data-action=close]').first().click();await page.locator('[data-action=play]').click();await page.waitForFunction(()=>window.__brawl?.match?.time>.7);
  await page.evaluate(()=>{
    const {renderer:r,match:m}=window.__brawl;window.__shakeFrames=[];
    const original=r.render.bind(r);r.render=(...args)=>{original(...args);if(args[1])window.__shakeFrames.push({...r.effectGraphics.diagnostics.shake});};
    for(const f of m.fighters)Object.assign(f,{nextThink:Infinity,cooldown:9999,path:[],burst:null,shield:0});m.player.cooldown=0;
  });
  await page.mouse.click(800,320,{delay:100});await page.waitForFunction(()=>window.__shakeFrames.some(f=>f.triggers>0&&Math.hypot(f.x,f.y)>0));
  const actual=await page.evaluate(()=>({frames:window.__shakeFrames,shots:window.__brawl.match.events.filter(e=>e.type==='shot'&&e.visual?.entityId===0),fx:window.__brawl.renderer.effectGraphics.diagnostics}));
  report.actual=actual;assert.ok(actual.shots.length>0);assert.ok(actual.frames.some(f=>f.samples>0&&Math.hypot(f.x,f.y)>0));assert.deepEqual(actual.fx.unresolved,[]);
  await page.keyboard.press('Escape');await page.waitForSelector('dialog[open]');
  const paused=await page.evaluate(()=>({shake:window.__brawl.renderer.effectGraphics.diagnostics.shake,matrix:window.__brawl.renderer.camera.matrixWorld.elements}));await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(()=>({shake:window.__brawl.renderer.effectGraphics.diagnostics.shake,matrix:window.__brawl.renderer.camera.matrixWorld.elements})),paused);
  report.checks.push({name:'Actual8-Bit mouse attack produces source pulses;pause holds state and camera',actual,paused});
  await page.locator('[data-action=resume]').click();
  const fixtures=await page.evaluate(dt=>{
    const {renderer:r,match:m}=window.__brawl,fx=r.effectGraphics;m.step=()=>{};m.time=m.presentationTime=5;m.events.length=m.bullets.length=m.areas.length=m.pickups.length=0;
    for(const f of m.fighters)Object.assign(f,{hp:10000,maxHp:10000,shield:0,statuses:[],burst:null,dash:null});
    Object.assign(m.player,{x:m.grid.width/2,y:m.grid.height/2});fx.clear();r.combatCamera.reset();r.render(0,m,null,false,false);
    const start=(own,loop=false)=>fx.start('arcade_def_atk',m.presentationTime,r.actors.get(0).root.position,0,true,{kind:'fighter',id:0},0,loop,own);
    start(false);r.render(dt,m,null,false,false);const ally=fx.diagnostics.shake;fx.clear();
    start(true,true);r.render(dt,m,null,false,false);const queued=fx.diagnostics.shake;r.render(dt,m,null,false,false);const first=fx.diagnostics.shake;
    const p=r.actors.get(0).root.position.clone().project(r.camera),pixel={x:(p.x*.5+.5)*r.canvas.clientWidth,y:(-.5*p.y+.5)*r.canvas.clientHeight},inverse=r.screenToWorld(pixel.x,pixel.y);
    const matrix=new DOMMatrix(document.querySelector('[data-fighter-id="0"]').style.transform),label=[matrix.e,matrix.f];
    const gl=r.renderer.getContext(),pixels=()=>{r.renderer.render(r.arena,r.camera);const data=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,data);return data;};
    const shaken=pixels();fx.resetShake();r.render(0,m,null,false,false);const still=pixels();let changed=0;for(let i=0;i<still.length;i+=4)if(still[i]!==shaken[i]||still[i+1]!==shaken[i+1]||still[i+2]!==shaken[i+2])changed++;
    fx.clear();start(true,true);const steps=[];for(let i=0;i<30;i++){m.presentationTime+=dt;r.render(dt,m,null,false,false);steps.push(fx.diagnostics.shake);}
    const loop={steps,instances:fx.diagnostics.instances};
    fx.clear();const source=fx.manifest.effects.arcade_def_atk;
    fx.manifest.effects.__nestedShakeFixture={...source,shakeOwn:0,shakeOthers:0,components:[{type:'Effect',effect:'arcade_def_atk',delay:0}]};
    fx.start('__nestedShakeFixture',m.presentationTime,r.actors.get(0).root.position,0,true,{kind:'fighter',id:0},0,false,true);r.render(dt,m,null,false,false);
    const nested={pending:fx.diagnostics.shake.pending,children:[...fx.instances.values()].filter(i=>i.depth===1).map(i=>({own:i.own,name:i.name}))};delete fx.manifest.effects.__nestedShakeFixture;
    fx.clear();start(true);const saved=source.shakeOwn;source.shakeOwn=NaN;r.render(dt,m,null,false,false);const drift={instances:fx.diagnostics.instances,pending:fx.diagnostics.shake.pending,errors:[...fx.unresolved]};source.shakeOwn=saved;fx.unresolved.clear();
    fx.clear();start(true);r.render(dt,m,null,false,false);m.player.x=NaN;r.render(dt,m,null,false,false);const failed={shake:fx.diagnostics.shake,camera:r.canvas.dataset.cameraFailure,aim:r.screenToWorld(500,300),labelsHidden:r.labelLayer.hidden};m.player.x=m.grid.width/2;r.render(0,m,null,false,false);const recovered=!r.canvas.dataset.cameraFailure&&!r.labelLayer.hidden;
    return{ally,queued,first,pixel,inverse,label,point:{x:m.player.x,y:m.player.y},gpu:{changed,error:gl.getError()},loop,nested,drift,failed,recovered};
  },CONFIG.dt);
  assert.equal(fixtures.ally.pending,0);assert.equal(fixtures.ally.triggers,0);assert.equal(fixtures.queued.pending,Math.fround(.1));assert.equal(fixtures.first.triggers,1);assert.ok(Math.hypot(fixtures.first.x,fixtures.first.y)>0);
  assert.ok(Math.hypot(fixtures.pixel.x-fixtures.label[0],fixtures.pixel.y-fixtures.label[1])<.002);assert.ok(Math.hypot(fixtures.inverse.x-fixtures.point.x,fixtures.inverse.y-fixtures.point.y)<1e-6);assert.ok(fixtures.gpu.changed>100);assert.equal(fixtures.gpu.error,0);
  assert.equal(fixtures.loop.steps.at(-1).triggers,1);assert.equal(fixtures.loop.steps.at(-1).remaining,0);assert.equal(fixtures.loop.steps.at(-1).x,0);assert.equal(fixtures.loop.steps.at(-1).y,0);assert.ok(fixtures.loop.instances>0);
  assert.equal(fixtures.nested.pending,Math.fround(.1));assert.ok(fixtures.nested.children.some(i=>i.own&&i.name==='arcade_def_atk'));
  assert.equal(fixtures.drift.instances,0);assert.equal(fixtures.drift.pending,0);assert.ok(fixtures.drift.errors.some(e=>e.includes('shake snapshot rejected')));
  assert.equal(fixtures.failed.shake.remaining,0);assert.equal(fixtures.failed.shake.pending,0);assert.equal(fixtures.failed.aim,null);assert.equal(fixtures.failed.labelsHidden,true);assert.equal(fixtures.recovered,true);
  report.checks.push({name:'Local actor differs from ally;one pulse per looping instance;GPU,labels and pointer share shaken matrix;camera failure clears and recovers',fixtures});
  await page.screenshot({path:`${CONFIG.output}/combat.png`});await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  const exit=await page.evaluate(()=>window.__brawl.renderer.effectGraphics.diagnostics);assert.equal(exit.instances,0);assert.deepEqual(exit.shake,{remaining:0,x:0,y:0,samples:0,triggers:0,failure:null,pending:0});report.checks.push({name:'Leaving disposes instances and all shake state',exit});
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors,failures:report.failures}));}
