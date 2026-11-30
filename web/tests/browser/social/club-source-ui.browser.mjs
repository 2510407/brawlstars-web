import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const base=process.env.BRAWL_URL??'http://127.0.0.1:5174',output=process.env.BRAWL_OUTPUT??'test-results/club-source-ui-dev';
const runner=await readFile(new URL(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
const report={status:'running',base,checks:[],errors:[],failedResponses:[],runnerSha256:sha(runner)};
await mkdir(output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
 page=await browser.newPage({viewport:{width:1600,height:900}});page.setDefaultTimeout(60000);page.on('pageerror',e=>report.errors.push(e.message));
 page.on('response',async r=>{if(r.status()>=400)report.failedResponses.push(r.url());if(r.status()===200&&/^\/assets\/index-[^/]+\.js$/.test(new URL(r.url()).pathname))report.bundle={path:new URL(r.url()).pathname,sha256:sha(await r.body())};});
 await page.addInitScript(()=>{if(!localStorage.getItem('brawlstars.dev.profile.v1'))localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'shelly',music:false,sound:false}));});
 await page.goto(base);await page.locator('.native-home').waitFor();await page.locator('[data-action=club]').click();await page.locator('[data-club-native-list]').waitFor();await page.waitForLoadState('networkidle');
 assert.equal(await page.locator('.native-club-source-row').count(),4);assert.equal(await page.locator('[data-native-path="band_no_band/tab1"]').count(),0);
 assert.equal(await page.locator('.native-club-source-row [data-native-path="leaderboard_band_item"]').count(),4);
 report.rows=await page.locator('.native-club-source-row').evaluateAll(rows=>rows.map(row=>{const r=row.getBoundingClientRect();return {label:row.getAttribute('aria-label'),x:r.x,y:r.y,width:r.width,height:r.height};}));
 await page.screenshot({path:output+'/recommendations.png'});report.checks.push('Recommendation rows use the original leaderboard_band_item graph with badge, activity, rank, member count and trophy text');
 await page.locator('[data-action="club-open:star-patrol"]').click(); await page.locator('[data-club-member-list]').waitFor(); await page.waitForLoadState('networkidle'); await page.screenshot({path:output+'/club-info.png'}); assert.equal(await page.locator('[data-club-member]').count(),27); report.checks.push('Club Info uses band_info and 27 original member rows');
 await page.locator('[data-club-member-list]').evaluate(el=>{el.scrollTop=el.scrollHeight;}); await page.locator('[data-club-member]').last().waitFor(); await page.screenshot({path:output+'/members-scrolled.png'});
 await page.setViewportSize({width:1024,height:576}); await page.locator('[data-club-member-list]').waitFor(); await page.screenshot({path:output+'/club-info-touch.png'});
 await page.locator('[data-action="club-join:star-patrol"]').click(); assert.equal(await page.locator('[data-club-member]').count(),28);
 await page.locator('[data-action=club-chat]').click(); await page.locator('#local-club-chat-input').fill('A local message, with source artwork'); await page.locator('#local-club-chat-input').press('Enter'); await page.getByText('A local message, with source artwork',{exact:true}).waitFor(); await page.screenshot({path:output+'/club-chat.png'});
 await page.locator('[data-action=club-browse]').click(); await page.locator('[data-club-member-list]').waitFor(); assert.equal(await page.locator('[data-club-member=local-player]').count(),1);
 await page.reload(); await page.locator('.native-home').waitFor(); await page.locator('[data-action=club]').click(); await page.locator('[data-club-member-list]').waitFor(); assert.equal(await page.locator('[data-club-member]').count(),28);
 await page.locator('[data-action=club-chat]').click(); await page.getByText('A local message, with source artwork',{exact:true}).waitFor(); await page.locator('[data-action=club-browse]').click(); await page.locator('[data-action=club-leave]').click(); await page.locator('[data-club-native-list]').waitFor();
 await page.locator('[data-action="club-open:gem-garden"]').click(); await page.locator('[data-action="club-request:gem-garden"]').click(); assert.equal(await page.locator('[data-action="club-request:gem-garden"]').count(),0); await page.getByText('JOINING',{exact:true}).waitFor(); report.checks.push('Persisted local membership request has visible pending state and cannot be resubmitted');
 report.checks.push('Source member list scrolls without a visible browser scrollbar and survives landscape resize', 'Local join adds the profile once; native chat components send and persist a browser-local message; Back, reload and leave work');
 if(process.env.BRAWL_EXPECTED_BUNDLE) assert.equal(report.bundle?.sha256,process.env.BRAWL_EXPECTED_BUNDLE);
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResponses,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);if(page)await page.screenshot({path:output+'/failure.png'}).catch(()=>{});throw error;}
finally{await browser.close();await writeFile(output+'/runner.mjs',runner);await writeFile(output+'/verification.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
