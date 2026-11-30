import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/status-supers',timeout:90000,step:1/60};
const AUDIO=JSON.parse(await readFile('public/assets/audio/native/manifest.json','utf8'));
const report={status:'running',checks:[],acquisition:[],errors:[],failures:[],scope:'Actual local input and simulation; controlled local opponents; native Android comparison unrun; full native ability scheduling unported.'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
  for(const id of ['max','bolt']){
    const context=await browser.newContext({viewport:{width:1280,height:720}});
    await context.addInitScript(id=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:id,mode:'GemGrab',name:'Status test'})),id);
    await context.addInitScript(()=>{window.__statusMedia=[];const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.__statusMedia.push(this.getAttribute('src'));return play.call(this);};});
    page=await context.newPage();page.setDefaultTimeout(CONFIG.timeout);
    page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
    await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
    if(id==='max'){
      await page.route('**/assets/effects/manifest.json',async route=>{const response=await route.fetch(),body=await response.json();body.statuses.RockUltiDamageReduction.LoopedEffect='changed-binding';await route.fulfill({json:body});},{times:1});
      await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');
      assert.match(await page.locator('dialog[open]').textContent(),/COULD NOT LOAD/);
      assert.equal(await page.evaluate(()=>window.__brawl.match),null);
      report.acquisition.push('Altered status FX binding rejects match entry before manifest commit; normal retry follows.');
      await page.locator('dialog[open] [data-action=close]').first().click();
    }
    await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
    await page.evaluate(async id=>{
      const {match:m,renderer:r}=window.__brawl;window.__statusStep=m.step.bind(m);m.step=(_dt,input)=>{if(input?.super)window.__statusInput=structuredClone(input);};
      if(m.player.brawler.id!==id)throw new Error('Actual selected brawler differs');
      m.bullets.length=m.areas.length=m.events.length=m.pickups.length=0;m.time=m.presentationTime=5;
      for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
      for(const f of m.fighters)Object.assign(f,{x:2+f.id,y:2,hp:10000,maxHp:10000,cooldown:9999,nextThink:Infinity,path:[],target:null,shield:0,statuses:[],burst:null,dash:null,lastCombat:5});
      Object.assign(m.player,{x:m.grid.width/2,y:m.grid.height*.65,cooldown:0,superCharge:1});
      Object.assign(m.fighters[1],{x:m.player.x+2,y:m.player.y});
      Object.assign(m.fighters[3],{x:m.player.x+2,y:m.player.y+1});
      const fx=r.effectGraphics;fx.clear();fx.unresolved.clear();window.__statusSounds=[];window.__statusMedia=[];const sourceSound=fx.sound;fx.setSoundHandler(name=>{window.__statusSounds.push(name);sourceSound(name);});
      await fx.ensure(m,m.data);r.combatCamera.reset();r.render(0,m,null,false,false);
    },id);
    await page.keyboard.press('KeyE');await page.mouse.click(640,250,{delay:100});await page.waitForFunction(()=>!!window.__statusInput);
    const actual=await page.evaluate(({id,dt})=>{
      const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,p=m.player;
      window.__statusStep(dt,window.__statusInput);
      const consumed=p.superCharge,burst=p.burst,bullets=m.bullets.length;
      for(let i=0;i<9;i++){window.__statusStep(dt);r.render(dt,m,null,false,false);}
      const inspect=()=>[...fx.instances.values()].map(i=>({id:i.id,name:i.name,position:i.position.toArray(),stopped:i.stoppedAt,parts:i.clips.reduce((n,c)=>n+c.display.lastParts.length,0)+i.emitters.reduce((n,e)=>n+[...e.displays.values()].reduce((n,d)=>n+d.lastParts.length,0),0)}));
      const first=inspect(),statuses=m.fighters.map(f=>({id:f.id,statuses:f.statuses.map(s=>s.source.Name)}));
      const hp=p.hp;m.damage(p,1000,m.fighters[3].id);const damage=hp-p.hp;
      const gl=r.renderer.getContext(),pixels=()=>{r.renderer.render(r.arena,r.camera);const p=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;};
      fx.root.visible=false;const hidden=pixels();fx.root.visible=true;const shown=pixels();let changedPixels=0;for(let i=0;i<shown.length;i+=4)if(shown[i]!==hidden[i]||shown[i+1]!==hidden[i+1]||shown[i+2]!==hidden[i+2])changedPixels++;
      const old={x:p.x,y:p.y},input={move:{x:0,y:1},aim:null,shoot:false,super:false,auto:false};
      for(let i=0;i<12;i++)window.__statusStep(dt,input);r.render(dt,m,null,false,false);
      const movement=Math.hypot(p.x-old.x,p.y-old.y),follow=m.areas.map(a=>({x:a.x,y:a.y,owner:a.followOwner})),position={x:p.x,y:p.y},weapon=m.attack(p,{x:p.x,y:p.y-3},false);
      r.render(0,m,null,false,false);
      const cooldown=p.cooldown,afterMoving=inspect();r.render(0,m,null,false,false);const paused=inspect();
      for(let i=0;i<330;i++){window.__statusStep(dt);if(i%3===0)r.render(dt,m,null,false,false);}
      r.render(0,m,null,false,false);const expired={statuses:p.statuses.length,areas:m.areas.length,instances:inspect()};
      const before=p.hp;p.shield=0;m.damage(p,1000,m.fighters[3].id);expired.damage=before-p.hp;
      window.__statusInspect=inspect;
      return{id,consumed,burst,bullets,first,statuses,damage,changedPixels,glError:gl.getError(),movement,expectedMovement:(Number(p.brawler.character.Speed)+(id==='max'?300:0))/300*.2,position,follow,weapon,cooldown,afterMoving,paused,expired,sounds:window.__statusSounds,media:window.__statusMedia,unresolved:[...m.unresolvedEffects],skills:[...m.unresolvedSkills],diagnostics:fx.diagnostics};
    },{id,dt:CONFIG.step});
    report.pending=actual;assert.equal(actual.consumed,0);assert.equal(actual.burst,null);assert.equal(actual.bullets,0);assert.ok(actual.changedPixels>0);assert.equal(actual.glError,0);assert.ok(Math.abs(actual.movement-actual.expectedMovement)<1e-7);assert.deepEqual(actual.afterMoving,actual.paused);
    assert.equal(actual.damage,id==='bolt'?700:1000);assert.equal(actual.expired.damage,1000);assert.equal(actual.expired.statuses,0);assert.equal(actual.expired.areas,0);
    const loop=id==='max'?'buff_speedup':'buff_shield';assert.ok(actual.first.some(i=>i.name===loop&&i.parts>0));assert.ok(!actual.expired.instances.some(i=>i.name===loop));
    assert.ok(actual.media.includes(AUDIO.sounds[id==='max'?'Max_Ulti':'Bolt_Ulti_Atk_SFX'].path),'Source Super sound did not reach real media playback');
    if(id==='max'){
      assert.ok(actual.statuses[1].statuses.includes('SpeedyUltiAreaSpeedBoost'));assert.deepEqual(actual.statuses[3].statuses,[]);assert.equal(actual.follow[0].x,actual.position.x);assert.equal(actual.follow[0].y,actual.position.y);assert.equal(actual.weapon,true);
    }else{assert.ok(actual.first.some(i=>i.name==='bolt_def_ulti'));assert.ok(actual.sounds.includes('Bolt_Ulti_Atk_SFX'));assert.equal(actual.weapon,true);assert.ok(!actual.skills.includes('RockWeapon'));}
    await page.evaluate(dt=>{
      const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,p=m.player;fx.clear();m.events.length=0;p.cooldown=0;p.burst=null;p.dash=null;p.superCharge=1;
      if(!m.attack(p,{x:p.x,y:p.y-2},true))throw new Error('Second cast rejected after expiry');
      for(let i=0;i<9;i++){window.__statusStep(dt);r.render(dt,m,null,false,false);}
    },CONFIG.step);
    await page.screenshot({path:`${CONFIG.output}/${id}-active.png`});
    const death=await page.evaluate(({dt,loop})=>{
      const {match:m,renderer:r}=window.__brawl,fx=r.effectGraphics,p=m.player;
      const active=[...fx.instances.values()].filter(i=>i.name===loop&&i.anchor?.id===p.id).map(i=>i.id);p.hp=0;p.respawn=99;window.__statusStep(dt);r.render(dt,m,null,false,false);
      const immediate=active.map(id=>({id,exists:fx.instances.has(id),stopped:fx.instances.get(id)?.stoppedAt}));
      for(let i=0;i<360;i++){window.__statusStep(dt);if(i%3===0)r.render(dt,m,null,false,false);}
      return{active,immediate,remaining:[...fx.instances.values()].filter(i=>active.includes(i.id)).length,diagnostics:fx.diagnostics};
    },{dt:CONFIG.step,loop});
    assert.ok(death.active.length>0);assert.equal(death.remaining,0);if(id==='bolt')assert.ok(death.immediate.every(i=>!i.exists));else assert.ok(death.immediate.every(i=>!i.exists||Number.isFinite(i.stopped)));
    await page.screenshot({path:`${CONFIG.output}/${id}-expired.png`});
    await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');assert.equal(await page.evaluate(()=>window.__brawl.renderer.effectGraphics.diagnostics.instances),0);
    report.checks.push({...actual,death});delete report.pending;console.log(`PASS ${id}: real Super input, modifiers, ${actual.changedPixels} FX pixels, expiry/death/exit cleanup`);await context.close();
  }
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();}
