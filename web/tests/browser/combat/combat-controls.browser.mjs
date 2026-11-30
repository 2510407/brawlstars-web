import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/combat-controls',timeout:60000};
const data=JSON.parse(await readFile(new URL('../../../public/assets/native/combat_controls/data.json',import.meta.url),'utf8'));
const report={status:'running',build:data.build,checks:[],injected:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});
const browser=await chromium.launch({headless:true}); let page;
const wait=()=>page.waitForTimeout(100);
try{
  const context=await browser.newContext({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
  page=await context.newPage(); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',error=>report.errors.push(error.message));
  page.on('response',r=>{if(r.status()>=400&&!(r.status()===503&&r.url().endsWith('/combat_controls/ui.json')))report.failures.push(`${r.status()} ${r.url()}`);});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
  await page.route('**/combat_controls/ui.json',route=>route.fulfill({status:503,body:'Injected control graph failure'}),{times:1});
  await page.locator('[data-action=play]').tap();await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(),/HTTP 503/);
  assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.injected.push('Control graph HTTP 503 prevented match entry');
  await page.locator('dialog[open] [data-action=close]').first().tap();
  const sprite=Object.keys(data.sprites)[0];
  await page.route('**'+sprite,async route=>{const response=await route.fetch();const body=await response.body();body[body.length-1]^=1;await route.fulfill({response,body});},{times:1});
  await page.locator('[data-action=play]').tap();await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(),/identity changed/);
  assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.injected.push('Changed control raster SHA-256 prevented match entry');
  await page.locator('dialog[open] [data-action=close]').first().tap();
  await page.locator('[data-action=play]').tap();await page.waitForSelector('.native-super-graphic svg');
  await page.evaluate(()=>{
    const m=window.__brawl.match;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
    m.time=5;m.crates.length=m.pickups.length=m.bullets.length=m.areas.length=0;
    for(const f of m.fighters)Object.assign(f,{x:18,y:10+f.id,hp:100000,maxHp:100000,cooldown:9999,nextThink:Infinity,path:[],statuses:[],burst:null,dash:null,shield:0});
    Object.assign(m.player,{x:10,y:20,hp:3900,maxHp:3900,cooldown:0,ammo:3,superCharge:0});
    window.__controlInputs=[];const original=m.step.bind(m);
    m.step=(dt,input)=>{window.__controlInputs.push(JSON.parse(JSON.stringify(input)));if(window.__controlInputs.length>2000)window.__controlInputs.shift();original(dt,input);};
    window.__lastPointer=0;window.addEventListener('pointerdown',e=>window.__lastPointer=e.pointerId,{capture:true});
  });
  const button=page.locator('[data-control=super]');
  for(const [charge,frame] of [[0,0],[.25,49],[.5,99],[.999,198],[1,199]]){
    await page.evaluate(charge=>{window.__brawl.match.player.superCharge=charge;},charge);
    await page.waitForFunction(frame=>document.querySelector('[data-control=super]').dataset.chargeFrame===String(frame),frame);
    assert.equal(await button.isDisabled(),charge<1);
    assert.equal(await button.getAttribute('data-native-state'),charge<1?'not_ready':'ready');
    await page.screenshot({path:`${CONFIG.output}/charge-${frame}.png`});
  }
  report.checks.push('Original 200-frame charge timeline truncates to 0/49/99/198/199; ready/disabled states follow charge');
  const icons=await page.evaluate(()=>{
    const {ui,match:m}=window.__brawl,v=ui.combatControls;const out=[];
    for(const brawler of ui.data.roster){v.update(brawler.id,.5,false,true,false);v.update(brawler.id,1,false,true,false);out.push(brawler.id);}
    v.update(m.player.brawler.id,1,false,true,false);return out;
  });
  assert.equal(icons.length,111);report.checks.push('All 111 current primary Super icon bindings render in charging and ready states');
  await page.evaluate(()=>{const m=window.__brawl.match;window.__controlBrawler=m.player.brawler;m.player.brawler=m.data.roster.find(b=>b.id==='chester');m.player.superCharge=1;});
  const glyph='[data-native-loop="button_ulti_chester_indirect_explosion/icons"]';
  await page.waitForSelector(glyph);
  const beforeGlyph=await page.evaluate(selector=>{const frames=[...document.querySelector(selector).children].filter(e=>e.hasAttribute('data-native-motion'));window.__glyphFrame=frames.findIndex(e=>e.style.display!=='none');return{frames:frames.length,visible:frames.filter(e=>e.style.display!=='none').length,index:window.__glyphFrame};},glyph);
  assert.equal(beforeGlyph.frames,30);assert.equal(beforeGlyph.visible,1);
  await page.waitForFunction(selector=>[...document.querySelector(selector).children].filter(e=>e.hasAttribute('data-native-motion')).findIndex(e=>e.style.display!=='none')!==window.__glyphFrame,glyph);
  await page.screenshot({path:`${CONFIG.output}/chester-ready.png`});
  await page.evaluate(()=>{window.__brawl.match.player.brawler=window.__controlBrawler;delete window.__controlBrawler;});await wait();
  report.checks.push({name:'Chester primary Super retains its nested 30-frame icon animation instead of freezing a single image',beforeGlyph});
  await page.keyboard.press('KeyE');await page.waitForFunction(()=>document.querySelector('[data-control=super]').dataset.nativeState==='being_pressed');
  await page.keyboard.press('KeyE');await page.waitForFunction(()=>document.querySelector('[data-control=super]').dataset.nativeState==='ready');
  await page.evaluate(()=>window.__brawl.match.player.superCharge=0);await wait();await page.keyboard.press('KeyE');await wait();
  assert.equal(await button.getAttribute('aria-pressed'),'false');
  report.checks.push('Keyboard E arms/disarms ready Super and cannot arm an unavailable Super');
  const cdp=await context.newCDPSession(page);
  const start=async(x,y)=>cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
  const move=async(x,y)=>cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y,id:1}]});
  const end=async(cancel=false)=>cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
  const ready=async()=>{await page.evaluate(()=>{const m=window.__brawl.match;Object.assign(m.player,{superCharge:1,cooldown:0,burst:null,dash:null,ammo:3});window.__controlInputs=[];});await wait();};
  const center=async()=>{const box=await button.boundingBox();return{x:box.x+box.width/2,y:box.y+box.height/2};};
  await ready();let p=await center();await start(p.x,p.y);await move(p.x+200,p.y-40);await wait();
  assert.equal(await button.getAttribute('data-native-state'),'being_pressed');
  const displacement=await button.evaluate(element=>{
    const matrix=new DOMMatrix(getComputedStyle(element.querySelector('.native-super-graphic')).transform);
    return{length:Math.hypot(matrix.e,matrix.f),limit:Number(element.dataset.nativeDisplacement)*Math.min(element.clientWidth/Number(element.dataset.nativeWidth),element.clientHeight/Number(element.dataset.nativeHeight)),captured:element.hasPointerCapture(window.__lastPointer)};
  });
  assert.equal(displacement.captured,true);assert.ok(Math.abs(displacement.length-displacement.limit)<.01);
  await page.screenshot({path:`${CONFIG.output}/super-drag.png`});
  await end();await wait();
  const directed=await page.evaluate(()=>({shots:window.__controlInputs.filter(s=>s.super),charge:window.__brawl.match.player.superCharge,pressed:document.querySelector('[data-control=super]').getAttribute('aria-pressed')}));
  assert.equal(directed.shots.length,1);assert.equal(directed.shots[0].auto,false);assert.equal(directed.charge,0);assert.equal(directed.pressed,'false');
  report.checks.push({name:'Dragging Super uses source displacement cap and pointer capture, releases one directed Super and consumes its charge',displacement});
  await ready();p=await center();await start(p.x,p.y);await end();await wait();
  const tapped=await page.evaluate(()=>window.__controlInputs.filter(s=>s.super));assert.equal(tapped.length,1);assert.equal(tapped[0].auto,true);
  assert.equal(await page.evaluate(()=>window.__controlInputs.filter(s=>s.super||s.shoot||s.auto).length),1);
  assert.equal(await button.getAttribute('aria-pressed'),'false');
  report.checks.push('Tapping Super emits exactly one auto-aim Super; compatibility click cannot re-arm it');
  for(const cause of ['pointercancel','lostpointercapture']){
    await ready();p=await center();await start(p.x,p.y);await move(p.x+50,p.y-20);await wait();
    if(cause==='pointercancel')await end(true);
    else{await button.evaluate(element=>element.releasePointerCapture(window.__lastPointer));await move(p.x+55,p.y-20);await end();}
    await wait();
    assert.equal(await page.evaluate(()=>window.__controlInputs.filter(s=>s.super).length),0,cause);
    assert.equal(await page.evaluate(()=>window.__brawl.match.player.superCharge),1,cause);
    assert.equal(await page.locator('.native-super-graphic').evaluate(e=>e.style.transform),'');
  }
  report.checks.push('Pointer cancellation and lost capture disarm without firing and restore the knob');
  await ready();p=await center();await start(p.x,p.y);await move(p.x+30,p.y-10);await wait();
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await end();await wait();
  assert.equal(await page.evaluate(()=>window.__controlInputs.filter(s=>s.super).length),0);
  assert.equal(await button.getAttribute('aria-pressed'),'false');
  report.checks.push('Window blur cancels a held Super without firing');
  await ready();await page.keyboard.press('KeyE');await wait();await start(710,280);await end();await wait();
  const latched=await page.evaluate(()=>window.__controlInputs.filter(s=>s.super));assert.equal(latched.length,1);assert.equal(latched[0].auto,true);
  assert.equal(await page.evaluate(()=>window.__controlInputs.filter(s=>s.super||s.shoot||s.auto).length),1);
  report.checks.push('A canvas tap after keyboard arming routes auto-aim to Super');
  await ready();p=await center();
  await page.evaluate(()=>window.addEventListener('pointerup',()=>{window.__brawl.match.player.superCharge=0;},{once:true}));
  await start(p.x,p.y);await end();await wait();
  assert.equal(await page.evaluate(()=>window.__controlInputs.filter(s=>s.super||s.shoot||s.auto).length),0);
  report.checks.push('Losing charge between touch release and input consumption discards the Super without a basic-attack fallback');
  await page.evaluate(()=>{const m=window.__brawl.match;Object.assign(m.player,{superCharge:0,cooldown:0,ammo:3,burst:null});window.__controlInputs=[];});await wait();
  await start(710,280);await move(730,220);await end();await wait();
  const quick=await page.evaluate(()=>({player:{x:window.__brawl.match.player.x,y:window.__brawl.match.player.y},shots:window.__controlInputs.filter(s=>s.shoot)}));
  assert.equal(quick.shots.length,1);assert.equal(quick.shots[0].auto,false);assert.ok(quick.shots[0].aim.y<quick.player.y);
  report.checks.push('Attack drag/release retains its final aim even when no animation frame falls between events');
  await ready();p=await center();await start(p.x,p.y);await move(p.x-40,p.y-10);await wait();await page.keyboard.press('Escape');await page.waitForSelector('dialog[open]');await end();await wait();
  const paused=await page.evaluate(()=>window.__brawl.ui.combatControls.diagnostics);assert.equal(paused.motion.running,false);
  await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>window.__brawl.ui.combatControls.diagnostics.motion.elapsed),paused.motion.elapsed);
  assert.equal(await page.evaluate(()=>window.__controlInputs.filter(s=>s.super).length),0);
  await page.locator('[data-action=resume]').tap();await page.waitForSelector('dialog[open]',{state:'detached'});
  await wait();assert.equal(await page.evaluate(()=>window.__brawl.ui.combatControls.diagnostics.motion.running),true);
  report.checks.push('Pause cancels a held Super and freezes the isolated source animation clock; resume restarts it');
  const before=await page.evaluate(()=>window.__brawl.match.player.y);await start(85,300);await move(85,220);await page.waitForTimeout(250);
  assert.ok(await page.evaluate(()=>window.__brawl.match.player.y)<before);await end(true);await wait();
  const still=await page.evaluate(()=>window.__brawl.match.player.y);await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>window.__brawl.match.player.y),still);
  report.checks.push('Original movement stick drives movement; cancellation stops it');
  await ready();p=await center();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:85,y:300,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:85,y:300,id:1},{...p,id:2}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:85,y:240,id:1},{x:p.x+40,y:p.y-20,id:2}]});await wait();
  assert.equal(await page.locator('[data-stick=move]').evaluate(e=>e.classList.contains('pressed')),true);
  assert.equal(await button.getAttribute('aria-pressed'),'true');
  await page.screenshot({path:`${CONFIG.output}/two-finger-super.png`});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[{x:p.x+40,y:p.y-20,id:2}]});await wait();
  assert.equal(await page.evaluate(()=>window.__controlInputs.filter(s=>s.super).length),1);
  assert.equal(await page.locator('[data-stick=move]').evaluate(e=>e.classList.contains('pressed')),true);
  await end();await wait();report.checks.push('Two fingers can keep moving while aiming and releasing Super independently');
  await page.setViewportSize({width:1280,height:720});await wait();await page.screenshot({path:`${CONFIG.output}/landscape-large.png`});
  await page.setViewportSize({width:390,height:844});await wait();assert.ok((await button.boundingBox()).width>0);
  await page.screenshot({path:`${CONFIG.output}/portrait.png`});
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').tap();await page.waitForSelector('.native-home');
  assert.equal(await page.evaluate(()=>window.__brawl.ui.combatControls),null);
  assert.equal(await page.locator('[data-native-motion-root]').count(),0);
  report.checks.push('Landscape/portrait resize retains controls and exit releases the isolated animation player');
  const late=await page.evaluate(async()=>{
    const a=window.__brawl.assets;a.releaseCombatControls();
    const make=URL.createObjectURL,drop=URL.revokeObjectURL;let created=0,revoked=0;
    URL.createObjectURL=blob=>{created++;return make(blob);};URL.revokeObjectURL=url=>{revoked++;drop(url);};
    try{const pending=a.ensureCombatControls().then(()=>null,error=>String(error));a.releaseCombatControls();const error=await pending;return{error,created,revoked,published:a.combatControls!==null};}
    finally{URL.createObjectURL=make;URL.revokeObjectURL=drop;}
  });
  assert.match(late.error,/cancelled/);assert.equal(late.created,23);assert.equal(late.revoked,23);assert.equal(late.published,false);
  report.checks.push({name:'Releasing assets during acquisition rejects late publication and revokes every verified raster URL',late});
  const pulse=await page.evaluate(async()=>{
    const {InputController}=await import('/src/platform/input/input.ts');
    const input=new InputController(document.createElement('canvas'),()=>({x:3,y:7}),()=>({x:0,y:0}));input.active=true;
    try{
      input.touchShot=true;input.lastTouchAim={x:4,y:9};
      const shot1=input.read(),shot2=input.read(),shot2Before=structuredClone(shot2);input.consume(shot2);const shot3=input.read();
      input.queuedSuper=true;input.touchAuto=true;
      const super1=input.read(),super2=input.read(),super2Before=structuredClone(super2);input.consume(super2);const super3=input.read();
      input.keys.add('Space');const auto=input.read();input.consume(auto);input.keys.clear();
      input.mouseDown=true;const held=input.read();input.consume(held);input.mouseDown=false;
      return{shot1,shot2Before,shot2,shot3,super1,super2Before,super2,super3,auto,held};
    }finally{input.dispose();}
  });
  assert.equal(pulse.shot1.shoot,true);assert.equal(pulse.shot2Before.shoot,true);assert.equal(pulse.shot2.shoot,false);assert.equal(pulse.shot3.shoot,false);assert.deepEqual(pulse.shot1.aim,{x:4,y:9});
  assert.equal(pulse.super1.super,true);assert.equal(pulse.super1.auto,true);assert.equal(pulse.super2.super,false);assert.equal(pulse.super2.auto,false);assert.equal(pulse.super3.super,false);assert.equal(pulse.super3.auto,false);
  assert.equal(pulse.super2Before.super,true);assert.equal(pulse.super2Before.auto,true);
  assert.equal(pulse.auto.auto,true);assert.equal(pulse.held.shoot,true);
  report.checks.push({name:'Repeated render sampling retains release impulses until a simulation tick consumes them; later ticks repeat only held actions',pulse});
  const mousePulse=await page.evaluate(async()=>{
    const {InputController}=await import('/src/platform/input/input.ts'),canvas=document.createElement('canvas');
    canvas.setPointerCapture=()=>{};
    const input=new InputController(canvas,()=>({x:3,y:7}),()=>({x:0,y:0}),()=>true);input.active=true;
    const event=(type,button=0)=>new PointerEvent(type,{pointerId:97,pointerType:'mouse',button,clientX:500,clientY:200});
    const down=button=>canvas.dispatchEvent(event('pointerdown',button)),up=button=>window.dispatchEvent(event('pointerup',button));
    try{
      down(0);up(0);window.dispatchEvent(event('lostpointercapture'));const first=input.read(),again=input.read(),before=structuredClone(again);input.consume(again);const consumed=input.read();
      input.reset();down(2);up(2);window.dispatchEvent(event('lostpointercapture',2));const right=input.read(),rightBefore=structuredClone(right);input.consume(right);const rightAfter=input.read();
      const cancelled=[];for(const type of ['pointercancel','lostpointercapture']){input.reset();down(0);window.dispatchEvent(event(type));cancelled.push(input.read());}
      input.reset();down(0);up(0);window.dispatchEvent(new Event('blur'));const blurred=input.read();
      input.reset();down(0);up(0);input.active=false;input.read();input.active=true;const inactive=input.read();
      input.reset();down(0);const held=input.read();input.consume(held);up(0);const released=input.read();
      return{first,before,again,consumed,rightBefore,rightAfter,cancelled,blurred,inactive,held,released};
    }finally{input.dispose();}
  });
  assert.equal(mousePulse.first.shoot,true);assert.equal(mousePulse.before.shoot,true);assert.equal(mousePulse.again.shoot,false);assert.equal(mousePulse.consumed.shoot,false);
  assert.equal(mousePulse.rightBefore.super,true);assert.equal(mousePulse.rightAfter.super,false);assert.ok(mousePulse.cancelled.every(v=>!v.shoot&&!v.super));assert.equal(mousePulse.blurred.shoot,false);assert.equal(mousePulse.inactive.shoot,false);assert.equal(mousePulse.held.shoot,true);assert.equal(mousePulse.released.shoot,false);
  report.checks.push({name:'Mouse press/release between frames survives normal capture release exactly once; cancellation, blur, inactivity and held-repeat paths remain distinct',mousePulse});
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
  console.log(`PASS ${report.checks.length} combat-control checks; ${report.injected.length} injected acquisition failures`);
}catch(error){report.status='failed';report.error=String(error);await page?.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/verification.json`,JSON.stringify(report,null,2));await browser.close();}
