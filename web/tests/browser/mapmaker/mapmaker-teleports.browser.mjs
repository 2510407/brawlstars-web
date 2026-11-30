import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { chromium } from '@playwright/test';

const url=process.env.BRAWL_URL??'http://127.0.0.1:5174', output=process.env.BRAWL_OUTPUT??'test-results/mapmaker-teleports';
const profileKey='brawlstars.dev.profile.v1',archiveKey='brawlstars.dev.mapmaker.v1';
const report={status:'running',url,fixture:'Synthetic local profile and edited APK template; source Teleport editor counts, no gameplay-pair claim.',cases:[],errors:[],failedRequests:[],expectedMediaAborts:[],httpErrors:[],bundle:null,android:'unrun'};
await mkdir(output,{recursive:true});const browser=await chromium.launch({headless:true});let page;
try {
  for(const [width,height,touch] of [[1280,720,false],[844,390,true]]) {
    const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch});
    await context.addInitScript(key=>localStorage.setItem(key,JSON.stringify({version:1,name:'Player',selected:'shelly',mode:'GemGrab',trophies:{shelly:10},wins:0,played:0,history:[],sound:false,music:false})),profileKey);
    page=await context.newPage();page.setDefaultTimeout(60000);
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('requestfailed',r=>{const item={url:r.url(),error:r.failure()?.errorText};(item.error==='net::ERR_ABORTED'&&r.resourceType()==='media'&&/\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(item.url)?report.expectedMediaAborts:report.failedRequests).push(item);});
    page.on('response',r=>{if(r.status()>=400)report.httpErrors.push({url:r.url(),status:r.status()});});
    await page.goto(url);await page.waitForSelector('.native-home');
    const entry=await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');assert.ok(entry);
    report.bundle={path:entry,sha256:createHash('sha256').update(await(await page.request.get(new URL(entry,url).href)).body()).digest('hex')};
    const before=await page.evaluate(key=>localStorage.getItem(key),profileKey);
    const click=async action=>{const node=page.locator(`[data-action="${action}"]`).last();if(touch)await node.tap();else await node.click();};
    const paint=async(x,y)=>{if(touch)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);};
    const stored=()=>page.evaluate(key=>localStorage.getItem(key),archiveKey);
    const message=async text=>{await page.waitForFunction(value=>document.querySelector('.mapmaker-alert')?.textContent===value,text);};
    await click('menu');await click('mapmaker');await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await click('mapmaker:new');await page.locator('#mapmaker-name').fill('Teleport rules');await click('mapmaker:confirm');await page.waitForSelector('canvas.mapmaker-canvas');
    await click('mapmaker:save');const empty=await stored();
    const box=await page.locator('canvas.mapmaker-canvas').boundingBox();assert.ok(box);
    const px=box.x+box.width/2,py=box.y+box.height/2,cell=box.height/(33*1.08),code=touch?'f':'c';
    await click(`mapmaker:tile:${code}`);await paint(px,py);await click('mapmaker:save');
    await message('Second Teleport is missing.');assert.equal(await stored(),empty,'invalid draft does not overwrite archive');
    await paint(px+3*cell,py);await click('mapmaker:save');
    await page.waitForFunction(({key,code})=>JSON.parse(localStorage.getItem(key)).records.at(-1).rows.join('').split(code).length-1===2,{key:archiveKey,code});
    const complete=await stored();
    await page.locator('canvas.mapmaker-canvas').evaluate(canvas=>{
      window.__toastCanvas=canvas;window.__toastCanvasRemoved=false;
      const observer=new MutationObserver(records=>{if(records.some(record=>[...record.removedNodes].includes(canvas)))window.__toastCanvasRemoved=true;});
      observer.observe(canvas.parentNode,{childList:true});window.__toastObserver=observer;
    });
    await paint(px-3*cell,py);await message('Maximum number of these objects placed.');
    assert.equal(await page.evaluate(()=>window.__toastCanvasRemoved),false,'limit toast does not detach the captured canvas');
    assert.equal(await page.evaluate(()=>document.activeElement===window.__toastCanvas),true,'limit toast retains canvas keyboard focus');
    await page.evaluate(()=>window.__toastObserver.disconnect());
    await click('mapmaker:save');assert.equal(await stored(),complete,'refused third object does not alter map');
    await click('mapmaker:tile:.');await paint(px+4*cell,py);await click('mapmaker:save');
    await message('Second Teleport is missing.');assert.equal(await stored(),complete,'erasing a companion leaves an invalid draft without overwriting its saved map');
    await click(`mapmaker:tile:${code}`);await paint(px+3*cell,py);await click('mapmaker:save');
    assert.equal(await stored(),complete,'placing the missing object restores the original map');
    await page.evaluate(key=>{
      const original=Storage.prototype.setItem;window.__quotaAttempts=0;window.__successfulArchiveWrites=0;
      Storage.prototype.setItem=function(candidate,value){if(candidate===key){window.__quotaAttempts++;throw new DOMException('Synthetic archive quota','QuotaExceededError');}return original.call(this,candidate,value);};
      window.__restoreArchiveStorage=()=>{Storage.prototype.setItem=function(candidate,value){if(candidate===key)window.__successfulArchiveWrites++;return original.call(this,candidate,value);};};
    },archiveKey);
    const saveButton=page.locator('[data-action="mapmaker:save"]').last();await saveButton.focus();await page.keyboard.press('Enter');
    await page.locator('[data-mapmaker-notice]').waitFor({state:'visible'});
    assert.equal(await page.evaluate(()=>!!document.activeElement?.closest('[data-mapmaker-notice]')),true,'save error takes keyboard focus');
    for(let index=0;index<5;index++){await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>!!document.activeElement?.closest('[data-mapmaker-notice]')),true,'Tab stays in the visible notice');}
    await saveButton.evaluate(node=>node.dispatchEvent(new MouseEvent('click',{bubbles:true})));
    assert.equal(await page.evaluate(()=>window.__quotaAttempts),1,'background SAVE cannot run under its error notice');
    assert.equal(await stored(),complete,'quota failure retains the last saved envelope');
    await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('data-action')), 'mapmaker:save','closing the notice restores SAVE focus');
    await page.evaluate(()=>window.__restoreArchiveStorage());await page.keyboard.press('Enter');
    await page.waitForFunction(()=>window.__successfulArchiveWrites===1);assert.equal(await stored(),complete,'keyboard retry recovers without changing map contents');
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),profileKey),before);
    const screenshot=`teleport-rules-${width}.png`;await page.screenshot({path:path.join(output,screenshot)});
    report.cases.push({width,height,touch,code,singleSaveBlocked:true,secondSaveAccepted:true,thirdPlacementBlocked:true,eraseInvalidatesSave:true,recovered:true,toastKeptCanvas:true,errorFocusTrapped:true,blockedBackgroundSave:true,retryRecovered:true,profileUnchanged:true,screenshot,status:'passed'});
    await page.waitForLoadState('networkidle');await context.close();page=null;
  }
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedRequests,[]);assert.deepEqual(report.httpErrors,[]);report.status='passed';
} catch(error) {
  report.status='failed';report.failure=String(error.stack??error);process.exitCode=1;
  if(page&&!page.isClosed())await page.screenshot({path:path.join(output,'failure.png')}).catch(()=>{});
} finally {
  await browser.close();await writeFile(path.join(output,'verification.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}
