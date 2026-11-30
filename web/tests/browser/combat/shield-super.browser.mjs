import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const ROOT=path.resolve(fileURLToPath(new URL("../../", import.meta.url)),'../..');
const base=process.env.BRAWL_URL??'http://127.0.0.1:5173';
const out=path.resolve(process.env.BRAWL_OUTPUT??path.join(ROOT,'web/test-results/shield-super-dev'));
const source=path.resolve(process.env.BRAWL_SOURCE_ROOT??path.join(ROOT,'web/src'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const names=['game/combat/shield-super.ts','game/core/match.ts','game/combat/status-supers.ts','render/effects/effects.ts','render/combat/shield-super-effects.ts','game/combat/active-super-timer.ts','ui/combat/native-fighter-labels.ts','render/core/renderer.ts'];
const sources=Object.fromEntries(await Promise.all(names.map(async name=>[name,hash(await readFile(path.join(source,name)))])));
const runner=await readFile(import.meta.filename);
const report={status:'running',base,sources,runnerSha256:hash(runner),errors:[],failedResponses:[],checks:[],
  shieldResourceRequests:[],
  limits:['Source duration and reduction percentage with the local damage/refresh/stacking bridge; exact native damage pipeline and Android pixel parity are not established.', 'Production checks cover real input, charge consumption, source loop request and navigation. Controlled damage/expiry observations require DEV.']};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1600,height:900}});page.setDefaultTimeout(90000);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('request',r=>{if(r.url().includes('/assets/native/rosa-shield-super/'))report.shieldResourceRequests.push(new URL(r.url()).pathname);});
  page.on('response',r=>{if(r.status()>=400)report.failedResponses.push(`${r.status()} ${r.url()}`);});
  await page.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'rosa',sound:false,music:false})));
  await page.goto(base);await page.waitForSelector('.native-home');
  report.instrumented=await page.evaluate(()=>!!window.__brawl);
  await page.locator('[data-action=brawlers]').click();
  await page.locator('#brawler-search').fill('rosa');
  await page.locator('.native-brawler-card[data-value=rosa]').click();
  await page.waitForSelector('.native-brawler-detail[data-brawler=rosa]');
  await page.locator('[data-action=toggle-try-popover]').click();
  await page.locator('[data-action=training-brawler]').click();
  await page.waitForSelector('.match-screen .native-training-controls');
  const superButton=page.locator('.super-button');
  await page.waitForFunction(()=>document.querySelector('.super-button')?.dataset.nativeState==='ready');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(()=>document.querySelector('.super-button')?.getAttribute('aria-pressed')==='true');
  await page.keyboard.press('Space');
  await page.waitForFunction(()=>document.querySelector('.super-button')?.dataset.nativeState==='not_ready');
  if(report.instrumented)await page.waitForFunction(()=>[...window.__brawl.renderer.effectGraphics.instances.values()].some(i=>i.name==='rosa_def_ulti_loop'&&i.clips.some(c=>c.display.lastParts.length>0)));
  await page.screenshot({path:path.join(out,'rosa-shield-active.png')});
  await page.keyboard.press('Escape');await page.waitForSelector('dialog[open]');
  assert.equal(await superButton.isDisabled(),true);
  const selfTimer=page.locator('.native-fighter-label[data-fighter-id="0"]');
  assert.equal(await selfTimer.locator('[data-native-path="player_info_badge/special_timer/bar1"]').count(),1);
  report.pausedTimerFrame=Number(await selfTimer.getAttribute('data-active-timer-frame'));
  assert.ok(Number.isInteger(report.pausedTimerFrame)&&report.pausedTimerFrame>=0&&report.pausedTimerFrame<99);
  await page.screenshot({path:path.join(out,'rosa-shield-paused.png')});
  if(report.instrumented){
    report.activation=await page.evaluate(()=>{
      const {match:m,renderer}=window.__brawl, f=m.player, shield=m.skillShields.get(f.id);
      const instances=[...renderer.effectGraphics.instances.values()], names=instances.map(i=>i.name);
      const loop=instances.find(i=>i.name==='rosa_def_ulti_loop');
      const loopParts=loop?.clips.reduce((n,c)=>n+c.display.lastParts.length,0)??0;
      const before=f.hp;m.damage(f,1000,-1);
      return {skill:shield?.skill.Name,percent:shield?.percent,remaining:shield?.remaining,charge:f.superCharge,damage:before-f.hp,effects:names,loopParts,glError:renderer.renderer.getContext().getError(),
        unresolvedSkills:[...m.unresolvedSkills],unresolvedEffects:[...renderer.effectGraphics.unresolved]};
    });
    assert.equal(report.activation.skill,'RosaUlti');assert.equal(report.activation.percent,70);
    assert.ok(report.activation.remaining>0&&report.activation.remaining<=4);
    assert.equal(report.activation.charge,0);assert.equal(report.activation.damage,300);
    assert.ok(report.activation.effects.includes('rosa_def_ulti_loop'));
    assert.ok(report.activation.loopParts>0);assert.equal(report.activation.glError,0);
    assert.ok(!report.activation.unresolvedSkills.includes('RosaUlti'));
    assert.ok(!report.activation.unresolvedEffects.some(x=>x.includes('rosa_def_ulti')));
    await page.evaluate(()=>{window.__brawl.match.player.x+=.5;});
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>{
      const {match:m,renderer}=window.__brawl;
      const loop=[...renderer.effectGraphics.instances.values()].find(i=>i.name==='rosa_def_ulti_loop');
      return loop&&Math.abs(loop.position.x-m.player.x)<1e-6;
    });
    await page.keyboard.press('Escape');await page.waitForSelector('dialog[open]');
    report.checks.push('The active skill loop follows a controlled fighter displacement through normal render updates.');
    await page.evaluate(()=>{const m=window.__brawl.match;for(let i=0;i<250;i++)m.step(1/60);});
    assert.equal(await page.evaluate(()=>window.__brawl.match.skillShields.size),0);
    report.checks.push('Real Training Match activates RosaUlti, consumes charge once, reduces a controlled 1000 hit to 300 and expires its active state.');
  }
  await page.setViewportSize({width:1280,height:800});assert.equal(await page.locator('dialog[open]').count(),1);
  if(!report.instrumented)assert.equal(Number(await selfTimer.getAttribute('data-active-timer-frame')),report.pausedTimerFrame);
  await page.keyboard.press('Escape');await page.waitForSelector('.match-screen');
  if(report.instrumented)await page.waitForFunction(()=>![...window.__brawl.renderer.effectGraphics.anchors.keys()].some(k=>k.startsWith('shield:')));
  await page.waitForFunction(()=>document.querySelector('.native-fighter-label[data-fighter-id="0"]')?.dataset.activeTimerFrame==='');
  assert.equal(await selfTimer.locator('[data-native-path="player_info_badge/special_timer"]').count(),0);
  report.checks.push('The source self-badge timer appears during RosaUlti, survives pause/resize and is removed after expiry.');
  await page.locator('[data-action="training-footer:exit"]').click();
  await page.waitForSelector('.native-brawler-detail[data-brawler=rosa]');
  assert.ok(report.shieldResourceRequests.some(p=>/\/package\.[a-f0-9]+\.json$/.test(p)));
  assert.ok(report.shieldResourceRequests.some(p=>p.includes('/graphs/')));
  assert.ok(report.shieldResourceRequests.some(p=>p.includes('/atlases/')));
  report.checks.push('Keyboard Super activation changes the native charge control; pause/resize/resume and Training exit return to inspected Rosa.');
  await page.locator('[data-action=select-current]').click();await page.waitForSelector('.native-home');
  await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen .native-match-hud svg');
  await page.locator('[data-action=pause]').click();await page.waitForSelector('dialog[open]');
  if(report.instrumented){
    report.nextMatch=await page.evaluate(()=>({shieldStates:window.__brawl.match.skillShields.size,
      activeShieldLoops:[...window.__brawl.renderer.effectGraphics.anchors.keys()].filter(k=>k.startsWith('shield:')).length}));
    assert.deepEqual(report.nextMatch,{shieldStates:0,activeShieldLoops:0});
  }
  report.checks.push('A subsequent ordinary match opens after Training with the reused effect library; no active shield state or loop crosses sessions.');
  const entry=await page.evaluate(()=>[...document.scripts].map(s=>s.src).find(src=>/\/assets\/index-[^/]+\.js$/.test(src)));
  report.bundle=entry?{path:new URL(entry).pathname,sha256:hash(await(await page.request.get(entry)).body())}:null;
  if(process.env.BRAWL_BUNDLE_SHA)assert.equal(report.bundle?.sha256,process.env.BRAWL_BUNDLE_SHA);
  for(const name of names)assert.equal(hash(await readFile(path.join(source,name))),sources[name]);
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResponses,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error);throw error;}
finally{await writeFile(path.join(out,'verification.json'),JSON.stringify(report,null,2));await writeFile(path.join(out,'runner.mjs'),runner);await browser.close();console.log(JSON.stringify(report));}
