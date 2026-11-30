import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/performance-current';
await mkdir(output, { recursive: true });
const launch = { headless: true,
  ...(process.env.BRAWL_BROWSER_CHANNEL ? { channel: process.env.BRAWL_BROWSER_CHANNEL } : {}),
  ...(process.env.BRAWL_ANGLE ? { args: [`--use-angle=${process.env.BRAWL_ANGLE}`] } : {}),
};
const browser = await chromium.launch(launch);
const report = { status: 'running', environment: 'Local headless Chromium, no CPU/network throttling; observational timings, not Android measurements', cases: [], errors: [] };
report.launch = launch;
report.browserVersion = browser.version();
try {
  const browserCdp = await browser.newBrowserCDPSession();
  const system = await browserCdp.send('SystemInfo.getInfo');
  report.gpu = { devices: system.gpu.devices, featureStatus: system.gpu.featureStatus, auxAttributes: system.gpu.auxAttributes };
  await browserCdp.detach();
  for (const viewport of [{ width: 1280, height: 720 }, { width: 844, height: 390 }]) {
    const context = await browser.newContext({ viewport, hasTouch: viewport.width === 844 });
    context.setDefaultTimeout(60000);
    await context.addInitScript(() => {
      localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, name: 'Performance', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal', trophies: {}, wins: 0, played: 0, sound: false, music: false, volume: .35, history: [] }));
      window.__perf = { draws: 0, longTasks: [], recordDraws: false, drawTrace: [], programs: [] };
      const programs = new WeakMap(), targets = new WeakMap();
      let nextTarget = 1;
      new PerformanceObserver(list => window.__perf.longTasks.push(...list.getEntries().map(e => ({ start: e.startTime, duration: e.duration })))).observe({ type: 'longtask', buffered: true });
      for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
        if (!type) continue;
        for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
          const original = type.prototype[name];
          if (!original) continue;
          type.prototype[name] = function (...args) {
            window.__perf.draws++;
            if (window.__perf.recordDraws) {
              const program = this.getParameter(this.CURRENT_PROGRAM), target = this.getParameter(this.FRAMEBUFFER_BINDING);
              if (program && !programs.has(program)) {
                const sources = this.getAttachedShaders(program).map(shader => this.getShaderSource(shader));
                programs.set(program, window.__perf.programs.length);
                window.__perf.programs.push({ sources });
              }
              if (target && !targets.has(target)) targets.set(target, nextTarget++);
              window.__perf.drawTrace.push({ method: name, args, program: program ? programs.get(program) : null,
                target: target ? targets.get(target) : 0, viewport: [...this.getParameter(this.VIEWPORT)] });
            }
            return original.apply(this, args);
          };
        }
      }
    });
    const page = await context.newPage();
    page.on('pageerror', e => report.errors.push(String(e)));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const start = performance.now();
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.native-home');
    const item = { viewport, homeReadyMs: performance.now() - start, screens: [] };
    report.cases.push(item);
    item.bootResources = await page.evaluate(() => performance.getEntriesByType('resource').map(e => ({ name: new URL(e.name).pathname, transferBytes: e.transferSize, decodedBytes: e.decodedBodySize })));
    item.webgl = await page.evaluate(() => {
      const gl = document.querySelector('#game').getContext('webgl2');
      const debug = gl?.getExtension('WEBGL_debug_renderer_info');
      return gl ? { renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        vendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR), attributes: gl.getContextAttributes() } : null;
    });
    const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
    item.bundle = { path: entry, sha256: createHash('sha256').update(await (await page.request.get(new URL(entry, base).href)).body()).digest('hex') };
    async function sample(name) {
      const result = await page.evaluate(async () => {
        const start = performance.now(), draws = window.__perf.draws, gaps = [];
        let previous = start;
        await new Promise(resolve => {
          function frame(now) { gaps.push(now - previous); previous = now; if (now - start >= 2000) resolve(); else requestAnimationFrame(frame); }
          requestAnimationFrame(frame);
        });
        gaps.sort((a, b) => a - b);
        const duration = performance.now() - start;
        return { durationMs: duration, frames: gaps.length, fps: gaps.length * 1000 / duration,
          frameP50Ms: gaps[Math.floor(gaps.length * .5)], frameP95Ms: gaps[Math.floor(gaps.length * .95)],
          webglDrawCalls: window.__perf.draws - draws, nodes: document.querySelectorAll('*').length,
          svgNodes: document.querySelectorAll('svg *').length, longTasks: window.__perf.longTasks.filter(e => e.start >= start) };
      });
      const metrics = (await cdp.send('Performance.getMetrics')).metrics;
      result.heapUsedBytes = metrics.find(m => m.name === 'JSHeapUsedSize')?.value;
      result.taskDurationSeconds = metrics.find(m => m.name === 'TaskDuration')?.value;
      item.screens.push({ name, ...result });
      console.log(JSON.stringify({ viewport: viewport.width, screen: name, fps: result.fps, draws: result.webglDrawCalls, nodes: result.nodes }));
    }
    await sample('lobby');
    for (const screen of ['collection', 'settings', 'events']) {
      const before = await page.evaluate(() => performance.now());
      const transition = performance.now();
      if (screen === 'settings') {
        await page.locator('.native-home [data-action="menu"]').click();
        await page.locator('.native-nav-menu [data-action="settings"]').click();
      } else await page.locator(`.native-home [data-action="${screen === 'collection' ? 'brawlers' : 'modes'}"]`).click();
      await page.waitForSelector(`.native-${screen}`);
      await sample(screen);
      const data = item.screens.at(-1);
      data.openAndSampleMs = performance.now() - transition;
      data.transitionLongTasks = await page.evaluate(before => window.__perf.longTasks.filter(e => e.start >= before), before);
      await page.locator(`.native-${screen} [data-action="lobby"]`).first().click();
      await page.waitForSelector('.native-home');
    }
    if (process.env.BRAWL_MATCH === '1') {
      const transition = performance.now();
      await page.locator('.native-home [data-action="play"]').click();
      await page.waitForSelector('.match-screen');
      item.matchReadyMs = performance.now() - transition;
      await page.keyboard.down('KeyW'); await page.keyboard.down('Space');
      await sample('match-moving-firing');
      if (process.env.BRAWL_GPU_TRACE === '1') {
        item.gpuTrace = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
          window.__perf.drawTrace = []; window.__perf.recordDraws = true;
          requestAnimationFrame(() => { window.__perf.recordDraws = false; resolve({ calls: window.__perf.drawTrace, programs: window.__perf.programs }); });
        })));
      }
      await page.keyboard.up('Space'); await page.keyboard.up('KeyW');
      await page.keyboard.press('Escape');
      await page.waitForSelector('dialog[open]');
      await sample('match-paused');
      await page.locator('[data-action="exit"]').click();
      await page.waitForSelector('.native-home');
    }
    item.resources = await page.evaluate(() => performance.getEntriesByType('resource').map(e => ({ name: new URL(e.name).pathname, durationMs: e.duration, transferBytes: e.transferSize, decodedBytes: e.decodedBodySize })).sort((a, b) => b.decodedBytes - a.decodedBytes));
    await context.close();
  }
  report.status = report.errors.length ? 'page-errors' : 'completed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally { await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2)); await browser.close(); }
