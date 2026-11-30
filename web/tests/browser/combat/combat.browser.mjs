import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
const CONFIG = { url:process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output:'test-results/combat', timeout:60000 };
const CASES = [
 {id:'brock',ultimate:false,seconds:0.5,area:'BurnMainAttack'},
 {id:'barley',ultimate:false,seconds:1.3,area:'Barley_def_atk'},
 {id:'grom',ultimate:false,seconds:1.1,projectile:'CrossBomberProjectile2'},
 {id:'spike',ultimate:false,seconds:0.4,projectile:'CactusSpike'},
 {id:'spike',ultimate:true,seconds:1.1,area:'CactusUltiExplosion'},
 {id:'dynamike',ultimate:true,seconds:1.4,area:'TntDudeUltiExplosion'},
 {id:'crow',ultimate:false,seconds:1.4,status:'CrowPoison'},
 {id:'byron',ultimate:false,seconds:1.4,status:'SnakeOilDot'},
 {id:'berry',ultimate:false,seconds:1.4,area:'PainterAreaEffect'}
];
const report={status:'running',scenario:'Deterministic local combat fixtures; paused bots and cleared test area; no native Android comparison',checks:[],errors:[],failures:[]};
const browser=await chromium.launch({headless:true});await mkdir(CONFIG.output,{recursive:true});
let page;
try {
 page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(CONFIG.timeout);
 page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`)});
 await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
 for(const item of CASES){
  await page.evaluate(id=>{window.__brawl.store.value.selected=id},item.id);
  await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
  await page.locator('[data-action=pause]').click();await page.waitForSelector('dialog[open]');

  const snapshot=await page.evaluate(item=>{
   const m=window.__brawl.match;
   for(const row of m.grid.cells)row.fill('.');m.grid.revision++;
   m.bullets.length=0;m.areas.length=0;m.events.length=0;m.time=5;
   for(const f of m.fighters)Object.assign(f,{x:2,y:2,hp:100000,maxHp:100000,cooldown:9999,nextThink:Infinity,path:[],shield:0,statuses:[],burst:null,dash:null,lastCombat:m.time});
   Object.assign(m.player,{x:m.grid.width/2,y:m.grid.height-8,cooldown:0,superCharge:1});
   const target=m.fighters[3];Object.assign(target,{x:m.player.x,y:m.player.y-3});
   Object.assign(m.fighters[1],{x:target.x+1,y:target.y,hp:50000});
   if(!m.attack(m.player,target,item.ultimate))throw new Error('Fixture attack rejected');
   for(let n=0;n<Math.round(item.seconds*60);n++)m.step(1/60);
   const modal=document.querySelector('dialog[open]');modal.style.visibility='hidden';
   const renderer=window.__brawl.renderer;
   for(let n=0;n<8;n++)renderer.render(0.2,m,target,true,item.ultimate);
   const bullets=m.bullets.map(b=>({name:b.source.Name,x:b.x,y:b.y,remaining:b.remaining}));
   const areas=m.areas.map(a=>({name:a.source.Name,x:a.x,y:a.y,radius:a.radius,remaining:a.duration}));
   return {id:item.id,ultimate:item.ultimate,bullets,areas,statuses:target.statuses.map(s=>s.source.Name),hp:target.hp,unresolved:[...m.unresolvedEffects],diagnostics:renderer.diagnostics};
  },item);
  if(item.area)assert.ok(snapshot.areas.some(a=>a.name===item.area),`${item.id}: missing area ${item.area}`);
  if(item.projectile)assert.ok(snapshot.bullets.some(b=>b.name===item.projectile),`${item.id}: missing child ${item.projectile}`);
  if(item.status)assert.ok(snapshot.statuses.includes(item.status),`${item.id}: missing status ${item.status}`);
  assert.ok(snapshot.diagnostics.drawCalls>0);assert.ok(snapshot.diagnostics.inMatch);
  assert.ok(snapshot.bullets.every(b=>[b.x,b.y,b.remaining].every(Number.isFinite)));
  await page.waitForTimeout(100);assert.equal(await page.locator('#match-banner').isVisible(),false);
  await page.screenshot({path:`${CONFIG.output}/${item.id}-${item.ultimate?'super':'attack'}.png`});
  report.checks.push(snapshot);console.log(`PASS ${item.id} ${item.ultimate?'super':'attack'}`);
  await page.locator('[data-action=exit]').evaluate(e=>e.click());await page.waitForSelector('.native-home');
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal(await page.evaluate(()=>window.__brawl.renderer.diagnostics.inMatch),false);
 }
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error);if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw error;}
finally{await writeFile(`${CONFIG.output}/verification.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors,failures:report.failures,error:report.error}));}
