import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/home-inspection';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const failed = [];
  page.on('requestfailed', r => failed.push({ url: r.url(), error: r.failure() }));
  await page.goto(process.env.BRAWL_URL ?? 'http://127.0.0.1:5174');
  await page.waitForSelector('.native-home', { timeout: 60000 });
  await page.waitForTimeout(1000);
  const paths = [
    'mainscreen_hud_left/button_recruit_road',
    'mainscreen_hud_top_right/top_resources_movable/header_cosmetic_coins_resource',
  ];
  for (const [index, path] of paths.entries()) {
    const locator = page.locator(`[data-native-path="${path}"]`);
    await locator.screenshot({ path: `${output}/${index}.png` });
    await writeFile(`${output}/${index}.svg.txt`, await locator.evaluate(e => e.outerHTML));
  }
  await page.screenshot({ path: `${output}/home.png` });
  const hit = await page.evaluate(() => [[600, 10], [790, 10], [840, 25], [810, 45]].map(([x, y]) => ({ x, y, elements: document.elementsFromPoint(x, y).slice(0, 12).map(e => ({ tag: e.tagName, path: e.closest('[data-native-path]')?.getAttribute('data-native-path'), fill: e.getAttribute('fill'), parent: e.parentElement?.outerHTML.slice(0, 250) })) })));
  await writeFile(`${output}/report.json`, JSON.stringify({ failed, hit }, null, 2));
  console.log(JSON.stringify({ output, failed: failed.length }));
} finally { await browser.close(); }
