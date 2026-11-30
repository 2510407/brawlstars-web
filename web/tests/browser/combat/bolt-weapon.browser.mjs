import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/bolt-weapon',timeout:90000,dt:1/60};
const AUDIO=JSON.parse(await readFile('public/assets/audio/native/manifest.json','utf8'));
const report={status:'running',checks:[],errors:[],failures:[],scope:'Actual local ordinary-attack input and source FX. Damage sink is explicitly induced. Native acceleration/collision and Android execution remain unported/unrun.'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
  const context=await browser.newContext({viewport:{width:1280,height:720}});
  await context.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'bolt',mode:'GemGrab',name:'Bolt test'})));
  await context.addInitScript(()=>{window.__boltMedia=[];const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.__boltMedia.push({src:this.getAttribute('src')});return play.call(this);};});
  page=await context.newPage();page.setDefaultTimeout(CONFIG.timeout);page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
  await page.route('**/assets/audio/native/manifest.json',async route=>{const response=await route.fetch(),body=await response.json();delete body.sounds.Bolt_Atk_SFX;await route.fulfill({json:body});},{times:1});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
  await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');assert.match(await page.locator('dialog[open]').textContent(),/Native combat sound missing or invalid: Bolt_Atk_SFX/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.checks.push('Missing FX sound binding rejects match entry before commit; reload reacquires the correct manifest');
  await page.reload();await page.waitForSelector('.native-home');
  await page.route('**/assets/effects/manifest.json',async route=>{const response=await route.fetch(),body=await response.json();delete body.statuses.RockWeaponDamageBoost;await route.fulfill({json:body});},{times:1});
  await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');assert.match(await page.locator('dialog[open]').textContent(),/COULD NOT LOAD/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.checks.push('Missing weapon status skin rejects match entry; correct retry follows');await page.locator('dialog[open] [data-action=close]').first().click();
  await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  await page.evaluate(async()=>{
    const {match:m,renderer:r}=window.__brawl;window.__boltStep=m.step.bind(m);m.step=(_dt,input)=>{if(input?.shoot)window.__boltInput=structuredClone(input);};
    if(m.player.brawler.id!=='bolt')throw new Error('Selected brawler differs');m.time=m.presentationTime=5;m.events.length=m.bullets.length=m.areas.length=m.pickups.length=0;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
    for(const f of m.fighters)Object.assign(f,{x:2+f.id,y:2,hp:10000,maxHp:10000,shield:0,statuses:[],cooldown:9999,nextThink:Infinity,path:[],target:null,lastCombat:5,burst:null,dash:null});
    Object.assign(m.player,{x:m.grid.width/2-2,y:m.grid.height*.65,cooldown:0,superCharge:.25});Object.assign(m.fighters[3],{x:m.player.x+4,y:m.player.y,cooldown:0,brawler:m.player.brawler,ammo:2});
    r.effectGraphics.clear();r.effectGraphics.unresolved.clear();window.__boltSounds=[];window.__boltMedia=[];const sourceSound=r.effectGraphics.sound;r.effectGraphics.setSoundHandler(name=>{window.__boltSounds.push(name);sourceSound(name);});await r.effectGraphics.ensure(m,m.data);r.combatCamera.reset();r.render(0,m,null,false,false);
  });
  await page.waitForFunction(()=>document.querySelector('[data-control=super]')?.dataset.nativeState==='not_ready');
  await page.mouse.click(640,250,{delay:100});await page.waitForFunction(()=>!!window.__boltInput);
  const first=await page.evaluate(dt=>{
    const {match:m,renderer:r}=window.__brawl,p=m.player,fx=r.effectGraphics;window.__boltStep(dt,window.__boltInput);
    const cast={ammo:p.ammo,charge:p.superCharge,statuses:p.statuses.map(s=>({name:s.source.Name,remaining:s.remaining})),burst:p.burst,bullets:m.bullets.length};
    if(!m.attack(m.fighters[3],{x:p.x,y:p.y-2},false))throw new Error('Controlled enemy activation rejected');
    for(let i=0;i<8;i++){window.__boltStep(dt);r.render(dt,m,null,false,false);}
    const inspect=()=>[...fx.instances.values()].map(i=>({id:i.id,name:i.name,anchor:i.anchor,loop:i.loop,override:i.loopOverride,position:i.position.toArray(),parts:i.clips.reduce((n,c)=>n+c.display.lastParts.length,0)+i.emitters.reduce((n,e)=>n+[...e.displays.values()].reduce((n,d)=>n+d.lastParts.length,0),0)}));
    const instances=inspect(),gl=r.renderer.getContext(),pixels=()=>{r.renderer.render(r.arena,r.camera);const p=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;};
    fx.root.visible=false;const hidden=pixels();fx.root.visible=true;const shown=pixels();let changedPixels=0;for(let i=0;i<shown.length;i+=4)if(shown[i]!==hidden[i]||shown[i+1]!==hidden[i+1]||shown[i+2]!==hidden[i+2])changedPixels++;
    const hp=m.fighters[4].hp,beforeCharge=p.superCharge;m.damage(m.fighters[4],500,p.id);const inducedDamage=hp-m.fighters[4].hp,inducedCharge=p.superCharge-beforeCharge;
    window.__boltInspect=inspect;return{cast,instances,changedPixels,inducedDamage,inducedCharge,sounds:window.__boltSounds,glError:gl.getError(),diagnostics:fx.diagnostics};
  },CONFIG.dt);
  report.pending=first;assert.equal(first.cast.ammo,1);assert.equal(first.cast.charge,.25);assert.equal(first.cast.burst,null);assert.equal(first.cast.bullets,0);assert.equal(first.cast.statuses[0].name,'RockWeaponDamageBoost');assert.equal(first.cast.statuses[0].remaining,.8);
  assert.ok(first.instances.some(i=>i.name==='bolt_def_atk'&&i.parts>0&&i.loop&&i.override));assert.ok(first.instances.some(i=>i.name==='bolt_def_atk_red'&&i.parts>0));assert.ok(first.changedPixels>0);assert.equal(first.glError,0);assert.equal(first.inducedDamage,1000);assert.equal(first.inducedCharge,375/4000);assert.ok(first.sounds.includes('Bolt_Atk_SFX'));assert.ok(first.sounds.includes('tnt_attack_ulti'));assert.deepEqual(first.diagnostics.unresolved,[]);
  await page.screenshot({path:`${CONFIG.output}/both-teams-active.png`});
  const audio=await page.evaluate(async bindings=>{
    const context=new AudioContext(),decoded=[];
    try{for(const [name,binding]of bindings){const response=await fetch(binding.path);if(!response.ok)throw new Error(`Sound HTTP ${response.status}`);const buffer=await context.decodeAudioData(await response.arrayBuffer());decoded.push({name,path:binding.path,duration:buffer.duration,channels:buffer.numberOfChannels});}}
    finally{await context.close();}
    return{decoded,played:window.__boltMedia};
  },['Bolt_Atk_SFX','tnt_attack_ulti','Bolt_Ulti_Atk_SFX'].map(name=>[name,AUDIO.sounds[name]]));
  for(const item of audio.decoded){assert.ok(item.duration>0&&item.channels>0);if(item.name!=='Bolt_Ulti_Atk_SFX')assert.ok(audio.played.some(p=>p.src===item.path),item.name);}
  assert.ok(!audio.played.some(p=>p.src==='/assets/audio/shot.ogg'),'Source-bound utility weapon must not add the generic shot placeholder');
  const lifecycle=await page.evaluate(dt=>{
    const {match:m,renderer:r}=window.__brawl,p=m.player,fx=r.effectGraphics;
    const status=p.statuses[0],before=[...fx.instances.values()].filter(i=>i.name==='bolt_def_atk').map(i=>i.id);
    p.statuses.push({...status,owner:1});r.render(0,m,null,false,false);
    const duplicate=[...fx.instances.values()].filter(i=>i.name==='bolt_def_atk').map(i=>i.id);
    p.statuses[0].remaining=.02;p.statuses[1].remaining=.4;
    for(let i=0;i<6;i++)window.__boltStep(dt,{move:{x:0,y:1},aim:null,shoot:false,super:false,auto:false});r.render(dt,m,null,false,false);
    const sharedSurvivor=[...fx.instances.values()].filter(i=>i.name==='bolt_def_atk').map(i=>i.id),survivingOwners=p.statuses.map(s=>s.owner);
    const followed=[...fx.instances.values()].find(i=>i.name==='bolt_def_atk').position.toArray(),position={x:p.x,y:p.y};const moving=window.__boltInspect();r.render(0,m,null,false,false);const paused=window.__boltInspect();
    for(let i=0;i<60;i++){window.__boltStep(dt);if(i%3===0)r.render(dt,m,null,false,false);}r.render(0,m,null,false,false);
    const after=window.__boltInspect(),hp=m.fighters[4].hp,beforeCharge=p.superCharge;m.damage(m.fighters[4],500,p.id);
    return{before,duplicate,sharedSurvivor,survivingOwners,followed,position,moving,paused,statuses:p.statuses.length,after,inducedDamage:hp-m.fighters[4].hp,inducedCharge:p.superCharge-beforeCharge,diagnostics:fx.diagnostics};
  },CONFIG.dt);
  assert.deepEqual(lifecycle.before,lifecycle.duplicate);assert.deepEqual(lifecycle.sharedSurvivor,lifecycle.before);assert.deepEqual(lifecycle.survivingOwners,[1]);assert.equal(lifecycle.followed[0],lifecycle.position.x);assert.equal(lifecycle.followed[2],lifecycle.position.y);assert.deepEqual(lifecycle.moving,lifecycle.paused);assert.equal(lifecycle.statuses,0);assert.ok(!lifecycle.after.some(i=>i.name.startsWith('bolt_def_atk')));assert.equal(lifecycle.inducedDamage,500);assert.equal(lifecycle.inducedCharge,125/4000);
  report.checks.push({name:'Real weapon activation/source audiovisuals and explicitly induced modifier arithmetic',...first,lifecycle,audio});delete report.pending;
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');assert.equal(await page.evaluate(()=>window.__brawl.renderer.effectGraphics.diagnostics.instances),0);report.checks.push('Match exit releases effect instances');
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';console.log(`PASS Bolt: real weapon input, both source variants, ${first.changedPixels} pixels, shared loop override, modifiers/expiry/exit; collision controller explicitly unported`);
}catch(error){report.status='failed';report.error=String(error.stack??error);await page?.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();}
