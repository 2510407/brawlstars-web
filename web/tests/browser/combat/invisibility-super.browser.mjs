import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root=path.resolve(fileURLToPath(new URL("../../", import.meta.url)),'../..');
const base=process.env.BRAWL_URL??'http://127.0.0.1:5173';
const out=path.resolve(process.env.BRAWL_OUTPUT??path.join(root,'web/test-results/invisibility-super-dev'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const modules=['game/core/match.ts','game/combat/invisibility-super.ts','game/combat/active-super-timer.ts','ui/combat/native-fighter-labels.ts','render/core/renderer.ts'];
const sources=Object.fromEntries(await Promise.all(modules.map(async n=>[n,hash(await readFile(path.join(root,'web/src',n)))])));
const runner=await readFile(import.meta.filename);
const report={status:'running',base,sources,runnerSha256:hash(runner),errors:[],failedResponses:[],
  limits:['DEV integration fixture. Proximity/team disclosure uses the local Match bridge, not a verified native observer policy.',
    'No actor opacity, reveal fade, HUD predicate or Android raster parity is established. This candidate is not promoted.']};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1600,height:900}}); page.setDefaultTimeout(90000);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)report.failedResponses.push(`${r.status()} ${r.url()}`);});
  await page.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'leon',sound:false,music:false})));
  await page.goto(base); await page.waitForSelector('.native-home');
  await page.locator('[data-action=brawlers]').click();
  await page.locator('#brawler-search').fill('leon');
  await page.locator('.native-brawler-card[data-value=leon]').click();
  await page.waitForSelector('.native-brawler-detail[data-brawler=leon]');
  await page.locator('[data-action=toggle-try-popover]').click();
  await page.locator('[data-action=training-brawler]').click();
  await page.waitForSelector('.match-screen .native-training-controls');
  await page.waitForFunction(()=>document.querySelector('.super-button')?.dataset.nativeState==='ready');
  await page.keyboard.press('KeyE'); await page.keyboard.press('Space');
  await page.waitForFunction(()=>window.__brawl.match.skillInvisibility.has(window.__brawl.match.player.id));
  await page.keyboard.press('Escape'); await page.waitForSelector('dialog[open]');
  report.activation=await page.evaluate(()=>{
    const {match:m,renderer:r}=window.__brawl,f=m.player,s=m.skillInvisibility.get(f.id);
    return {skill:s?.skill.Name,remaining:s?.remaining,charge:f.superCharge,
      effects:[...r.effectGraphics.instances.values()].map(i=>i.name),
      unresolved:[...m.unresolvedSkills],glError:r.renderer.getContext().getError()};
  });
  assert.equal(report.activation.skill,'NinjaUlti'); assert.equal(report.activation.charge,0);
  assert.ok(report.activation.remaining>0&&report.activation.remaining<=6);
  assert.ok(report.activation.effects.some(n=>n.startsWith('ninja_go_invisible')));
  assert.equal(report.activation.glError,0); assert.ok(!report.activation.unresolved.includes('NinjaUlti'));
  const timer=page.locator('.native-fighter-label[data-fighter-id="0"]');
  assert.ok(Number(await timer.getAttribute('data-active-timer-frame'))<10);
  assert.equal(await timer.locator('[data-native-path="player_info_badge/special_timer/bar1"]').count(),1);
  await page.screenshot({path:path.join(out,'leon-active-paused.png')});
  await page.evaluate(()=>{const m=window.__brawl.match;for(let i=0;i<180;i++)m.step(1/60);});
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>Number(document.querySelector('.native-fighter-label[data-fighter-id="0"]')?.dataset.activeTimerFrame)>=49);
  await page.keyboard.press('Escape');await page.waitForSelector('dialog[open]');
  report.middleTimerFrame=Number(await timer.getAttribute('data-active-timer-frame'));
  assert.ok(report.middleTimerFrame>=49&&report.middleTimerFrame<65);
  report.expiration=await page.evaluate(()=>{
    const m=window.__brawl.match;for(let i=0;i<361;i++)m.step(1/60);
    return {active:m.skillInvisibility.size,charge:m.player.superCharge};
  });
  assert.equal(report.expiration.active,0);
  await page.setViewportSize({width:1024,height:576});
  assert.equal(await page.locator('dialog[open]').count(),1);
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.querySelector('.native-fighter-label[data-fighter-id="0"]')?.dataset.activeTimerFrame==='');
  assert.equal(await timer.locator('[data-native-path="player_info_badge/special_timer"]').count(),0);
  await page.locator('[data-action="training-footer:exit"]').click();
  await page.waitForSelector('.native-brawler-detail[data-brawler=leon]');
  await page.screenshot({path:path.join(out,'returned-to-leon.png')});
  for(const n of modules)assert.equal(hash(await readFile(path.join(root,'web/src',n))),sources[n]);
  assert.deepEqual(report.errors,[]); assert.deepEqual(report.failedResponses,[]);
  report.status='passed';
}catch(e){report.status='failed';report.error=String(e);throw e;}
finally{await writeFile(path.join(out,'verification.json'),JSON.stringify(report,null,2));await writeFile(path.join(out,'runner.mjs'),runner);await browser.close();console.log(JSON.stringify(report));}
