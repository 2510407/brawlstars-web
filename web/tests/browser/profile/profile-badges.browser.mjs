import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const output = process.env.BRAWL_OUTPUT ?? 'test-results/profile-badges';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ ...(process.env.BRAWL_ANGLE ? { args: [`--use-angle=${process.env.BRAWL_ANGLE}`] } : {}) });
const report = { status: 'running', errors: [], failures: [], cases: [] };
const scores = [0, 250, 500, 750, 1000, 2000, 3000, 4000, 12000];
const roster = JSON.parse(await readFile('public/assets/game-data.json', 'utf8')).roster;
const fixtures = roster.slice(0, scores.length).map((brawler, index) => ({ id: brawler.id, trophies: scores[index] }));
let currentPage;
try {
  for (const viewport of [{ width: 1600, height: 900 }, { width: 844, height: 390 }]) {
    const page = await browser.newPage({ viewport, hasTouch: viewport.width === 844 });
    currentPage = page;
    page.setDefaultTimeout(60_000);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) report.failures.push(`${response.status()} ${response.url()}`); });
    await page.addInitScript(rows => {
      localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1,
        trophies: Object.fromEntries(rows.map(row => [row.id, row.trophies])) }));
    }, fixtures);
    await page.goto(process.env.BRAWL_URL ?? 'http://127.0.0.1:5174');
    await page.locator('.native-home').waitFor();
    report.bundle = await assertCompiledEntry(page);
    await page.locator('.native-home [data-action="profile"]').first().click();
    await page.locator('.native-profile').waitFor();
    for (const row of fixtures) {
      const badge = page.locator(`.native-profile-emblem[data-value="${row.id}"]`);
      await badge.waitFor();
      await badge.scrollIntoViewIfNeeded();
      assert.equal(await badge.locator('image[href*="/brawler-ui/"]').count(), 0);
      const counter = badge.locator('[data-native-path="trophy_tier_icon/tier/txt"]');
      if (row.trophies >= 1000) assert.equal(await counter.textContent(), String(Math.floor(row.trophies / 1000)));
      else assert.equal(await counter.count(), 0);
      const geometry = await badge.evaluate(button => {
        const box = button.getBoundingClientRect();
        const art = button.querySelector('[data-native-path="trophy_tier_icon"]').getBoundingClientRect();
        return { left: art.left - box.left, right: box.right - art.right, top: art.top - box.top, bottom: box.bottom - art.bottom };
      });
      assert.ok(Object.values(geometry).every(margin => margin >= -1), JSON.stringify({ row, geometry }));
    }
    await page.screenshot({ path: `${output}/${viewport.width}-tiers.png` });
    await page.locator('[data-action="profile-expand"]').click();
    assert.equal(await page.locator('.native-profile-emblem').count(), 111);
    await page.locator('.native-profile-scroll').evaluate(node => { node.scrollTop = node.scrollHeight; });
    await page.locator('[data-action="profile-expand"]').click();
    assert.equal(await page.locator('.native-profile-emblem').count(), 10);
    report.cases.push({ viewport, boundaries: scores, expanded: 111 });
    await page.close();
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack ?? error); process.exitCode = 1;
  await currentPage?.screenshot({ path: `${output}/failure.png` }).catch(() => {});
} finally {
  await browser.close(); await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2)); console.log(JSON.stringify(report));
}
