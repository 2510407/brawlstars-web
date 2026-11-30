import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const url=process.env.BRAWL_URL??'http://localhost:5173',output='test-results/mode-respawn-probe';await mkdir(output,{recursive:true});
const report={status:'running',url,errors:[],scope:'Actual DEV application clock, match engine and HUD with a controlled lethal hit; not an Android timing or compiled-entry proof.'};
const browser=await chromium.launch({executablePath: process.env.BRAWL_BROWSER_EXECUTABLE,headless:true});
try{
  const page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(60000);page.on('pageerror',e=>report.errors.push(e.message));
  await page.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,name:'Respawn probe',selected:'colt',mode:'GemGrab',trophies:{},wins:0,played:0,sound:false,music:false,history:[]})));
  await page.goto(url);await page.locator('.native-home').waitFor();await page.locator('.native-home [data-action="play"]').click();
  await page.locator('.match-screen').waitFor();await page.waitForFunction(()=>window.__brawl?.match?.introPresented===true);
  report.death=await page.evaluate(()=>{
    const match=window.__brawl.match;
    for(const fighter of match.fighters)Object.assign(fighter,{cooldown:Infinity,nextThink:Infinity,path:[],shield:0});
    match.damage(match.player,match.player.maxHp+1,3);window.__respawnDeathAt=match.time;
    return {mode:match.mode,time:match.time,hp:match.player.hp,respawn:match.player.respawn};
  });
  assert.equal(report.death.mode,'GemGrab');assert.equal(report.death.hp,0);assert.equal(report.death.respawn,5);
  await page.waitForFunction(()=>window.__brawl.match.time-window.__respawnDeathAt>=3.05);
  report.afterThree=await page.evaluate(()=>({elapsed:window.__brawl.match.time-window.__respawnDeathAt,hp:window.__brawl.match.player.hp,respawn:window.__brawl.match.player.respawn}));
  assert.equal(report.afterThree.hp,0);assert.ok(report.afterThree.respawn>1);
  await page.screenshot({path:`${output}/three-seconds.png`});
  await page.waitForFunction(()=>window.__brawl.match.time-window.__respawnDeathAt>=5.05);
  report.afterFive=await page.evaluate(()=>({elapsed:window.__brawl.match.time-window.__respawnDeathAt,hp:window.__brawl.match.player.hp,shield:window.__brawl.match.player.shield}));
  assert.ok(report.afterFive.hp>0);assert.ok(report.afterFive.shield>0);
  await page.screenshot({path:`${output}/respawned.png`});
  await page.keyboard.press('Escape');await page.locator('dialog[open] [data-action="exit"]').click();await page.locator('.native-home').waitFor();
  report.returnedToLobby=true;assert.deepEqual(report.errors,[]);
  report.sourceHashes=Object.fromEntries(await Promise.all(['src/game/core/match.ts','src/game/modes/mode-respawn.ts'].map(async path=>[path,createHash('sha256').update(await readFile(path)).digest('hex')])));report.status='passed';
}catch(error){report.status='failed';report.failure=String(error.stack??error);process.exitCode=1;}
finally{await browser.close();await writeFile(`${output}/verification.json`,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));}
