import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const OUT = path.resolve(process.env.BRAWL_OUTPUT ?? path.join(ROOT, 'web/test-results/profile-backdrop-crop-svg-parity-webp'));
const BASE = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const PIN = '067d82449475ef2e4fcd7a7d3cbf1188e93f50bcc9152981512225d346bd726f';
const SOURCE = '/assets/native/profile_backdrop/be40df260dcf38964ad399c8131fb1e5230387754bdd6976d6db639b7f6ad388/ui.json';
const CROP = `/assets/native/profile_backdrop_crop/${PIN}/ui.json`;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const runner = await readFile(import.meta.filename);
const report = {
  status: 'running', baseUrl: BASE, runnerSha256: hash(runner),
  scope: 'Exact SVG raster comparison of the original Profile backdrop atlas render and its sourceRegion crop package.',
  frames: [0, 150, 300, 599], viewports: [{ width: 1600, height: 900 }, { width: 1280, height: 800 }, { width: 1024, height: 576 }],
  deviceScaleFactors: [1, 2], comparisons: [], limits: ['No Android runtime comparison.', 'No FPS or performance claim.']
};
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
try {
  for (const dpr of report.deviceScaleFactors) for (const viewport of report.viewports) {
    for (const tick of report.frames) {
      const captures = {};
      for (const [label, graph] of [['source', SOURCE], ['crop', CROP]]) {
        const context = await browser.newContext({ viewport, deviceScaleFactor: dpr, reducedMotion: 'reduce' });
        const page = await context.newPage();
        page.setDefaultTimeout(60000);
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const query = new URLSearchParams({ graph, width: String(viewport.width), height: String(viewport.height), tick: String(tick) });
        await page.goto(`${BASE}/tests/fixtures/profile-backdrop-crop.html?${query}`);
        await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
        const filename = `${label}-t${tick}-${viewport.width}x${viewport.height}-dpr${dpr}.png`;
        const filepath = path.join(OUT, filename);
        await page.screenshot({ path: filepath, animations: 'disabled' });
        captures[label] = { filename, filepath, bytes: (await readFile(filepath)).length, sha256: hash(await readFile(filepath)) };
        assert.deepEqual(errors, []);
        await context.close();
      }
      const pixelDiff = JSON.parse(execFileSync('python', ['-c', `from PIL import Image, ImageChops
import json,sys
a=Image.open(sys.argv[1]).convert('RGBA'); b=Image.open(sys.argv[2]).convert('RGBA')
assert a.size==b.size
d=ImageChops.difference(a,b)
box=d.getbbox()
print(json.dumps({'size':a.size,'differentPixels':sum(1 for p in d.getdata() if p!=(0,0,0,0)),'maxChannelDelta':max(d.getextrema()[i][1] for i in range(4)),'differentBox':box}))`, captures.source.filepath, captures.crop.filepath], { encoding: 'utf8' }));
      const result = { tick, viewport, deviceScaleFactor: dpr, captures, pixelDiff };
      report.comparisons.push(result);
    }
  }
  report.parityExact = report.comparisons.every(row => row.pixelDiff.differentPixels === 0);
  report.status = report.parityExact ? 'passed' : 'failed-pixel-parity';
} catch (error) {
  report.status = 'failed';
  report.error = String(error);
  throw error;
} finally {
  await writeFile(path.join(OUT, 'verification.json'), JSON.stringify(report, null, 2));
  await writeFile(path.join(OUT, 'runner.mjs'), runner);
  await browser.close();
  console.log(JSON.stringify(report));
  if (report.status === 'failed-pixel-parity') process.exitCode = 1;
}
