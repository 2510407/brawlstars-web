import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const output = 'test-results/performance-arena-transition';
await mkdir(output, {recursive:true});
const source = JSON.parse(await readFile('src/ui/combat/combat-intro-values.json', 'utf8'));
const browser = await chromium.launch({headless:true,channel:'chromium',args:['--use-angle=d3d11']});
const report = {status:'running',cases:[],errors:[],nativeIntroSeconds:source.duration,scope:'First local arena entry on desktop Chromium/D3D11; introduction timing is distinct from resource acquisition. No Android measurement.'};
try {
  for (const viewport of [{width:1280,height:720},{width:844,height:390}]) {
    const page = await browser.newPage({viewport}); page.setDefaultTimeout(60000);
    page.on('pageerror',error=>report.errors.push(error.message));
    await page.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,name:'Timing',selected:'shelly',mode:'GemGrab',arena:'',difficulty:'Normal',trophies:{},wins:0,played:0,sound:false,music:false,volume:.35,history:[]})));
    await page.goto(process.env.BRAWL_URL ?? 'http://127.0.0.1:5174'); await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
    const bytes = await (await page.request.get(new URL(entry,page.url()).href)).body();
    const renderer = await page.evaluate(()=>{const gl=document.querySelector('#game').getContext('webgl2'),extension=gl.getExtension('WEBGL_debug_renderer_info');return gl.getParameter(extension.UNMASKED_RENDERER_WEBGL);});
    const start = performance.now();
    await page.locator('.native-home [data-action="play"]').click();
    await page.waitForSelector('.native-battle-intro', {state:'attached'});
    const introReady = performance.now();
    await page.waitForSelector('.match-screen');
    const ready = performance.now();
    report.cases.push({viewport,renderer,bundle:{path:entry,sha256:createHash('sha256').update(bytes).digest('hex')},introDomReadyMs:introReady-start,introToMatchMs:ready-introReady,totalEntryMs:ready-start});
    await page.close();
  }
  assert.equal(report.cases.length,2); assert.deepEqual(report.errors,[]); report.status='completed';
} catch(error) {report.status='failed';report.failure=String(error.stack??error);process.exitCode=1;}
finally {await writeFile(`${output}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report));}
