import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/shop-pass-compiled';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const prefix = 'panel_vault_pass/bp_vault_anim/';
const report = { status: 'running', base, runnerSha256: hash(await readFile(new URL(import.meta.url))),
  errors: [], failedResponses: [], checks: [],
  limits: ['Real compiled UI lifecycle and repeating source segments; not native pixel parity or an FPS measurement.',
    'Actor images retain one source pose; native continuous actor playback and precise text rasterization remain separate.'] };
await mkdir(output, { recursive: true });
await writeFile(output + '/runner.mjs', await readFile(new URL(import.meta.url)));
const browser = await chromium.launch();
let page;
try {
  page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(60000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.failedResponses.push(response.url()); });
  await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({
    version: 1, selected: 'colt', sound: false, music: false,
  })));
  await page.goto(base); await page.waitForSelector('.native-home');
  report.entry = await page.locator('script[type=module][src]:not([src="/@vite/client"])').first().getAttribute('src');
  assert.match(report.entry, /^\/assets\/index-[\w-]+\.js$/);
  report.entrySha256 = hash(await (await page.request.get(new URL(report.entry, base).href)).body());
  if (process.env.BRAWL_EXPECTED_SHA) assert.equal(report.entrySha256, process.env.BRAWL_EXPECTED_SHA);
  await page.locator('[data-action=shop]').click();
  await page.waitForSelector('.native-shop');
  await page.locator('[data-action="shop-tab:Season"]').click();
  const portraits = page.locator('.native-shop-pass-banner image[href^="blob:"]');
  await page.waitForFunction(() => document.querySelectorAll('.native-shop-pass-banner image[href^="blob:"]').length === 6);
  const phase = async name => page.waitForFunction(path => {
    const node = document.querySelector(`[data-native-path="${path}"]`);
    if (!node) return false;
    for (let ancestor = node; ancestor && !ancestor.classList.contains('native-shop'); ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      const filter = ancestor.getAttribute('filter');
      const id = filter && /^url\(#([^)]*)\)$/.exec(filter)?.[1];
      const values = id && document.getElementById(id)?.querySelector('feColorMatrix')?.getAttribute('values')?.trim().split(/\s+/).map(Number);
      if (values?.length === 20 && values[18] === 0 && values[19] === 0) return false;
    }
    const box = node.getBoundingClientRect();
    return box.width > 20 && box.height > 20;
  }, prefix + name);
  await phase('skin_set_1');
  await page.screenshot({ path: output + '/skins-first-cycle.png' });
  await phase('brawler_1');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.screenshot({ path: output + '/brawlers-resized.png' });
  await phase('buddy_1');
  report.buffies = await page.evaluate(async prefix => {
    const records = [];
    for (const name of ['buddy_1', 'buddy_2']) {
      const container = document.querySelector(`[data-native-path="${prefix + name}"]`);
      const image = container.querySelector('image[href^="blob:"]');
      const bitmap = await createImageBitmap(await (await fetch(image.getAttribute('href'))).blob());
      const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext('2d'); context.drawImage(bitmap, 0, 0); bitmap.close();
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let pixels = 0, edges = 0, minX = canvas.width, minY = canvas.height, maxX = -1, maxY = -1;
      for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) if (data[(y * canvas.width + x) * 4 + 3]) {
        pixels++; minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
        if (!x || !y || x === canvas.width - 1 || y === canvas.height - 1) edges++;
      }
      const title = container.querySelector('[data-native-path$="/name_txt"]')?.textContent;
      const category = container.querySelector('[data-native-path$="/TID_ITEM_NAME_OVERCHARGE"], [data-native-path$="/TID_ACCESSORY"]');
      records.push({ name, title, category: category?.textContent, categoryVisible: !!category && getComputedStyle(category).display !== 'none', width: canvas.width, height: canvas.height, pixels, edges, bounds: [minX, minY, maxX, maxY], href: image.getAttribute('href') });
    }
    return records;
  }, prefix);
  assert.equal(report.buffies.length, 2);
  for (const buffie of report.buffies) {
    assert.ok(buffie.pixels > 0); assert.equal(buffie.edges, 0, `${buffie.name} must show the full observed model without a cropped portrait boundary`);
  }
  assert.match(report.buffies[0].title, /SHELLY'S\s*HYPER BUFFIE/i);
  assert.match(report.buffies[1].title, /COLT'S\s*GADGET BUFFIE/i);
  assert.equal(report.buffies[0].category, 'HYPERCHARGE');
  assert.equal(report.buffies[1].category, 'GADGET');
  assert.ok(report.buffies.every(buffie => buffie.categoryVisible));
  await page.screenshot({ path: output + '/buffies.png' });
  await phase('skin_set_1');
  await page.screenshot({ path: output + '/skins-second-cycle.png' });
  report.checks.push('Real-clock playback reaches skins, Brawlers, Buffies and then skins again after a viewport resize.');
  const oldHref = report.buffies[0].href;
  await page.locator('.native-shop [data-action=close]').click();
  await page.waitForSelector('.native-shop', { state: 'detached' });
  assert.equal(await page.evaluate(async href => { try { await fetch(href); return false; } catch { return true; } }, oldHref), true);
  await page.locator('[data-action=shop]').click();
  await page.waitForFunction(() => document.querySelectorAll('.native-shop-pass-banner image[href^="blob:"]').length === 6);
  assert.equal(await portraits.count(), 6);
  assert.notEqual(await portraits.first().getAttribute('href'), oldHref);
  await page.locator('.native-shop [data-action=close]').click();
  report.checks.push('Both source Buffies are fully contained and use full localized titles; closing releases Blob images and reopening acquires fresh portraits.');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedResponses, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack ?? error);
  if (page && !page.isClosed()) {
    report.failureText = await page.locator('body').innerText().catch(() => '');
    await page.screenshot({ path: output + '/failure.png', timeout: 10000 }).catch(() => {});
  }
  throw error;
} finally {
  await browser.close(); await writeFile(output + '/verification.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
