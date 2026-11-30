import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/ui-fidelity-audit';
await mkdir(output, { recursive: true });
const report = { status: 'running', nativeAndroid: 'unrun', viewports: [], errors: [] };
const browser = await chromium.launch({ headless: true });
try {
  for (const size of [{ width: 1280, height: 720 }, { width: 844, height: 390 }]) {
    const context = await browser.newContext({ viewport: size, hasTouch: size.width === 844 });
    await context.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({
      version: 1, name: 'Fidelity Audit', selected: 'shelly', favorite: 'shelly', mode: 'GemGrab', arena: '',
      difficulty: 'Normal', trophies: { shelly: 23 }, wins: 4, played: 6,
      sound: false, music: false, volume: 0.35, history: []
    })));
    const page = await context.newPage();
    page.on('pageerror', error => report.errors.push(String(error)));
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
    const bytes = await (await page.request.get(new URL(entry, base).href)).body();
    const item = { ...size, bundle: { path: entry, sha256: createHash('sha256').update(bytes).digest('hex') } };
    const click = selector => page.locator(selector).first().click();
    await click('.native-home [data-action="brawlers"]');
    await page.waitForSelector('.native-collection');
    item.brawlers = await page.evaluate(() => {
      const grid = document.querySelector('.native-collection-grid');
      const cards = [...grid.querySelectorAll('.native-brawler-card')];
      const category = document.querySelector('.native-collection-categories [data-action^="class:"]');
      const box = category.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return {
        columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
        cardCount: cards.length,
        title: document.querySelector('[data-native-path="screen_header/header_brawlers/title_brawlers_txt"]')?.textContent,
        category: { action: category.dataset.action, pointerEvents: getComputedStyle(category).pointerEvents,
          box: box.toJSON(), centerHitPath: hit?.closest('[data-native-path]')?.getAttribute('data-native-path'),
          centerHitAction: hit?.closest('[data-action]')?.getAttribute('data-action') },
        firstCard: cards[0]?.getBoundingClientRect().toJSON()
      };
    });
    await page.screenshot({ path: `${output}/${size.width}-brawlers.png` });
    const category = page.locator('.native-collection-categories [data-action^="class:"]').first();
    try { await category.click({ timeout: 3000 }); item.brawlers.category.click = 'delivered'; }
    catch (error) { item.brawlers.category.click = String(error.message); }
    item.brawlers.visibleAfterCategory = await page.locator('.native-brawler-card:visible').count();
    await click('.native-collection .native-header [data-action="close"]');
    await click('.native-home [data-action="menu"]');
    await page.waitForSelector('.native-nav-menu[data-animation="idle"]');
    await click('.native-nav-menu [data-action="settings"]');
    await page.waitForSelector('.native-settings');
    item.settings = await page.evaluate(() => {
      const panel = document.querySelector('.native-settings');
      return {
        htmlInputs: [...panel.querySelectorAll('input,select,button')].map(el => ({
          tag: el.tagName, label: el.getAttribute('aria-label') ?? el.textContent,
          action: el.dataset.action ?? null, setting: el.dataset.setting ?? null
        })),
        nativeControls: [...panel.querySelectorAll('[data-native-path]')]
          .filter(el => /settings_popup\/button_[^/]+$/.test(el.dataset.nativePath))
          .map(el => ({ path: el.dataset.nativePath, action: el.dataset.action ?? null, box: el.getBoundingClientRect().toJSON() }))
      };
    });
    await page.screenshot({ path: `${output}/${size.width}-settings.png` });
    await click('.native-settings .native-header [data-action="close"]');
    await click('.native-home [data-action="modes"]');
    await page.waitForSelector('.native-events');
    item.modes = await page.evaluate(() => {
      const grid = document.querySelector('.native-events-grid');
      return {
        cards: document.querySelectorAll('.native-event-card,.mode-selector-card').length,
        sections: [...document.querySelectorAll('.event-section h2')].map(el => el.textContent),
        columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : null,
        layout: grid ? 'legacy-html-grid' : 'two-rows-horizontal-source-layout',
        nativeCardPaths: document.querySelectorAll('.mode-selector-card [data-native-path="event_info"]').length
      };
    });
    await page.screenshot({ path: `${output}/${size.width}-modes.png` });
    report.viewports.push(item);
    await context.close();
  }
  report.status = 'observed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
} finally {
  await browser.close();
  await writeFile(`${output}/observations.json`, JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ status: report.status, viewports: report.viewports.length, errors: report.errors, failure: report.failure }));
