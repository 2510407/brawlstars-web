import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/attack-effects',timeout:120000,dt:1/60};
const AUDIO=JSON.parse(await readFile('public/assets/audio/native/manifest.json','utf8'));
const report={status:'running',checks:[],errors:[],failures:[],scope:'Actual Colt weapon/Super input. Other roster roles are isolated presentation fixtures on the existing scene; their gameplay, model selection and full native clocks are not proved. Audio capture delegates real playback only in the Colt/Poco probes. Android comparison unrun.'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
  const context=await browser.newContext({viewport:{width:1280,height:720}});
  await context.addInitScript(()=>{
    localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'colt',mode:'GemGrab',name:'Source attacks'}));
    window.__attackMedia=[];const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.__attackMedia.push(this.getAttribute('src'));return play.call(this);};
  });
  page=await context.newPage();page.setDefaultTimeout(CONFIG.timeout);page.on('pageerror',e=>report.errors.push(e.message));let induced=false;
  page.on('response',r=>{if(r.status()>=400&&!induced)report.failures.push(`${r.status()} ${r.url()}`);});
  await page.route('**/assets/effects/manifest.json',async route=>{const response=await route.fetch(),body=await response.json();delete body.attacks.colt;await route.fulfill({json:body});},{times:1});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(),/COULD NOT LOAD/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.checks.push('Missing roster attack binding rejects match entry before commit');await page.locator('dialog[open] [data-action=close]').first().click();
  induced=true;await page.route('**/assets/effects/graphs/ae1d27295aea8871.json',route=>route.fulfill({status:500,body:'Induced attack graph failure'}),{times:1});
  await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');assert.equal(await page.evaluate(()=>window.__brawl.match),null);report.checks.push('Attack graph acquisition HTTP500 rejects entry and retries');
  await page.locator('dialog[open] [data-action=close]').first().click();induced=false;await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl;window.__attackStep=m.step.bind(m);m.step=(_dt,input)=>{if(input?.shoot)window.__attackInput=structuredClone(input);if(input?.super)window.__attackSuperInput=structuredClone(input);};
    if(m.player.brawler.id!=='colt')throw new Error('Wrong selected brawler');m.time=m.presentationTime=5;m.events.length=m.bullets.length=m.areas.length=m.pickups.length=0;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
    for(const f of m.fighters)Object.assign(f,{x:2+f.id,y:2,hp:10000,maxHp:10000,shield:0,statuses:[],cooldown:9999,nextThink:Infinity,path:[],target:null,lastCombat:5,burst:null,dash:null});
    Object.assign(m.player,{x:m.grid.width/2-2,y:m.grid.height*.65,cooldown:0,superCharge:1});r.effectGraphics.clear();r.effectGraphics.unresolved.clear();
    window.__attackSounds=[];window.__attackMedia=[];window.__sourceAttackSound=r.effectGraphics.sound;r.effectGraphics.setSoundHandler(name=>{window.__attackSounds.push(name);window.__sourceAttackSound(name);});
    r.combatCamera.reset();r.render(0,m,null,false,false);
  });
  await page.mouse.click(800,280,{delay:100});await page.waitForFunction(()=>!!window.__attackInput);
  const weapon=await page.evaluate(dt=>{
    const {match:m,renderer:r}=window.__brawl,p=m.player,fx=r.effectGraphics;window.__attackStep(dt,window.__attackInput);const expected=(p.burst?.remaining??0)+m.events.filter(e=>e.type==='shot').length,seen=new Set(),created=[];
    const inspect=()=>[...fx.instances.values()].filter(i=>i.name==='colt_def_atk').map(i=>({id:i.id,name:i.name,born:i.born,position:i.position.toArray(),angle:i.angle,loop:i.loop,override:i.loopOverride,parts:i.clips.reduce((n,c)=>n+c.display.lastParts.length,0)}));
    for(let tick=0;tick<80;tick++){
      window.__attackStep(dt);r.render(dt,m,null,false,false);
      for(const item of inspect())if(!seen.has(item.id)){seen.add(item.id);created.push(item);}
      if(tick===4){const gl=r.renderer.getContext(),pixels=()=>{r.renderer.render(r.arena,r.camera);const bytes=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,bytes);return bytes;};fx.root.visible=false;const hidden=pixels();fx.root.visible=true;const shown=pixels();let changed=0;for(let i=0;i<shown.length;i+=4)if(shown[i]!==hidden[i]||shown[i+1]!==hidden[i+1]||shown[i+2]!==hidden[i+2])changed++;window.__attackPixels={changed,glError:gl.getError()};}
    }
    return{expected,created,shots:m.events.filter(e=>e.type==='shot'&&e.visual?.kind==='attack').length,pixels:window.__attackPixels,sounds:window.__attackSounds,unresolved:fx.diagnostics.unresolved,origin:{x:p.x,y:p.y}};
  },CONFIG.dt);
  report.pending=weapon;assert.ok(weapon.expected>1);assert.equal(weapon.shots,weapon.expected);assert.equal(weapon.created.length,weapon.expected);assert.ok(weapon.created.every(i=>!i.loop&&i.override===false&&i.parts>0));assert.ok(weapon.pixels.changed>0);assert.equal(weapon.pixels.glError,0);assert.equal(weapon.sounds.filter(n=>n==='gunslinger_fire').length,weapon.expected);assert.deepEqual(weapon.unresolved,[]);
  const lateral=weapon.created.map(i=>-(i.position[0]-weapon.origin.x)*Math.sin(i.angle)+(i.position[2]-weapon.origin.y)*Math.cos(i.angle));for(let i=1;i<lateral.length;i++)assert.ok(lateral[i-1]*lateral[i]<0,'Dual weapons must alternate source lateral offsets');
  report.checks.push({name:'Real ordinary input, source burst audio, alternating muzzle positions and GPU pixels',...weapon,lateral});delete report.pending;
  await page.evaluate(()=>{const m=window.__brawl.match;m.player.cooldown=0;m.player.superCharge=1;m.player.burst=null;window.__attackSuperInput=null;});
  await page.waitForFunction(()=>document.querySelector('[data-control=super]')?.dataset.nativeState==='ready');await page.keyboard.press('e');await page.mouse.click(800,280,{delay:100});await page.waitForFunction(()=>!!window.__attackSuperInput);
  const ultimate=await page.evaluate(async dt=>{
    const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,p=m.player;fx.clear();m.events.length=m.bullets.length=0;window.__attackStep(dt,window.__attackSuperInput);const charge=p.superCharge;
    const enemy=m.fighters[3];Object.assign(enemy,{x:p.x+3,y:p.y,brawler:p.brawler,cooldown:0,burst:null,superCharge:1});await fx.ensure(m,m.data);if(!m.attack(enemy,{x:enemy.x,y:enemy.y-4},true))throw new Error('Controlled enemy Super rejected');
    for(let i=0;i<6;i++){window.__attackStep(dt);r.render(dt,m,null,false,false);}
    return{charge,names:[...fx.instances.values()].map(i=>i.name),unresolved:fx.diagnostics.unresolved,sounds:window.__attackSounds};
  },CONFIG.dt);
  assert.equal(ultimate.charge,0);assert.ok(ultimate.names.includes('colt_def_ulti'));assert.ok(ultimate.names.includes('colt_def_ulti_red'));assert.ok(ultimate.sounds.includes('gunslinger_fire_ulti'));assert.deepEqual(ultimate.unresolved,[]);report.checks.push({name:'Real armed Super consumes charge; controlled opposing owner uses source red variant',...ultimate});await page.screenshot({path:`${CONFIG.output}/colt-super-both-teams.png`});
  const parent=await page.evaluate(async dt=>{
    const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,p=m.player;fx.clear();m.events.length=m.bullets.length=0;for(const f of m.fighters)f.burst=f.dash=null;
    p.brawler=m.data.roster.find(b=>b.id==='poco');Object.assign(p,{cooldown:0,ammo:3});await fx.ensure(m,m.data);if(!m.attack(p,{x:p.x+4,y:p.y},false))throw new Error('Poco fixture rejected');
    for(let i=0;i<6;i++){window.__attackStep(dt);r.render(dt,m,null,false,false);}
    const read=()=>[...fx.instances.values()].filter(i=>['poco_def_atk_root','poco_def_atk_direct'].includes(i.name)).map(i=>({id:i.id,name:i.name,position:i.position.toArray(),loop:i.loop,parts:i.clips.reduce((n,c)=>n+c.display.lastParts.length,0)}));
    const before=read();p.x+=1;p.y-=.5;r.render(0,m,null,false,false);const followed=read();r.render(0,m,null,false,false);return{before,followed,paused:read(),point:{x:p.x,y:p.y},sounds:window.__attackSounds,unresolved:fx.diagnostics.unresolved};
  },CONFIG.dt);
  report.pending=parent;assert.ok(parent.before.some(i=>i.name==='poco_def_atk_root'&&i.parts>0));assert.ok(parent.before.some(i=>i.name==='poco_def_atk_direct'&&i.parts>0));assert.ok(parent.followed.every(i=>i.position[0]===parent.point.x&&i.position[2]===parent.point.y&&!i.loop));assert.deepEqual(parent.followed,parent.paused);assert.deepEqual(parent.unresolved,[]);report.checks.push({name:'Poco activation and shot layers, native parent-origin replacement and pause',...parent});delete report.pending;
  await page.waitForTimeout(100);
  const audio=await page.evaluate(async bindings=>{const context=new AudioContext(),decoded=[];try{for(const [name,binding]of bindings){const response=await fetch(binding.path);if(!response.ok)throw new Error(`Sound HTTP ${response.status}`);const b=await context.decodeAudioData(await response.arrayBuffer());decoded.push({name,path:binding.path,duration:b.duration,channels:b.numberOfChannels});}}finally{await context.close();}return{played:window.__attackMedia,decoded};},[...new Set(parent.sounds)].map(name=>[name,AUDIO.sounds[name]]));
  assert.ok(!audio.played.includes('/assets/audio/shot.ogg'));for(const item of audio.decoded){assert.ok(item.duration>0&&item.channels>0);assert.ok(audio.played.includes(item.path),item.name);}report.checks.push({name:'Source FX audio delegates to real media playback and decodes; no generic shot placeholder',...audio});
  const catalog=await page.evaluate(async()=>{
    const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,p=m.player;fx.clear();for(const f of m.fighters)f.burst=f.dash=null;m.bullets.length=m.areas.length=m.pickups.length=0;
    fx.setSoundHandler(()=>{});const rows=[],readiness=[];const originalRender=r.render;r.render=()=>{};
    for(const b of m.data.roster){
      p.brawler=b;await fx.ensure({fighters:[p]},m.data);readiness.push(b.id);
      let attachmentActor;
      if(['fury','mender'].includes(b.id)){
        await r.library.ensure([b.id]);attachmentActor=r.library.combatActor(b.id);attachmentActor.root.position.set(p.x,0,p.y);attachmentActor.root.rotation.y=Math.PI/2;attachmentActor.play('attack');attachmentActor.update(.1);
      }
      for(const role of ['weapon','super']){
        fx.clear();fx.unresolved.clear();m.events.length=0;
        for(const trigger of ['UseEffect','AttackEffect'])m.emit('effect',p,0,p.team,{kind:'attack',name:b.id,role,trigger,angle:0,entityId:p.id});
        let parts=0;for(const age of [0,.1,.25,.5,1]){m.presentationTime+=age;fx.update(m,r.camera,new Map(),attachmentActor?new Map([[p.id,attachmentActor]]):undefined);parts=Math.max(parts,fx.diagnostics.graphParts);}
        const source=fx.manifest.attacks[b.id][role];rows.push({id:b.id,role,primary:source.primary,use:source.use,parts,instances:[...fx.instances.values()].map(i=>({name:i.name,loop:i.loop,override:i.loopOverride})),unresolved:fx.diagnostics.unresolved});
      }
      attachmentActor?.stop();
    }
    m.events.length=0;fx.clear();fx.unresolved.clear();fx.setSoundHandler(window.__sourceAttackSound);r.render=originalRender;return{readiness,rows,after:fx.diagnostics};
  });
  report.catalog=catalog;assert.equal(catalog.readiness.length,111);assert.equal(catalog.rows.length,222);assert.ok(catalog.rows.every(row=>row.instances.every(i=>i.loop===false&&i.override===false)));assert.ok(catalog.rows.every(row=>row.unresolved.length===0));assert.ok(catalog.rows.find(r=>r.id==='lumi'&&r.role==='weapon').primary==='buzzlight_def_atk_muzzle');assert.equal(catalog.after.instances,0);report.checks.push('111 source dependency acquisitions and 222 isolated source presentation roles; zero diagnostics in these fixtures; spatial audio and native scheduler remain open');
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');assert.equal(await page.evaluate(()=>window.__brawl.renderer.effectGraphics.diagnostics.instances),0);report.checks.push('Match exit releases all effects and dual-weapon state');
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';console.log(`PASS source attacks: ${weapon.created.length} real burst shots; ${weapon.pixels.changed} changed pixels; 111 dependencies/222 isolated roles; ${audio.decoded.length} actual media decodes`);
}catch(error){report.status='failed';report.error=String(error.stack??error);await page?.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();}
