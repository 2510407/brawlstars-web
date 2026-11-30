import assert from 'node:assert/strict';
import { readdir, mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5174', output: process.env.BRAWL_OUTPUT ?? 'test-results/buffies-actors-compiled' };
const chunks = (await readdir(new URL('../../../dist/assets/', import.meta.url))).filter(name => /^buffies-actors-.*\.js$/.test(name)); assert.equal(chunks.length, 1);
await mkdir(CONFIG.output, { recursive: true }); const browser = await chromium.launch(), page = await browser.newPage();
const report = { status: 'running', checks: [], errors: [], compiledChunk: chunks[0], nativeAndroidComparison: 'unrun', productionGpuFrame: 'not exercised;actual GPU coverage is in the development actor suite' };
try {
  page.on('pageerror', error => report.errors.push(error.message)); await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  assert.equal(await page.evaluate(() => !!window.__brawl), false);
  const result = await page.evaluate(async path => {
    const before = localStorage.getItem('brawlstars.dev.profile.v1'), { BuffiesActorLibrary } = await import(path), library = await BuffiesActorLibrary.load();
    const source = Object.values(library.data.actors)[0]; await library.ensure(source.skinIndex);
    const first = library.instantiate(source.skinIndex), second = library.instantiate(source.skinIndex);
    first.update(0.2); second.update(0.1);
    const active = library.models.faces.diagnostics.active, independent = first.root !== second.root && first.mixer !== second.mixer && first.face !== second.face;
    const actions = [...first.actions.keys()], sourceModel = first.root.userData.sourceModelSha256;
    first.stop();
    library.dispose();
    let closed = false; try { library.source(source.skinIndex); } catch { closed = true; }
    return { models: Object.keys(library.data.actors).length, unresolved: library.data.unresolved.length, active, independent, actions, sourceModel,
      afterActive: library.models.faces.diagnostics.active, afterModels: library.models.models.size, closed, sameProfile: before === localStorage.getItem('brawlstars.dev.profile.v1') };
  }, '/assets/' + chunks[0]);
  assert.equal(result.models, 131); assert.equal(result.unresolved, 1); assert.equal(result.active, 2); assert.equal(result.independent, true);
  assert.ok(result.actions.includes('idle') && result.actions.includes('buddySwing') && result.actions.includes('win'));
  assert.match(result.sourceModel, /^[0-9a-f]{64}$/); assert.equal(result.afterActive, 0); assert.equal(result.afterModels, 0); assert.equal(result.closed, true); assert.equal(result.sameProfile, true);
  report.checks.push({ name: 'Actual compiled lazy chunk acquires the pinned131-actor package,prepares its first real model/materials/faces,creates independent instances and disposes them without changing the profile', result });
  assert.deepEqual(report.errors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1; }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report, null, 2)); }
