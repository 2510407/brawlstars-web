import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {CustomBlending,DstColorFactor,ZeroFactor} from 'three';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/combat-shadows',timeout:60000};
const manifest=JSON.parse(await readFile('public/assets/combat-shadows/manifest.json','utf8'));
const entry=manifest.graphs['sc/ui.sc'],graph=JSON.parse(await readFile('public'+entry.path,'utf8'));
const report={status:'running',build:manifest.build,checks:[],summons:[],injected:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
 page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
 page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400&&!(r.status()===503&&r.url().endsWith(entry.path)))report.failures.push(`${r.status()} ${r.url()}`);});
 await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
 const loaded=await page.evaluate(()=>[...window.__brawl.library.models.keys()]);
 assert.ok(!loaded.includes('bear')&&!loaded.includes('turret'));for(const b of Object.values(manifest.summons))assert.ok(loaded.includes(b.actor));
 report.checks.push('Startup acquires the identity-checked source summon actors; legacy fitted pet files are not loaded');
 await page.route('**'+entry.path,route=>route.fulfill({status:503,body:'Injected shadow graph failure'}),{times:1});
 await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');assert.match(await page.locator('dialog[open]').textContent(),/HTTP 503/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);
 report.injected.push('Shadow graph HTTP 503 prevents match entry');await page.locator('dialog[open] [data-action=close]').first().click();
 await page.route('**'+graph.textures[0].path,async route=>{const response=await route.fetch(),body=await response.body();body[body.length-1]^=1;await route.fulfill({response,body});},{times:1});
 await page.locator('[data-action=play]').click();await page.waitForSelector('dialog[open]');assert.match(await page.locator('dialog[open]').textContent(),/identity changed/);assert.equal(await page.evaluate(()=>window.__brawl.match),null);
 report.injected.push('Changed shadow PNG SHA-256 prevents match entry');await page.locator('dialog[open] [data-action=close]').first().click();
 await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
 const initial=await page.evaluate(()=>{
  const {match:m,renderer:r}=window.__brawl;m.step=()=>{};m.time=m.presentationTime=5;m.events.length=m.bullets.length=m.areas.length=m.pickups.length=0;
  for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
  m.fighters.forEach((f,i)=>Object.assign(f,{x:m.grid.width/2+(i%3-1)*3,y:m.grid.height*.65+(i<3?0:-3),shield:0,hp:f.maxHp,dash:null}));
  r.combatCamera.reset();r.render(0,m,null,false,false);
  const shadow=r.combatShadowGraphics.instances.get(m.player.id),mesh=[...shadow.clip.meshes.values()][0];
  const cast=[];for(const a of r.actors.values())a.root.traverse(n=>{if(n.isMesh)cast.push(n.castShadow);});
  return{diagnostics:r.combatShadowGraphics.diagnostics,parts:shadow.clip.lastParts,scale:shadow.clip.root.scale.toArray(),rotation:shadow.clip.root.rotation.toArray(),
    blend:{mode:mesh.material.blending,src:mesh.material.blendSrc,dst:mesh.material.blendDst,alpha:mesh.material.uniforms.multiply.value.w},cast};
 });
 assert.equal(initial.diagnostics.instances.length,6);assert.ok(initial.diagnostics.instances.every(i=>i.visible&&!i.failure));assert.equal(initial.parts[0].blend,3);assert.equal(initial.blend.mode,CustomBlending);assert.equal(initial.blend.src,DstColorFactor);assert.equal(initial.blend.dst,ZeroFactor);assert.equal(initial.blend.alpha,64/255);assert.ok(initial.cast.length&&initial.cast.every(v=>v===false));assert.ok(Math.abs(initial.rotation[0]+Math.PI/2)<1e-10);
 report.checks.push({name:'Six original shadow components use the source multiply blend, tint and ground basis; actors no longer cast invented directional silhouettes',initial});await page.screenshot({path:`${CONFIG.output}/normal-combat.png`});
 const pixels=await page.evaluate(()=>{
  const {match:m,renderer:r}=window.__brawl,g=r.combatShadowGraphics;
  for(const a of r.actors.values())a.root.visible=false;for(const i of r.fighterFloorGraphics.instances.values())i.root.visible=false;for(const i of g.instances.values())i.root.visible=false;
  const s=g.instances.get(m.player.id),canvas=r.canvas,c=document.createElement('canvas');c.width=canvas.width;c.height=canvas.height;const ctx=c.getContext('2d');
  r.renderer.render(r.arena,r.camera);ctx.drawImage(canvas,0,0);const off=ctx.getImageData(0,0,c.width,c.height).data;
  s.root.visible=true;r.renderer.render(r.arena,r.camera);ctx.clearRect(0,0,c.width,c.height);ctx.drawImage(canvas,0,0);const on=ctx.getImageData(0,0,c.width,c.height).data;
  let darker=0,brighter=0,changed=0;for(let i=0;i<off.length;i+=4){const a=on[i]+on[i+1]+on[i+2],b=off[i]+off[i+1]+off[i+2];if(a!==b)changed++;if(a<b)darker++;if(a>b)brighter++;}
  r.render(0,m,null,false,false);return{darker,brighter,changed};
 });assert.ok(pixels.darker>0);assert.equal(pixels.brighter,0);report.checks.push({name:'Actual GPU shadow pixels multiply/darken the existing arena instead of adding a colored overlay',pixels});
 const recovery=await page.evaluate(()=>{
  const {match:m,renderer:r}=window.__brawl,g=r.combatShadowGraphics,p=m.player,x=p.x,s=()=>g.diagnostics.instances.find(i=>i.id===p.id);
  const before=s();p.dash={origin:{x:p.x-3,y:p.y},jump:true};r.render(0,m,null,false,false);const jump={shadow:s(),body:r.fighterBodies.get(p.id).diagnostics};p.dash=null;
  p.x=NaN;r.render(0,m,null,false,false);const rejected=s();p.x=x;r.render(0,m,null,false,false);const recovered=s();
  p.hp=0;r.render(0,m,null,false,false);const dead=s();p.hp=p.maxHp;r.render(0,m,null,false,false);return{before,jump,rejected,recovered,dead};
 });assert.equal(recovery.jump.shadow.scale,recovery.before.scale);assert.deepEqual(recovery.jump.shadow.position,recovery.before.position);assert.ok(recovery.jump.body.position[1]>1);assert.equal(recovery.rejected.visible,false);assert.match(recovery.rejected.failure,/snapshot/);assert.equal(recovery.recovered.failure,null);assert.equal(recovery.dead.visible,false);report.checks.push({name:'Jumping leaves the source shadow on the ground at unchanged size; invalid snapshots and death hide it, recovery restores it',recovery});
 await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');assert.equal(await page.evaluate(()=>window.__brawl.renderer.combatShadowGraphics.diagnostics.instances.length),0);
 for(const id of ['nita','jessie']){
  await page.evaluate(id=>{window.__brawl.store.value.selected=id;},id);await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  const actual=await page.evaluate(()=>{
   const {match:m,renderer:r,library:l}=window.__brawl;m.step=()=>{};m.time=m.presentationTime=5;m.events.length=m.bullets.length=m.areas.length=0;
   for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
   const p=m.player;p.x=m.grid.width/2;p.y=m.grid.height*.65;p.cooldown=0;p.superCharge=1;p.angle=.5;
   const created=m.attack(p,{x:p.x+2,y:p.y},true),pet=m.pets.at(-1);r.combatCamera.reset();r.render(0,m,null,false,false);
   const a=r.petActors.get(pet.id),source=l.combatPetSource(pet.kind),object=a.root.children[0],original=l.models.get(source.id).scene;
   const normal=values=>values.map(v=>typeof v==='number'&&v===0?0:v),local=n=>({position:normal(n.position.toArray()),scale:normal(n.scale.toArray()),rotation:normal(n.rotation.toArray())});
   const sourceRoot=local(original),actualRoot=local(object),spawn={body:r.petBodies.get(pet.id).body.diagnostics,animation:a.current,source:source.id,shadow:r.combatShadowGraphics.diagnostics.instances.find(i=>i.id===pet.id)};
   const target=m.fighters.find(f=>f.team!==pet.team);for(const f of m.fighters)if(f!==target&&f.team!==pet.team)f.hp=0;
   target.x=pet.x+.5;target.y=pet.y;pet.cooldown=0;m.stepPets(.05);r.render(.05,m,null,false,false);
   const attack={sequence:pet.attackSequence,animation:a.current,time:a.mixer.time,angle:pet.angle};
   target.x=pet.x+8;pet.cooldown=100;m.stepPets(.05);r.render(1,m,null,false,false);r.render(0,m,null,false,false);const motion={moving:pet.moving,animation:a.current,angle:pet.angle};
   const px=pet.x;pet.x=NaN;r.render(0,m,null,false,false);const invalid={body:r.petBodies.get(pet.id).body.diagnostics,shadow:r.combatShadowGraphics.diagnostics.instances.find(i=>i.id===pet.id)};pet.x=px;r.render(0,m,null,false,false);
   const recovered=r.petBodies.get(pet.id).body.diagnostics;
   let disposed=0;const materials=new Set();a.root.traverse(n=>{if(n.isMesh)for(const mat of Array.isArray(n.material)?n.material:[n.material])materials.add(mat);});for(const mat of materials)mat.addEventListener('dispose',()=>disposed++);
   const kind=pet.kind;pet.kind=kind==='bear'?'turret':'bear';r.render(0,m,null,false,false);const drift={visible:a.root.visible,failure:r.petBodies.get(pet.id).failure};pet.kind=kind;r.render(0,m,null,false,false);
   pet.hp=0;r.render(0,m,null,false,false);const removed={actor:r.petActors.has(pet.id),body:r.petBodies.has(pet.id),shadow:r.combatShadowGraphics.instances.has(pet.id),disposed,materials:materials.size};
   p.cooldown=0;p.superCharge=1;m.attack(p,{x:p.x+2,y:p.y},true);r.render(0,m,null,false,false);const next=m.pets.at(-1);return{created,kind:pet.kind,sourceRoot,actualRoot,spawn,attack,motion,invalid,recovered,drift,removed,recast:{newId:next.id,oldId:pet.id,actors:r.petActors.size,shadows:r.combatShadowGraphics.diagnostics.instances.length}};
  });
  assert.equal(actual.created,true);assert.deepEqual(actual.actualRoot,actual.sourceRoot);assert.equal(actual.spawn.source,manifest.summons[actual.kind].actor);assert.equal(actual.spawn.body.failure,null);assert.ok(Math.abs(actual.spawn.body.nativeBaseScale-Math.fround(Math.fround(34.4)*Math.fround(116*Math.fround(.01))))<1e-6);assert.equal(actual.spawn.animation,'idle');assert.equal(actual.spawn.shadow.failure,null);
  assert.equal(actual.attack.sequence,1);assert.equal(actual.attack.animation,'attack');assert.equal(actual.motion.moving,actual.kind==='bear');assert.equal(actual.motion.animation,actual.kind==='bear'?'walk':'idle');assert.equal(actual.invalid.body.visible,false);assert.equal(actual.invalid.shadow.visible,false);assert.equal(actual.recovered.failure,null);assert.equal(actual.drift.visible,false);assert.match(actual.drift.failure,/binding/);assert.equal(actual.removed.actor,false);assert.equal(actual.removed.body,false);assert.equal(actual.removed.shadow,false);assert.equal(actual.removed.disposed,actual.removed.materials);assert.ok(actual.removed.disposed>0);assert.notEqual(actual.recast.newId,actual.recast.oldId);assert.equal(actual.recast.actors,1);
  report.summons.push({id,...actual});await page.screenshot({path:`${CONFIG.output}/${id}-summon.png`});
  await page.keyboard.press('Escape');const paused=await page.evaluate(()=>[...window.__brawl.renderer.petActors.values()][0].mixer.time);await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>[...window.__brawl.renderer.petActors.values()][0].mixer.time),paused);
  await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');assert.equal(await page.evaluate(()=>window.__brawl.renderer.petBodies.size),0);
 }
 report.checks.push('Both actual Super actions create source-scaled, source-material summons with matching shadows, idle/walk/attack transitions, pause, identity/failure recovery and material disposal on death/recast/exit');
 for(const size of [{width:844,height:390},{width:390,height:844}]){await page.setViewportSize(size);await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');assert.ok(await page.evaluate(()=>window.__brawl.renderer.combatShadowGraphics.diagnostics.instances.every(i=>!i.failure)));await page.screenshot({path:`${CONFIG.output}/viewport-${size.width}x${size.height}.png`});await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');}
 report.checks.push('Source shadows acquire and clear through landscape and portrait match restarts');
 const disposed=await page.evaluate(()=>{const g=window.__brawl.renderer.combatShadowGraphics,counts={geometry:0,texture:0},expected={geometry:g.library.geometries.size,texture:g.textures.length};for(const x of g.library.geometries.values())x.addEventListener('dispose',()=>counts.geometry++);for(const x of g.textures)x.addEventListener('dispose',()=>counts.texture++);g.release();return{counts,expected,state:g.diagnostics};});assert.deepEqual(disposed.counts,disposed.expected);assert.ok(disposed.counts.geometry>0&&disposed.counts.texture>0);assert.equal(disposed.state.prepared,false);
 let release,entered;const gate=new Promise(r=>release=r),pending=new Promise(r=>entered=r);await page.route('**'+entry.path,async route=>{entered();await gate;await route.continue();},{times:1});
 await page.evaluate(()=>{window.__lateShadow=window.__brawl.renderer.combatShadowGraphics.ensure(window.__brawl.ui.data).then(()=>null,e=>e.message);});await pending;await page.evaluate(()=>window.__brawl.renderer.combatShadowGraphics.release());release();const late=await page.evaluate(async()=>({error:await window.__lateShadow,state:window.__brawl.renderer.combatShadowGraphics.diagnostics}));assert.match(late.error,/cancelled/);assert.equal(late.state.prepared,false);assert.equal(late.state.textures,0);await page.evaluate(()=>window.__brawl.renderer.combatShadowGraphics.ensure(window.__brawl.ui.data));assert.equal(await page.evaluate(()=>window.__brawl.renderer.combatShadowGraphics.diagnostics.prepared),true);report.checks.push({name:'Actual geometry/texture disposal, delayed acquisition cancellation and fresh retry',disposed,late});
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({status:report.status,checks:report.checks.length,summons:report.summons.length,injected:report.injected.length,errors:report.errors,failures:report.failures}));}
