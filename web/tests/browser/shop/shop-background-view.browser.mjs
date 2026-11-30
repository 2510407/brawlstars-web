import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const base = process.env.SHOP_GPU_URL ?? 'http://127.0.0.1:5173';
const output = process.env.SHOP_GPU_OUTPUT ?? 'test-results/shop-background-view-gpu';
const atlas = '/assets/native/shop_theme_miami/60ee9caaf1cda41f9786feaace491be858864f00a20f7f98f4528ec93bbd18df/atlas-0.webp';
await mkdir(output, { recursive: true });
const sourceFiles = [
  'src/ui/shop/shop-background-view.ts', 'src/ui/lobby/lobby-background-canvas.ts', 'src/ui/core/native-background-stage.ts',
  'src/ui/shop/shop-background.ts', 'src/ui/core/native-viewport.ts',
  'public/assets/native/shop_theme_miami/60ee9caaf1cda41f9786feaace491be858864f00a20f7f98f4528ec93bbd18df/ui.json',
  'public/assets/native/shop_theme_miami/60ee9caaf1cda41f9786feaace491be858864f00a20f7f98f4528ec93bbd18df/atlas-0.webp',
];
const sourceHashes = Object.fromEntries(await Promise.all(sourceFiles.map(async path => [path,
  createHash('sha256').update(await readFile(path)).digest('hex')])));
const runnerSha256 = createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex');
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=default'] });
const report = { status: 'running', url: base, browser: 'Chrome headless / WebGL2', runnerSha256, sourceHashes, checks: [], limitation: 'Functional canvas checks only; no frame-rate or pixel-fidelity claim.' };
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const consoleErrors = [];
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.goto(base);
  let release;
  const gated = new Promise(resolve => { release = resolve; });
  let signalArrived;
  const arrived = new Promise(resolve => { signalArrived = resolve; });
  await page.route(`**${atlas}`, async route => { signalArrived(); await gated; await route.continue(); }, { times: 1 });
  await page.evaluate(async () => {
    const [{ ShopBackgroundView }, { NativeUI }, { shopBackgroundPlacement }] = await Promise.all([
      import('/src/ui/shop/shop-background-view.ts'), import('/src/ui/core/native.ts'), import('/src/ui/shop/shop-background.ts'),
    ]);
    const data = await (await fetch('/assets/native/shop_theme_miami/60ee9caaf1cda41f9786feaace491be858864f00a20f7f98f4528ec93bbd18df/ui.json')).json();
    const scene = new NativeUI(await (await fetch('/assets/native/shop/ui.json')).json());
    const host = document.createElement('div'); host.id = 'shop-gpu-host'; host.style.cssText = 'position:fixed;inset:0'; host.innerHTML = '<svg id="svg-fallback"></svg>'; document.body.append(host);
    (window).__shopGpu = { ShopBackgroundView, data, scene, shopBackgroundPlacement, host, view: new ShopBackgroundView(host, data, 'theme_popup_bg', v => shopBackgroundPlacement(scene, v.width, v.height)) };
  });
  await arrived;
  assert.equal(await page.locator('#svg-fallback').count(), 1, 'SVG stays visible while source texture download is pending');
  assert.equal(await page.locator('[data-shop-background-staging]').evaluate(node => node.isConnected), true, 'acquisition host stays connected');
  const timeline = await page.evaluate(() => {
    const state = window.__shopGpu, pending = [state.data.exports.theme_popup_bg], seen = new Set(); let longest = { frames: 0, fps: 0 };
    while (pending.length) {
      const id = pending.pop(); if (seen.has(id)) continue; seen.add(id);
      const clip = state.data.clips[id]; if (!clip) continue;
      if (clip.frames.length > longest.frames) longest = { frames: clip.frames.length, fps: clip.fps };
      pending.push(...clip.children);
    }
    return longest;
  });
  assert.deepEqual(timeline, { frames: 600, fps: 60 }, 'Miami background export carries its full 600-frame, 60 fps timeline');
  release();
  await page.waitForFunction(() => document.querySelector('#shop-gpu-host canvas') || !document.querySelector('[data-shop-background-staging]'), undefined, { timeout: 60000 });
  const canvasCount = await page.locator('#shop-gpu-host canvas').count();
  if (!canvasCount) {
    const diagnostic = await page.evaluate(async () => {
      const { LobbyBackgroundCanvas } = await import('/src/ui/lobby/lobby-background-canvas.ts'), state = window.__shopGpu;
      const host = document.createElement('div'); document.body.append(host);
      try { const owner = await LobbyBackgroundCanvas.create(host, state.data, 'theme_popup_bg', () => {}, v => state.shopBackgroundPlacement(state.scene, v.width, v.height)); owner.dispose(); return 'created'; }
      catch (error) { return `${error.message} / cause=${error.cause?.message ?? error.cause ?? 'none'}`; }
      finally { host.remove(); }
    });
    assert.equal(canvasCount, 1, `GPU acquisition failed; diagnostic=${diagnostic}; errors=${JSON.stringify(consoleErrors)}; host=${await page.locator('#shop-gpu-host').evaluate(node => node.innerHTML)}`);
  }
  report.checks.push('Connected staging acquisition keeps the SVG fallback until verified GPU canvas is ready');

  const initialSize = await page.locator('#shop-gpu-host canvas').evaluate(canvas => [canvas.width, canvas.height]);
  const phase = await page.evaluate(() => {
    const state = window.__shopGpu, canvas = document.querySelector('#shop-gpu-host canvas'), gl = canvas.getContext('webgl2');
    let draws = 0; const draw = gl.drawArrays.bind(gl); gl.drawArrays = (...args) => { draws++; return draw(...args); };
    state.view.update(performance.now() + 1100, false); const advanced = draws;
    state.view.update(performance.now() + 2200, true); const paused = draws;
    state.view.update(performance.now() + 3300, false); const resumed = draws;
    state.view.update(performance.now() + 3400, false); const advancedAgain = draws;
    return { advanced, paused, resumed, advancedAgain };
  });
  assert.ok(phase.advanced > 0 && phase.advancedAgain > phase.resumed, 'caller timestamps advance the animated GPU stage');
  assert.equal(phase.paused, phase.advanced, 'paused update does not redraw a new phase');
  assert.equal(phase.resumed, phase.paused, 'resuming preserves phase until the next elapsed interval');
  report.timeline = { ...timeline, phaseDraws: phase };
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => window.__shopGpu.view.update(performance.now() + 3400, false));
  const resized = await page.locator('#shop-gpu-host canvas').evaluate(canvas => [canvas.width, canvas.height]);
  assert.notDeepEqual(resized, initialSize, 'canvas backing size follows viewport resize');
  await page.evaluate(() => {
    const state = window.__shopGpu, next = document.createElement('div'); next.id = 'shop-gpu-rebound'; next.style.cssText = 'position:fixed;inset:0'; next.innerHTML = '<svg id="rebound-fallback"></svg>'; document.body.append(next);
    state.view.bind(next); state.host = next; state.view.update(performance.now() + 3500, false);
  });
  assert.equal(await page.locator('#shop-gpu-rebound canvas').count(), 1, 'rebind moves the existing canvas');
  assert.equal(await page.locator('#rebound-fallback').count(), 0, 'ready canvas replaces the new host fallback');
  report.checks.push('Timeline updates accept caller time and pause state; resize and rebind preserve the existing canvas instance');

  const lost = page.waitForEvent('console', { predicate: message => message.text().includes('SHOP_GPU_CONTEXT_LOST') });
  await page.evaluate(() => {
    const canvas = document.querySelector('#shop-gpu-rebound canvas'), gl = canvas.getContext('webgl2'), ext = gl?.getExtension('WEBGL_lose_context');
    if (!ext) throw new Error('WEBGL_lose_context unavailable');
    window.__shopGpuLossExtension = ext;
    canvas.addEventListener('webglcontextlost', () => console.info('SHOP_GPU_CONTEXT_LOST'), { once: true }); ext.loseContext();
  });
  await lost;
  await page.evaluate(() => window.__shopGpu.view.update(performance.now() + 3600, false));
  await page.evaluate(() => window.__shopGpuLossExtension.restoreContext());
  await page.waitForFunction(() => { const canvas = document.querySelector('#shop-gpu-rebound canvas'); return canvas && !canvas.getContext('webgl2').isContextLost(); });
  await page.evaluate(() => window.__shopGpu.view.update(performance.now() + 3700, false));
  assert.equal(await page.locator('#shop-gpu-rebound canvas').count(), 1);
  report.checks.push('Context loss and restoration leave the same canvas bound and animation clock usable');

  await page.evaluate(() => {
    const state = window.__shopGpu, bad = document.createElement('div'); bad.id = 'shop-gpu-bad'; bad.innerHTML = '<svg id="bad-fallback"></svg>'; document.body.append(bad);
    state.bad = new state.ShopBackgroundView(bad, state.data, 'theme_popup_bg', () => ({ x: Number.NaN, y: 0, scale: 1 }));
  });
  await page.waitForFunction(() => document.querySelector('#bad-fallback') && !document.querySelector('#shop-gpu-bad canvas'), undefined, { timeout: 60000 });
  await page.evaluate(() => window.__shopGpu.bad.dispose());
  assert.equal(await page.locator('#bad-fallback').count(), 1, 'invalid projection restores SVG without a UI exception');
  report.checks.push('Permanent projection failure restores SVG fallback and stays non-fatal');

  await page.evaluate(() => {
    const state = window.__shopGpu, host = document.createElement('div');
    host.id = 'shop-gpu-runtime-failure'; host.innerHTML = '<svg id="runtime-fallback"></svg>'; document.body.append(host);
    state.failProjection = false;
    state.runtimeFailure = new state.ShopBackgroundView(host, state.data, 'theme_popup_bg', view => {
      if (state.failProjection) throw new Error('Controlled projection failure after successful acquisition');
      return state.shopBackgroundPlacement(state.scene, view.width, view.height);
    });
  });
  await page.waitForSelector('#shop-gpu-runtime-failure canvas');
  await page.setViewportSize({ width: 1281, height: 720 });
  await page.evaluate(() => { const state = window.__shopGpu; state.failProjection = true; state.runtimeFailure.update(performance.now(), false); });
  assert.equal(await page.locator('#runtime-fallback').count(), 1);
  await page.evaluate(() => {
    const host = document.createElement('div'); host.id = 'shop-gpu-failed-rebound';
    host.innerHTML = '<svg id="failed-rebound-fallback"></svg>'; document.body.append(host);
    window.__shopGpu.runtimeFailure.bind(host);
  });
  assert.equal(await page.locator('#shop-gpu-failed-rebound canvas').count(), 0, 'rebind must not resurrect a permanently failed canvas');
  assert.equal(await page.locator('#failed-rebound-fallback').count(), 1);
  await page.evaluate(() => window.__shopGpu.runtimeFailure.dispose());
  report.checks.push('Failure after acquisition restores SVG; rebind preserves the new host fallback');

  let releaseClose;
  const closeGate = new Promise(resolve => { releaseClose = resolve; });
  let signalCloseArrived;
  const closeArrived = new Promise(resolve => { signalCloseArrived = resolve; });
  await page.route(`**${atlas}`, async route => { signalCloseArrived(); await closeGate; await route.continue().catch(() => {}); }, { times: 1 });
  await page.evaluate(() => {
    const state = window.__shopGpu, closing = document.createElement('div'); closing.id = 'shop-gpu-closing'; closing.innerHTML = '<svg id="closing-fallback"></svg>'; document.body.append(closing);
    state.closing = new state.ShopBackgroundView(closing, state.data, 'theme_popup_bg', v => state.shopBackgroundPlacement(state.scene, v.width, v.height));
  });
  await closeArrived;
  const abortedRequest = page.waitForEvent('requestfailed', { predicate: request => request.url().endsWith(atlas) && request.resourceType() === 'fetch' });
  await page.evaluate(() => { const state = window.__shopGpu; state.closing.dispose(); document.querySelector('#shop-gpu-closing').remove(); });
  releaseClose();
  const aborted = await abortedRequest;
  assert.match(aborted.failure()?.errorText ?? '', /abort|cancel/i, 'closing must cancel the pending source download');
  report.cancelledFetch = aborted.failure().errorText;
  await page.waitForFunction(() => !document.querySelector('[data-shop-background-staging]'));
  assert.equal(await page.locator('#shop-gpu-closing canvas').count(), 0, 'disposed pending acquisition never publishes a canvas');
  report.checks.push('Closing while atlas acquisition is pending disposes staging resources without stale canvas publication');

  report.screenshot = `${output}/shop-background-view.png`;
  await page.screenshot({ path: report.screenshot });
  assert.deepEqual(errors, [], 'module has no uncaught page errors');
  for (const [name, expected] of Object.entries(sourceHashes)) assert.equal(createHash('sha256').update(await readFile(name)).digest('hex'), expected);
  report.status = 'passed';
  await writeFile(`${output}/audit.json`, JSON.stringify({ ...report, pageErrors: errors }, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
