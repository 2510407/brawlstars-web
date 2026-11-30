import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const base=process.env.BRAWL_URL??'http://127.0.0.1:5174';
const output=resolve(process.env.BRAWL_OUTPUT??'test-results/profile-local-club-dev');
const runner=await readFile(new URL(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
const report={status:'running',base,checks:[],errors:[],failedResponses:[],runnerSha256:sha(runner)};
await mkdir(output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
 page=await browser.newPage({viewport:{width:1600,height:900}});page.setDefaultTimeout(60000);
 page.on('pageerror',e=>report.errors.push(e.message));
 page.on('response',async r=>{if(r.status()>=400)report.failedResponses.push(r.url());if(r.status()===200&&/^\/assets\/index-[^/]+\.js$/.test(new URL(r.url()).pathname))report.bundle={path:new URL(r.url()).pathname,sha256:sha(await r.body())};});
 await page.addInitScript(()=>{if(!localStorage.getItem('brawlstars.dev.profile.v1'))localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'shelly',sound:false,music:false}));});
 const home=async()=>{await page.goto(base);await page.locator('.native-home').waitFor();};
 const profileClub=()=>page.locator('[data-native-path="profile_stats/stats_club/clan_name_txt"]').first();
 await home();const wallet=await page.evaluate(()=>JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).progression?.balances);
 await page.locator('[data-action=club]').click();await page.locator('#club-search').fill('not-a-club');await page.locator('#club-search').press('Enter');
 await page.getByText('No local clubs match this search.',{exact:true}).waitFor();
 await page.locator('[data-action=club-refresh]').click();await page.getByText('Star Patrol',{exact:true}).waitFor();
 assert.equal(await page.locator('#club-search').inputValue(),'');assert.equal(await page.locator('.native-club-notice').count(),0);
 await page.locator('[data-action="club-join:star-patrol"]').click();await page.getByText('NovaNoodle',{exact:true}).waitFor();
 await home();await page.locator('.native-home [data-action=profile]').press('Enter');await page.locator('.native-profile-scroll').waitFor();
 assert.equal(await profileClub().textContent(),'Star Patrol');
 await page.locator('.native-profile-scroll').evaluate(el=>{el.scrollTop=el.scrollHeight;});
 await page.screenshot({path:resolve(output,'profile-joined-club.png')});
 await page.setViewportSize({width:1024,height:576});await page.waitForFunction(()=>document.querySelector('.native-profile-scroll')?.clientHeight>0);
 assert.equal(await profileClub().textContent(),'Star Patrol');
 await home();await page.locator('[data-action=club]').click();await page.locator('[data-action="club-open:star-patrol"]').click();await page.locator('[data-action=club-leave]').click();
 await home();await page.locator('.native-home [data-action=profile]').press('Enter');await page.locator('.native-profile-scroll').waitFor();assert.equal(await profileClub().textContent(),'NO CLUB');
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).progression?.balances),wallet);
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResponses,[]);
 report.checks.push('Refresh clears search and restores fictional club recommendations without an unavailable notice','Joined club persists across page reload and is reflected in Profile, including resize','Leaving a club restores NO CLUB in Profile; wallet remains unchanged');report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);if(page)await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}
finally{await browser.close();await writeFile(resolve(output,'runner.mjs'),runner);await writeFile(resolve(output,'verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
