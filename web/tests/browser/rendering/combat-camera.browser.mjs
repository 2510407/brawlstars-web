import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/combat-camera',timeout:60000,cssPixelTolerance:.01};
const data=JSON.parse(await readFile('public/assets/game-data.json','utf8'));
const report={status:'running',build:data.build,checks:[],poses:[],errors:[],failures:[],nativeAndroidExecution:'unrun',nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
  page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
  const lobby=await page.evaluate(()=>({fov:window.__brawl.renderer.lobbyCamera.fov,focus:window.__brawl.renderer.combatCamera.diagnostics.focus,aim:window.__brawl.renderer.screenToWorld(100,100)}));
  assert.equal(lobby.fov,20);assert.equal(lobby.focus,null);assert.equal(lobby.aim,null);report.checks.push('Menu retains its separate source perspective and combat aiming is unavailable outside a match');
  await page.evaluate(async()=>{const s=window.__brawl.store;s.value.trophies.shelly=20;s.value.statistics.highestTrophies=20;s.save();const {milestones}=await fetch('/assets/native/trophy_world_common/data.json').then(r=>r.json());for(let i=1;i<=4;i++)await s.claimTrophyReward(milestones,i);});
  for(const mode of ['GemGrab','Showdown','Bounty','BrawlBall']){
    await page.evaluate(mode=>{const {store,ui}=window.__brawl;store.value.mode=mode;store.value.arena=ui.data.maps.find(m=>m.GameModeVariation===mode).Name;},mode);
    await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
    await page.evaluate(()=>{
      const {match:m}=window.__brawl;window.__cameraOriginalStep=m.step;m.step=()=>{};m.time=m.presentationTime=5;
      for(const f of m.fighters)Object.assign(f,{nextThink:Infinity,cooldown:9999,path:[],dash:null,shield:0});
    });
    for(const [width,height]of [[1280,720],[844,390],[390,844],[2560,1080]]){
      await page.setViewportSize({width,height});await page.waitForFunction(([w,h])=>{const c=window.__brawl.renderer.canvas;return c.clientWidth===w&&c.clientHeight===h;},[width,height]);
      const poses=await page.evaluate(()=>{
        const {renderer:r,match:m}=window.__brawl;const result=[],w=r.canvas.clientWidth,h=r.canvas.clientHeight;
        const points=[{x:.5,y:.5},{x:m.grid.width-.5,y:.5},{x:.5,y:m.grid.height-.5},{x:m.grid.width-.5,y:m.grid.height-.5},{x:m.grid.width/2,y:m.grid.height/2}];
        for(const point of points){
          Object.assign(m.player,point,{hp:m.player.maxHp,respawn:0});r.combatCamera.reset();r.render(0,m,null,false,false);
          const p=r.camera.position.clone().set(point.x,0,point.y).project(r.camera),pixel={x:(p.x*.5+.5)*w,y:(-.5*p.y+.5)*h},inverse=r.screenToWorld(pixel.x,pixel.y);
          const label=document.querySelector('[data-fighter-id="0"]'),matrix=new DOMMatrix(label.style.transform);
          result.push({point,pixel,inverse,label:[matrix.e,matrix.f],perspective:r.camera.isPerspectiveCamera,diagnostics:r.combatCamera.diagnostics,worldMatrix:r.camera.matrixWorld.elements});
        }return result;
      });
      for(const p of poses){
        assert.equal(p.perspective,true);assert.equal(p.diagnostics.failure,null);assert.ok(p.pixel.x>0&&p.pixel.x<width&&p.pixel.y>0&&p.pixel.y<height,`${mode} ${width}x${height} ${JSON.stringify(p)}`);
        assert.ok(Math.hypot(p.inverse.x-p.point.x,p.inverse.y-p.point.y)<1e-6);assert.ok(Math.hypot(p.label[0]-p.pixel.x,p.label[1]-p.pixel.y)<CONFIG.cssPixelTolerance,`Label and input must share the current frame matrix: ${JSON.stringify(p)}`);
        assert.ok(p.worldMatrix.every(Number.isFinite));
      }
      report.poses.push({mode,width,height,poses});
      if(width===1280||mode==='GemGrab'&&width===390)await page.screenshot({path:`${CONFIG.output}/${mode}-${width}x${height}.png`});
    }
    await page.setViewportSize({width:1280,height:720});
    const invalid=await page.evaluate(()=>{
      const {renderer:r,match:m}=window.__brawl;const x=m.player.x;m.player.x=NaN;r.render(0,m,null,false,false);
      const rejected={error:r.canvas.dataset.cameraFailure,labelsHidden:r.labelLayer.hidden,aim:r.screenToWorld(500,400),focus:r.combatCamera.diagnostics.focus};
      m.player.x=x;r.render(0,m,null,false,false);return{rejected,recovered:!r.canvas.dataset.cameraFailure&&!r.labelLayer.hidden};
    });assert.match(invalid.rejected.error,/snapshot/);assert.equal(invalid.rejected.labelsHidden,true);assert.equal(invalid.rejected.aim,null);assert.equal(invalid.rejected.focus,null);assert.equal(invalid.recovered,true);
    await page.keyboard.press('Escape');await page.waitForSelector('dialog[open]');const before=await page.evaluate(()=>({focus:window.__brawl.renderer.combatCamera.diagnostics.focus,matrix:window.__brawl.renderer.camera.matrixWorld.elements}));await page.waitForTimeout(120);
    assert.deepEqual(await page.evaluate(()=>({focus:window.__brawl.renderer.combatCamera.diagnostics.focus,matrix:window.__brawl.renderer.camera.matrixWorld.elements})),before);
    await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');assert.equal(await page.evaluate(()=>window.__brawl.renderer.combatCamera.diagnostics.focus),null);
  }
  report.checks.push('Four actual modes: corners and center stay visible at desktop, phone landscape/portrait and ultrawide sizes (80 poses)');
  report.checks.push('Every pose round-trips through screenToWorld and fighter labels use the same current camera matrix');
  report.checks.push('Invalid camera snapshots clear presentation, disable aiming and recover in all four modes');
  report.checks.push('Pause freezes camera matrices and leaving/re-entering resets follow state in all four modes');
  await page.evaluate(()=>{window.__brawl.store.value.mode='GemGrab';window.__brawl.store.value.arena=window.__brawl.ui.data.maps.find(m=>m.GameModeVariation==='GemGrab').Name;});
  await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  const start=await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl;m.time=m.presentationTime=5;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
    for(const f of m.fighters)Object.assign(f,{nextThink:Infinity,cooldown:9999,shield:0,path:[],hp:999999,maxHp:999999,statuses:[]});
    Object.assign(m.player,{x:m.grid.width/2,y:m.grid.height/2,ammo:3,cooldown:0});
    r.combatCamera.reset();return m.player.y;
  });
  await page.keyboard.down('KeyW');await page.waitForTimeout(350);await page.keyboard.up('KeyW');assert.ok(await page.evaluate(()=>window.__brawl.match.player.y)<start);
  const aim=await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl;Object.assign(m.fighters[3],{x:m.player.x+3,y:m.player.y});m.player.cooldown=0;r.combatCamera.reset();r.render(0,m,null,false,false);
    const p=r.camera.position.clone().set(m.fighters[3].x,0,m.fighters[3].y).project(r.camera);return{x:(p.x*.5+.5)*r.canvas.clientWidth,y:(-.5*p.y+.5)*r.canvas.clientHeight,ammo:m.player.ammo};
  });await page.mouse.move(aim.x,aim.y);await page.mouse.down();await page.waitForTimeout(100);await page.mouse.up();assert.ok(await page.evaluate(()=>window.__brawl.match.player.ammo)<aim.ammo);
  const angle=await page.evaluate(()=>window.__brawl.match.player.angle);assert.ok(Math.abs(angle)<.15,`Perspective mouse aim points toward the projected enemy: ${angle}`);report.checks.push('Actual keyboard movement and mouse attack use the perspective ground-plane acquisition');
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({status:report.status,checks:report.checks.length,poses:report.poses.reduce((n,r)=>n+r.poses.length,0),errors:report.errors,failures:report.failures}));}
