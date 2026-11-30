import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const runner=await readFile(new URL(import.meta.url));
const base=process.env.BRAWL_URL??'http://127.0.0.1:5199',output=resolve(process.env.BRAWL_OUTPUT??'test-results/local-catalogue-equip-compiled');
const sha=b=>createHash('sha256').update(b).digest('hex');
const report={status:'running',base,errors:[],failedResponses:[],checks:[],runnerSha256:sha(runner)};
await mkdir(output,{recursive:true});const browser=await chromium.launch({headless:true,...(process.env.BRAWL_ANGLE?{args:[`--use-angle=${process.env.BRAWL_ANGLE}`]}:{})});let page;
try{
 page=await browser.newPage({viewport:{width:1600,height:900}});page.setDefaultTimeout(90000);
 page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/shader|WebGL|GL_INVALID/i.test(m.text()))report.errors.push(m.text());});
 page.on('response',async r=>{if(r.status()>=400)report.failedResponses.push(r.url());if(r.status()===200&&/^\/assets\/index-[^/]+\.js$/.test(new URL(r.url()).pathname))report.bundle={path:new URL(r.url()).pathname,sha256:sha(await r.body())};});
 await page.addInitScript(()=>{if(!localStorage.getItem('brawlstars.dev.profile.v1'))localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'shelly',sound:false,music:false}));});
 await page.goto(base);await page.locator('.native-home').waitFor();
 const balances=await page.evaluate(()=>JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).progression?.balances);
 await page.locator('[data-action=shop]').click();await page.locator('[data-action="shop-tab:TimeLimited2"]').click();await page.locator('[data-catalogue-root]').waitFor();
 const pinText=await readFile('src/render/actors/skin-selector-thumbnail-packages.ts','utf8');
 const pin=JSON.parse(pinText.slice(pinText.indexOf('{'),pinText.lastIndexOf('}')+1));
 const index=JSON.parse(await readFile('public'+pin.path,'utf8'));
 const skin='BanditGirlBandita',position=Object.keys(index.portraits).sort((a,b)=>a.localeCompare(b)).indexOf(skin);
 assert.ok(position>=0,'Bandita Shelly belongs to the pinned catalogue');
 await page.locator('[data-catalogue-scroll]').evaluate((element,position)=>{element.scrollLeft=Number(element.dataset.cardWidth)*position;element.dispatchEvent(new Event('scroll'));},position);
 const card=page.locator(`[data-catalogue-select="${skin}"]`);await card.waitFor();
 await card.click();await page.locator(`[data-catalogue-equip="${skin}"]`).click();
 await page.locator('.native-brawler-detail[data-brawler=shelly]').waitFor();
 const profile=await page.evaluate(()=>JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')));
 assert.equal(profile.skinPreferences.selectedSkinByBrawler.shelly,skin);assert.deepEqual(profile.progression?.balances,balances);
 await page.screenshot({path:resolve(output,'equipped-bandita.png')});
 await page.reload();await page.locator('.native-home').waitFor();
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).skinPreferences.selectedSkinByBrawler.shelly),skin);
 report.checks.push({skin,equippedFromCatalogue:true,heroOpened:true,persistedAfterReload:true,currenciesPreserved:true});
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResponses,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);if(page)await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await browser.close();await writeFile(resolve(output,'runner.mjs'),runner);await writeFile(resolve(output,'verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
