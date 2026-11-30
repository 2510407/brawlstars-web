import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/combat-hud',timeout:60000};
const data=JSON.parse(await readFile('public/assets/native/combat_hud/data.json','utf8'));
const portraits=JSON.parse(await readFile('public/assets/native/combat_portraits/data.json','utf8'));
const report={status:'running',build:data.build,checks:[],injected:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});
const browser=await chromium.launch({headless:true});let page;
const clock='ingame_hud_top/countdown_cont/countdown_text';
try {
  page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',error=>report.errors.push(error.message));
  page.on('response',r=>{if(r.status()>=400&&!(r.status()===503&&r.url().endsWith('/combat_hud/ui.json')))report.failures.push(`${r.status()} ${r.url()}`);});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
  await page.route('**/combat_hud/ui.json',route=>route.fulfill({status:503,body:'Injected HUD graph failure'}),{times:1});
  await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(),/HTTP 503/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.injected.push('HUD graph HTTP 503 prevents match entry');await page.locator('dialog[open] [data-action=close]').first().click();
  const sprite=Object.keys(portraits.sprites)[0];
  await page.route('**'+sprite,async route=>{const response=await route.fetch(),body=await response.body();body[body.length-1]^=1;await route.fulfill({response,body});},{times:1});
  await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(),/identity changed/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.injected.push('Changed portrait raster SHA-256 prevents match entry');await page.locator('dialog[open] [data-action=close]').first().click();
  await page.locator('[data-action=play]').click();await page.waitForSelector('.native-match-hud svg');
  await page.evaluate(()=>{const m=window.__brawl.match;m.step=()=>{};m.time=m.presentationTime=5;});
  await page.waitForFunction(()=>document.querySelector('.native-match-timer').dataset.seconds==='205');
  assert.equal(await page.locator('.native-match-hud').getAttribute('data-failure'),null);
  assert.equal(await page.locator('[data-native-path="shadowed_timer_ui/timer_txt"]').count(),0);
  assert.equal(await page.locator('.match-top,.gem-countdown,.respawn-banner,.match-banner,.kill-feed').count(),0);
  assert.equal(await page.locator(`[data-native-path="${clock}"]`).textContent(),'3:25');
  report.checks.push('Actual match uses source countdown_cont clock and source scores; obsolete effect timer and generic HTML HUD are absent');
  await page.screenshot({path:`${CONFIG.output}/actual-match.png`});
  const fixtures=await page.evaluate(async()=>{
    const {CombatHudView}=await import('/src/ui/combat/native-combat-hud.ts');const {ui,match:m}=window.__brawl;
    const root=document.createElement('div');root.id='hud-fixture';root.className='native-match-hud';root.style.zIndex='100';document.querySelector('.match-screen').append(root);
    const fake={...m,player:{...m.player},alive:m.alive,ball:null,time:5,presentationTime:5,timeLimit:210,countdown:15,countdownTeam:-1,score:[0,0],kills:[]};
    window.__hud={root,fake,View:CombatHudView,view:new CombatHudView(root,ui.assets.combatHud,ui.assets.texts)};
    const result=[];
    for(const mode of ['GemGrab','Showdown','Bounty','BrawlBall']){
      fake.mode=mode;fake.timeLimit=mode==='Bounty'?120:210;fake.score=[3,2];window.__hud.view.update(fake,false);
      result.push({mode,hidden:root.hidden,failure:root.dataset.failure,clock:root.querySelector('.native-match-timer').hidden,text:root.querySelector('.native-match-scores').textContent,
        paths:[...root.querySelectorAll('.native-match-scores [data-native-path]')].map(e=>e.dataset.nativePath)});
    }return result;
  });
  assert.ok(fixtures.every(x=>!x.hidden&&!x.failure));assert.deepEqual(fixtures.map(x=>x.clock),[false,true,false,false]);
  assert.equal(fixtures[2].text,'3/202/20');assert.equal(fixtures[3].text,'32');
  assert.equal(fixtures[1].text,'Brawlers left: 6');
  assert.ok(fixtures[1].paths.includes('ingame_hud_top_left/survival'));assert.ok(fixtures[1].paths.every(p=>!p.includes('score_2')));
  report.checks.push({name:'Four source mode bindings select correct corners, Bounty denominator and Showdown clock visibility',fixtures});
  const sourcePortraits=await page.evaluate(()=>{
    const lib=window.__brawl.ui.assets.combatHud.portraits;return Object.entries(lib.data.bindings).map(([id,b])=>({id,export:b.export,images:(lib.native.fragment(b.export).match(/<image /g)||[]).length}));
  });assert.equal(sourcePortraits.length,111);assert.ok(sourcePortraits.every(p=>p.images>0));report.checks.push({name:'All 111 declared small portraits render original source shapes',count:sourcePortraits.length});
  const transitions=await page.evaluate(()=>{
    const h=window.__hud,m=h.fake,out=[];
    for(const [time,seconds] of [[5,15],[5.5,14.5],[7,13]]){
      Object.assign(m,{mode:'GemGrab',time,presentationTime:time,countdown:seconds,countdownTeam:0,score:[10,3]});h.view.update(m,false);
      out.push({seconds:h.root.querySelector('#countdown').dataset.seconds,hidden:h.root.querySelector('#countdown').hidden,text:h.root.querySelector('#countdown').textContent});
    }
    return out;
  });assert.deepEqual(transitions.map(t=>t.seconds),['15','15','13']);assert.ok(transitions.every(t=>!t.hidden));assert.match(transitions[0].text,/BLUE TEAM.*COUNTDOWN|COUNTDOWN.*BLUE TEAM/);
  await page.screenshot({path:`${CONFIG.output}/gem-countdown.png`});report.checks.push({name:'Source 110-frame GemGrab announcement and central numeric phase',transitions});
  const pulse=await page.evaluate(()=>{
    const {view,root,fake:m}=window.__hud;Object.assign(m,{timeLimit:210,time:199,presentationTime:8,countdownTeam:-1});view.update(m,false);
    m.time=200;m.presentationTime=8.1;view.update(m,false);
    const path='ingame_hud_top/countdown_cont',node=root.querySelector(`[data-native-path="${path}"]`).parentElement;
    const first=node.getAttribute('transform');view.update(m,true);const paused=node.getAttribute('transform');
    m.presentationTime=8.4;view.update(m,false);return{first,paused,later:node.getAttribute('transform'),seconds:root.querySelector('.native-match-timer').dataset.seconds};
  });assert.equal(pulse.seconds,'10');assert.equal(pulse.first,pulse.paused);assert.notEqual(pulse.first,pulse.later);report.checks.push({name:'Last-ten-second clock pulse follows simulation presentation time and freezes during pause',pulse});
  const clockIdentity=await page.evaluate(()=>{
    const {view,root,fake:m}=window.__hud;
    Object.assign(m,{time:5,presentationTime:9});view.update(m,false);
    const path='ingame_hud_top/countdown_cont/countdown_text',node=root.querySelector(`[data-native-path="${path}"] tspan`),svg=node.closest('svg');
    const samples=[];
    for(const time of [6,60,180,200,201,210]){
      m.time=time;m.presentationTime+=.1;m.score[0]++;view.update(m,false);
      samples.push({time,text:node.textContent,connected:node.isConnected,same:node===root.querySelector(`[data-native-path="${path}"] tspan`),sameSvg:svg===node.closest('svg')});
    }return samples;
  });assert.deepEqual(clockIdentity.map(x=>x.text),['3:24','2:30','0:30','0:10','0:09','0:00']);assert.ok(clockIdentity.every(x=>x.connected&&x.same&&x.sameSvg));
  report.checks.push({name:'Clock text and SVG remain attached across second changes, score updates and last-ten-second pulses',clockIdentity});
  const respawn=await page.evaluate(()=>{
    const h=window.__hud,m=h.fake;Object.assign(m.player,{hp:0,respawn:7});m.mode='BrawlBall';h.view.update(m,false);
    const initial={hidden:h.root.querySelector('#respawn').hidden,text:h.root.querySelector('#respawn').textContent};m.player.respawn=2;h.view.update(m,false);
    const hidden=h.root.querySelector('#respawn').hidden;Object.assign(m.player,{hp:3900,respawn:0});return{initial,hidden};
  });assert.equal(respawn.initial.hidden,false);assert.match(respawn.initial.text,/Back in:\s*5/);assert.equal(respawn.hidden,true);report.checks.push({name:'Native respawn banner subtracts hidden two-second interval',respawn});
  const brawl=await page.evaluate(()=>{
    const h=window.__hud,m=h.fake;Object.assign(m,{mode:'GemGrab',time:0,presentationTime:.1,countdownTeam:-1,introPresented:false});h.view.update(m,false);
    return{state:h.root.querySelector('#match-banner').dataset.state,eng:!!h.root.querySelector('[data-native-path="battle_intro/brawl/eng"]'),chinese:!!h.root.querySelector('[data-native-path="battle_intro/brawl/cns"]'),frame:h.root.querySelector('[data-native-path="battle_intro"]').dataset.nativeFrame};
  });assert.equal(brawl.state,'brawl');assert.equal(brawl.eng,true);assert.equal(brawl.chinese,false);await page.screenshot({path:`${CONFIG.output}/brawl-source.png`});report.checks.push({name:'Original English BRAWL artwork and frame interval, without other language variants',brawl});
  const ball=await page.evaluate(()=>{
    const h=window.__hud,m=h.fake;Object.assign(m,{mode:'BrawlBall',time:20,presentationTime:20,score:[1,0],ball:{pauseRemaining:2,lastGoal:{scorer:0},maxScore:2,overtime:false,overtimeAt:null}});h.view.update(m,false);
    const goal={state:h.root.querySelector('#match-banner').dataset.state,text:h.root.querySelector('#match-banner').textContent};
    Object.assign(m.ball,{pauseRemaining:0,lastGoal:null,overtime:true,overtimeAt:20});h.view.update(m,false);
    const overtime={state:h.root.querySelector('#match-banner').dataset.state,text:h.root.querySelector('#match-banner').textContent};m.ball=null;return{goal,overtime};
  });assert.equal(ball.goal.state,'goal');assert.match(ball.goal.text,/Player scored!/);assert.equal(ball.overtime.state,'overtime');assert.match(ball.overtime.text,/Overtime!/);report.checks.push({name:'BrawlBall goal and overtime use source central announcement text fields',ball});
  const notifications=await page.evaluate(()=>{
    const h=window.__hud,m=h.fake;h.view.dispose();h.view=new h.View(h.root,window.__brawl.ui.assets.combatHud,window.__brawl.ui.assets.texts);
    Object.assign(m,{mode:'Bounty',time:30,presentationTime:30,kills:[],score:[4,0]});h.view.update(m,false);
    const base={killer:'Ritmada',victim:'Bot',killerId:0,victimId:3,victimTeam:1,killerBrawler:m.player.brawler.id,victimBrawler:m.fighters[3].brawler.id,time:30,score:2};
    m.kills=[{...base,id:1,team:0},{...base,id:2,team:1,score:0}];h.view.update(m,false);
    const initial={pending:h.root.querySelector('#kill-feed').dataset.pending,text:h.root.querySelector('#kill-feed').textContent,portraits:h.root.querySelectorAll('#kill-feed [data-native-path$="/char"]').length,filters:h.root.querySelectorAll('#kill-feed filter[id*="override-"]').length};
    m.presentationTime+=.3;h.view.update(m,false);const entry=[...h.root.querySelectorAll('#kill-feed [data-native-path$="/notification"]')].map(e=>e.parentElement.getAttribute('transform'));
    h.view.update(m,true);const paused=[...h.root.querySelectorAll('#kill-feed [data-native-path$="/notification"]')].map(e=>e.parentElement.getAttribute('transform'));
    return{initial,entry,paused};
  });assert.equal(notifications.initial.pending,'1,1');assert.equal(notifications.initial.portraits,4);assert.equal(notifications.initial.filters,4);assert.deepEqual(notifications.entry,notifications.paused);assert.match(notifications.initial.text,/Ritmada/);
  await page.screenshot({path:`${CONFIG.output}/notifications.png`});report.checks.push({name:'Independent left/right native kill queues, four original portraits, team color transforms and paused entry',notifications});
  const queue=await page.evaluate(async()=>{
    const {HudGauge,HudNotificationQueue,HUD_BUILD}=await import('/src/ui/combat/native-combat-hud.ts');
    const g=new HudGauge();g.set(5,10,12);const frames=[g.update(0,60),g.update(.05,60),g.update(.05,60)];g.set(1,10,12);frames.push(g.update(0,60));
    const q=new HudNotificationQueue(),record=window.__hud.fake.kills[0];q.push(record);q.push({...record,id:5});
    const initial=q.update(0).remaining;q.update(.25);const shortened=q.update(.001).remaining;q.update(shortened+.001);const afterPop=q.pending.length;const next=q.update(0).record.id;
    return{frames,initial,shortened,afterPop,next,source:HUD_BUILD.notificationSeconds};
  });assert.deepEqual(queue.frames,[0,3,5,1]);assert.equal(queue.initial,queue.source);assert.ok(Math.abs(queue.shortened-(queue.source-.251-1.8))<1e-12);assert.equal(queue.afterPop,1);assert.equal(queue.next,5);report.checks.push({name:'Score-frame integer interpolation, immediate decrease and source FIFO backlog shortening',queue});
  const invalid=await page.evaluate(()=>{
    const h=window.__hud;h.fake.score[0]=NaN;h.view.update(h.fake,false);const rejected={hidden:h.root.hidden,failure:h.root.dataset.failure,children:h.root.querySelectorAll('svg').length};h.fake.score[0]=4;h.view.update(h.fake,false);
    return{rejected,recovered:!h.root.hidden&&!h.root.dataset.failure};
  });assert.equal(invalid.rejected.hidden,true);assert.equal(invalid.rejected.children,0);assert.match(invalid.rejected.failure,/snapshot/);assert.equal(invalid.recovered,true);report.checks.push({name:'Invalid full snapshot discards every layer and can recover without stale controller state',invalid});
  for(const [width,height] of [[844,390],[390,844],[1280,720]]){
    await page.setViewportSize({width,height});await page.evaluate(()=>window.__hud.view.update(window.__hud.fake,false));
    assert.equal(await page.locator('#hud-fixture').getAttribute('data-failure'),null);
    await page.screenshot({path:`${CONFIG.output}/viewport-${width}x${height}.png`});
  }report.checks.push('Full source stage updates at desktop, phone landscape and portrait sizes');
  await page.evaluate(()=>{window.__hud.view.dispose();window.__hud.root.remove();});
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');assert.equal(await page.locator('.native-match-hud').count(),0);
  const actualModes=[];
  for (const mode of ['Bounty','Showdown']) {
    await page.evaluate(mode=>{const {store,ui}=window.__brawl;store.value.mode=mode;store.value.arena=ui.data.maps.find(row=>row.GameModeVariation===mode).Name;},mode);
    await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
    await page.evaluate(()=>{const m=window.__brawl.match;m.step=()=>{};m.time=m.presentationTime=5;});
    await page.waitForFunction(()=>document.querySelector('#match-banner').hidden);
    assert.equal(await page.locator('.native-match-hud').getAttribute('data-failure'),null);
    const snapshot=await page.evaluate(()=>({mode:window.__brawl.match.mode,clock:document.querySelector('.native-match-timer').hidden,score:document.querySelector('.native-match-scores').textContent,fighters:window.__brawl.match.fighters.length}));
    assert.equal(snapshot.mode,mode);assert.equal(snapshot.clock,mode==='Showdown');assert.equal(snapshot.fighters,mode==='Showdown'?10:6);if(mode==='Showdown')assert.equal(snapshot.score,'Brawlers left: 10');actualModes.push(snapshot);
    await page.screenshot({path:`${CONFIG.output}/actual-${mode}.png`});
    await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  }
  report.checks.push({name:'Actual Bounty and Showdown simulation entry, source HUD and cleanup',actualModes});
  const released=await page.evaluate(()=>{
    const assets=window.__brawl.ui.assets;let count=0;const original=URL.revokeObjectURL;URL.revokeObjectURL=url=>{count++;original(url);};assets.releaseCombatHud();URL.revokeObjectURL=original;return{count,retained:!!assets.combatHud};
  });assert.equal(released.count,Object.keys(data.sprites).length+Object.keys(portraits.sprites).length);assert.equal(released.retained,false);report.checks.push({name:'Exit removes views and package release revokes all verified HUD and portrait URLs',released});
  let release,entered;const gate=new Promise(resolve=>release=resolve),pending=new Promise(resolve=>entered=resolve);
  await page.route('**/combat_hud/ui.json',async route=>{entered();await gate;await route.continue();},{times:1});
  await page.evaluate(()=>{const a=window.__brawl.ui.assets;window.__hudRevoked=0;window.__hudRevoke=URL.revokeObjectURL;URL.revokeObjectURL=u=>{window.__hudRevoked++;window.__hudRevoke(u);};window.__lateHud=a.ensureCombatHud().then(()=>({error:null}),e=>({error:e.message}));});
  await pending;await page.evaluate(()=>window.__brawl.ui.assets.releaseCombatHud());release();
  const late=await page.evaluate(async()=>{const result=await window.__lateHud;URL.revokeObjectURL=window.__hudRevoke;return{...result,revoked:window.__hudRevoked,retained:!!window.__brawl.ui.assets.combatHud};});
  assert.match(late.error,/cancelled/);assert.equal(late.retained,false);assert.equal(late.revoked,released.count);report.checks.push({name:'Late acquisition after release cannot commit and revokes both packages',late});
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({status:report.status,checks:report.checks.length,injected:report.injected.length,errors:report.errors,failures:report.failures}));}
