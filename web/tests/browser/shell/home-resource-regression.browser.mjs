import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';
const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/home-resource-regression';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const report = { status: 'running', base, cases: [], bundleChecks: [], errors: [] };
try {
  for (const viewport of [{ width: 1600, height: 900 }, { width: 844, height: 390 }]) {
    const page = await browser.newPage({ viewport, hasTouch: viewport.width === 844 });
    page.on('pageerror', error => report.errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: 'shelly', arena: 'Gemgrab1', sound: false, music: false })));
    await page.goto(base); await page.waitForSelector('.native-home');
    await page.evaluate(() => document.fonts.ready);
    report.bundleChecks.push(await assertCompiledEntry(page));
    const currencies = await page.locator('.native-home [data-action^="home-resource:"]').evaluateAll(nodes => nodes.map(node => node.dataset.action.split(':')[1]));
    assert.deepEqual([...currencies].sort(), ['Coins', 'Diamonds', 'PowerPoints']);
    assert.equal(await page.locator('.native-home [data-native-path="mainscreen_hud_right/button_navi_team"]').count(), 0,
      'The obsolete team/XP multiplier panel must not remain on the home screen');
    for (const currency of ['PowerPoints', 'Coins', 'Diamonds']) {
      await page.locator(`[data-action="home-resource:${currency}"]`).click();
      const panel = page.locator(`.native-home-resource-popover[data-currency="${currency}"]`);
      await panel.waitFor();
      const text = panel.locator('[data-native-path="popover_text_left/text"] > text');
      const fontSize = Number(await text.getAttribute('font-size'));
      assert.equal(fontSize, 18, 'Explanations must use the source font size rather than shrink to a tiny line');
      const lines = await text.locator(':scope > tspan').allTextContents();
      assert(lines.length >= 4, 'The complete explanation must wrap across multiple lines');
      const bubble = await panel.locator('[data-native-path="popover_9slice"]').boundingBox();
      assert(bubble && bubble.x >= 0 && bubble.y >= 0 && bubble.x + bubble.width <= viewport.width + 1 && bubble.y + bubble.height <= viewport.height + 1);
      const textBounds = await text.boundingBox();
      assert(textBounds && textBounds.width <= bubble.width && textBounds.height <= bubble.height);
      await page.screenshot({ path: `${output}/${viewport.width}-${currency}.png` });
      await page.keyboard.press('Escape'); assert.equal(await panel.count(), 0);
      report.cases.push({ viewport, currency, fontSize, lines, bubble, textBounds, dismissed: true });
    }
    await page.close();
  }
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally {
  report.sourceHashes = Object.fromEntries(await Promise.all(['ui/lobby/home-resource-popover.ts', 'ui/lobby/native-home.ts', 'ui/lobby/home-resource-layout.ts', 'ui/core/native.ts'].map(async name => ['src/' + name, sha(await readFile('src/' + name))])));
  report.runnerSha256 = sha(await readFile(new URL(import.meta.url)));
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close(); console.log(JSON.stringify({ status: report.status, cases: report.cases.length, failure: report.failure }));
}
