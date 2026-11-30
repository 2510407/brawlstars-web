import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const output = fileURLToPath(new URL('../../../test-results/native-authenticity', import.meta.url));
const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));

async function capture(name) {
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.screenshot({ path: `${output}/${name}.png` });
}

async function open(action, selector) {
  await page.keyboard.press('Escape');
  await page.evaluate(action => window.__brawl.ui.onAction(action, ''), action);
  await page.waitForSelector(selector, { timeout: 60000 });
}

try {
  await page.goto(url);
  await page.waitForFunction(() => !!window.__brawl, { timeout: 120000 });
  await page.locator('[data-action="friends"]').first().click();
  await page.waitForSelector('[data-social-player]', { timeout: 60000 });
  await capture('friends');
  await open('team', '[data-action^="team-invite:"]');
  await page.evaluate(async () => { await document.fonts.ready; });
  for (const viewport of [{ width: 1600, height: 900 }, { width: 1024, height: 576 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(100);
    const centers = await page.locator('[data-native-path="friend_online_entry/button_teamup"]').evaluateAll(buttons => buttons.map(button => {
      const label = button.querySelector('text');
      const box = label.getBBox();
      const center = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(label.getScreenCTM());
      const bounds = button.getBoundingClientRect();
      return { text: label.textContent, delta: Math.abs(center.y - (bounds.top + bounds.bottom) / 2) };
    }));
    assert.equal(centers.length, 3);
    for (const center of centers) {
      assert.equal(center.text, 'INVITE');
      assert.ok(center.delta < 2, JSON.stringify(center));
    }
    assert.doesNotMatch(await page.locator('[role="list"]').innerText(), /Playing Gem Grab|In the lobby|Away/);
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  await capture('team');
  await open('pass', '[data-pass-status="native-source"]');
  await page.waitForTimeout(700);
  await capture('pass');
  await page.locator('[data-action="pass-vault-toggle"]').click();
  await page.waitForSelector('[data-pass-tab="vault"]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-pass-tab="track"]');
  await page.setViewportSize({ width: 1024, height: 576 });
  await page.waitForSelector('[data-pass-status="native-source"]');
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    const { store, ui } = window.__brawl;
    const data = await fetch('/assets/native/trophy_world_common/data.json').then(response => response.json());
    store.value.statistics.highestTrophies = 75;
    store.value.trophies.shelly = 75;
    store.save();
    for (let index = 1; index <= 6; index++) {
      await store.claimTrophyReward(data.milestones, index);
      while (store.value.progression.pendingRewards?.length) {
        await store.acknowledgeTrophyReward(data.milestones, store.value.progression.pendingRewards[0].index);
      }
    }
    await ui.assets.ensureQuests();
    ui.quests();
  });
  await page.waitForSelector('.native-quest-columns');
  await capture('quests');
  await open('leaderboards', '.leaderboards-row');
  await capture('leaderboards');
  await open('inbox', '.inbox-message');
  await page.locator('[data-action^="inbox:open:"]').first().click();
  await capture('inbox');
  await open('shop', '.native-shop');
  await page.locator('[data-action="shop-tab:TimeLimited2"]').click();
  await page.waitForSelector('[data-catalogue-select]');
  await capture('catalogue');
  await open('ranked', '.native-ranked-scroll');
  await capture('ranked');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__brawl.ui.navigationUnavailable('brawltv'));
  await page.waitForSelector('.native-brawltv');
  await capture('brawltv');
} catch (error) {
  errors.push(error.stack);
  await capture('failure');
} finally {
  await writeFile(`${output}/report.json`, JSON.stringify({ errors }, null, 2));
  await browser.close();
  console.log(JSON.stringify(errors));
  if (errors.length) process.exitCode = 1;
}
