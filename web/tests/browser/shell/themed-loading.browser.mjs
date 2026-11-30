import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {assertCompiledEntry} from '../../support/compiled-entry.mjs';
import {waitForNativeArtwork} from '../../support/native-artwork-ready.mjs';

const url=process.env.BRAWL_URL??'http://localhost:5174',output='test-results/themed-loading';
const graph='/assets/native/loading_frogs/ui.json';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
await mkdir(output,{recursive:true});
const report={status:'running',url,runnerSha256:sha(await readFile('tests/browser/shell/themed-loading.browser.mjs')),cases:[],bundleChecks:[],integrityCases:[],errors:[],limits:['A selected local presentation theme, not a native account selector.', 'The initial HTML fallback, loading jingle playback, spinner state, text rasterization and full Android pixel parity remain open.']};
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
report.initializationFallbackCases=[];
try{
  for(const viewport of [{width:1600,height:900},{width:1280,height:720},{width:844,height:390}]){
    const page=await browser.newPage({viewport});page.setDefaultTimeout(60000);
    page.on('pageerror',error=>report.errors.push(error.message));
    await page.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,name:'Loading verification',selected:'colt',mode:'GemGrab',trophies:{},wins:0,played:0,sound:false,music:false,history:[]})));
    const requests=[];page.on('request',request=>requests.push(new URL(request.url()).pathname));
    let release;const gate=new Promise(resolve=>release=resolve);
    await page.route('**/assets/models/colt.glb',async route=>{await gate;await route.continue();});
    await page.goto(url);await page.locator('.native-loading [data-native-path="loading_screen"]').waitFor();
    await waitForNativeArtwork(page);
    const progress=page.locator('.native-loading [role="progressbar"]');
    assert.equal(await progress.getAttribute('aria-valuenow'),'5');
    assert.equal(await page.locator('.native-loading [data-loading-artwork="gpu"]').count(),1);
    assert.equal(await page.locator('.native-loading [data-native-path="loading_screen/@0"]').count(),0);
    assert.equal(await page.locator('.native-loading [data-native-path="loading_screen/logo_EN"]').count(),1);
    assert.equal(await page.locator('.native-loading [data-native-path="loading_screen/logo_KR"]').count(),0);
    const placement=await page.locator('.native-loading [data-native-path="loading_screen"]').evaluate(node=>{const m=node.getScreenCTM();return {scale:m.a,x:m.e,y:m.f};});
    assert.ok(placement.scale>0);
    assert.equal(requests.filter(path=>path===graph).length,1);
    assert.equal(requests.filter(path=>path==='/assets/native/loading/ui.json').length,0);
    assert.equal(requests.filter(path=>path==='/assets/native/loading_frogs/atlas-0.webp').length,1);
    assert.equal(requests.filter(path=>path==='/assets/native/loading_frogs/atlas-1.webp').length,0);
    await page.screenshot({path:`${output}/${viewport.width}-loading.png`});
    release();await page.locator('.native-home').waitFor();
    assert.equal(await page.locator('[data-loading-artwork="gpu"]').count(),0);
    report.bundleChecks.push({...await assertCompiledEntry(page),viewport});
    report.cases.push({viewport,placement,progressObserved:5,englishLogo:true,sourceGraphAcquiredOnce:true,gpuArtwork:true,originalArtTextureAcquiredOnce:true,loadingCanvasRemoved:true,continuedToLobby:true});
    await page.close();
  }
  {
    const page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(60000);
    page.on('pageerror',error=>report.errors.push(error.message));
    await page.addInitScript(()=>{
      localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,name:'Loading fallback',selected:'colt',mode:'GemGrab',trophies:{},wins:0,played:0,sound:false,music:false,history:[]}));
      const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...args){
        if(type==='webgl2'&&this.dataset.loadingArtwork==='gpu')return null;
        return original.call(this,type,...args);
      };
    });
    let release;const gate=new Promise(resolve=>release=resolve);
    await page.route('**/assets/models/colt.glb',async route=>{await gate;await route.continue();});
    await page.goto(url);await page.locator('.native-loading [data-native-path="loading_screen/@0"]').waitFor();
    await waitForNativeArtwork(page);
    assert.equal(await page.locator('[data-loading-artwork="gpu"]').count(),0);
    assert.equal(await page.locator('.error-screen').count(),0);
    await page.screenshot({path:`${output}/gpu-initialization-svg-fallback.png`});
    release();await page.locator('.native-home').waitFor();
    report.bundleChecks.push({...await assertCompiledEntry(page),initializationFallback:true});
    report.initializationFallbackCases.push({svgArtworkVisible:true,continuedToLobby:true});
    await page.close();
  }
  const atlas='/assets/native/loading_frogs/atlas-0-straight.webp';
  const originalAtlas='/assets/native/loading_frogs/atlas-0.webp';
  for(const resource of [graph,atlas,originalAtlas])for(const fault of ['http',resource===atlas?'decode':'hash']){
    const page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(60000);
    await page.route(`**${resource}`,route=>route.fulfill(fault==='http'?{status:503,body:'injected unavailable loading scene'}:{status:200,body:'{}'}));
    await page.goto(url);await page.locator('.error-screen').waitFor();
    assert.match(await page.locator('.error-screen').innerText(),/loading artwork could not be loaded/);
    assert.equal(await page.locator('.native-home').count(),0);
    await page.unroute(`**${resource}`);await page.locator('[data-action="reload"]').click();await page.locator('.native-home').waitFor();
    report.bundleChecks.push({...await assertCompiledEntry(page),resource,fault});report.integrityCases.push({resource,fault,failedClosed:true,reloadRecovered:true});await page.close();
  }
  assert.deepEqual(report.errors,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=String(error.stack??error);process.exitCode=1;}
finally{await browser.close();await writeFile(`${output}/verification.json`,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));}
