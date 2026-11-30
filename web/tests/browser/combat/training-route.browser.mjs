import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/training-route';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceRoot = process.env.BRAWL_SOURCE_ROOT ? resolve(process.env.BRAWL_SOURCE_ROOT) : fileURLToPath(new URL('../../../src/', import.meta.url));
const modules = ['main.ts', 'platform/data/training-ground-assets.ts', 'game/modes/training-mode.ts', 'game/core/match.ts',
  'render/terrain/training-environment.ts', 'render/actors/training-target-actors.ts', 'render/terrain/grid-terrain.ts', 'render/core/renderer.ts', 'render/combat/fighter-floor.ts',
  'render/terrain/water-tile.ts', 'render/terrain/water-tile-cases.json', 'ui/shell/app.ts', 'ui/combat/native-training-hud.ts', 'ui/combat/training-hud-observation.ts', 'ui/combat/native-training-controls.ts', 'ui/core/native-screens.ts'];
const optionalExperiments = new Set(['render/terrain/water-tile.ts', 'render/terrain/water-tile-cases.json']);
const sourceHashes = async () => Object.fromEntries(await Promise.all(modules.map(async name => {
  try { return [name, hash(await readFile(resolve(sourceRoot, name)))]; }
  catch (error) {
    if (error.code === 'ENOENT' && optionalExperiments.has(name)) return [name, null];
    throw error;
  }
})));
const report = { status: 'running', base, runnerSha256: hash(await readFile(new URL(import.meta.url))),
  sourceRoot, sources: await sourceHashes(), errors: [], failedResponses: [], checks: [],
  limits: ['DEV integration route verification; native pixel parity and Training DPS reset semantics remain separate.'] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
let page, releaseLayout, gateDeadline, notifyLayout;
try {
  page = await browser.newPage({ viewport: {width:1600,height:900} });
  page.setDefaultTimeout(90000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => {if(response.status()>=400)report.failedResponses.push(response.url());});
  await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({version:1,selected:'colt',sound:false,music:false})));
  await page.goto(base); await page.waitForSelector('.native-home');
  const baseline = await page.evaluate(() => {
    const profile=JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1'));
    return {selected:profile.selected,trophies:profile.trophies,progression:profile.progression};
  });
  await page.locator('[data-action=brawlers]').click();
  await page.locator('#brawler-search').fill('shelly');
  await page.locator('.native-brawler-card[data-value=shelly]').click();
  await page.waitForSelector('.native-brawler-detail');
  const layoutHeld = new Promise(resolve => {notifyLayout = resolve;});
  const layoutGate = new Promise(resolve => {releaseLayout = resolve;});
  await page.route('**/assets/native/training_ground_layout/**', async route => {
    notifyLayout(); await layoutGate; await route.continue();
  }, {times:1});
  await page.locator('[data-action=toggle-try-popover]').click();
  assert.match(await page.locator('.native-brawler-detail').innerText(),/PRACTICE MATCH/);
  assert.match(await page.locator('.native-brawler-detail').innerText(),/TRAINING GROUNDS/);
  await page.setViewportSize({width:1024,height:576});
  assert.equal(await page.locator('[data-action=training-brawler]').count(),1,
    'The open Try popover must survive a viewport resize.');
  await page.setViewportSize({width:1600,height:900});
  assert.equal(await page.locator('[data-action=training-brawler]').count(),1);
  await page.locator('[data-action=training-brawler]').click();
  await Promise.race([layoutHeld,new Promise((_,reject)=>gateDeadline=setTimeout(()=>reject(new Error('Training layout request did not reach the cancellation gate')),90000))]);
  clearTimeout(gateDeadline);
  await page.locator('.asset-loading [data-action=cancel-load]').click();
  await page.waitForSelector('.native-brawler-detail');
  assert.equal(await page.locator('.native-brawler-detail').getAttribute('data-brawler'),'shelly');
  assert.equal(await page.evaluate(()=>window.__brawl.match),null);
  report.checks.push('Cancel during the pinned Training layout request restores the inspected hero and prevents stale match activation.');
  releaseLayout(); releaseLayout=null;
  await page.locator('[data-action=toggle-try-popover]').click();
  await page.locator('[data-action=training-brawler]').click();
  await page.waitForFunction(()=>document.querySelector('.match-screen') || document.querySelector('dialog[open]')?.textContent?.includes('COULD NOT LOAD'));
  assert.equal(await page.locator('.match-screen').count(),1,await page.locator('body').innerText());
  await page.waitForFunction(()=>window.__brawl?.match?.mode==='Training');
  const trainingHud=page.locator('.native-match-hud');
  assert.match(await trainingHud.innerText(),/Damage per second:/i);
  report.trainingHudMatrix = await page.locator('[data-native-path="ingame_hud_top_right/raid_container"]').evaluate(node => {
    const m = node.getScreenCTM();
    return [m.a, m.b, m.c, m.d, m.e, m.f];
  });
  const nativeHudMatrix = [1.5625, 0, 0, 1.5625, 1600, -31.25];
  report.trainingHudMatrix.forEach((value, i) => assert.ok(Math.abs(value - nativeHudMatrix[i]) < 0.01,
    'Training HUD must reproduce the APK-qualified 1024x576 logical render transform.'));
  report.checks.push('At the observed 1600x900 viewport, the DPS container matches the native read-only render-matrix observation; glyph rasterization remains separate.');
  await page.locator('[data-action="training-footer:edit-controls"]').click();
  await page.waitForSelector('dialog[open]');
  assert.equal(await page.evaluate(()=>window.__brawl.paused),true);
  await page.locator('dialog[open] [data-action=close]').click();
  await page.waitForFunction(()=>window.__brawl.paused===false);
  report.checks.push('The source footer opens the current browser controls adapter with simulation paused; closing it restores input. Native drag editing is still pending.');
  assert.equal(await trainingHud.locator('.native-match-scores, .native-match-timer').count(),0,
    'Training Grounds must not show team scores or a match timer.');
  await page.waitForFunction(()=>window.__brawl.renderer.fighterFloorGraphics.diagnostics.instances.filter(row=>row.role==='enemy'&&row.visible&&!row.failure).length===4);
  report.training = await page.evaluate(()=>{
    const {match,renderer}=window.__brawl;
    return {mode:match.mode,ranked:match.ranked,fighters:match.fighters.length,targets:match.trainingTargets.length,
      power:match.player.powerLevel,theme:match.arena.LocationTheme,width:match.grid.width,height:match.grid.height,
      targetActors:renderer.trainingTargetActors.size,targetFloors:renderer.fighterFloorGraphics.diagnostics.instances.filter(row=>row.role==='enemy'&&row.visible&&!row.failure).length,introPresented:match.introPresented};
  });
  assert.deepEqual(report.training,{mode:'Training',ranked:false,fighters:1,targets:4,power:11,theme:'OldTownTutorial',width:17,height:33,targetActors:4,targetFloors:4,introPresented:true});
  await page.waitForFunction(()=>window.__brawl.renderer.aimGroup.visible===false);
  await page.screenshot({path:output+'/training-spawn.png'});
  await page.keyboard.press('e');
  await page.waitForFunction(()=>window.__brawl.renderer.aimGroup.visible===true);
  await page.keyboard.press('e');
  await page.waitForFunction(()=>window.__brawl.renderer.aimGroup.visible===false);
  report.checks.push('Idle has no aim overlay; arming and cancelling Super shows then hides the range without firing.');
  await page.keyboard.press('Space');
  await page.waitForFunction(()=>window.__brawl.match.trainingTargets.some(target=>target.hp<target.maxHp||target.respawn>0));
  report.damage = await page.evaluate(()=>({damageDealt:window.__brawl.match.player.damageDealt,dps:window.__brawl.match.trainingDps}));
  assert.ok(report.damage.damageDealt>0);
  await page.waitForFunction(value=>document.querySelector('.native-match-hud')?.textContent?.includes(String(value)),report.damage.dps);
  assert.match(await trainingHud.innerText(),new RegExp(String(report.damage.dps)));
  assert.equal(await page.locator('[data-action=pause]').count(),0,'Training must not cover its DPS panel with the generic pause button.');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.querySelector('.native-match-hud .native-hud-layer')?.getAttribute('data-paused')==='true');
  assert.match(await trainingHud.innerText(),/Damage per second:/i);
  await page.locator('dialog[open] [data-action=resume]').click();
  await page.waitForFunction(()=>document.querySelector('.native-match-hud .native-hud-layer')?.getAttribute('data-paused')==='false');
  assert.match(await trainingHud.innerText(),/Damage per second:/i);
  report.checks.push('Training HUD shows the localized DPS panel without team/timer panels, refreshes damage, and survives pause/resume.');
  report.checks.push('Retry acquires source environment/actors, enters Training without a team intro, and a real auto-aim input damages a native target.');
  await page.locator('[data-action="training-footer:exit"]').click();
  await page.waitForSelector('.native-brawler-detail');
  assert.equal(await page.locator('.native-brawler-detail').getAttribute('data-brawler'),'shelly');
  const after=await page.evaluate(()=>{
    const profile=JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1'));
    return {selected:profile.selected,trophies:profile.trophies,progression:profile.progression};
  });
  assert.deepEqual(after,baseline);
  report.checks.push('Training exit returns to the tried hero; selected lobby brawler, trophies and progression are unchanged.');
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResponses,[]);
  assert.deepEqual(await sourceHashes(),report.sources,'Relevant sources changed during route verification');
  report.status='passed';
} catch(error) {
  report.status='failed';report.error=String(error.stack??error);
  if(page&&!page.isClosed()){
    report.failureText=await page.locator('body').innerText().catch(()=> '');
    await page.screenshot({path:output+'/failure.png',timeout:10000}).catch(()=>{});
  }
  throw error;
} finally {
  clearTimeout(gateDeadline); releaseLayout?.();
  await browser.close(); await writeFile(output+'/verification.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
}
