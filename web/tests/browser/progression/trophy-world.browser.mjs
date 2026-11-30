import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/trophy-world',timeout:90000};
const data=JSON.parse(await readFile('public/assets/native/trophy_world_common/data.json','utf8'));
const report={status:'running',nativeAndroidComparison:'unrun',checks:[],parts:[],errors:[],failures:[],expectedFailures:[]};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
 const context=await browser.newContext({viewport:{width:1440,height:900}});page=await context.newPage();page.setDefaultTimeout(CONFIG.timeout);
 page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400)(r.status()===500?report.expectedFailures:report.failures).push(`${r.status()} ${r.url()}`);});
 await page.goto(CONFIG.url);await page.waitForSelector('.native-home');
 await page.route('**/assets/native/trophy_world_common/data.json',r=>r.fulfill({status:500,body:'Induced table failure'}),{times:1});
 await page.locator('[data-action=trophies]').click();await page.waitForSelector('.native-notice');assert.equal(await page.locator('.native-trophies').count(),0);await page.keyboard.press('Escape');
 const wrong=structuredClone(data);wrong.sceneHashes.trophy_world_1='wrong-build';await page.route('**/assets/native/trophy_world_common/data.json',r=>r.fulfill({contentType:'application/json',body:JSON.stringify(wrong)}),{times:1});
 await page.locator('[data-action=trophies]').click();await page.waitForSelector('.native-notice');assert.match(await page.locator('.native-notice').textContent(),/identity mismatch/);await page.keyboard.press('Escape');
 await page.route('**/assets/native/trophy_world_1/ui.json',r=>r.fulfill({status:500,body:'Induced scene failure'}),{times:1});
 await page.locator('[data-action=trophies]').click();await page.waitForSelector('.native-trophy-part [role=alert]');await page.locator('[data-trophy-retry]').click();await page.waitForSelector('[data-milestone="1"]');await page.waitForLoadState('networkidle');
 report.checks.push('Table HTTP500, wrong scene identity rejection, part HTTP500 and retry');
 const before=await page.evaluate(()=>JSON.stringify(window.__brawl.store.value));await page.locator('[data-milestone="1"]').click();await page.waitForSelector('.native-trophy-notice');assert.match(await page.locator('.native-trophy-notice').textContent(),/has not been reached/);
 await page.setViewportSize({width:844,height:390});await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>document.activeElement?.dataset.action),'trophy-reward:1');assert.equal(await page.evaluate(()=>JSON.stringify(window.__brawl.store.value)),before);
 await page.setViewportSize({width:1440,height:900});await page.screenshot({path:`${CONFIG.output}/road.png`});
 await page.locator('[data-action=trophy-map]').click();await page.waitForLoadState('networkidle');await page.screenshot({path:`${CONFIG.output}/map.png`});assert.match(await page.locator('.native-trophies').textContent(),/TOWN SQUARE/);
 await page.locator('[data-action=trophy-video]').click();await page.waitForSelector('.native-trophy-notice');await page.keyboard.press('Escape');await page.locator('[data-action=trophy-road]').click();
 report.checks.push('Unreached reward leaves profile unchanged; source map, video notice and focus after resize');
 const covered=new Set();
 for(const part of data.parts){
  await page.locator('.native-trophy-scroll').evaluate((el,x)=>{el.scrollLeft=x*Number(el.closest('dialog').style.getPropertyValue('--ui-scale'));},part.left);
  await page.waitForSelector(`[data-part="${part.name}"] svg`);
  const indices=await page.locator(`[data-part="${part.name}"] [data-milestone]`).evaluateAll(ns=>ns.map(n=>Number(n.dataset.milestone)));
  assert.deepEqual(indices,part.milestones.filter(s=>data.milestones[s.index].RewardType).map(s=>s.index));indices.forEach(i=>covered.add(i));
  assert.equal(await page.locator('.native-trophy-part [role=alert]').count(),0);report.parts.push(part.name);if(part.name.endsWith('p3'))console.log(`Verified native world ${part.world}`);
  if([1,6,10,15].includes(part.world)&&part.name.endsWith('p1')){await page.waitForLoadState('networkidle');await page.screenshot({path:`${CONFIG.output}/world-${part.world}.png`});}
 }
 assert.equal(covered.size,770);await page.waitForLoadState('networkidle');await page.screenshot({path:`${CONFIG.output}/last.png`});
 assert.ok(await page.locator('[data-milestone="770"]').count());
 assert.ok(await page.locator('.native-trophy-part svg').count()<=3);
 const pos=await page.locator('.native-trophy-scroll').evaluate(e=>e.scrollLeft/Number(e.closest('dialog').style.getPropertyValue('--ui-scale')));await page.setViewportSize({width:1000,height:750});
 await page.waitForFunction(x=>Math.abs(document.querySelector('.native-trophy-scroll').scrollLeft/Number(document.querySelector('.native-trophies').style.getPropertyValue('--ui-scale'))-x)<2,pos);
 await page.keyboard.press('Escape');assert.equal(await page.locator('.native-trophies').count(),0);
 report.checks.push('45 native parts, 770 visible reward slots, 100000-trophy tail and virtualized source-unit resize');
 await page.evaluate(()=>{const s=window.__brawl.store;s.value.trophies.shelly=15;s.value.statistics.highestTrophies=15;s.save();});
 await page.locator('[data-action=trophies]').click();await page.waitForSelector('[data-milestone="1"]');
 await page.locator('[data-milestone="2"]').click();await page.waitForSelector('.native-trophy-notice');assert.match(await page.locator('.native-trophy-notice').textContent(),/previous reward/);await page.keyboard.press('Escape');
 await page.evaluate(()=>{window.testSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new DOMException('Induced quota failure','QuotaExceededError');};});
 await page.locator('[data-milestone="1"]').click();await page.waitForSelector('.native-trophy-notice');assert.match(await page.locator('.native-trophy-notice').textContent(),/Could not save/);assert.equal(await page.evaluate(()=>window.__brawl.store.value.progression.balances.PowerPoints),0);
 await page.evaluate(()=>Storage.prototype.setItem=window.testSetItem);await page.keyboard.press('Escape');
 const other=await context.newPage();other.setDefaultTimeout(CONFIG.timeout);await other.goto(CONFIG.url);await other.waitForSelector('.native-home');await other.locator('[data-action=trophies]').click();await other.waitForSelector('[data-milestone="1"]');
 await Promise.all([page.locator('[data-milestone="1"]').click(),other.locator('[data-milestone="1"]').click()]);
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).progression.balances.PowerPoints===200);
 const both=await Promise.all([page,other].map(p=>p.evaluate(()=>window.__brawl.store.value.progression.balances.PowerPoints)));assert.equal(both.filter(x=>x===200).length,1);
 const winner=both[0]===200?page:other,loser=both[0]===200?other:page;
 await loser.waitForSelector('.native-trophy-notice');assert.match(await loser.locator('.native-trophy-notice').textContent(),/another tab/);await loser.close();page=winner;
 await page.waitForSelector('.native-reward');await page.locator('[data-action="reward-continue"]').click();await page.waitForSelector('.native-reward',{state:'detached'});
 for(const i of [2,3]){await page.waitForSelector(`[data-milestone="${i}"]`);await page.locator(`[data-milestone="${i}"]`).click();await page.waitForFunction(n=>window.__brawl.store.value.progression.claimed.length===n,i);await page.waitForSelector('.native-reward');await page.locator('[data-action="reward-continue"]').click();await page.waitForSelector('.native-reward',{state:'detached'});}
 assert.deepEqual(await page.evaluate(()=>window.__brawl.store.value.progression.balances),{Coins:200,PowerPoints:200,Credits:0,Bling:0,Diamonds:0});assert.equal(await page.evaluate(()=>window.__brawl.store.value.progression.localRecruitment.fame),160);
 await page.keyboard.press('Escape');assert.equal(await page.locator('[data-native-path="mainscreen_hud_top_right/top_resources_movable/header_craft_resource/value_txt"]').textContent(),'200');
 await page.reload();await page.waitForSelector('.native-home');assert.deepEqual(await page.evaluate(()=>window.__brawl.store.value.progression.claimed),[1,2,3]);
 await page.locator('[data-action=shop]').click();await page.waitForSelector('.native-shop');assert.equal(await page.locator('[data-native-path="shop_screen_header/header_craft_resource/value_txt"]').textContent(),'200');await page.keyboard.press('Escape');
 report.checks.push('Quota rollback, two-tab Web Locks, ordered claims, wallet headers and reload persistence');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(e){report.status='failed';report.error=String(e);if(page)await page.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});throw e;}
finally{await writeFile(`${CONFIG.output}/verification.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report));}
