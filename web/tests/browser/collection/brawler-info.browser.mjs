import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/brawler-info', timeout: 60000 };
const DATA = JSON.parse(await readFile(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const AUDIT = JSON.parse(await readFile(new URL('../../../../research/native/brawler-info-value-audit.json', import.meta.url), 'utf8'));
const VIEWPORT = JSON.parse(await readFile(new URL('../../../../research/native/viewport/fixtures.json', import.meta.url), 'utf8'));
const IDS = ['shelly', 'colt', 'colette', 'willow', 'chester', 'clancy', 'kaze', 'ollie', 'gigi', 'bolt', 'attractor', 'wendy', 'frogwizard', 'stella'];
const report = { build: DATA.build, status: 'running', checks: [], brawlers: [], errors: [], failures: [], unresolved: AUDIT.unresolved, nativeAndroidComparison: 'unrun' };
const browser = await chromium.launch({ headless: true });
await mkdir(CONFIG.output, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const waitViewport = async selector => {
    const { width, height } = page.viewportSize();
    const scale = VIEWPORT.cases.find(c => c.device.width === width && c.device.height === height && !c.device.left && !c.device.right).result.scale;
    await page.waitForFunction(({ selector, projectionWidth }) => {
      const svg = document.querySelector(selector);
      return svg && Math.abs(svg.viewBox.baseVal.width - projectionWidth) < 0.01;
    }, { selector, projectionWidth: width / scale });
  };
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  for (const id of IDS) {
    const brawler = DATA.roster.find(b => b.id === id), expected = AUDIT.items.find(b => b.id === id);
    await page.locator('[data-action=brawlers]').click();
    await page.locator('#brawler-search').fill(id);
    await page.locator(`.native-brawler-card[data-value="${id}"]`).click();
    const detail = page.locator('.native-brawler-detail');
    await detail.waitFor();
    assert.equal(await detail.locator('[data-native-path$="/stat_super/super_txt"]').textContent(), expected.superName, id);
    assert.equal(await detail.locator('[data-native-path$="/stat_attack/attack_txt"]').textContent(), expected.attack, id);
    const identity = await page.evaluate(() => { window.__infoActor = window.__brawl.renderer.lobbyActor; return window.__infoActor.root.uuid; });
    await detail.locator('[data-action=brawler-stats]').first().click();
    const popup = page.locator('.native-brawler-info');
    await popup.waitFor();
    assert.equal(await page.locator('dialog[open]').count(), 2);
    assert.equal(await popup.locator('[data-native-path="hero_stat_details/title_txt"]').textContent(), brawler.name.toUpperCase());
    const plain = value => (value ?? '').replace(/<\/?c[^>]*>/g, '').replace(/\s+/g, '');
    for (const [name, value] of [['attack_description_txt', expected.attackDescription], ['super_description_txt', expected.superDescription]]) {
      assert.equal(plain(await popup.locator(`[data-native-path="hero_stat_details/${name}"]`).textContent()), plain(value), `${id}:${name}`);
      if (value) {
        const description = await popup.locator(`[data-native-path="hero_stat_details/${name}"]`).boundingBox();
        const target = popup.locator(`[data-native-path="hero_stat_details/${name.startsWith('attack') ? 'stat_damage' : 'stat_super_1'}/label_txt"]`);
        const stat = await target.count() ? await target.boundingBox() : null;
        if (stat) assert.ok(description.y + description.height <= stat.y + 1, `${id}:${name} bottom ${description.y + description.height} overlaps statistics at ${stat.y}`);
      }
    }
    assert.equal(await page.evaluate(() => window.__brawl.renderer.lobbyActor.root.uuid), identity, `${id}: popup restarted actor`);
    if (['shelly', 'wendy', 'frogwizard'].includes(id)) await page.screenshot({ path: `${CONFIG.output}/${id}-desktop.png` });
    if (id === 'frogwizard') {
      await page.setViewportSize({ width: 844, height: 390 });
      await waitViewport('.native-brawler-info svg');
      await page.screenshot({ path: `${CONFIG.output}/frogwizard-mobile.png` });
      assert.equal(await page.evaluate(() => window.__brawl.renderer.lobbyActor.root.uuid), identity);
      await page.setViewportSize({ width: 1440, height: 900 });
      await waitViewport('.native-brawler-info svg');
    }
    if (id === 'shelly' || id === 'frogwizard') await page.keyboard.press('Escape');
    else await popup.locator('[data-action=close]').click();
    await popup.waitFor({ state: 'detached' });
    assert.equal(await page.locator('dialog[open]').count(), 1, `${id}: nested back lost detail`);
    assert.equal(await page.evaluate(() => window.__brawl.renderer.lobbyActor.root.uuid), identity);
    if (id === 'frogwizard') {
      await page.setViewportSize({ width: 844, height: 390 });
      await waitViewport('.native-brawler-detail svg');
      assert.equal(await page.evaluate(() => window.__brawl.renderer.lobbyActor.root.uuid), identity, 'Bare detail resize restarted actor');
      await page.setViewportSize({ width: 1440, height: 900 });
      await waitViewport('.native-brawler-detail svg');
      assert.equal(await page.evaluate(() => window.__brawl.renderer.lobbyActor.root.uuid), identity);
    }
    await detail.locator('[data-action=select-current]').click();
    await page.waitForSelector('.native-home:not([hidden])');
    assert.equal(await page.evaluate(() => window.__brawl.store.value.selected), id);
    assert.ok(await page.locator(`.native-home image[href="/assets/brawler-ui/${id}-emblem.png"]`).count(), `${id}: stale emblem`);
    report.brawlers.push({ id, summary: expected.attack, superName: expected.superName, actorPreserved: true, selectedEmblem: true });
    console.log(`PASS native information ${id}`);
  }
  report.checks.push('14 source summaries, descriptions, nested dialogs and selected emblems', 'Escape preserves the brawler screen and actor', 'Open popup resizes to 844x390 without resetting the actor');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failures, []);
  report.status = 'passed';
  console.log('PASS native brawler information and navigation');
} catch (error) {
  report.status = 'failed'; report.failures.push(error.message);
  throw error;
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
