import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';
const base=process.env.BRAWL_URL??'http://127.0.0.1:5174';
const output=process.env.BRAWL_OUTPUT??'test-results/local-inbox';
await mkdir(output,{recursive:true});
const report={status:'running',errors:[],checks:[]};
const browser=await chromium.launch();let page;
try {
 page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(60000);
 page.on('pageerror',error=>report.errors.push(error.message));
 const open=async()=>{await page.locator('.native-home').waitFor();await page.locator('[data-action=menu]').click();await page.locator('[data-action="navigation-unavailable:inbox"]').click();await page.locator('.native-inbox').waitFor();};
 await page.goto(base);await open();report.bundle=await assertCompiledEntry(page);
 assert.equal(await page.locator('.inbox-message').count(),1);
 await page.locator('[data-action="inbox:open:welcome"]').click();
 assert.ok((await page.locator('.inbox-message').innerText()).includes('Matches run locally against bots.'));
 assert.equal(await page.locator('[data-message=welcome]').getAttribute('data-read'),'true');
 await page.locator('.inbox-header [data-action=close]').click();
 await page.locator('[data-action="inbox:tab:1"]').click();
 assert.equal(await page.locator('.inbox-message').count(),0);
 const empty=page.locator('[data-native-path="inbox_popup/empty_txt"]');assert.ok(await empty.isVisible());
 await page.setViewportSize({width:844,height:390});assert.equal(await page.locator('.inbox-message').count(),0);assert.ok(await empty.isVisible());
 await page.locator('[data-action="inbox:tab:0"]').click();assert.equal(await page.locator('.inbox-message').count(),1);
 await page.reload();await open();assert.equal(await page.locator('[data-message=welcome]').getAttribute('data-read'),'true');
 report.checks=['Only the project welcome message is seeded; no invented social mail.','Opening, read persistence, both tabs, the source empty state and resize pass.'];
 assert.deepEqual(report.errors,[]);report.status='passed';
} catch(error){report.failure=String(error.stack??error);process.exitCode=1;await page?.screenshot({path:`${output}/failure.png`}).catch(()=>{});}
finally{await browser.close();await writeFile(`${output}/verification.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
