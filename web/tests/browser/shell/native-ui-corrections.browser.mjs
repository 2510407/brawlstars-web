import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = 'test-results/native-ui-corrections';
await mkdir(output, { recursive: true });
const report = { status: 'running', checks: [], errors: [], failedResponses: [] };
const browser = await chromium.launch({ ...(process.env.BRAWL_ANGLE ? { args: [`--use-angle=${process.env.BRAWL_ANGLE}`] } : {}) });
let page;
try {
  page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(60_000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.failedResponses.push(`${response.status()} ${response.url()}`); });
  await page.goto(base); await page.locator('.native-home').waitFor();
  report.bundle = await assertCompiledEntry(page);
  const data = await page.evaluate(async () => (await fetch('/assets/game-data.json')).json());
  if (process.env.BRAWL_FOCUS_SOCIAL !== '1') {
    for (const mode of ['GemGrab', 'Showdown', 'Bounty', 'BrawlBall']) {
      console.log('Checking Event Info:', mode);
      const arena = data.maps.find(row => row.GameModeVariation === mode);
      await page.evaluate(({ mode, arena, build }) => {
        const key = 'brawlstars.dev.profile.v1', profile = JSON.parse(localStorage.getItem(key));
        profile.mode = mode; profile.arena = arena.Name;
        if (mode === 'BrawlBall') profile.progression = { version: 1, build, balances: { Coins: 0, PowerPoints: 0, Credits: 0, Bling: 0, Diamonds: 0 }, claimed: [1, 2, 3, 4] };
        localStorage.setItem(key, JSON.stringify(profile));
      }, { mode, arena, build: data.build.sha });
      await page.reload(); await page.locator('.native-home').waitFor();
      await page.locator('[data-action="event-info"]').click();
      await page.locator('.native-event-info,.native-notice').waitFor();
      assert.equal(await page.locator('.native-notice').count(), 0, await page.locator('dialog').innerText());
      await page.locator(`.native-event-info [data-event-map="${arena.Name}"]`).waitFor();
      assert.ok((await page.locator('.native-event-info').innerText()).includes(arena.displayName));
      const descriptionField = mode === 'Showdown' ? 'event_info_mega/event_description_txt' : 'event_info/event_description_txt_long';
      const description = page.locator(`[data-native-path="event_info_popup/${descriptionField}"]`);
      assert.ok((await description.textContent() ?? '').trim().length > 60);
      assert.equal(await page.getByText('HOW TO PLAY', { exact: true }).count(), 0);
      await page.screenshot({ path: `${output}/event-${mode}.png` });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.locator(`.native-event-info [data-event-map="${arena.Name}"]`).waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.native-event-info').count(), 0);
      await page.setViewportSize({ width: 1600, height: 900 });
    }
    report.checks.push('All four modes open the native Event Info with their selected map, localized description, resize and Escape');
    await page.locator('[data-action="menu"]').click();
    await page.locator('.native-nav-menu[data-animation="idle"]').waitFor();
    await page.locator('.native-nav-menu [data-action="leaderboards"]').click();
    await page.locator('[data-action="leaderboards:tab:heroes"]').click();
    const heroes = page.locator('[data-action^="leaderboards:hero:"]');
    assert.equal(await heroes.count(), data.roster.filter(row => row.character.Disabled !== 'true').length);
    assert.equal(await heroes.filter({ has: page.locator('[data-native-path="leaderboard_character/state_bg"]') }).count(), await heroes.count());
    assert.equal(await heroes.first().getAttribute('aria-pressed'), 'true');
    await page.screenshot({ path: `${output}/leaderboard-heroes.png` });
    const last = heroes.last(), lastAction = await last.getAttribute('data-action');
    await last.click();
    assert.equal(await page.locator(`[data-action="${lastAction}"]`).getAttribute('aria-pressed'), 'true');
    await page.locator('[data-action="leaderboards:group:legacy"]').click();
    assert.equal(await page.locator(`[data-action="${lastAction}"]`).getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator('.leaderboards-heroes').evaluate(node => node.scrollTop > 0));
    await page.setViewportSize({ width: 1280, height: 800 });
    assert.equal(await page.locator(`[data-action="${lastAction}"]`).getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1600, height: 900 });
    report.checks.push('Every playable brawler has a native portrait, selection changes the filter and survives Legacy, scrolling and resize');
  }
  if (await page.locator('.native-nav-menu').count()) await page.keyboard.press('Escape');
  await page.locator('[data-action="friends"]').click();
  await page.locator('[data-action="friends-tab:3"]').click();
  const accept = page.locator('[data-action^="friend-accept:"]'), reject = page.locator('[data-action^="friend-reject:"]');
  assert.equal(await accept.count(), 2); assert.equal(await reject.count(), 2);
  for (const row of await page.locator('[data-social-player]').all()) {
    const trophy = await row.locator('[data-native-path="friendrequest_info/trophies/trophies_txt"]').boundingBox();
    const decline = await row.locator('[data-action^="friend-reject:"]').boundingBox();
    assert.ok(trophy && decline && trophy.x + trophy.width < decline.x, JSON.stringify({ trophy, decline }));
    const icon = await row.locator('[data-native-path="friendrequest_info/trophies/trophy_icon"]').boundingBox();
    // SC icon bounds include transparent margins beyond the visible trophy.
    assert.ok(icon && trophy && icon.x + icon.width / 2 < trophy.x, JSON.stringify({ trophy, icon }));
    assert.equal(await row.locator('[data-native-path="request_backplate"]').count(), 1);
  }
  await page.screenshot({ path: `${output}/friend-invites.png` });
  const accepted = (await accept.first().getAttribute('data-action')).split(':')[1];
  const rejected = (await reject.last().getAttribute('data-action')).split(':')[1];
  await page.locator(`[data-action="friend-reject:${rejected}"]`).click();
  await page.locator(`[data-action="friend-accept:${accepted}"]`).click();
  assert.equal(await accept.count(), 0);
  await page.reload(); await page.locator('.native-home').waitFor();
  const social = await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.local-social.v1')));
  assert.equal(social.players.find(row => row.id === accepted).friend, true);
  assert.equal(social.players.find(row => row.id === rejected).friend, false);
  assert.equal(social.players.find(row => row.id === rejected).request, 'declined');
  report.checks.push('Received invites expose distinct native reject/accept controls and both decisions survive reload');
  assert.equal(await page.locator('.desktop-hints,.controls-list,.touch-help').count(), 0);
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedResponses, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack ?? error);
  if (page) await page.screenshot({ path: `${output}/failure.png` }).catch(() => {});
  throw error;
} finally {
  await browser.close();
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
