import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5199';
const output = resolve(process.env.BRAWL_OUTPUT ?? 'test-results/water-depth-range-compiled');
const sha = raw => createHash('sha256').update(raw).digest('hex');
const report = { status: 'running', base, errors: [], failedResponses: [], checks: [],
  limits: ['Compiled Training route and water visibility checks, not full Android pixel parity or a proof for every world layer.'] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of [{width:1600,height:900},{width:1024,height:576}]) {
    const context = await browser.newContext({viewport});
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('response', async response => {
      if(response.status() >= 400) report.failedResponses.push(response.url());
      if(response.status() === 200 && /^\/assets\/index-[^/]+\.js$/.test(new URL(response.url()).pathname))
        report.bundle = {path:new URL(response.url()).pathname,sha256:sha(await response.body())};
    });
    await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'colt',music:false,sound:false})));
    await page.goto(base);
    await page.locator('.native-home').waitFor();
    await page.locator('[data-action=brawlers]').click();
    await page.locator('#brawler-search').fill('shelly');
    await page.locator('.native-brawler-card[data-value=shelly]').click();
    await page.locator('[data-action=toggle-try-popover]').click();
    await page.locator('[data-action=training-brawler]').click();
    await page.locator('.match-screen').waitFor();
    await page.locator('[data-action="training-footer:exit"]').waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const screenshot = resolve(output,`training-water-${viewport.width}.png`);
    await page.screenshot({path:screenshot});
    const bluePixels = Number(execFileSync('python',['-c',
      'from PIL import Image;import sys;im=Image.open(sys.argv[1]).convert("RGB");w,h=im.size;print(sum(1 for r,g,b in im.crop((int(w*.1),0,int(w*.46),int(h*.42))).getdata() if 20<=r<=45 and 140<=g<=170 and 200<=b<=230))',screenshot],{encoding:'utf8'}).trim());
    assert.ok(bluePixels > 1500 * viewport.width / 1600, `Water surface is missing at ${viewport.width}: ${bluePixels} blue pixels`);
    await page.keyboard.press('Escape');
    const pause = page.locator('dialog[open]');
    await pause.getByText('PAUSED',{exact:true}).waitFor();
    await pause.getByText('RESUME',{exact:true}).click();
    await page.locator('[data-action="training-footer:exit"]').click();
    await page.locator('.native-brawler-detail[data-brawler=shelly]').waitFor();
    const profile = await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')));
    assert.equal(profile.selected,'colt');
    report.checks.push({viewport,bluePixels,screenshotSha256:sha(await readFile(screenshot)),trainingEntered:true,pauseResume:true,returnedToInspectedShelly:true,selectedColtPreserved:true});
    await context.close();
  }
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.failedResponses,[]);
  assert.ok(report.bundle);
  report.status='passed';
} catch(error) { report.error=String(error.stack ?? error); throw error; }
finally {
  await browser.close();
  const runner=await readFile(new URL(import.meta.url));
  report.runnerSha256=sha(runner);
  await writeFile(resolve(output,'runner.mjs'),runner);
  await writeFile(resolve(output,'verification.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}
