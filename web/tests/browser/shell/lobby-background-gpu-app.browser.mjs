import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {assertCompiledEntry} from '../../support/compiled-entry.mjs';

const url=process.env.BRAWL_URL??'http://localhost:5174';
const output='test-results/lobby-background-gpu-app';
const graph='/assets/native/background_thunderfrogs/ui.json';
const atlas='/assets/native/background_thunderfrogs/atlas-0.webp';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
await mkdir(output,{recursive:true});
const report={status:'running',url,runnerSha256:sha(await readFile('tests/browser/shell/lobby-background-gpu-app.browser.mjs')),cases:[],integrityCases:[],bundleChecks:[],errors:[],limits:['GPU background and application lifecycle only; full native scene parity and an FPS improvement are not claimed.']};
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--use-angle=default']});
async function sample(page){
  return page.locator('#native-background canvas').evaluate(async canvas=>{
    const gl=canvas.getContext('webgl2'),bytes=new Uint8Array(canvas.width*canvas.height*4);
    gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
    const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
    return{hash,draws:canvas.__lobbyDraws??0,width:canvas.width,height:canvas.height,error:gl.getError()};
  });
}
try{
  for(const viewport of [{width:1600,height:900},{width:1280,height:720},{width:844,height:390}]){
    const page=await browser.newPage({viewport,hasTouch:viewport.width===844});page.setDefaultTimeout(60000);
    page.on('pageerror',error=>report.errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')for(const arg of message.args())void arg.evaluate(value=>({message:value?.message,cause:value?.cause?.message})).then(value=>{if(value.message)report.errors.push(JSON.stringify(value));}).catch(()=>{});});
    const requests=[];page.on('request',request=>requests.push(new URL(request.url()).pathname));
    await page.addInitScript(()=>{
      localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,name:'GPU background verification',selected:'colt',mode:'GemGrab',arena:'',difficulty:'Normal',trophies:{},wins:0,played:0,sound:false,music:false,volume:.35,history:[]}));
      const draw=WebGL2RenderingContext.prototype.drawArrays;
      WebGL2RenderingContext.prototype.drawArrays=function(...args){
        const result=draw.apply(this,args);
        if(this.canvas.parentElement?.id==='native-background')this.canvas.__lobbyDraws=(this.canvas.__lobbyDraws??0)+1;
        return result;
      };
    });
    await page.goto(url);await page.locator('.native-home').waitFor();
    report.bundleChecks.push({...await assertCompiledEntry(page),viewport});
    assert.equal(await page.locator('#native-background canvas').count(),1);
    assert.equal(await page.locator('#native-background [data-native-motion]').count(),0);
    assert.equal(requests.filter(path=>path===graph).length,1);
    assert.equal(requests.filter(path=>path===atlas).length,1);
    assert.equal(requests.filter(path=>path==='/assets/native/background_thunderfrogs/atlas-0-straight.webp').length,0);
    assert.deepEqual(await page.evaluate(()=>[getComputedStyle(document.body,'::before').content,getComputedStyle(document.body,'::after').content]),['none','none']);
    const first=await sample(page);await page.waitForTimeout(180);const animated=await sample(page);
    assert.equal(first.error,0);assert.equal(animated.error,0);assert.notEqual(first.hash,animated.hash);assert.ok(animated.draws>first.draws);
    await page.screenshot({path:`${output}/${viewport.width}-lobby.png`});
    await page.emulateMedia({reducedMotion:'reduce'});await page.waitForTimeout(100);
    const hidden=await page.addStyleTag({content:'#app,#game,#labels{visibility:hidden!important}'});
    await page.screenshot({path:`${output}/${viewport.width}-background.png`});await hidden.evaluate(node=>node.remove());
    await page.emulateMedia({reducedMotion:'no-preference'});
    const profile=await page.evaluate(()=>localStorage.getItem('brawlstars.dev.profile.v1'));
    await page.locator('.native-home [data-action="brawlers"]').click();await page.locator('.native-collection').waitFor();
    assert.equal(await page.locator('.native-collection [data-native-path="bgr"]').count(),1);
    await page.waitForTimeout(100);const covered=await sample(page);await page.waitForTimeout(300);const stillCovered=await sample(page);
    assert.equal(stillCovered.draws,covered.draws,'Covered lobby must perform no GPU draws');
    await page.locator('.native-collection [data-action="close"]').click();await page.locator('.native-home').waitFor();
    await page.waitForTimeout(100);assert.ok((await sample(page)).draws>stillCovered.draws);
    await page.setViewportSize({width:viewport.width+1,height:viewport.height+1});
    await page.waitForFunction(()=>{const c=document.querySelector('#native-background canvas'),r=Math.min(devicePixelRatio||1,2);return c.width===Math.round(innerWidth*r)&&c.height===Math.round(innerHeight*r);});
    await page.emulateMedia({reducedMotion:'reduce'});await page.waitForTimeout(100);
    const reduced=await sample(page);await page.waitForTimeout(180);const reducedAgain=await sample(page);
    assert.equal(reduced.hash,reducedAgain.hash);assert.equal(reduced.draws,reducedAgain.draws);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(async()=>{
      const canvas=document.querySelector('#native-background canvas'),gl=canvas.getContext('webgl2'),extension=gl.getExtension('WEBGL_lose_context');
      if(!extension)throw Error('Context loss extension is unavailable');
      const event=name=>Promise.race([new Promise(resolve=>canvas.addEventListener(name,resolve,{once:true})),new Promise((_,reject)=>setTimeout(()=>reject(Error(name+' timed out')),10000))]);
      const lost=event('webglcontextlost');extension.loseContext();await lost;await new Promise(resolve=>setTimeout(resolve,100));
      const restored=event('webglcontextrestored');extension.restoreContext();await restored;
    });
    await page.waitForTimeout(120);
    assert.deepEqual(await page.locator('.error-screen').allTextContents(),[], 'Application failure after restoring the background context');
    const restored=await sample(page);await page.waitForTimeout(180);const restoredAnimated=await sample(page);
    assert.equal(restored.error,0);assert.notEqual(restored.hash,restoredAnimated.hash);
    assert.equal(await page.locator('.error-screen').count(),0);
    assert.equal(requests.filter(path=>path===atlas).length,1,'Restoration reuses owned decoded texture');
    const opaqueRoutes=[];
    const assertCovered=async name=>{
      await page.waitForTimeout(100);const before=await sample(page);await page.waitForTimeout(200);const after=await sample(page);
      assert.equal(after.draws,before.draws,`${name} must cover the lobby GPU canvas`);opaqueRoutes.push(name);
    };
    await page.locator('.native-home [data-action="menu"]').click();await page.locator('[data-action="mapmaker"]').click();
    await page.locator('dialog.native-mapmaker[data-phase="list"]').waitFor();await assertCovered('mapmaker');
    await page.locator('.native-mapmaker [data-action="mapmaker:leaderboards"]').click();
    await page.locator('.native-leaderboards').waitFor();await assertCovered('leaderboards');
    await page.locator('.native-leaderboards [data-action="leaderboards:back"]').last().click();
    await page.locator('.native-mapmaker [data-action="lobby"]').click();await page.locator('.native-home').waitFor();
    assert.equal(await page.evaluate(()=>localStorage.getItem('brawlstars.dev.profile.v1')),profile);
    report.cases.push({viewport,sourceGraphSha256:sha(await readFile(`public${graph}`)),originalAtlasAcquiredOnce:true,svgMotionBindings:0,animated:true,coveredDraws:stillCovered.draws-covered.draws,reducedDraws:reducedAgain.draws-reduced.draws,resize:true,contextRestored:true,opaqueRoutes,profilePreserved:true});
    await page.close();
  }
  for(const resource of [graph,atlas])for(const fault of ['http','hash']){
    const page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(60000);
    await page.route(`**${resource}`,route=>route.fulfill(fault==='http'?{status:503,body:'injected resource failure'}:{status:200,body:'{}'}));
    await page.goto(url);await page.locator('.error-screen').waitFor();
    assert.match(await page.locator('.error-screen').innerText(),/lobby artwork could not be loaded/);
    assert.equal(await page.locator('.native-home').count(),0);
    await page.unroute(`**${resource}`);await page.locator('[data-action="reload"]').click();await page.locator('.native-home').waitFor();
    assert.equal(await page.locator('#native-background canvas').count(),1);
    report.bundleChecks.push({...await assertCompiledEntry(page),resource,fault});report.integrityCases.push({resource,fault,failedClosed:true,reloadRecovered:true});await page.close();
  }
  assert.deepEqual(report.errors,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=String(error.stack??error);process.exitCode=1;}
finally{await browser.close();await writeFile(`${output}/verification.json`,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));}
