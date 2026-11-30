import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/recruit-road-inspect'; await mkdir(output, { recursive: true });
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
try {
  await page.goto(process.env.BRAWL_URL ?? 'http://127.0.0.1:5173'); await page.waitForSelector('.native-home');
  await page.locator('[data-action=collection]').click(); await page.waitForSelector('.native-recruit-road');
  await page.locator('[data-action=recruit-info]').click(); await page.waitForTimeout(1150); await page.keyboard.press('Escape');
  await page.locator('[data-action=recruit-fame-info]').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(1150);
  const result = await page.locator('[data-native-path="fame_info_screen_center/ok_button"]').evaluate(node => ({
    html: node.outerHTML, parent: node.parentElement.outerHTML.slice(0, 1600), hit: document.elementsFromPoint(610,630).map(n => [n.tagName,n.getAttribute('data-native-path'),n.getAttribute('fill')]),
    text: [...node.querySelectorAll('text')].map(t => ({ content: t.textContent, box: (() => { const r = t.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })(), attributes: [...t.attributes].map(a => [a.name, a.value]) })),
  }));
  await writeFile(output + '/button.json', JSON.stringify(result, null, 2)); await page.screenshot({ path: output + '/fame-info.png' }); console.log(JSON.stringify(result, null, 2));
} finally { await browser.close(); }
