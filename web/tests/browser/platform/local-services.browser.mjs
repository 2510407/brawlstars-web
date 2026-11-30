import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const base=process.env.BRAWL_URL??'http://127.0.0.1:5174',output=resolve(process.env.BRAWL_OUTPUT??'test-results/local-services-dev');
const sha=b=>createHash('sha256').update(b).digest('hex');
const report={status:'running',base,checks:[],errors:[],failedResponses:[],limits:['All players, clubs, mail, articles and season standings in these providers are fictional local game data. This is not native account or server parity.']};
await mkdir(output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try{
 for(const viewport of [{width:1600,height:900},{width:1024,height:576}]){
  const context=await browser.newContext({viewport});page=await context.newPage();page.setDefaultTimeout(60000);
  page.on('pageerror',e=>report.errors.push(e.message));page.on('response',async r=>{if(r.status()>=400)report.failedResponses.push(r.url());if(r.status()===200&&/^\/assets\/index-[^/]+\.js$/.test(new URL(r.url()).pathname))report.bundle={path:new URL(r.url()).pathname,sha256:sha(await r.body())};});
  await page.addInitScript(()=>{if(!localStorage.getItem('brawlstars.dev.profile.v1'))localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'shelly',sound:false,music:false}));});
  const home=async()=>{await page.goto(base);await page.locator('.native-home').waitFor();};
  const menu=async()=>{await home();await page.locator('[data-action=menu]').click();};
  await menu();await page.locator('[data-action=leaderboards]').click();await page.locator('.leaderboards-row').first().waitFor();
  assert.ok(await page.locator('.leaderboards-row').count()>10);await page.screenshot({path:resolve(output,`rankings-${viewport.width}.png`)});
  await menu();await page.locator('[data-action="navigation-unavailable:inbox"]').click();await page.locator('.inbox-message').first().waitFor();
  assert.equal(await page.locator('.inbox-message').count(),6);await page.screenshot({path:resolve(output,`mail-${viewport.width}.png`)});
  await page.getByRole('button',{name:'Welcome to the arena!',exact:true}).click();await page.locator('.inbox-letter').waitFor();
  await page.getByRole('button',{name:'BACK TO INBOX'}).click();assert.equal(await page.locator('[data-message=welcome]').getAttribute('data-read'),'true');
  await home();await page.locator('[data-action=friends]').click();await page.locator('.native-friends').waitFor();
  assert.match(await page.locator('.native-friends').innerText(),/PiperPilot|BearHug|RicochetRex/);await page.screenshot({path:resolve(output,`friends-${viewport.width}.png`)});
  await page.locator('[data-action="friends-tab:2"]').click();
  const invite=page.locator('[data-action^="friend-invite:"]').first();await invite.click();
  assert.equal(await page.locator('[data-action^="friend-invite:"]').first().innerText(),'INVITED');
  await home();await page.locator('[data-action=club]').click();await page.locator('[data-action="club-join:star-patrol"]').waitFor();
  await page.locator('[data-action="club-join:star-patrol"]').click();await page.getByText('NovaNoodle',{exact:true}).first().waitFor();await page.screenshot({path:resolve(output,`club-${viewport.width}.png`)});
  await home();await page.locator('[data-action=news]').click();await page.locator('[data-local-feed=news]').waitFor();
  assert.equal(await page.locator('[data-local-feed=news] details').count(),3);await page.locator('[data-local-feed=news] summary').first().click();
  await page.locator('[data-action="feed:category:community"]').click();await page.locator('[data-local-feed=community]').waitFor();await page.screenshot({path:resolve(output,`news-${viewport.width}.png`)});
  await menu();await page.locator('[data-action="navigation-unavailable:brawltv"]').click();await page.locator('.local-brawl-tv').waitFor();assert.equal(await page.locator('.local-brawl-tv details').count(),3);
  await home();await page.locator('.native-home [data-action=ranked]').click();await page.locator('.local-ranked-season').waitFor();assert.equal(await page.locator('.local-ranked-tier').count(),7);
  await home();await page.locator('[data-action=pass]').first().click();await page.locator('.native-pass-screen').waitFor();assert.doesNotMatch(await page.locator('.native-pass-screen').innerText(),/data unavailable|unavailable for this client/i);await page.screenshot({path:resolve(output,`pass-${viewport.width}.png`)});
  await home();await page.locator('[data-action=shop]').click();await page.locator('[data-action="shop-tab:TimeLimited2"]').click();await page.locator('[data-catalogue-root]').waitFor();
  const search=page.locator('[data-catalogue-search]');await search.pressSequentially('Bandita',{delay:30});assert.equal(await page.locator('[data-catalogue-search]').inputValue(),'Bandita');await page.locator('[data-catalogue-select]').first().waitFor();
  assert.ok(await page.locator('[data-catalogue-select]').count()>0);await page.locator('[data-catalogue-select]').first().click();await page.locator('[data-catalogue-equip]').waitFor();await page.screenshot({path:resolve(output,`catalogue-${viewport.width}.png`)});
  const ratio=await page.locator('[data-catalogue-select] img').first().evaluate(image=>{const rect=image.getBoundingClientRect();return rect.width/rect.height;});assert.ok(Math.abs(ratio-444/409)<.01,'Portrait aspect ratio must stay intact');
  const text=await page.locator('.native-shop').innerText();assert.doesNotMatch(text,/offers are unavailable|No data available for this client/i);
  report.checks.push({viewport,rankings:true,mailRead:true,friends:true,clubJoin:true,newsTabs:true,brawlTV:true,rankedStandings:true,pass:true,catalogueSearchSelect:true});
  await context.close();
 }
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResponses,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);if(page&&!page.isClosed()){report.visibleText=await page.locator('body').innerText().catch(()=>'');await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});}throw error;}
finally{await browser.close();const runner=await readFile(new URL(import.meta.url));report.runnerSha256=sha(runner);await writeFile(resolve(output,'runner.mjs'),runner);await writeFile(resolve(output,'verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
