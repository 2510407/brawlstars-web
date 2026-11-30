import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/fighter-floor',timeout:60000};
const manifest=JSON.parse(await readFile('public/assets/fighter-floor/manifest.json','utf8'));
const graphEntry=manifest.graphs['sc/ui.sc'],graph=JSON.parse(await readFile('public'+graphEntry.path,'utf8'));
const report={status:'running',build:manifest.build,checks:[],injected:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});
const browser=await chromium.launch({headless:true});let page;
try{
  page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400&&!(r.status()===503&&r.url().endsWith(graphEntry.path)))report.failures.push(`${r.status()} ${r.url()}`);});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
  await page.route('**'+graphEntry.path,route=>route.fulfill({status:503,body:'Injected floor graph failure'}),{times:1});
  await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(),/HTTP 503/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.injected.push('Floor graph HTTP 503 prevents match entry');await page.locator('dialog[open] [data-action=close]').first().click();
  await page.route('**'+graph.textures[0].path,async route=>{const response=await route.fetch(),body=await response.body();body[body.length-1]^=1;await route.fulfill({response,body});},{times:1});
  await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(),/identity changed/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.injected.push('Changed floor PNG SHA-256 prevents match entry');await page.locator('dialog[open] [data-action=close]').first().click();
  await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  const actual=await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl;m.step=()=>{};m.time=m.presentationTime=5;
    m.bullets.length=m.areas.length=m.pickups.length=m.events.length=0;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
    m.fighters.forEach((f,i)=>Object.assign(f,{x:m.grid.width/2+(i%3-1)*3,y:m.grid.height/2+(i<3?3:-2),superCharge:0,hp:f.maxHp,respawn:0,shield:0,dash:null}));
    r.combatCamera.reset();r.render(0,m,null,false,false);
    return{diagnostics:r.fighterFloorGraphics.diagnostics,names:r.world.children.filter(n=>n.name.startsWith('source-fighter-floor:')).map(n=>n.name),oldRingMap:r.actorRings!==undefined};
  });assert.equal(actual.oldRingMap,false);assert.equal(actual.names.length,6);assert.equal(actual.diagnostics.instances.filter(i=>i.role==='self').length,1);assert.equal(actual.diagnostics.instances.filter(i=>i.role==='ally').length,2);assert.equal(actual.diagnostics.instances.filter(i=>i.role==='enemy').length,3);assert.ok(actual.diagnostics.instances.every(i=>i.visible&&!i.failure));
  await page.screenshot({path:`${CONFIG.output}/base-roles.png`});report.checks.push({name:'Actual match uses six original ground badges with self/ally/enemy roles and no generic fighter-ring map',actual});
  const states=await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl,g=r.fighterFloorGraphics,out=[];m.player.superCharge=1;
    for(const [aim,dt]of [[false,0],[false,.3],[false,2],[false,20],[true,0],[true,.3],[false,0]]){
      g.update(m.player,true,aim,dt,r.camera);const i=g.instances.get(m.player.id);
      out.push({aim,phase:i.phase,elapsed:i.elapsed,parts:JSON.parse(JSON.stringify(i.pulse?.lastParts)),position:i.root.position.toArray(),rotation:i.base.root.rotation.toArray().slice(0,3)});
    }m.player.superCharge=0;g.update(m.player,true,false,0,r.camera);out.push({phase:g.diagnostics.instances[0].phase});return out;
  });assert.deepEqual(states.map(s=>s.phase),['ready','ready','ready','ready','aim','aim','ready','base']);assert.notDeepEqual(states[0].parts,states[1].parts);assert.deepEqual(states[2].parts,states[3].parts);assert.ok(states.slice(0,7).every(s=>Math.abs(s.rotation[0]+Math.PI/2)<1e-10));report.checks.push({name:'Separate source Super-ready/aim animations restart, advance once and hold the final pose; discharge removes them',phases:states.map(s=>s.phase)});
  await page.evaluate(()=>{window.__brawl.match.player.superCharge=1;});
  await page.keyboard.press('KeyE');await page.waitForFunction(()=>window.__brawl.renderer.fighterFloorGraphics.diagnostics.instances[0].phase==='aim');
  await page.screenshot({path:`${CONFIG.output}/keyboard-super-aim.png`});
  await page.keyboard.press('Escape');await page.waitForTimeout(50);
  const paused=await page.evaluate(()=>window.__brawl.renderer.fighterFloorGraphics.diagnostics.instances[0].elapsed);await page.waitForTimeout(150);
  assert.equal(await page.evaluate(()=>window.__brawl.renderer.fighterFloorGraphics.diagnostics.instances[0].elapsed),paused);await page.locator('[data-action=resume]').click();report.checks.push('Actual Super key arms the source aim ring; pause freezes its presentation clock');
  const recovery=await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl,g=r.fighterFloorGraphics,f=m.player,x=f.x;f.x=NaN;
    const valid=g.update(f,true,false,.1,r.camera),rejected=g.diagnostics.instances[0];f.x=x;
    g.update(f,true,false,0,r.camera);const recovered=g.diagnostics.instances[0];
    f.hp=0;g.update(f,true,false,0,r.camera);const dead=g.diagnostics.instances[0];f.hp=f.maxHp;g.update(f,false,false,0,r.camera);const hidden=g.diagnostics.instances[0];g.update(f,true,false,0,r.camera);return{valid,rejected,recovered,dead,hidden,respawn:g.diagnostics.instances[0]};
  });assert.equal(recovery.valid,false);assert.equal(recovery.rejected.visible,false);assert.match(recovery.rejected.failure,/snapshot/);assert.equal(recovery.recovered.failure,null);assert.equal(recovery.dead.visible,false);assert.equal(recovery.hidden.visible,false);assert.equal(recovery.respawn.visible,true);report.checks.push({name:'Invalid snapshots, death and invisibility hide the whole floor instance; recovery and respawn restart source state',recovery});
  for(const viewport of [{width:844,height:390},{width:390,height:844},{width:1280,height:720}]){
    await page.setViewportSize(viewport);await page.waitForTimeout(100);assert.ok(await page.evaluate(()=>window.__brawl.renderer.fighterFloorGraphics.diagnostics.instances.every(i=>!i.failure)));await page.screenshot({path:`${CONFIG.output}/viewport-${viewport.width}x${viewport.height}.png`});
  }report.checks.push('Source ground geometry remains valid through landscape, portrait and desktop camera changes');
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  assert.equal(await page.evaluate(()=>window.__brawl.renderer.fighterFloorGraphics.diagnostics.instances.length),0);
  const modes=[];
  for(const mode of ['Bounty','Showdown']){
    await page.evaluate(mode=>{const {store,ui}=window.__brawl;store.value.mode=mode;store.value.arena=ui.data.maps.find(m=>m.GameModeVariation===mode).Name;},mode);
    await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
    const d=await page.evaluate(()=>window.__brawl.renderer.fighterFloorGraphics.diagnostics);assert.equal(d.instances.length,mode==='Showdown'?10:6);if(mode==='Showdown')assert.equal(d.instances.filter(i=>i.role==='ally').length,0);modes.push({mode,instances:d.instances.length});
    await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  }report.checks.push({name:'Bounty and ten-player Showdown select source roles and dispose every instance on exit',modes});
  const disposed=await page.evaluate(()=>{
    const g=window.__brawl.renderer.fighterFloorGraphics,counts={geometry:0,texture:0},expected={geometry:g.library.geometries.size,texture:g.textures.length};
    for(const geometry of g.library.geometries.values())geometry.addEventListener('dispose',()=>counts.geometry++);
    for(const texture of g.textures)texture.addEventListener('dispose',()=>counts.texture++);
    g.release();return{...g.diagnostics,counts,expected};
  });assert.equal(disposed.prepared,false);assert.equal(disposed.textures,0);assert.equal(disposed.instances.length,0);assert.deepEqual(disposed.counts,disposed.expected);assert.ok(disposed.counts.geometry>0&&disposed.counts.texture>0);
  let release,entered;const gate=new Promise(r=>release=r),pending=new Promise(r=>entered=r);
  await page.route('**'+graphEntry.path,async route=>{entered();await gate;await route.continue();},{times:1});
  await page.evaluate(()=>{const {renderer:r,ui}=window.__brawl;window.__lateFloor=r.fighterFloorGraphics.ensure(ui.data).then(()=>null,e=>e.message);});
  await pending;await page.evaluate(()=>window.__brawl.renderer.fighterFloorGraphics.release());release();
  const late=await page.evaluate(async()=>({error:await window.__lateFloor,state:window.__brawl.renderer.fighterFloorGraphics.diagnostics}));assert.match(late.error,/cancelled/);assert.equal(late.state.prepared,false);assert.equal(late.state.textures,0);
  await page.evaluate(()=>window.__brawl.renderer.fighterFloorGraphics.ensure(window.__brawl.ui.data));assert.equal(await page.evaluate(()=>window.__brawl.renderer.fighterFloorGraphics.diagnostics.prepared),true);report.checks.push({name:'Release disposes geometry/textures; delayed acquisition cannot commit; a fresh retry prepares successfully',disposed,late});
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({status:report.status,checks:report.checks.length,injected:report.injected.length,errors:report.errors,failures:report.failures}));}
