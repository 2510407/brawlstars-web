import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/local-social-browser';
const browser = await chromium.launch({ headless: true });
const errors = [], checks = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url); await page.waitForSelector('.native-home');
  await mkdir(output, { recursive: true });
  await page.locator('[data-action=club]').click(); await page.waitForSelector('.native-club #club-search');
  const input = page.locator('#club-search');
  await input.fill('star'); await input.press('Enter');
  await page.getByText('Star Patrol', { exact: true }).waitFor();
  assert.equal(await page.locator('[data-action="club-join:star-patrol"]').count(), 1);
  await page.locator('[data-action="club-join:star-patrol"]').click();
  await page.getByText('NovaNoodle', { exact: true }).waitFor();
  assert.equal(await page.locator('[data-action=club-leave]').count(), 1);
  await page.screenshot({ path: `${output}/club-members.png` });
  await page.locator('[data-action="club-detail-tab:chat"]').click();
  await page.locator('#local-club-chat-input').fill('hello from this browser');
  await page.locator('#local-club-chat-form button[type=submit]').click();
  await page.getByText('hello from this browser', { exact: true }).waitFor();
  await page.locator('[data-action=club-leave]').click(); await page.waitForSelector('#club-search');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.local-social.v1')).joinedClub), null);
  checks.push('Club search, local join/member view, local chat, leave and persistence');

  await page.keyboard.press('Escape'); await page.locator('[data-action=friends]').click();
  await page.waitForSelector('.native-page [data-native-path="friends_info"]');
  await page.locator('[data-action="friends-tab:1"]').waitFor();
  assert.equal(await page.getByText('PiperPilot', { exact: true }).count(), 1);
  await page.locator('[data-action="friends-tab:2"]').click();
  assert.equal(await page.getByText('BearHug', { exact: true }).count(), 1);
  assert.equal(await page.getByText('TurboMax', { exact: true }).count(), 0);
  assert.equal(await page.getByText('PiperPilot', { exact: true }).count(), 1);
  await page.locator('[data-action="friends-tab:3"]').click();
  assert.equal(await page.getByText('TurboMax', { exact: true }).count(), 1);
  assert.equal(await page.locator('[data-action="friend-add:max-1188"]').count(), 1);
  checks.push('Friends, online, and recent tabs render fictional fixtures with local invite controls');

  await page.keyboard.press('Escape'); await page.waitForSelector('.native-home');
  await page.locator('[data-action=team]').first().click(); await page.waitForSelector('.native-team[data-animation=idle]');
  assert.equal(await page.getByText('PiperPilot', { exact: true }).count(), 1);
  assert.equal(await page.locator('[data-action="team-invite:piper-0142"]').count(), 1);
  await page.screenshot({ path: `${output}/team.png` });
  checks.push('Team drawer shows online fictional friends and local invite controls');

  await mkdir(output, { recursive: true });
  await page.screenshot({ path: `${output}/friends.png` });
  assert.deepEqual(errors, []);
  await writeFile(`${output}/verification.json`, JSON.stringify({ status: 'passed', checks, errors, url, scope: 'local offline social UI fixture only' }, null, 2));
  checks.forEach(check => console.log(`PASS ${check}`));
} catch (error) {
  await mkdir(output, { recursive: true });
  await writeFile(`${output}/failure.json`, JSON.stringify({ error: String(error.stack), checks, errors, url }, null, 2));
  throw error;
} finally { await browser.close(); }
