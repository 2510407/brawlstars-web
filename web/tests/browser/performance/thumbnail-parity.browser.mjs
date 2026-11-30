import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const backup = process.env.BRAWL_THUMBNAIL_BACKUP;
assert.ok(backup, 'Set BRAWL_THUMBNAIL_BACKUP to the thumbnail migration backup');
const original = JSON.parse(await readFile(backup, 'utf8')).index;
const output = process.env.BRAWL_OUTPUT ?? 'test-results/thumbnail-parity';
await mkdir(output, { recursive: true });
const report = { status: 'running', errors: [], missing: [] };
const browser = await chromium.launch({ ...(process.env.BRAWL_ANGLE ? { args: [`--use-angle=${process.env.BRAWL_ANGLE}`] } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.missing.push(response.url()); });
  await page.exposeFunction('thumbnailProgress', count => console.log(`Compared ${count} unique thumbnails`));
  await page.goto(base);
  await page.locator('.native-home').waitFor({ timeout: 90000 });
  report.parity = await page.evaluate(async original => {
    const [{ SKIN_SELECTOR_THUMBNAILS: pin }, { loadSelectorThumbnail }] = await Promise.all([
      import('/src/render/actors/skin-selector-thumbnail-packages.ts'),
      import('/src/render/actors/skin-selector-thumbnails.ts'),
    ]);
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    const response = await fetch(pin.path);
    if (!response.ok) throw new Error('Current thumbnail index is unavailable');
    const current = await response.json();
    const names = Object.keys(original.portraits).sort();
    if (JSON.stringify(names) !== JSON.stringify(Object.keys(current.portraits).sort())) throw new Error('Portrait catalogue changed');
    const seen = new Set(), failures = [];
    async function pixels(blob) {
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      try {
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, canvas.width, canvas.height).data;
      } finally { bitmap.close(); canvas.width = canvas.height = 0; }
    }
    for (const name of names) {
      const before = original.portraits[name], after = current.portraits[name];
      if (before.titleTid !== after.titleTid || before.width !== after.width || before.height !== after.height) throw new Error(`Portrait metadata changed: ${name}`);
      const thumbnail = await loadSelectorThumbnail(pin, name, current.sourceIndexSha256, current.actorBounds, current.referenceBounds);
      if (!thumbnail) throw new Error(`Portrait loader returned no image: ${name}`);
      const identity = before.sha256 + ':' + after.sha256;
      if (seen.has(identity)) continue;
      seen.add(identity);
      const source = await fetch(before.path);
      if (!source.ok) throw new Error(`Original portrait is unavailable: ${name}`);
      const a = await pixels(await source.blob()), b = await pixels(thumbnail.blob);
      if (a.length !== b.length) throw new Error(`Decoded dimensions changed: ${name}`);
      let changedChannels = 0;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) changedChannels++;
      if (changedChannels) failures.push({ name, changedChannels });
      if (seen.size % 100 === 0) await window.thumbnailProgress(seen.size);
    }
    return { portraits: names.length, uniqueImages: seen.size, failures };
  }, original);
  assert.equal(report.parity.failures.length, 0, JSON.stringify(report.parity.failures.slice(0, 5)));
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.missing, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
} finally {
  await browser.close();
  await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, parity: report.parity && { ...report.parity, failures: report.parity.failures.length } }));
}
