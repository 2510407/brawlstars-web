import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const browser = await chromium.launch();
await mkdir('test-results/claw', { recursive: true });
const p = await browser.newPage({ viewport: { width: 1280, height: 720 } }); const errors = [];
p.on('pageerror', e => errors.push(e.message));
try {
  await p.goto('http://127.0.0.1:5173'); await p.waitForSelector('.native-home');
  await p.evaluate(() => { const key = 'brawlstars.dev.profile.v1', profile = JSON.parse(localStorage.getItem(key)); profile.trophies.shelly = 1000; localStorage.setItem(key, JSON.stringify(profile)); });
  await p.reload(); await p.waitForSelector('.native-home'); await p.locator('[data-action=buffies]').click(); await p.waitForSelector('.native-buffies-tabs');
  await p.locator('[data-action=buffies-draw]').click(); await p.waitForSelector('.native-buffies-confirm'); await p.screenshot({ path: 'test-results/claw/confirm.png' });
  await p.locator('[data-action=buffies-confirm-draw]').click(); await p.waitForTimeout(700);
  console.log('after confirmation', await p.locator('.native-buffies').innerText());
  await p.screenshot({ path: 'test-results/claw/entry.png' });
  await writeFile('test-results/claw/capture.json', JSON.stringify({ errors, bounds: await p.locator('[data-action^="claw-"]').evaluateAll(nodes => nodes.map(n => ({ action: n.dataset.action, bounds: n.getBoundingClientRect().toJSON() }))) }, null, 2));
} catch (error) { await p.screenshot({ path: 'test-results/claw/failure.png' }); await writeFile('test-results/claw/failure.json', JSON.stringify({ errors, error: String(error.stack), content: await p.locator('.native-buffies').innerText() }, null, 2)); throw error; } finally { await browser.close(); }
