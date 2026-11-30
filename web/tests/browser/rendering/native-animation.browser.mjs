import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/native-animation', timeout: 60000 };
const report = { status: 'running', checks: [], errors: [], failures: [], injectedFailures: [], nativeAndroidComparison: 'unrun' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) report.failures.push(`${r.status()} ${r.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  await page.locator('[data-action=brawlers]').click(); await page.locator('#brawler-search').fill('frogwizard');
  await page.locator('.native-brawler-card[data-value=frogwizard]').click(); await page.waitForSelector('.native-brawler-detail');
  const intervals = await page.evaluate(async () => {
    const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
    const manifest = await fetch('/assets/animation-intervals.json').then(r => r.json());
    const cfg = manifest.actors.frogwizard.bindings, original = await new GLTFLoader().loadAsync('/assets/models/frogwizard.glb');
    const { library, renderer } = window.__brawl, actor = renderer.lobbyActor.members[0];
    const actual = library.models.get('frogwizard').animations.find(c => c.name === 'heroLoop');
    const source = original.animations.find(c => c.name === cfg.heroLoop.clip), sourceTracks = new Map(source.tracks.map(t => [t.name, t]));
    let firstError = 0, lastError = 0, seamError = 0;
    for (const track of actual.tracks) {
      const input = sourceTracks.get(track.name), width = track.getValueSize();
      const first = input.createInterpolant().evaluate(cfg.heroLoop.start / cfg.heroLoop.frameRate);
      const last = input.createInterpolant().evaluate(cfg.heroLoop.end / cfg.heroLoop.frameRate);
      const sampler = track.createInterpolant(), end = (cfg.heroLoop.end - cfg.heroLoop.start) / cfg.heroLoop.frameRate;
      const a = [...sampler.evaluate(0)], b = [...sampler.evaluate(end)], c = [...sampler.evaluate(actual.duration)];
      for (let i = 0; i < width; i++) { firstError = Math.max(firstError, Math.abs(a[i] - first[i])); lastError = Math.max(lastError, Math.abs(b[i] - last[i])); seamError = Math.max(seamError, Math.abs(c[i] - first[i])); }
    }
    actor.play('idle'); actor.sequence('hero');
    for (let i = 0; i < 155; i++) actor.update(0.1);
    actor.mixer.timeScale = 0; renderer.render(0, null, null, false, false);
    return { firstError, lastError, seamError, tracks: actual.tracks.length, heroDuration: actor.actions.get('hero').getClip().duration,
      loopDuration: actual.duration, expectedLoop: 77 / 30, current: actor.current, face: actor.face.diagnostics,
      distinctActions: actor.actions.get('hero') !== actor.actions.get('heroLoop') && actor.actions.get('hero') !== actor.actions.get('lobby'),
      sourceStart: cfg.heroLoop.start, sourceEnd: cfg.heroLoop.end };
  });
  assert.equal(intervals.distinctActions, true); assert.equal(intervals.current, 'heroLoop');
  assert.equal(intervals.sourceStart, 378); assert.equal(intervals.sourceEnd, 454);
  assert.equal(intervals.loopDuration, intervals.expectedLoop); assert.equal(intervals.face.action, 'heroLoop');
  assert.ok(intervals.tracks > 0 && intervals.firstError < 0.0001 && intervals.lastError < 0.0001 && intervals.seamError < 0.0001);
  await page.screenshot({ path: `${CONFIG.output}/thunder-frogs-loop.png` });
  report.checks.push({ name: 'Thunder Frogs menu loop starts at source frame 378, preserves 454 and interpolates the seam; body and face reach distinct loop states', intervals });

  const all = await page.evaluate(async () => {
    const manifest = await fetch('/assets/animation-intervals.json').then(r => r.json()), { library } = window.__brawl;
    await library.ensure(Object.keys(manifest.actors));
    let actions = 0, constant = 0, scaled = 0;
    const errors = [];
    for (const [id, source] of Object.entries(manifest.actors)) {
      const gltf = library.models.get(id);
      for (const [name, cfg] of Object.entries(source.bindings)) {
        const clip = gltf.animations.find(c => c.name === name), duration = cfg.end === cfg.start || cfg.poseOnly ? 0 : (cfg.end - cfg.start + Number(cfg.looping)) / cfg.frameRate;
        if (!clip || Math.abs(clip.duration - duration) > 0.000001 || clip.tracks.some(t => [...t.times, ...t.values].some(v => !Number.isFinite(v)))) errors.push(`${id}/${name}`);
        actions++; if (!duration) constant++; if (cfg.speed !== 1) scaled++;
      }
    }
    return { actors: Object.keys(manifest.actors).length, actions, constant, scaled, errors };
  });
  assert.equal(all.actors, 121); assert.equal(all.actions, 1767); assert.deepEqual(all.errors, []);
  report.checks.push({ name: 'Every primary/companion model publishes all source intervals with finite keys and exact durations', all });

  const failure = await browser.newPage({ viewport: { width: 1440, height: 900 } }); failure.setDefaultTimeout(CONFIG.timeout);
  failure.on('pageerror', e => report.errors.push(e.message));
  let corrupt = true;
  const bytes = await readFile(new URL('../../../public/assets/models/colt.glb', import.meta.url));
  await failure.route('**/assets/models/colt.glb', async route => {
    if (corrupt) { const modified = Buffer.from(bytes); modified[modified.length - 1] ^= 1; await route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: modified }); }
    else await route.continue();
  });
  await failure.goto(CONFIG.url); await failure.waitForSelector('.native-home');
  await failure.locator('[data-action=brawlers]').click(); await failure.locator('#brawler-search').fill('colt');
  await failure.locator('.native-brawler-card[data-value=colt]').click(); await failure.waitForSelector('.native-notice');
  assert.match(await failure.locator('.native-notice').textContent(), /model identity changed: colt/);
  assert.equal(await failure.evaluate(() => window.__brawl.library.models.has('colt')), false);
  assert.equal(await failure.locator('.native-brawler-detail').count(), 0);
  corrupt = false; report.injectedFailures.push('Converted Colt model SHA mismatch');
  await failure.locator('.native-notice [data-action=close]').first().click(); await failure.locator('[data-action=brawlers]').click();
  await failure.locator('#brawler-search').fill('colt'); await failure.locator('.native-brawler-card[data-value=colt]').click(); await failure.waitForSelector('.native-brawler-detail');
  assert.equal(await failure.evaluate(() => window.__brawl.renderer.lobbyActor.members[0].current), 'hero');
  report.checks.push('Changed model bytes prevent publication and UI commit; normal retry loads the verified model and source intervals');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error); throw error; }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify({ status: report.status, checks: report.checks.length, errors: report.errors, failures: report.failures })); }
