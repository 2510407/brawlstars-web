import { chromium } from '@playwright/test';
import { NativeUI } from '../../../src/ui/core/native.ts';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/native-nine-slice';
await mkdir(output, { recursive: true });
const graph = JSON.parse(await readFile(new URL('../../../public/assets/native/ui.json', import.meta.url), 'utf8'));
const source = 31802;
const data = { ...graph, exports: { fixture: source } };
const faceClip = graph.clips[3218], faceBounds = new NativeUI(data).sourceBounds(3218);
const faceMatrix = graph.matrices[graph.clips[source].frames[0][0][1]];
const grid = faceClip.scalingGrid;
const browser = await chromium.launch({ headless: true });
const report = { status: 'running', source, android: 'unrun', cases: [] };
try {
  for (const scale of [1, 1.25, 0.6770833, 1.5]) for (const dpr of [1, 1.25, 2, 2.625]) for (const alpha of [255, 128]) {
    const name = `scale-${scale}-dpr-${dpr}-alpha-${alpha}`;
    const state = { actions: new Map([['fixture/button_language', 'activate']]), colorTransforms: new Map([['fixture/button_language', [255, 255, 255, alpha, 0, 0, 0]]]) };
    const svg = new NativeUI(data).render(320, 160, [{ name: 'fixture', x: 160.2, y: 80.1, scale }], state);
    const page = await browser.newPage({ viewport: { width: 320, height: 160 }, deviceScaleFactor: dpr });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.setContent(`<style>html,body{margin:0;width:320px;height:160px;background:#ff00ff}#under{position:absolute;inset:0;width:100%;height:100%;background:#ff00ff;border:0}svg{position:absolute;inset:0;display:block;pointer-events:none}.native-action{pointer-events:all}</style><button id="under" aria-label="Underlying canvas fixture"></button>${svg}`);
    await page.evaluate(async () => {
    const urls = [...document.querySelectorAll('image')].map(el => el.getAttribute('href')).filter(Boolean);
    await Promise.all(urls.map(src => new Promise(resolve => { const img = new Image(); img.onload = img.onerror = resolve; img.src = src; })));
    });
    const screenshot = await page.screenshot({ path: `${output}/${name}.png` });
    const lowerGridBoundaryY = 80.1 + (0.25 + 7) * scale;
    const cuts = [faceBounds[0] * faceMatrix[0] + grid.left - faceBounds[0], faceBounds[2] * faceMatrix[0] - (faceBounds[2] - grid.right)]
      .map(x => 160.2 + (faceMatrix[4] + x) * scale);
    const samples = await page.evaluate(async ({ png, dpr, y, cuts }) => {
      const image = new Image(); image.src = `data:image/png;base64,${png}`; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
      const result = [];
      for (const x of [140, 150, 170, 180]) {
        const reference = [...ctx.getImageData(Math.round(x * dpr), Math.floor(y * dpr) - 3 * dpr, 1, 1).data];
        for (const row of [Math.floor(y * dpr), Math.ceil(y * dpr)]) {
          const pixel = [...ctx.getImageData(Math.round(x * dpr), row, 1, 1).data];
          result.push({ x, row, reference, pixel, error: Math.max(...pixel.map((value, index) => Math.abs(value - reference[index]))) });
        }
      }
      for (const cut of cuts) for (const row of [Math.floor(80.1 * dpr), Math.floor(y * dpr), Math.ceil(y * dpr)]) {
        const reference = [...ctx.getImageData(Math.floor(cut * dpr) - Math.ceil(3 * dpr), Math.floor(80.1 * dpr), 1, 1).data];
        for (const col of [Math.floor(cut * dpr), Math.ceil(cut * dpr)]) {
          const pixel = [...ctx.getImageData(col, row, 1, 1).data];
          result.push({ col, row, reference, pixel, error: Math.max(...pixel.map((value, index) => Math.abs(value - reference[index]))) });
        }
      }
      return result;
    }, { png: screenshot.toString('base64'), dpr, y: lowerGridBoundaryY, cuts });
    const maxError = Math.max(...samples.map(sample => sample.error));
    await page.evaluate(() => document.addEventListener('click', event => {
      window.fixtureAction = event.target.closest('[data-action]')?.getAttribute('data-action');
      window.fixtureTarget = event.target.id;
    }));
    await page.locator('[data-action="activate"]').click();
    assert.equal(await page.evaluate(() => window.fixtureAction), 'activate');
    await page.locator('[data-action="activate"]').evaluate(el => { el.classList.remove('native-action'); el.removeAttribute('data-action'); });
    await page.mouse.click(160, 80);
    assert.equal(await page.evaluate(() => window.fixtureTarget), 'under');
    report.cases.push({ scale, dpr, alpha, lowerGridBoundaryY, maxError, hitAction: 'activate', decorativePassThrough: true, samples });
    await page.close();
    assert.ok(maxError <= 2, `${name}: artificial cut error ${maxError} exceeds 2/255`);
  }
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally { await browser.close(); await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2)); }
console.log(JSON.stringify({ status: report.status, cases: report.cases.length, failure: report.failure }));
