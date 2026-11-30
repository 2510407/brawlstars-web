import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
const config={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/trophy-world-tail'};
const report={status:'running',nativeAndroidComparison:'unrun',errors:[],failures:[],checks:[]};
await mkdir(config.output,{recursive:true});const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(60000);page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
 await page.goto(config.url);await page.waitForSelector('.native-home');await page.locator('[data-action=trophies]').click();await page.waitForSelector('.native-trophy-scroll');
 await page.locator('.native-trophy-scroll').evaluate(e=>e.scrollLeft=e.scrollWidth);await page.waitForSelector('[data-milestone="770"]');await page.waitForLoadState('networkidle');
 const box=await page.locator('[data-milestone="770"]').boundingBox();assert.ok(box&&box.x>=0&&box.x+box.width<=1440&&box.y>=0&&box.y+box.height<=900,JSON.stringify(box));
 assert.equal(await page.locator('[data-native-path="trophy_world_15_part3/part_20/txt"]').textContent(),'100000');await page.screenshot({path:`${config.output}/100000.png`});
 await page.setViewportSize({width:844,height:390});await page.locator('.native-trophy-scroll').evaluate(e=>e.scrollLeft=e.scrollWidth);await page.waitForSelector('[data-milestone="770"]');const mobile=await page.locator('[data-milestone="770"]').boundingBox();assert.ok(mobile&&mobile.x>=0&&mobile.x+mobile.width<=844,JSON.stringify(mobile));
 await page.screenshot({path:`${config.output}/100000-mobile.png`});await page.keyboard.press('Escape');assert.equal(await page.locator('dialog[open]').count(),0);
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.checks.push('The actual 100000-trophy reward and label are fully inside desktop and landscape mobile viewports; clean dismissal');report.status='passed';
} catch(e){report.status='failed';report.error=String(e);throw e;}
finally{await writeFile(`${config.output}/verification.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report));}
