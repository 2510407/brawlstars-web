import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {assertCompiledEntry} from '../../support/compiled-entry.mjs';
const url=process.env.BRAWL_URL??'http://127.0.0.1:5174',development=process.env.BRAWL_DEVELOPMENT==='1';
const output='test-results/collection-priority';await mkdir(output,{recursive:true});
const report={status:'running',url,development,cases:[],bundleChecks:[],errors:[],limits:['Local collection membership is separate from profile favorite. No native active quest snapshot or native header geometry parity claimed.']};
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--use-angle=default']});
try{
  for(const viewport of [{width:1280,height:720},{width:844,height:390}]){
    const page=await browser.newPage({viewport,hasTouch:viewport.width===844});page.setDefaultTimeout(60000);
    page.on('pageerror',error=>report.errors.push(error.message));
    await page.addInitScript(()=>{
      if(sessionStorage.getItem('collection-priority-seeded'))return;
      localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,name:'Collection priority',selected:'colt',favorite:'poco',mode:'GemGrab',arena:'',difficulty:'Normal',trophies:{shelly:23,colt:10,bull:8},wins:0,played:0,sound:false,music:false,volume:.35,history:[]}));
      sessionStorage.setItem('collection-priority-seeded','1');
    });
    await page.goto(url);await page.locator('.native-home').waitFor();
    if(!development)report.bundleChecks.push(await assertCompiledEntry(page));
    await page.locator('.native-home [data-action="brawlers"]').click();await page.locator('.native-collection').waitFor();
    const cards=page.locator('.native-collection .native-brawler-card');const total=await cards.count();
    const ids=()=>cards.evaluateAll(nodes=>nodes.map(node=>node.dataset.value));const base=await ids();
    await page.locator('[data-action="toggle-collection-quests"]').click();
    assert.deepEqual(await ids(),base,'Quest toggle without an active quest snapshot must retain the list');
    assert.equal(await page.locator('.native-quests').count(),0);
    for(const id of ['bull','elprimo']){
      await page.locator('#brawler-search').fill(id);
      await page.locator(`.native-brawler-card[data-value="${id}"]`).click();
      await page.locator('.native-brawler-detail').waitFor();
      const favorite=page.locator('.native-brawler-detail [data-action="toggle-collection-favorite"]');
      await favorite.click();
      await page.waitForFunction(id=>JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).collectionPreferences.favoriteBrawlerIds.includes(id),id);
      await page.keyboard.press('Escape');await page.locator('.native-collection').waitFor();
      await page.locator('#brawler-search').fill('');
    }
    await page.locator('[data-action="toggle-collection-favorites"]').click();
    const ordered=await ids();
    assert.equal(ordered.length,total);assert.deepEqual(ordered.slice(0,2),base.filter(id=>['bull','elprimo'].includes(id)));
    assert.deepEqual([...ordered].sort(),[...base].sort());
    let profile=await page.evaluate(()=>JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')));
    assert.equal(profile.favorite,'poco');assert.equal(profile.selected,'colt');
    assert.equal(profile.collectionPreferences.questsEnabled,true);assert.equal(profile.collectionPreferences.favoritesEnabled,true);
    await page.screenshot({path:`${output}/${viewport.width}-favorites.png`});
    await page.reload();await page.locator('.native-home').waitFor();
    if(!development)report.bundleChecks.push(await assertCompiledEntry(page));
    await page.locator('.native-home [data-action="brawlers"]').click();await page.locator('.native-collection').waitFor();
    assert.deepEqual(await ids(),ordered,'Priority must survive ordinary reload');
    await page.keyboard.press('Escape');await page.locator('.native-home [data-action="profile"]').click();
    await page.locator('.native-profile [data-action="profile-favorite"]').click();await page.locator('.native-profile-favorites').waitFor();
    assert.equal(await page.locator('.native-profile-favorites [data-action="toggle-collection-favorites"]').count(),0);
    const profileIds=await page.locator('.native-profile-favorites .native-brawler-card').evaluateAll(nodes=>nodes.map(node=>node.dataset.value));
    assert.deepEqual(profileIds,base,'Profile favorite picker must keep its separate base sort context');
    profile=await page.evaluate(()=>JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')));assert.equal(profile.favorite,'poco');
    report.cases.push({viewport,total,multiFavorites:2,allCardsRetained:true,questStaysInCollection:true,reloadPreservesPriority:true,profileContextIndependent:true});
    await page.close();
  }
  assert.deepEqual(report.errors,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=String(error.stack??error);process.exitCode=1;}
finally{await writeFile(`${output}/verification.json`,JSON.stringify(report,null,2)+'\n');await browser.close();console.log(JSON.stringify(report));}
