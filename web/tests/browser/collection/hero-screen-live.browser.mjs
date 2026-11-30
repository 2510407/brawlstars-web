import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const base=process.env.BRAWL_URL??'http://localhost:5174';
const output=resolve(process.env.BRAWL_OUTPUT_DIR??'test-results/hero-screen-live');
await mkdir(output,{recursive:true});
const pointer=JSON.parse(await readFile('../research/verification/local-server/release-pointer.json','utf8'));
const hash=raw=>createHash('sha256').update(raw).digest('hex');
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1600,height:900}}),errors=[],resources=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',response=>{if(response.url().includes('/hero_backgrounds/')||response.url().includes('/skin_actors/'))resources.push({path:new URL(response.url()).pathname,status:response.status()});});
  await page.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'bull',music:false,sound:false,
    skinPossession:{sourceBuild:{version:'70.647.1',fingerprint:'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',apkSha256:'6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88'},ownedSkinNames:['BullGuyFootbull']},
    skinPreferences:{selectedSkinByBrawler:{bull:'BullGuyFootbull'}}})));
  const html=await(await page.goto(base)).text();
  assert.ok(html.includes('/'+pointer.bundlePath));
  const bytes=Buffer.from(await(await page.request.get(base+'/'+pointer.bundlePath)).body());
  assert.equal(hash(bytes),pointer.bundleSha256);
  await page.waitForSelector('.native-home');
  await page.locator('[data-action=brawlers]').click();
  await page.locator('#brawler-search').fill('bull');
  await page.locator('.native-brawler-card[data-value=bull]').click();
  const hero=page.locator('.native-brawler-detail');await hero.waitFor();
  await page.waitForFunction(()=>!document.querySelector('#native-hero-background')?.hidden);
  assert.deepEqual(await hero.locator('[data-native-path="hero_screen_hud_top_left/name_txt"] tspan').allTextContents(),['TOUCHDOWN','BULL']);
  assert.equal((await hero.locator('[data-native-path="hero_screen_hud_top_left/rarity_txt"]').textContent()).trim(),'RARE');
  assert.equal(await hero.locator('[data-native-path*="button_info_rarity"]').count(),0);
  await page.waitForTimeout(400);await page.screenshot({path:resolve(output,'hero.png')});
  await hero.locator('[data-action=select-current]').click();await page.waitForSelector('.native-home:not([hidden])');
  assert.equal(await page.locator('#native-hero-background').evaluate(host=>host.hidden),true);
  assert.deepEqual(errors,[]);assert.ok(resources.length>0&&resources.every(resource=>resource.status===200));
  await writeFile(resolve(output,'verification.json'),JSON.stringify({status:'passed',base,releaseId:pointer.releaseId,
    bundle:{path:'/'+pointer.bundlePath,sha256:pointer.bundleSha256},scope:'Live5174 rendered hero and return with explicit synthetic inventory; no native pixel parity claim',resources,errors},null,2));
  console.log('Live hero source title, full rarity, campaign background and return passed.');
}finally{await browser.close();}
