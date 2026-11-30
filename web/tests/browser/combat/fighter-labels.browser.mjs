import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const VIEWPORT = JSON.parse(await readFile(new URL('../../../../research/native/viewport/fixtures.json', import.meta.url), 'utf8'));
const sourceScale = (width, height) => VIEWPORT.cases.find(c => c.device.width === width && c.device.height === height && !c.device.left && !c.device.right).result.scale;

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/fighter-labels',timeout:60000};
const data=JSON.parse(await readFile(new URL('../../../public/assets/native/fighter_labels/data.json',import.meta.url),'utf8'));
const report={status:'running',build:data.build,checks:[],injected:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});
const browser=await chromium.launch({headless:true});let page;
try{
  page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400&&!(r.status()===503&&r.url().endsWith('/fighter_labels/ui.json')))report.failures.push(`${r.status()} ${r.url()}`);});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
  await page.route('**/fighter_labels/ui.json',route=>route.fulfill({status:503,body:'Injected fighter graph failure'}),{times:1});
  await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(),/HTTP 503/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.injected.push('Graph HTTP 503 prevents match entry');
  await page.locator('dialog[open] [data-action=close]').first().click();
  const sprite=Object.keys(data.sprites)[0];
  await page.route('**'+sprite,async route=>{const response=await route.fetch(),body=await response.body();body[body.length-1]^=1;await route.fulfill({response,body});},{times:1});
  await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(),/identity changed/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.injected.push('Changed raster SHA-256 prevents match entry');
  await page.locator('dialog[open] [data-action=close]').first().click();
  await page.locator('[data-action=play]').click();await page.waitForSelector('.native-fighter-label svg');
  await page.evaluate(()=>{
    const m=window.__brawl.match;m.step=()=>{};m.time=m.presentationTime=5;
    m.pickups.length=m.events.length=m.bullets.length=m.areas.length=m.crates.length=0;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
    const origin={x:m.player.x,y:m.player.y};
    for(const f of m.fighters)Object.assign(f,{x:origin.x+(f.id%3-1)*3,y:origin.y-Math.floor(f.id/3)*4,hp:4000,maxHp:4000,shield:0,dash:null,burst:null,moving:false,cooldown:9999,nextThink:Infinity,ammo:Number(f.brawler.weapon.MaxCharge),gems:0,power:0});
    Object.assign(m.player,{gems:7,name:'Ritmada'});
  });
  await page.waitForTimeout(200);
  const initial=await page.locator('.native-fighter-label').evaluateAll(elements=>elements.map(e=>({id:e.dataset.fighterId,hidden:e.hidden,role:e.dataset.role,root:e.dataset.sourceExport,hp:e.dataset.hpFrame,failure:e.dataset.failure,text:e.textContent})));
  assert.equal(initial.length,6);assert.ok(initial.every(e=>!e.hidden&&!e.failure&&e.hp==='0'));assert.equal(initial.filter(e=>e.role==='self').length,1);assert.equal(initial.filter(e=>e.role==='ally').length,2);assert.equal(initial.filter(e=>e.role==='enemy').length,3);
  assert.equal(await page.locator('.health-track,.ammo-track,.fighter-pickup').count(),0);
  assert.equal(await page.locator('[data-fighter-id="0"] [data-native-path$="/stars/txt"]').textContent(),'7');
  await page.screenshot({path:`${CONFIG.output}/match.png`});report.checks.push('Six fighters use source self/ally/enemy graphs, HP, names and gem counter; generic CSS bars are absent');
  const glows=await page.evaluate(async()=>{
    const {FighterLabelView}=await import('/src/ui/combat/native-fighter-labels.ts');const {ui,match:m}=window.__brawl;
    const view=new FighterLabelView(ui.assets.fighterLabels,31337),fighter={...m.player,hp:4000,maxHp:4000,ammo:3,gems:0};const out=[];
    for(const gems of [0,1,2,3,4,11]){fighter.gems=gems;view.update(fighter,'self','GemGrab',true,0,0,0,1);out.push({gems,visible:[1,2,3].filter(n=>view.element.querySelector(`[data-native-path$="/stars/glow_state${n}"],[data-native-loop$="/stars/glow_state${n}"]`))});}
    const numericSize=view.element.querySelector('[data-native-path$="/hpNumber"] text').getAttribute('font-size');
    fighter.hp=2000;view.update(fighter,'self','GemGrab',true,.1,0,0,1);const medium={tint:view.element.dataset.healthTint,matrix:view.element.querySelector('filter[id^="fighter-health-"] feColorMatrix').getAttribute('values')};
    fighter.hp=1000;view.update(fighter,'self','GemGrab',true,.1,0,0,1);const low=view.element.dataset.healthTint;view.update(fighter,'self','GemGrab',true,0,0,0,1);const paused=view.element.dataset.healthTint;
    fighter.hp=4000;view.update(fighter,'self','GemGrab',true,.1,0,0,1);const full=view.element.dataset.healthTint;
    const originalSourceFilters=[...view.element.querySelectorAll('filter[id*="color-"] feColorMatrix')].map(e=>e.getAttribute('values'));
    view.dispose();return{out,numericSize,medium,low,paused,full,originalSourceFilters};
  });
  assert.deepEqual(glows.out.map(x=>x.visible),[[],[],[1],[2],[3],[3]]);assert.equal(glows.numericSize,'20');assert.ok(Number(glows.medium.tint)>120);assert.ok(Number(glows.low)>120);assert.equal(glows.low,glows.paused);assert.equal(glows.full,'0');
  report.checks.push({name:'Source item glow thresholds, isolated health pulse, paused phase and authored numeric font size',glows});
  const moving='[data-fighter-id="0"] [data-native-loop$="/stars/glow_state3"] [data-native-motion]';
  const firstGlow=await page.locator(moving).evaluateAll(elements=>elements.map(e=>e.style.display).join(','));
  await page.waitForFunction(({selector,before})=>[...document.querySelectorAll(selector)].map(e=>e.style.display).join(',')!==before,{selector:moving,before:firstGlow});
  await page.keyboard.press('Escape');await page.waitForTimeout(80);
  const pausedGlow=await page.locator(moving).evaluateAll(elements=>elements.map(e=>e.style.display).join(','));await page.waitForTimeout(120);
  assert.equal(await page.locator(moving).evaluateAll(elements=>elements.map(e=>e.style.display).join(',')),pausedGlow);await page.locator('[data-action=resume]').click();
  report.checks.push('Original 121-frame gem halo animates in match and freezes while paused');
  const formulas=await page.evaluate(async()=>{
    const {healthFrame,DamageTrail,ammoFrames,ammoLayout}=await import('/src/ui/combat/native-fighter-labels.ts');
    const trail=new DamageTrail(),damage=[trail.update(0,0),trail.update(50,0),trail.update(50,.34),trail.update(50,.02),trail.update(50,.1),trail.update(10,0)];
    const roster=window.__brawl.ui.data.roster;
    return{health:[4000,3999,2000,1,0].map(h=>healthFrame(h,4000)),damage,ammo:['carl','lily','shelly','max','amber','gigi','katanakid','tracker'].map(id=>{const w=roster.find(b=>b.id===id).weapon;return{id,...ammoLayout(w),frames:ammoFrames(Number(w.MaxCharge)/2,w)};})};
  });
  assert.deepEqual(formulas.health,[0,1,50,99,99]);assert.deepEqual(formulas.damage,[0,0,0,2,12,10]);
  assert.deepEqual(formulas.ammo.find(a=>a.id==='amber').frames,[49]);assert.deepEqual(formulas.ammo.find(a=>a.id==='gigi').frames,[49]);
  assert.deepEqual(formulas.ammo.find(a=>a.id==='max').frames,[99,99,0,0]);assert.equal(formulas.ammo.find(a=>a.id==='katanakid').name,'reload_3');assert.equal(formulas.ammo.find(a=>a.id==='tracker').name,'reload');
  report.checks.push({name:'Integer complement, source damage delay/rate/healing, 1/2/3/4/40/10 ammo and BooleanAttributes selection',formulas});
  const roster=await page.evaluate(async()=>{
    const {FighterLabelView}=await import('/src/ui/combat/native-fighter-labels.ts');
    const {ui,match:m}=window.__brawl, library=ui.assets.fighterLabels;const out=[];
    for(const brawler of ui.data.roster){
      for(const role of ['self','ally','enemy']){
        const view=new FighterLabelView(library,11111),fighter={...m.player,brawler,ammo:Number(brawler.weapon.MaxCharge)/2,hp:1234,maxHp:4000,name:'<img src=x onerror=alert(1)> & Ritmada',gems:11,power:4};
        view.update(fighter,role,'GemGrab',true,0,100,200,1);
        if(view.element.hidden||view.element.querySelector('img,script')||view.element.dataset.failure)throw Error(`Invalid ${brawler.id}/${role}: ${view.element.dataset.failure}`);
        out.push({id:brawler.id,role,layout:view.element.dataset.ammoLayout,ammo:view.element.dataset.ammoFrames,health:view.element.dataset.hpFrame});view.dispose();
      }
    }
    return out;
  });assert.equal(roster.length,333);report.checks.push({name:'All 111 source bindings render all three roles with escaped operator names',views:roster.length});
  const lifecycle=await page.evaluate(async()=>{
    const {FighterLabelView}=await import('/src/ui/combat/native-fighter-labels.ts');const {ui,match:m}=window.__brawl;
    const view=new FighterLabelView(ui.assets.fighterLabels,22222),fighter={...m.player,hp:4000,maxHp:4000,ammo:3,gems:0,power:0};
    const update=(dt=0,visible=true)=>view.update(fighter,'self','Showdown',visible,dt,100,200,1);
    update();fighter.hp=1000;update();const damaged=view.element.dataset.damageFrame;update(0);const paused=view.element.dataset.damageFrame;
    update(.36);const advanced=view.element.dataset.damageFrame;
    const failures=[];
    for(const [key,value] of [['ammo',NaN],['hp',Infinity],['maxHp',0],['gems',1.5]]){const old=fighter[key];fighter[key]=value;update();failures.push({key,hidden:view.element.hidden,children:view.element.childElementCount,reason:view.element.dataset.failure,hpFrame:view.element.dataset.hpFrame??null,accessible:view.element.getAttribute('aria-label')});fighter[key]=old;update();}
    const recovered=view.element.dataset.damageFrame;
    update(0,false);fighter.hp=4000;update();const reappeared=view.element.dataset.damageFrame;
    fighter.hp=0;update();const dead=view.element.hidden;fighter.hp=4000;fighter.power=8;update();const power=view.element.querySelector('[data-native-path$="/player_buffs/buff_text"]').textContent;
    const hasGem=!!view.element.querySelector('[data-native-path$="/stars"]');
    view.dispose();return{damaged,paused,advanced,failures,recovered,reappeared,dead,power,hasGem,disposed:view.element.childElementCount};
  });
  assert.equal(lifecycle.damaged,'0');assert.equal(lifecycle.paused,'0');assert.equal(lifecycle.advanced,'36');assert.equal(lifecycle.recovered,'75');assert.equal(lifecycle.reappeared,'0');assert.ok(lifecycle.failures.every(f=>f.hidden&&f.children===0&&f.reason&&f.hpFrame===null&&f.accessible===null));assert.equal(lifecycle.dead,true);assert.equal(lifecycle.power,'8');assert.equal(lifecycle.hasGem,false);assert.equal(lifecycle.disposed,0);
  report.checks.push({name:'Pause, damage trail, invalid full snapshots, recovery, fog/death/respawn, power counter and disposal',lifecycle});
  const bounty=await page.evaluate(async()=>{
    const {FighterLabelView}=await import('/src/ui/combat/native-fighter-labels.ts');const {ui,match:m}=window.__brawl;
    const view=new FighterLabelView(ui.assets.fighterLabels,22223),fighter={...m.player,hp:4000,maxHp:4000,ammo:3,gems:99,power:4};const out=[];
    for(const kills of [0,1,5,100]){fighter.kills=kills;view.update(fighter,'self','Bounty',true,0,0,0,1);out.push({kills,stars:!!view.element.querySelector('[data-native-path$="/wanted_star"]'),gem:!!view.element.querySelector('[data-native-path$="/stars"]'),power:!!view.element.querySelector('[data-native-path$="/player_buffs"]'),shapes:view.element.querySelector('[data-native-path$="/wanted_star"]').childElementCount});}
    view.dispose();return out;
  });assert.ok(bounty.every(b=>b.stars&&!b.gem&&!b.power&&b.shapes>0));report.checks.push({name:'Bounty uses the source wanted-star timeline and current local score value, without GemGrab/Showdown counters',bounty});
  const player=page.locator('[data-fighter-id="0"]');
  await page.evaluate(()=>{window.__brawl.match.player.hp=1000;window.__brawl.match.player.ammo=1.25;});await page.waitForFunction(()=>document.querySelector('[data-fighter-id="0"]').dataset.hpFrame==='75');
  await page.screenshot({path:`${CONFIG.output}/damage.png`});
  const scale=()=>player.evaluate(e=>new DOMMatrix(getComputedStyle(e).transform).a);
  assert.equal(await scale(),sourceScale(1280,720));
  await page.setViewportSize({width:844,height:390});await page.waitForTimeout(200);assert.ok(Math.abs(await scale()-sourceScale(844,390))<.00001);
  await page.screenshot({path:`${CONFIG.output}/touch-size.png`});
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);assert.ok(Math.abs(await scale()-sourceScale(390,844))<.00001);
  await page.screenshot({path:`${CONFIG.output}/portrait.png`});report.checks.push('Projected actor origins and source badge offsets rescale at 1280×720, 844×390 and 390×844');
  await page.setViewportSize({width:1280,height:720});
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');
  assert.equal(await page.locator('.native-fighter-label').count(),0);report.checks.push('Returning to lobby removes every fighter view');
  const released=await page.evaluate(async()=>{
    const assets=window.__brawl.ui.assets;let count=0;const original=URL.revokeObjectURL;
    URL.revokeObjectURL=(url)=>{count++;original(url);};assets.releaseFighterLabels();URL.revokeObjectURL=original;
    return{count,retained:!!assets.fighterLabels};
  });assert.equal(released.count,Object.keys(data.sprites).length);assert.equal(released.retained,false);report.checks.push({name:'Releasing the source package revokes all verified raster URLs',released});
  let release,entered;const gate=new Promise(resolve=>release=resolve),pending=new Promise(resolve=>entered=resolve);
  await page.route('**/fighter_labels/ui.json',async route=>{entered();await gate;await route.continue();},{times:1});
  await page.evaluate(()=>{
    const assets=window.__brawl.ui.assets;window.__revokedLabels=0;window.__originalLabelRevoke=URL.revokeObjectURL;
    URL.revokeObjectURL=url=>{window.__revokedLabels++;window.__originalLabelRevoke(url);};
    window.__lateLabelRequest=assets.ensureFighterLabels().then(()=>({error:null}),error=>({error:error.message}));
  });await pending;await page.evaluate(()=>window.__brawl.ui.assets.releaseFighterLabels());release();
  const late=await page.evaluate(async()=>{const result=await window.__lateLabelRequest;URL.revokeObjectURL=window.__originalLabelRevoke;return{...result,revoked:window.__revokedLabels,retained:!!window.__brawl.ui.assets.fighterLabels};});
  assert.match(late.error,/cancelled/);assert.equal(late.retained,false);assert.equal(late.revoked,Object.keys(data.sprites).length);report.checks.push({name:'An acquisition completing after release cannot commit and revokes all newly decoded rasters',late});
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({status:report.status,checks:report.checks.length,injected:report.injected.length,errors:report.errors,failures:report.failures}));}
