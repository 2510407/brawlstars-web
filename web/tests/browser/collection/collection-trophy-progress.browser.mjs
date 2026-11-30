import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';
const output = 'test-results/collection-trophy-progress';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const report = { status: 'running', cases: [], bundleChecks: [], errors: [], scope: 'Compiled collection progress and pinned static milestone presentation; live account rows and Android parity excluded' };
try {
  for (const viewport of [{width:1280,height:720},{width:844,height:390}]) {
    const bars = new Map();
    const context = await browser.newContext({viewport});
    for (const trophies of [0, 250, 999, 1000, 1250, 2000]) {
      const page = await context.newPage(); page.setDefaultTimeout(60000);
      page.on('pageerror', error => report.errors.push(error.message));
      await page.addInitScript(trophies => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({version:1,name:'Progress',selected:'shelly',mode:'GemGrab',arena:'',difficulty:'Normal',trophies:{shelly:trophies},wins:0,played:0,sound:false,music:false,volume:.35,history:[]})), trophies);
      await page.goto(process.env.BRAWL_URL ?? 'http://127.0.0.1:5174'); await page.waitForSelector('.native-home');
      report.bundleChecks.push({ ...await assertCompiledEntry(page), viewport, caseLabel: `collection-trophy-progress-${viewport.width}x${viewport.height}-${trophies}` });
      await page.locator('[data-action="brawlers"]').click(); await page.waitForSelector('.native-collection');
      const card = page.locator('.source-collection[data-value="shelly"]');
      await card.scrollIntoViewIfNeeded();
      const text = card.locator('[data-native-path="brawler_list/score_container/tropycount/progress_txt"]');
      await text.waitFor(); assert.equal(await text.textContent(), String(trophies % 1000));
      assert.equal(await card.getAttribute('data-trophies'), String(trophies), 'sort key must keep total trophies');
      const prestige = trophies >= 1000;
      const barPath = prestige ? 'progress_bar_prestige' : 'progress_bar';
      const bar = await card.locator(`[data-native-path="brawler_list/score_container/${barPath}"]`).evaluate(element => element.outerHTML.replaceAll(/sc-\d+-/g, 'sc-ID-'));
      const tier = card.locator('[data-native-path="brawler_list/score_container/tier/txt"]');
      if (prestige) assert.equal(await tier.textContent(), String(Math.floor(trophies / 1000)));
      else assert.equal(await tier.count(), 0);
      bars.set(trophies, bar);
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')));
      assert.equal(stored.trophies.shelly, trophies);
      report.cases.push({viewport,trophies,text:trophies%1000,sortAndStoredTotalPreserved:true});
      if (trophies === 1250) await page.screenshot({path:`${output}/${viewport.width}-1250.png`});
      await page.close();
    }
    assert.equal(bars.get(1000), bars.get(2000));
    assert.notEqual(bars.get(1000), bars.get(1250)); assert.notEqual(bars.get(0), bars.get(999));
    await context.close();
  }
  assert.deepEqual(report.errors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally { await writeFile(`${output}/verification.json`, JSON.stringify(report,null,2)); await browser.close(); console.log(JSON.stringify(report)); }
