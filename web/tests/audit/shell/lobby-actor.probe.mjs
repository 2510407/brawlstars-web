import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir,writeFile } from 'node:fs/promises';
const output='test-results/lobby-actor-probe';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath: process.env.BRAWL_BROWSER_EXECUTABLE,headless:true,args:['--use-angle=default']});
const report={scope:'DEV inspection of source area binding and actual camera; compiled release and whole actor Android pixel parity remain separate.',cases:[],errors:[]};
try{
  for(const viewport of [{width:1600,height:900},{width:1280,height:720},{width:844,height:390}]){
    const page=await browser.newPage({viewport});
    page.on('pageerror',error=>report.errors.push(error.message));
    await page.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,name:'Actor projection',selected:'colt',mode:'GemGrab',arena:'',difficulty:'Normal',trophies:{},wins:0,played:0,sound:false,music:false,volume:.35,history:[]})));
    await page.goto(process.env.BRAWL_URL??'http://127.0.0.1:5173');
    await page.waitForFunction(()=>!!window.__brawl?.renderer,{timeout:60000});
    await page.waitForTimeout(5000);
    const sample=await page.evaluate(async()=>{
      const {lobbyActorSlot,nativeLobbyActorWidth}=await import('/src/ui/collection/actor-layout.ts');
      const {assets,renderer}=window.__brawl;
      const slot=lobbyActorSlot(assets),matrix=document.querySelector('.native-home [data-native-path="mainscreen_center/player_1_area/area"]').getScreenCTM();
      const png=await new Promise(resolve=>requestAnimationFrame(()=>resolve(document.querySelector('#game').toDataURL('image/png'))));
      return{slot,measuredWidth:nativeLobbyActorWidth(assets.ui),matrix:{a:matrix.a,b:matrix.b,c:matrix.c,d:matrix.d,e:matrix.e,f:matrix.f},camera:{fov:renderer.lobbyCamera.fov,near:renderer.lobbyCamera.near,far:renderer.lobbyCamera.far,view:{...renderer.lobbyCamera.view}},png};
    });
    assert.equal(sample.measuredWidth,367.431640625);
    assert.equal(sample.camera.view.fullWidth,sample.slot.width);assert.equal(sample.camera.view.fullHeight,sample.slot.height);
    assert.equal(sample.slot.x,sample.matrix.e);assert.equal(sample.slot.y,sample.matrix.f);
    const prefix=`${viewport.width}x${viewport.height}`;
    await writeFile(`${output}/${prefix}-actor.png`,Buffer.from(sample.png.split(',')[1],'base64'));delete sample.png;
    await page.screenshot({path:`${output}/${prefix}-lobby.png`});
    report.cases.push({viewport,...sample});await page.close();
  }
  assert.deepEqual(report.errors,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=String(error.stack??error);process.exitCode=1;}
finally{await writeFile(`${output}/verification.json`,JSON.stringify(report,null,2)+'\n');await browser.close();console.log(JSON.stringify(report));}
