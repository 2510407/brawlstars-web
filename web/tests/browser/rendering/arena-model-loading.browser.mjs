import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';
const output = 'test-results/arena-model-loading';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const report = { status: 'running', cases: [], bundleChecks: [], errors: [] };
try {
  for (const selected of ['shelly', 'nita']) {
    const page = await browser.newPage({ viewport: {width:1280,height:720} }); page.setDefaultTimeout(60000);
    page.on('pageerror', error => report.errors.push(error.message));
    await page.addInitScript(selected => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({version:1,name:'Loading',selected,mode:'GemGrab',arena:'',difficulty:'Normal',trophies:{},wins:0,played:0,sound:false,music:false,volume:.35,history:[]})), selected);
    const resources = new Set(), successfulModels = new Set();
    page.on('request', request => resources.add(new URL(request.url()).pathname));
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (path.endsWith('.glb')) {
        if (response.ok()) successfulModels.add(path);
        else report.errors.push(`Model HTTP ${response.status()}: ${path}`);
      }
    });
    page.on('requestfailed', request => { if (new URL(request.url()).pathname.endsWith('.glb')) report.errors.push(`Model request failed: ${request.url()}`); });
    await page.goto(process.env.BRAWL_URL ?? 'http://127.0.0.1:5174'); await page.waitForSelector('.native-home');
    report.bundleChecks.push({ ...await assertCompiledEntry(page), viewport: { width: 1280, height: 720 }, caseLabel: `arena-${selected}-initial-home` });
    const bootModels = [...resources].filter(path => path.endsWith('.glb'));
    assert.ok(!resources.has('/assets/native/brawler_collection/ui.json'), 'legacy collection graph loaded during boot');
    assert.ok(!resources.has('/assets/native/current_collection/ui.json'), 'current collection graph loaded during boot');
    const defaults = ['default_wall1','default_grass','default_crate','default_gem_spawn','crate_renamed_powerup'];
    for (const id of defaults) assert.ok(!bootModels.includes(`/assets/models/${id}.glb`), `boot eagerly loaded ${id}`);
    assert.ok(bootModels.includes(`/assets/models/${selected}.glb`));
    for (const path of bootModels) assert.ok(successfulModels.has(path), `boot model did not return successfully: ${path}`);
    await page.locator('.native-home [data-action="play"]').click(); await page.waitForSelector('.match-screen');
    for (const id of defaults) assert.ok(successfulModels.has(`/assets/models/${id}.glb`), `arena model did not return successfully: ${id}`);
    await page.keyboard.press('Escape'); await page.waitForSelector('dialog[open]');
    await page.locator('[data-action="exit"]').click(); await page.waitForSelector('.native-home');
    report.cases.push({selected,bootModels,arenaDefaultsAcquired:true,returnToLobby:true}); await page.close();
  }
  const page = await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(60000);
  page.on('pageerror', error=>report.errors.push(error.message));
  await page.goto(process.env.BRAWL_URL ?? 'http://127.0.0.1:5174');await page.waitForSelector('.native-home');
  report.bundleChecks.push({ ...await assertCompiledEntry(page), viewport: { width: 1280, height: 720 }, caseLabel: 'arena-mapmaker-initial-home' });
  await page.locator('.native-home [data-action="menu"]').click();
  await page.locator('[data-action="mapmaker"]').click();await page.waitForSelector('.native-mapmaker');
  await page.locator('[data-action="mapmaker:new"]').click();
  await page.locator('#mapmaker-name').fill('Load validation');
  await page.locator('[data-action="mapmaker:confirm"]').click();await page.waitForSelector('canvas.mapmaker-canvas');
  assert.ok(await page.locator('canvas.mapmaker-canvas').isVisible());
  report.editorPreviewReady=true;await page.close();
  assert.deepEqual(report.errors, []); report.status='passed';
} catch(error) { report.status='failed'; report.failure=String(error.stack??error);process.exitCode=1; }
finally { await writeFile(`${output}/verification.json`, JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report)); }
