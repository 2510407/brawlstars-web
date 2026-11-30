import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const output = 'test-results/static-scenery-visual';
await mkdir(output, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, open: false } });
await server.listen();
const browser = await chromium.launch({ headless: true });
const report = { status: 'running', scope: 'Mine scenery before/after same-browser pixel comparison; not Android parity', errors: [] };
try {
  const page = await browser.newPage(); page.on('pageerror', error => report.errors.push(error.message));
  await page.route('**/__scenery-proof', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }));
  await page.goto(`${server.resolvedUrls.local[0]}__scenery-proof`);
  report.cases = await page.evaluate(async () => (await import('/tests/audit/rendering/static-scenery.visual.ts')).compareScenery());
  for (const result of report.cases) { assert.ok(result.afterCalls < result.beforeCalls, JSON.stringify(result)); assert.ok(result.fractionAboveTolerance < .005, JSON.stringify(result)); }
  assert.deepEqual(report.errors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally { await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2)); await browser.close(); await server.close(); }
