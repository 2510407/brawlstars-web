import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/combat-body',timeout:60000,columns:8,cellWidth:180,cellHeight:170,crop:160};
const data=JSON.parse(await readFile('public/assets/game-data.json','utf8'));
const report={status:'running',build:data.build,models:[],checks:[],errors:[],failures:[],nativeAndroidComparison:'unrun'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
  page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
  await page.goto(CONFIG.url);await page.waitForSelector('.native-home');await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  await page.evaluate(({config,count})=>{
    const {match:m,renderer:r}=window.__brawl;m.step=()=>{};m.time=m.presentationTime=5;m.bullets.length=m.areas.length=m.pickups.length=m.events.length=0;
    for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
    m.fighters.forEach((f,i)=>Object.assign(f,{x:m.grid.width*.55,y:m.grid.height*.65,hp:i?0:f.maxHp,respawn:0,shield:0,dash:null,angle:Math.PI/2,moving:false}));
    window.__bodyBrawler=m.player.brawler;r.combatCamera.reset();r.render(0,m,null,false,false);window.__bodyRender=r.render.bind(r);r.render=()=>{};
    const sheet=document.createElement('canvas');sheet.width=config.columns*config.cellWidth;sheet.height=Math.ceil(count/config.columns)*config.cellHeight;window.__bodySheet=sheet;
  },{config:CONFIG,count:data.roster.length});
  for(let index=0;index<data.roster.length;index++){
    const id=data.roster[index].id;
    const actual=await page.evaluate(async({id,index,config})=>{
      const {CombatBody}=await import('/src/render/combat/combat-body.ts');
      const {match:m,renderer:r,library:l,ui}=window.__brawl,b=ui.data.roster.find(b=>b.id===id);await l.ensure([id]);
      const old=r.actors.get(m.player.id);old.stop();r.world.remove(old.root);
      const actor=l.combatActor(id);r.actors.set(m.player.id,actor);r.fighterBodies.set(m.player.id,new CombatBody(actor.root,b,ui.data.build));r.world.add(actor.root);m.player.brawler=b;
      r.fighterFloorGraphics.clear();for(const f of m.fighters)r.world.add(r.fighterFloorGraphics.create(f,f.id===m.player.id?'self':f.team===m.player.team?'ally':'enemy'));
      r.combatShadowGraphics.clear();for(const f of m.fighters)r.world.add(r.combatShadowGraphics.create(f.id,f.brawler.id));
      const object=actor.root.children[0],original=l.models.get(id).scene;
      const clean=values=>values.map(v=>typeof v==='number'&&v===0?0:v);
      const sourceRoot={position:clean(original.position.toArray()),rotation:clean(original.rotation.toArray()),scale:clean(original.scale.toArray())};
      const instanceRoot={position:clean(object.position.toArray()),rotation:clean(object.rotation.toArray()),scale:clean(object.scale.toArray())};
      actor.update(.25);window.__bodyRender(0,m,null,false,false);actor.root.updateMatrixWorld(true);
      let invalid=false;actor.root.traverse(n=>{if(!n.matrixWorld.elements.every(Number.isFinite))invalid=true;});
      const canvas=r.canvas,frame=document.createElement('canvas');frame.width=canvas.width;frame.height=canvas.height;const ctx=frame.getContext('2d');ctx.drawImage(canvas,0,0);const on=ctx.getImageData(0,0,frame.width,frame.height).data;
      actor.root.visible=false;r.renderer.render(r.arena,r.camera);ctx.clearRect(0,0,frame.width,frame.height);ctx.drawImage(canvas,0,0);const off=ctx.getImageData(0,0,frame.width,frame.height).data;
      let bodyPixels=0;for(let i=0;i<on.length;i+=4)if(on[i]!==off[i]||on[i+1]!==off[i+1]||on[i+2]!==off[i+2])bodyPixels++;
      actor.root.visible=true;r.renderer.render(r.arena,r.camera);
      const anchor=actor.root.position.clone().project(r.camera),ratio=canvas.width/canvas.clientWidth;
      const sx=(anchor.x*.5+.5)*canvas.width-config.crop*ratio/2,sy=(-anchor.y*.5+.5)*canvas.height-config.crop*ratio*.8;
      const sheet=window.__bodySheet.getContext('2d'),x=index%config.columns*config.cellWidth,y=Math.floor(index/config.columns)*config.cellHeight;
      sheet.fillStyle='#19395c';sheet.fillRect(x,y,config.cellWidth,config.cellHeight);sheet.drawImage(canvas,sx,sy,config.crop*ratio,config.crop*ratio,x,y,config.cellWidth,config.cellHeight-22);
      sheet.fillStyle='#fff';sheet.font='13px sans-serif';sheet.fillText(`${b.name} · ${b.character.Scale}%`,x+4,y+config.cellHeight-6);
      return{id,sourceRoot,instanceRoot,invalid,bodyPixels,body:r.fighterBodies.get(m.player.id).diagnostics,floor:r.fighterFloorGraphics.diagnostics.instances.find(i=>i.id===m.player.id),shadow:r.combatShadowGraphics.diagnostics.instances.find(i=>i.id===m.player.id)};
    },{id,index,config:CONFIG});
    assert.deepEqual(actual.instanceRoot,actual.sourceRoot,`${id}: source root changed`);assert.equal(actual.invalid,false,id);assert.ok(actual.bodyPixels>0,`${id}: body produced no GPU pixels`);assert.equal(actual.body.failure,null,id);assert.equal(actual.floor.failure,null,id);assert.equal(actual.floor.visible,true,id);assert.equal(actual.shadow.failure,null,id);assert.equal(actual.shadow.visible,true,id);report.models.push(actual);if((index+1)%20===0)console.log(`combat bodies ${index+1}/${data.roster.length}`);
  }
  await writeFile(`${CONFIG.output}/roster.png`,Buffer.from(await page.evaluate(()=>window.__bodySheet.toDataURL('image/png').split(',')[1]),'base64'));
  report.checks.push('All 111 fighters render actual body pixels in the combat scene with finite transforms and untouched source GLB roots');
  const states=await page.evaluate(async()=>{
    const {match:m,renderer:r}=window.__brawl,body=r.fighterBodies.get(m.player.id),source=m.player.brawler.character.Scale,out=[];
    for(const angle of [0,Math.PI/2,Math.PI,Math.PI*1.5]){m.player.angle=angle;window.__bodyRender(0,m,null,false,false);out.push({inputAngle:angle,...body.diagnostics});}
    const original={x:m.player.x,power:m.player.power};m.player.power=10;m.player.shield=5;window.__bodyRender(0,m,null,false,false);const shield=body.diagnostics;
    m.time+=.15;window.__bodyRender(0,m,null,false,false);const shieldLater=body.diagnostics;
    m.player.angle=NaN;window.__bodyRender(0,m,null,false,false);const rejected={body:body.diagnostics,label:r.labels.get(m.player.id).element.hidden,floor:r.fighterFloorGraphics.diagnostics.instances[0]};
    m.player.angle=0;window.__bodyRender(0,m,null,false,false);const recovered=body.diagnostics;
    m.player.hp=0;window.__bodyRender(0,m,null,false,false);const dead=body.diagnostics;m.player.hp=m.player.maxHp;
    m.player.dash={origin:{x:m.player.x-3,y:m.player.y},jump:true};window.__bodyRender(0,m,null,false,false);const jump={body:body.diagnostics,floor:{...r.fighterFloorGraphics.diagnostics.instances[0],position:r.fighterFloorGraphics.instances.get(m.player.id).root.position.toArray()}};m.player.dash=null;
    m.player.brawler.character.Scale='invalid';window.__bodyRender(0,m,null,false,false);const changed=body.diagnostics;m.player.brawler.character.Scale=source;window.__bodyRender(0,m,null,false,false);
    m.player.power=original.power;m.player.shield=0;
    return{out,shield,shieldLater,rejected,recovered,dead,jump,changed};
  });
  report.states=states;
  assert.notEqual(states.out[0].angle,states.out[1].angle);assert.deepEqual(states.shield.scale,states.shieldLater.scale);assert.deepEqual(states.shield.scale,states.out[0].scale);
  assert.equal(states.rejected.body.visible,false);assert.match(states.rejected.body.failure,/snapshot/);assert.equal(states.rejected.label,true);assert.equal(states.rejected.floor.visible,false);
  assert.equal(states.recovered.failure,null);assert.equal(states.dead.visible,false);assert.ok(Math.abs(states.jump.body.position[1]-1.8)<1e-6);assert.ok(states.jump.body.scale[0]>states.recovered.scale[0]);assert.equal(states.jump.floor.failure,null);assert.equal(states.jump.floor.visible,true);assert.ok(Math.abs(states.jump.floor.position[1])<.1);assert.match(states.changed.failure,/Scale changed/);
  report.checks.push({name:'Facing, source jump projection/growth, stable shield size, invalid snapshot/identity, death and recovery',states});
  await page.evaluate(()=>{window.__brawl.renderer.render=window.__bodyRender;});
  for(const size of [{width:844,height:390},{width:390,height:844},{width:1280,height:720}]){await page.setViewportSize(size);await page.waitForTimeout(100);assert.ok(await page.evaluate(()=>[...window.__brawl.renderer.fighterBodies.values()].every(b=>!b.diagnostics.failure)));await page.screenshot({path:`${CONFIG.output}/combat-${size.width}x${size.height}.png`});}
  report.checks.push('Body, label and floor remain aligned through three viewport changes');
  await page.keyboard.press('Escape');await page.locator('[data-action=exit]').click();await page.waitForSelector('.native-home');assert.equal(await page.evaluate(()=>window.__brawl.renderer.fighterBodies.size),0);report.checks.push('Match exit clears every body binding');
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({status:report.status,models:report.models.length,checks:report.checks.length,errors:report.errors,failures:report.failures}));}
