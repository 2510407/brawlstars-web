import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {assertCompiledEntry} from '../../support/compiled-entry.mjs';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/battlelog-loading';
const dataPath = '/assets/native/battlelog/data.json';
const graphPath = '/assets/native/battlelog/ui.json';
const key = 'brawlstars.dev.profile.v1';
const report = {status: 'running', cases: [], bundleChecks: [], expected503: [], errors: []};
await mkdir(output, {recursive: true});
const browser = await chromium.launch({headless: true});
let active;
try {
  for (const viewport of [{width:1280,height:720,touch:false}, {width:844,height:390,touch:true}]) {
    const label = `${viewport.width}x${viewport.height}`;
    const context = await browser.newContext({viewport: {width:viewport.width,height:viewport.height},
      hasTouch:viewport.touch,isMobile:viewport.touch});
    await context.addInitScript(key => localStorage.setItem(key, JSON.stringify({version:1,name:'Lazy battlelog',
      selected:'shelly',mode:'GemGrab',arena:'',difficulty:'Normal',trophies:{},wins:0,played:0,
      sound:false,music:false,volume:0.35,history:[]})), key);
    const page = active = await context.newPage();
    page.setDefaultTimeout(30000);
    const requests = [];
    page.on('request', r => requests.push(new URL(r.url()).pathname));
    page.on('pageerror', e => report.errors.push({label, type:'page', message:e.message}));
    page.on('console', m => {
      if (m.type() !== 'error') return;
      if (m.location().url.endsWith(dataPath) && /503/.test(m.text())) return;
      report.errors.push({label,type:'console',message:m.text()});
    });
    page.on('requestfailed', r => {
      const pathname = new URL(r.url()).pathname;
      if (/^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(pathname) && r.failure()?.errorText === 'net::ERR_ABORTED') return;
      report.errors.push({label,type:'request',path:pathname,error:r.failure()?.errorText});
    });
    page.on('response', r => {
      if (r.status() < 400) return;
      if (new URL(r.url()).pathname === dataPath && r.status() === 503) report.expected503.push({label});
      else report.errors.push({label,type:'http',url:r.url(),status:r.status()});
    });
    let calls = 0, release;
    const gate = new Promise(resolve => {release = resolve;});
    await page.route(`**${dataPath}`, async route => {
      calls++;
      if (calls === 1) await route.fulfill({status:503,body:'Injected acquisition failure'});
      else {await gate; await route.continue();}
    });
    await page.goto(url, {waitUntil:'domcontentloaded'});
    await page.locator('.native-home').waitFor({state:'visible'});
    report.bundleChecks.push({label,...await assertCompiledEntry(page)});
    assert.equal(requests.filter(p => p === graphPath).length, 1);
    assert.equal(calls, 0, 'startup does not request Battlelog data');
    const saved = await page.evaluate(key => localStorage.getItem(key), key);
    const activate = async selector => {
      const target = page.locator(selector).first();
      if (viewport.touch) await target.tap(); else await target.click();
    };
    const open = async () => {
      if (!await page.locator('.native-nav-menu').isVisible().catch(() => false))
        await activate('.native-home [data-action="menu"]');
      await activate('.native-nav-menu [data-action="history"]');
    };
    await open();
    await page.locator('.native-notice').waitFor({state:'visible'});
    assert.match(await page.locator('.native-notice').textContent(), /HTTP 503/);
    await activate('.native-notice [data-action="close"]');
    await open();
    await page.locator('.asset-loading').waitFor({state:'visible'});
    await activate('[data-action="cancel-load"]');
    const completed = page.waitForResponse(r => new URL(r.url()).pathname === dataPath && r.status() === 200);
    release();
    await completed;
    await page.locator('.asset-loading').waitFor({state:'hidden'});
    assert.equal(await page.locator('.native-history').count(), 0, 'cancel suppresses late history');
    await open();
    await page.locator('.native-history').waitFor({state:'visible'});
    assert.equal(await page.locator('.native-battlelog-entry').count(), 0);
    await page.keyboard.press('Escape');
    await page.locator('.native-history').waitFor({state:'hidden'});
    assert.equal(calls, 2, 'reopen uses the successfully validated data');
    assert.equal(requests.filter(p => p === graphPath).length, 1, 'data retries preserve the valid graph');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), key), saved);
    report.cases.push({label,status:'passed',dataRequests:calls,graphRequests:1,
      checks:['boot deferral','503 retry','pending cancellation','cached reopen','profile preservation']});
    await context.close();
  }
  assert.equal(report.expected503.length, 2);
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error.stack ?? String(error);
  await active?.screenshot({path:`${output}/failure.png`}).catch(() => {});
  process.exitCode = 1;
} finally {
  await writeFile(`${output}/verification.json`, JSON.stringify(report,null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify(report));
