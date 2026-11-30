import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/roster', timeout: 60000, columns: 8, cellWidth: 180, cellHeight: 140 };
const data = JSON.parse(await readFile(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const faces = JSON.parse(await readFile(new URL('../../../public/assets/faces/native-manifest.json', import.meta.url), 'utf8'));
const report = { build: data.build, checks: [], models: [], errors: [], failures: [], nativeAndroidComparison: 'unrun' };
const browser = await chromium.launch({ headless: true });
await mkdir(CONFIG.output, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  const initialModels = await page.evaluate(() => [...window.__brawl.library.models.keys()]);
  assert.equal(initialModels.filter(id => data.roster.some(b => b.id === id)).length, 1);
  report.checks.push({ name: 'Initial load fetches only the selected brawler', initialModels });
  await page.locator('[data-action=brawlers]').click();
  assert.equal(await page.locator('.native-brawler-card').count(), data.roster.length);
  for (const archetype of [...new Set(data.roster.map(b => b.character.ClassArchetype))]) {
    const button = page.locator(`[data-action="class:${archetype}"]`).first();
    await button.click();
    assert.equal(await page.locator('.native-brawler-card:not([hidden])').count(), data.roster.filter(b => b.character.ClassArchetype === archetype).length, archetype);
    await page.locator(`[data-action="class:${archetype}"]`).first().click();
    assert.equal(await page.locator('.native-brawler-card:not([hidden])').count(), data.roster.length);
  }
  await page.locator('#brawler-search').fill('mr.p');
  assert.equal(await page.locator('.native-brawler-card:not([hidden])').count(), 1);
  report.checks.push({ name: 'Every source class filter and exact ItemName search' });

  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/assets/models/colt.glb', async route => { await gate; await route.continue(); });
  await page.locator('#brawler-search').fill('colt');
  await page.locator('.native-brawler-card:not([hidden])').click();
  await page.waitForSelector('.asset-loading');
  await page.locator('[data-action=cancel-load]').click();
  release();
  await page.waitForFunction(() => window.__brawl.library.models.has('colt'));
  assert.equal(await page.locator('.asset-loading').count(), 0);
  assert.equal(await page.locator('.native-brawler-detail').count(), 0);
  assert.ok(await page.locator('.native-collection').isVisible());
  await page.locator('.native-brawler-card:not([hidden])').click();
  await page.waitForSelector('.native-brawler-detail');
  await page.locator('[data-action=select-current]').click();
  await page.waitForSelector('.native-home');
  assert.equal(await page.evaluate(() => window.__brawl.store.value.selected), 'colt');
  report.checks.push({ name: 'Cancelled loading cannot commit stale selection; cached retry succeeds' });

  await page.evaluate(({ config, count }) => {
    const sheet = document.createElement('canvas');
    sheet.width = config.columns * config.cellWidth;
    sheet.height = Math.ceil(count / config.columns) * config.cellHeight;
    window.__rosterSheet = sheet;
  }, { config: CONFIG, count: data.roster.length });
  for (let index = 0; index < data.roster.length; index++) {
    const brawler = data.roster[index];
    try {
      const result = await page.evaluate(async ({ brawler, index, config }) => {
        const { library, renderer } = window.__brawl;
        const id = brawler.id;
        await library.ensure([id]);
        renderer.select(brawler);
        const actor = renderer.lobbyActor;
        for (const member of actor.members) { member.mixer.stopAllAction(); member.play('idle'); member.mixer.update(0.25); }
        actor.root.updateMatrixWorld(true);
        let invalid = false;
        actor.root.traverse(object => { if (!object.matrixWorld.elements.every(Number.isFinite)) invalid = true; });
        library.renderFaces(renderer.renderer);
        renderer.renderer.render(renderer.lobby, renderer.lobbyCamera);
        const cell = document.createElement('canvas');
        cell.width = config.cellWidth;
        cell.height = config.cellHeight;
        const ctx = cell.getContext('2d');
        ctx.drawImage(renderer.canvas, 0, 0, cell.width, cell.height - 20);
        const pixels = ctx.getImageData(0, 0, cell.width, cell.height - 20).data;
        let visiblePixels = 0;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 20) visiblePixels++;
        const sheet = window.__rosterSheet.getContext('2d');
        const x = index % config.columns * config.cellWidth, y = Math.floor(index / config.columns) * config.cellHeight;
        sheet.fillStyle = '#1463b9'; sheet.fillRect(x, y, cell.width, cell.height);
        sheet.drawImage(cell, x, y);
        sheet.fillStyle = '#fff'; sheet.font = '14px sans-serif'; sheet.fillText(brawler.name, x + 8, y + cell.height - 5);
        return { id, invalid, visiblePixels, face: actor.members[0].face?.diagnostics ?? null, actions: [...actor.actions.keys()] };
      }, { brawler, index, config: CONFIG });
      report.models.push(result);
      assert.equal(result.invalid, false, `${brawler.id}: nonfinite world transform`);
      assert.ok(result.visiblePixels > 20, `${brawler.id}: empty rendered model`);
      if (faces.actors[brawler.id]) assert.ok(result.face?.meshes > 0 && result.face.renders > 0, `${brawler.id}: missing native facial stencil`);
      assert.ok(result.actions.includes('idle') && result.actions.includes('walk'), `${brawler.id}: missing core animation`);
    } catch (error) { report.failures.push(`${brawler.id}: ${error.message}`); }
    if ((index + 1) % 10 === 0) console.log(`Rendered ${index + 1}/${data.roster.length}`);
  }
  const sheet = await page.evaluate(() => window.__rosterSheet.toDataURL('image/png').split(',')[1]);
  await writeFile(`${CONFIG.output}/all-brawlers.png`, Buffer.from(sheet, 'base64'));
  assert.equal(report.models.length, data.roster.length);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failures, []);
  report.checks.push({ name: 'All 111 models render with finite transforms, core actions and 104 native facial stencils' });
  report.checks.forEach(check => console.log(`PASS ${check.name}`));
} finally {
  await writeFile(new URL('../../../../research/roster-runtime-audit.json', import.meta.url), JSON.stringify(report, null, 2));
  await browser.close();
}
