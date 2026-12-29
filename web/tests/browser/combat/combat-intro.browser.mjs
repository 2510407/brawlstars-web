import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/combat-intro',timeout:60000};
const source=JSON.parse(await readFile('public/assets/native/combat_intro/data.json','utf8'));
const game=JSON.parse(await readFile('public/assets/game-data.json','utf8'));
const audio=JSON.parse(await readFile('public/assets/audio/native/manifest.json','utf8'));
const report={status:'running',build:source.build,checks:[],cases:[],errors:[],failures:[],injected:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
  page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400&&!(r.status()===503&&r.url().endsWith('/combat_intro/ui.json')))report.failures.push(`${r.status()} ${r.url()}`);});
  page.on('console',m=>{if(m.type()==='error'&&/WebGL|shader|THREE/.test(m.text()))report.errors.push(m.text());});
  await page.addInitScript(()=>{window.__introMedia=[];const ids=new WeakMap();let next=0;const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(!ids.has(this))ids.set(this,++next);window.__introMedia.push({id:ids.get(this),src:this.getAttribute('src'),at:performance.now(),time:this.currentTime});return play.call(this);};});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
  await page.evaluate(()=>window.__brawl.store.value.selected='nita');
  await page.locator('[data-action=play]').click();await page.waitForSelector('.native-battle-intro');
  assert.equal(await page.locator('.match-screen').count(),0);
  const initial=await page.evaluate(()=>({time:window.__brawl.match.time,positions:window.__brawl.match.fighters.map(f=>[f.x,f.y]),intro:window.__brawl.ui.combatIntro.diagnostics}));
  assert.equal(initial.time,0);assert.equal(initial.intro.actors.length,6);
  await page.screenshot({path:`${CONFIG.output}/opening.png`});
  await page.keyboard.down('KeyW');
  await page.waitForFunction(()=>window.__brawl.ui.combatIntro?.clock.snapshot.frame>=180);
  await page.keyboard.up('KeyW');
  const cards=await page.evaluate(()=>{
    const {ui,match:m}=window.__brawl;return {time:m.time,positions:m.fighters.map(f=>[f.x,f.y]),intro:ui.combatIntro.diagnostics,
      canvases:[...document.querySelectorAll('[data-intro-actor]')].map(canvas=>{const ctx=canvas.getContext('2d'),p=ctx.getImageData(0,0,canvas.width,canvas.height).data;let pixels=0;for(let i=3;i<p.length;i+=4)if(p[i])pixels++;return {key:canvas.dataset.introActor,width:canvas.width,height:canvas.height,pixels};})};
  });report.pending=cards;
  assert.equal(cards.time,0);assert.deepEqual(cards.positions,initial.positions);assert.equal(cards.canvases.length,6);assert.ok(cards.canvases.every(c=>c.pixels>0));
  await page.screenshot({path:`${CONFIG.output}/team-cards.png`});
  // Check real DOM identity, not just the count of generated canvases.
  await page.evaluate(()=>{window.__stableIntroCards=[...document.querySelectorAll('[data-intro-actor]')];window.__stableIntroRoster=document.querySelector('.intro-stable-roster');});
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(()=>window.__stableIntroRoster===document.querySelector('.intro-stable-roster')&&window.__stableIntroCards.every((canvas,i)=>canvas===document.querySelectorAll('[data-intro-actor]')[i])&&!document.querySelector('.native-battle-intro svg, .native-battle-intro foreignObject')),true);
  await page.keyboard.press('Escape');await page.waitForSelector('dialog[open]');
  const paused=await page.evaluate(()=>window.__brawl.ui.combatIntro.clock.snapshot);await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(()=>window.__brawl.ui.combatIntro.clock.snapshot),paused);
  await page.locator('[data-action=resume]').click();
  await page.waitForFunction(()=>window.__brawl.ui.combatIntro?.clock.snapshot.nameWindow);
  await page.mouse.click(640,360);assert.equal(await page.locator('.native-battle-intro').getAttribute('data-names'),'brawler');
  await page.mouse.click(640,360);assert.equal(await page.locator('.native-battle-intro').getAttribute('data-names'),'player');
  await page.waitForFunction(()=>window.__brawl.ui.combatIntro?.clock.snapshot.frame>=487);
  const brawl=await page.evaluate(()=>({frame:window.__brawl.ui.combatIntro.clock.snapshot.frame,phase:document.querySelector('.native-battle-intro').dataset.introPhase,status:document.querySelector('.intro-stable-status').textContent}));
  assert.equal(brawl.phase,'start');assert.equal(brawl.status,'GO');await page.screenshot({path:`${CONFIG.output}/brawl.png`});
  await page.waitForSelector('.match-screen');
  const completed=await page.evaluate(()=>({time:window.__brawl.match.time,intro:window.__brawl.ui.combatIntro,presented:window.__brawl.match.introPresented,actors:window.__brawl.renderer.introActors.diagnostics,media:window.__introMedia,banner:document.querySelector('#match-banner')?.getAttribute('data-state')}));
  assert.ok(completed.presented);assert.equal(completed.intro,null);assert.equal(completed.actors.actors,0);assert.ok(completed.time<1);
  assert.equal(completed.banner,'hidden');
  for(const name of ['Brawl_intro','Brawler_intro','Slugfest_go'])assert.equal(new Set(completed.media.filter(m=>m.src===audio.sounds[name].path).map(m=>m.id)).size,1,name);
  await page.screenshot({path:`${CONFIG.output}/combat.png`});
  report.cases.push({mode:'GemGrab',initial,cards,brawl,completed});delete report.pending;
  report.checks.push('Actual play route runs full introduction, six source model surfaces, stationary simulation/input, pause/resume, name switch, native sound cues and single combat handoff');
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  assert.equal(await page.evaluate(()=>window.__brawl.renderer.introActors.diagnostics.actors),0);
  await page.evaluate(async()=>{
    const store=window.__brawl.store;store.value.trophies.shelly=20;store.value.statistics.highestTrophies=20;store.save();
    const {milestones}=await fetch('/assets/native/trophy_world_common/data.json').then(r=>r.json());for(let i=1;i<=4;i++)await store.claimTrophyReward(milestones,i);
  });
  for(const mode of ['Bounty','BrawlBall','Showdown']){
    const map=game.maps.find(m=>m.GameModeVariation===mode);
    await page.evaluate(map=>{window.__brawl.store.value.mode=map.GameModeVariation;window.__brawl.store.value.arena=map.Name;},map);
    if(mode==='Showdown')await page.setViewportSize({width:844,height:390});
    await page.locator('[data-action=play]').click();await page.waitForSelector('.native-battle-intro');
    await page.waitForFunction(()=>window.__brawl.ui.combatIntro?.clock.snapshot.frame>=210);
    const stage=await page.evaluate(()=>({time:window.__brawl.match.time,intro:window.__brawl.ui.combatIntro.diagnostics,
      canvases:[...document.querySelectorAll('[data-intro-actor]')].map(c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let pixels=0;for(let i=3;i<p.length;i+=4)if(p[i])pixels++;return {key:c.dataset.introActor,pixels};})}));
    report.pending={mode,stage};assert.equal(stage.time,0);assert.equal(stage.intro.actors.length,mode==='Showdown'?10:6);assert.equal(stage.canvases.length,stage.intro.actors.length);assert.ok(stage.canvases.every(c=>c.pixels>0));
    await page.screenshot({path:`${CONFIG.output}/${mode}-cards.png`});await page.waitForSelector('.match-screen');
    assert.ok(await page.evaluate(()=>window.__brawl.match.introPresented));assert.equal(await page.locator('.native-battle-intro').count(),0);assert.equal(await page.evaluate(()=>window.__brawl.renderer.introActors.diagnostics.actors),0);
    report.cases.push({mode,stage});delete report.pending;
    await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  }
  report.checks.push('All four current source modes run their full route; Showdown uses all ten original slots at844x390');
  await page.setViewportSize({width:1280,height:720});await page.reload();await page.waitForSelector('.native-home');
  await page.route('**/combat_intro/ui.json',route=>route.fulfill({status:503,body:'Injected introduction graph failure'}),{times:1});
  await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');assert.match(await page.locator('dialog[open]').textContent(),/HTTP 503/);
  assert.equal(await page.evaluate(()=>window.__brawl.match),null);assert.equal(await page.evaluate(()=>window.__brawl.renderer.introActors.diagnostics.actors),0);report.injected.push('Intro graph503 rejects entry');
  await page.locator('dialog[open] [data-action=close]').first().click();await page.locator('[data-action=play]').click();await page.waitForSelector('.native-battle-intro');
  await page.waitForFunction(()=>window.__brawl.ui.combatIntro?.clock.snapshot.frame>=200);
  const tracked=await page.evaluate(()=>{
    const actors=window.__brawl.renderer.introActors,materials=new Set();actors.scene.traverse(o=>{if(o.material)for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);});
    window.__introDisposals=0;materials.forEach(m=>m.addEventListener('dispose',()=>window.__introDisposals++));return materials.size;
  });
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  const cleared=await page.evaluate(()=>({match:window.__brawl.match,view:window.__brawl.ui.combatIntro,actors:window.__brawl.renderer.introActors.diagnostics,disposed:window.__introDisposals}));
  assert.equal(cleared.match,null);assert.equal(cleared.view,null);assert.equal(cleared.actors.actors,0);assert.ok(tracked>0);assert.equal(cleared.disposed,tracked);
  report.checks.push({name:'Failed acquisition retries, then mid-intro exit stops all actors and disposes their owned materials',tracked,cleared});
  await page.reload();await page.waitForSelector('.native-home');
  const sprite=Object.keys(source.sprites)[0];await page.route('**'+sprite,async route=>{const response=await route.fetch(),body=await response.body();body[body.length-1]^=1;await route.fulfill({response,body});},{times:1});
  await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');assert.match(await page.locator('dialog[open]').textContent(),/identity changed/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);report.injected.push('Intro raster SHA corruption rejects entry');
  await page.locator('dialog[open] [data-action=close]').first().click();await page.locator('[data-action=play]').click();await page.waitForSelector('.native-battle-intro');await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  report.checks.push('Changed raster SHA rejects acquisition and a fresh retry succeeds without publishing a partial intro');
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';console.log(JSON.stringify({status:report.status,checks:report.checks.length,cases:report.cases.length}));
}catch(error){report.status='failed';report.error=String(error.stack??error);throw error;}
finally{if(page)await page.screenshot({path:`${CONFIG.output}/last-state.png`}).catch(()=>{});await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();}
