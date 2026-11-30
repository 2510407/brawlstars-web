import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/hero-background-catalogue';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
const report = { status: 'running', base, errors: [], scenes: [] };
page.on('pageerror', error => report.errors.push(error.message));
try {
  await page.route(base + '/__background-catalogue', route => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0">' }));
  await page.goto(base + '/__background-catalogue');
  const sources = await page.evaluate(async () => {
    const { HERO_BACKGROUND_BUILD } = await import('/src/ui/collection/hero-background-build.ts');
    const catalogue = await (await fetch(HERO_BACKGROUND_BUILD.path)).json();
    return { pin: HERO_BACKGROUND_BUILD, scenes: Object.keys(catalogue.graphs) };
  });
  report.catalogue = sources.pin;
  for (const file of sources.scenes) {
    const sample = await page.evaluate(async file => {
      const { HERO_BACKGROUND_BUILD } = await import('/src/ui/collection/hero-background-build.ts');
      const { checkedRecruitRoadJson } = await import('/src/ui/progression/recruit-road-data.ts');
      const { LobbyBackgroundCanvas } = await import('/src/ui/lobby/lobby-background-canvas.ts');
      const catalogue = await checkedRecruitRoadJson(HERO_BACKGROUND_BUILD), entry = catalogue.graphs[file];
      const data = await checkedRecruitRoadJson(entry), host = document.createElement('div');
      host.style.cssText = 'position:fixed;inset:0'; document.body.replaceChildren(host);
      const failures = [];
      let owner;
      try { owner = await LobbyBackgroundCanvas.create(host, data, entry.root, error => failures.push(error.message), 'screen-center'); }
      catch (error) { host.remove(); return { file, failure: String(error.cause?.stack ?? error.stack ?? error) }; }
      try {
        owner.update(0, true, false, false); owner.update(100, false, false, false);
        const canvas = host.querySelector('canvas'), gl = canvas.getContext('webgl2');
        const pixels = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))].map(value => value.toString(16).padStart(2, '0')).join('');
        return { file, graphSha256: entry.sha256, width: canvas.width, height: canvas.height, sha256: digest,
          failures, error: gl.getError(), painted: pixels.some((value, i) => i % 4 !== 3 && value > 0) };
      } finally { owner.dispose(); host.remove(); }
    }, file);
    report.scenes.push(sample);
    if (!sample.failure) { assert.deepEqual(sample.failures, [], file); assert.equal(sample.error, 0, file); assert.ok(sample.painted, file); }
  }
  assert.deepEqual(report.scenes.filter(scene => scene.failure), []);
  assert.deepEqual(report.errors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally {
  report.runnerSha256 = createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex');
  await writeFile(output + '/verification.json', JSON.stringify(report, null, 2));
  await browser.close(); console.log(JSON.stringify({ status: report.status, scenes: report.scenes.length, failure: report.failure }));
}
