import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
const base=process.env.BRAWL_URL??'http://127.0.0.1:5174',output=process.env.BRAWL_OUTPUT??'test-results/club-creation';
const runner=await readFile(new URL(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
const report={status:'running',base,checks:[],errors:[],failedResponses:[],runnerSha256:sha(runner)};
await mkdir(output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
 page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(90000);
 page.on('pageerror',e=>report.errors.push(e.message));
 page.on('response',async r=>{if(r.status()>=400)report.failedResponses.push(r.url());if(r.status()===200&&/^\/assets\/index-[^/]+\.js$/.test(new URL(r.url()).pathname))report.bundle={path:new URL(r.url()).pathname,sha256:sha(await r.body())};});
 await page.addInitScript(()=>{if(!localStorage.getItem('brawlstars.dev.profile.v1'))localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,name:'ClubTester',selected:'shelly',music:false,sound:false}));});
 const home=async()=>{await page.goto(base);await page.locator('.native-home').waitFor();};
 await home();const profileBefore=await page.evaluate(()=>localStorage.getItem('brawlstars.dev.profile.v1'));
 await page.locator('[data-action=club]').click();await page.locator('#club-search').waitFor();
 await page.locator('[data-action=club-create]').click();await page.locator('#club-name').waitFor();
 await page.locator('#club-name').fill('Quiet Stars');
 await page.locator('[data-action="club-type:1"]').click();await page.locator('[data-action="club-type:1"]').click();
 await page.locator('[data-action="club-trophy:1"]').click();await page.locator('[data-action=club-family]').click();
 await page.locator('[data-action=club-country]').click();await page.locator('[data-action="club-choice:FR"]').click();
 await page.locator('[data-action=club-badge]').click();const badge=await page.locator('[data-choice]').first().getAttribute('data-choice');await page.locator('[data-choice]').first().click();
 await page.setViewportSize({width:1024,height:576});await page.locator('#club-name').waitFor();assert.equal(await page.locator('#club-name').inputValue(),'Quiet Stars');
 assert.match((await page.locator('[data-native-path*="band_settings/save_button/cost"]').allTextContents()).join(' '),/FREE/i);
 await page.screenshot({path:output+'/club-create.png'});await page.locator('[data-action=club-submit]').click();
 await page.getByText('Club created locally for free. No Coins were spent.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>localStorage.getItem('brawlstars.dev.profile.v1')),profileBefore);
 await page.locator('[data-action=club-notice-close]').first().click();await page.getByText('President',{exact:false}).waitFor();
 const club=await page.evaluate(()=>JSON.parse(localStorage.getItem('brawlstars.dev.local-social.v1')).clubs.at(-1));
 assert.deepEqual({name:club.name,description:club.description,type:club.type,region:club.region,minimumTrophies:club.minimumTrophies,family:club.family,badge:club.badge,members:club.members},
  {name:'Quiet Stars',description:'',type:'Closed',region:'FR',minimumTrophies:200,family:false,badge,members:1});
 assert.equal(club.membersList[0].name,'ClubTester');assert.equal(club.membersList[0].role,'President');
 await page.screenshot({path:output+'/club-members.png'});
 await page.locator('[data-action="club-chat"]').click();
 const input=page.locator('#local-club-chat-input'),send=page.locator('[data-action="club-chat-send"]');
 const inputBounds=await input.boundingBox(),sendBounds=await send.boundingBox();
 const art=await Promise.all([0,1].map(index=>page.locator(`[data-native-path="chat_footer/chat_button/@${index}"]`).boundingBox()));
 assert.ok(inputBounds&&sendBounds&&art.every(Boolean));
 const background={left:Math.min(...art.map(box=>box.x)),top:Math.min(...art.map(box=>box.y)),bottom:Math.max(...art.map(box=>box.y+box.height))};
 assert.ok(inputBounds.x>=background.left&&inputBounds.y>=background.top&&inputBounds.x+inputBounds.width<=sendBounds.x&&inputBounds.y+inputBounds.height<=background.bottom,JSON.stringify({inputBounds,sendBounds,background}));
 assert.equal(await input.evaluate(node=>getComputedStyle(node).backgroundColor),'rgba(0, 0, 0, 0)');
 await input.fill('persistent local club message');await send.click();await page.getByText('persistent local club message',{exact:true}).waitFor();
 await page.screenshot({path:output+'/club-chat.png'});
 await home();await page.locator('[data-action=profile]').first().click();await page.locator('.native-profile-scroll').waitFor();
 assert.equal(await page.locator('[data-native-path="profile_stats/stats_club/clan_name_txt"]').first().textContent(),'Quiet Stars');
 assert.equal(await page.locator('[data-native-path="profile_stats/stats_club/clan_role_txt"]').first().textContent(),'President');
 await home();await page.locator('[data-action=club]').click();await page.locator('[data-action="club-chat"]').waitFor();await page.keyboard.press('Escape');await page.locator('#club-search').fill('Quiet');await page.locator('#club-search').press('Enter');
 await page.locator(`[data-action="club-open:${club.id}"]`).click();await page.locator('[data-action="club-chat"]').click();await page.getByText('persistent local club message',{exact:true}).waitFor();
 await page.keyboard.press('Escape');
 await page.locator('[data-action=club-leave]').click();await page.locator('#club-search').waitFor();
 const state=await page.evaluate(()=>JSON.parse(localStorage.getItem('brawlstars.dev.local-social.v1')));
 assert.equal(state.joinedClub,null);assert.equal(state.clubs.some(row=>row.id===club.id),false);
 assert.equal(state.chat[club.id],undefined);
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).progression?.balances),JSON.parse(profileBefore).progression?.balances);
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResponses,[]);
 report.checks.push('Source creation form retains draft on resize and saves chosen country, badge, Closed type, threshold and family setting, with empty description',
 'Creation is free and leaves profile bytes unchanged; owner appears as President in Club and Profile',
 'Chat input uses the native field without an opaque overlay or send-button overlap',
 'Search, local chat and membership survive reload; leaving dissolves the single-owner club and its chat; wallet is unchanged');
 report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);if(page)await page.screenshot({path:output+'/failure.png'}).catch(()=>{});throw error;}
finally{await browser.close();await writeFile(output+'/runner.mjs',runner);await writeFile(output+'/verification.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
