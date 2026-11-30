import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173',
  output: process.env.BRAWL_OUTPUT ?? 'test-results/native-once',
  timeout: 60000
};
const report = {
  status: 'running',
  fixture: 'browser-controlled-requestAnimationFrame; no native engine or Android clock',
  checks: [],
  errors: [],
  failures: []
};

await mkdir(CONFIG.output, { recursive: true });
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(CONFIG.timeout);
  await page.addInitScript(() => {
    let nextId = 1;
    const callbacks = new Map();
    window.__nativeOnceClock = {
      request(callback) { const id = nextId++; callbacks.set(id, callback); return id; },
      cancel(id) { callbacks.delete(id); },
      step(now) {
        const batch = [...callbacks.entries()]; callbacks.clear();
        for (const [, callback] of batch) callback(now);
      },
      get pending() { return callbacks.size; }
    };
    window.requestAnimationFrame = callback => window.__nativeOnceClock.request(callback);
    window.cancelAnimationFrame = id => window.__nativeOnceClock.cancel(id);
  });

  await page.goto(`${CONFIG.url.replace(/\/$/, '')}/@vite/client`, { waitUntil: 'domcontentloaded' });
  await page.setContent('<!doctype html><html><head><base href="/"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main id="fixture"></main></body></html>');
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('requestfailed', request => report.failures.push(`${request.failure()?.errorText} ${request.url()}`));
  page.on('response', response => {
    if (response.status() >= 400) report.failures.push(`${response.status()} ${response.url()}`);
  });
  const motionModule = await page.evaluate(async () => {
    const source = await fetch('/src/ui/core/native.ts').then(response => response.text());
    const dependency = /from\s+["']([^"']*native-motion\.ts(?:\?[^"']*)?)["']/.exec(source)?.[1];
    if (!dependency) throw new Error('Vite NativeUI motion dependency was not found');
    window.__nativeOnceModules = Promise.all([import('/src/ui/core/native.ts'), import(new URL(dependency, location.href).href)]);
    await window.__nativeOnceModules;
    return dependency;
  });
  report.motionModule = motionModule;

  const normal = await page.evaluate(async () => {
    const [{ NativeUI }, { NativeMotionPlayer }] = await window.__nativeOnceModules;
    const rootName = 'vault_pass_info_screen_center';
    const rootPath = rootName;
    const data = await fetch('/assets/native/vault_information/ui.json').then(response => {
      if (!response.ok) throw new Error(`Vault graph returned HTTP ${response.status}`);
      return response.json();
    });
    const native = new NativeUI(data);
    const clip = data.clips[3584];
    if (!clip || clip.frames.length !== 200 || clip.fps !== 60 || clip.children.length !== 11) {
      throw new Error('Vault source clip 3584 does not match the expected 200-frame, 11-node source');
    }
    const buttonPath = `${rootPath}/ok_button`;
    const host = document.querySelector('#fixture');
    const onceRoot = document.createElement('section');
    onceRoot.dataset.case = 'once';
    const loopRoot = document.createElement('section');
    loopRoot.dataset.case = 'loop';
    host.append(onceRoot, loopRoot);
    const makeSvg = (once, prefix) => native.render(900, 600, [{ name: rootName, x: 450, y: 300 }], {
      loops: new Map([[rootPath, { first: 0, last: 199, ...(once ? { once: true } : {}) }]]),
      actions: new Map([[buttonPath, 'vault-once-interactive']])
    }, prefix);
    onceRoot.innerHTML = makeSvg(true, 'vault-once-');
    loopRoot.innerHTML = makeSvg(false, 'vault-loop-');
    const oncePlayer = new NativeMotionPlayer(onceRoot, true);
    const loopPlayer = new NativeMotionPlayer(loopRoot, true);
    const onceNodes = () => [...onceRoot.querySelectorAll('[data-native-motion]')];
    const loopNodes = () => [...loopRoot.querySelectorAll('[data-native-motion]')];
    const clock = window.__nativeOnceClock;
    const button = onceRoot.querySelector('[data-action="vault-once-interactive"]');
    if (!button || onceNodes().length !== 11 || loopNodes().length !== 11) {
      throw new Error('Rendered NativeUI graph did not expose the expected eleven animated children and action');
    }
    button.focus();
    if (document.activeElement !== button) throw new Error('Native interactive action could not receive focus');

    const verifySourceFrame = (nodes, sourceFrame, label) => {
      const source = clip.frames[sourceFrame];
      if (nodes.length !== source.length) throw new Error(`${label}: expected ${source.length} source nodes, found ${nodes.length}`);
      for (let index = 0; index < source.length; index++) {
        const [, matrixIndex, colorIndex] = source[index];
        const matrix = data.matrices[matrixIndex];
        const color = colorIndex;
        const expectedTransform = `matrix(${matrix.join(' ')})`;
        const expectedFilter = color ? `url(#${nodes[index].getAttribute('data-native-motion-prefix')}color-${color})` : null;
        if (nodes[index].getAttribute('transform') !== expectedTransform) {
          throw new Error(`${label}: node ${index} matrix differs from source frame ${sourceFrame}`);
        }
        if (nodes[index].getAttribute('filter') !== expectedFilter) {
          throw new Error(`${label}: node ${index} color/filter differs from source frame ${sourceFrame}`);
        }
        if (color && !nodes[index].ownerSVGElement.querySelector(`#${CSS.escape(`${nodes[index].getAttribute('data-native-motion-prefix')}color-${color}`)}`)) {
          throw new Error(`${label}: source color ${color} has no rendered SVG filter`);
        }
      }
      return { label, sourceFrame, nodes: source.length };
    };
    const stepFrame = (frame, extraMs = 0) => clock.step(frame * 1000 / clip.fps + extraMs);
    const checks = [];

    stepFrame(0);
    checks.push(verifySourceFrame(onceNodes(), 0, 'once at frame 0'));
    if (document.activeElement !== button || onceRoot.querySelector('[data-action="vault-once-interactive"]') !== button) {
      throw new Error('Playback replaced the focused interactive DOM node');
    }
    stepFrame(34, 0.1);
    checks.push(verifySourceFrame(onceNodes(), 34, 'once at frame 34'));
    if (document.activeElement !== button || onceRoot.querySelector('[data-action="vault-once-interactive"]') !== button) {
      throw new Error('Frame advancement replaced the focused interactive DOM node');
    }
    stepFrame(100, 0.1);
    checks.push(verifySourceFrame(onceNodes(), 100, 'once at middle frame'));

    const elapsedBeforeResize = oncePlayer.diagnostics.elapsed;
    const focusedPath = document.activeElement.dataset.nativePath;
    onceRoot.style.width = '800px';
    window.dispatchEvent(new Event('resize'));
    onceRoot.innerHTML = makeSvg(true, 'vault-once-');
    const replacement = [...onceRoot.querySelectorAll('[data-native-path]')].find(node => node.dataset.nativePath === focusedPath);
    replacement?.focus({ preventScroll: true });
    await Promise.resolve(); await Promise.resolve();
    if (oncePlayer.diagnostics.elapsed !== elapsedBeforeResize) throw new Error('Resize/reconcile restarted or advanced the animation clock');
    if (document.activeElement !== replacement) throw new Error('Resize-style reconcile did not restore focus to the same native action path');
    stepFrame(150, 0.1);
    checks.push(verifySourceFrame(onceNodes(), 150, 'once after resize/reconcile'));

    stepFrame(199, 0.1);
    checks.push(verifySourceFrame(onceNodes(), 199, 'once at final source frame'));
    clock.step((clip.frames.length * 1000 / clip.fps) + 10);
    await Promise.resolve();
    checks.push(verifySourceFrame(onceNodes(), 199, 'once after completion'));
    if (oncePlayer.diagnostics.running) throw new Error('Completed once playback still owns a requestAnimationFrame callback');
    if (!loopPlayer.diagnostics.running || clock.pending < 1) throw new Error('Completing once playback stopped an independent loop');

    const loopBefore = loopPlayer.diagnostics.elapsed;
    clock.step(clip.frames.length * 1000 / clip.fps + 30);
    if (loopPlayer.diagnostics.elapsed <= loopBefore) throw new Error('Independent loop did not keep advancing after once completed');
    if (!loopPlayer.diagnostics.running) throw new Error('Independent loop stopped after once completed');

    const loopStillRunning = loopPlayer.diagnostics.running;
    loopPlayer.dispose();
    if (loopPlayer.diagnostics.running || clock.pending) throw new Error('dispose left a looping animation callback active');
    oncePlayer.dispose();
    const mixed = new NativeMotionPlayer(host, true);
    clock.step(5000); clock.step(9000);
    checks.push(verifySourceFrame(onceNodes(), 199, 'mixed scope: once holds final'));
    checks.push(verifySourceFrame(loopNodes(), 40, 'mixed scope: loop keeps advancing'));
    if (!mixed.diagnostics.running) throw new Error('Completed once track stopped a loop sharing its scope');
    mixed.dispose();
    if (clock.pending) throw new Error('Mixed scope disposal left a callback');
    return { checks, rootFrames: clip.frames.length, fps: clip.fps, childNames: clip.names,
      afterFinish: { onceRunning: false, otherLoopRunning: loopStillRunning }, focusPath: focusedPath };
  });
  report.checks.push({ name: 'Real NativeUI clip 3584 once playback matches source matrices/colors and remains independent from a looping player', ...normal });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await page.evaluate(async () => {
    const [{ NativeUI }, { NativeMotionPlayer }] = await window.__nativeOnceModules;
    const rootName = 'vault_pass_info_screen_center';
    const data = await NativeUI.load('vault_information').then(native => native.data);
    const native = new NativeUI(data);
    const clip = data.clips[3584];
    const host = document.querySelector('#fixture');
    const onceRoot = document.createElement('section');
    const loopRoot = document.createElement('section');
    host.replaceChildren(onceRoot, loopRoot);
    const render = (root, once, prefix) => {
      root.innerHTML = native.render(900, 600, [{ name: rootName, x: 450, y: 300 }], {
        loops: new Map([[rootName, { first: 0, last: 199, ...(once ? { once: true } : {}) }]])
      }, prefix);
    };
    render(onceRoot, true, 'vault-reduced-once-');
    render(loopRoot, false, 'vault-reduced-loop-');
    const oncePlayer = new NativeMotionPlayer(onceRoot, true);
    const loopPlayer = new NativeMotionPlayer(loopRoot, true);
    const checkFrame = (root, frame, prefix) => {
      const nodes = [...root.querySelectorAll('[data-native-motion]')];
      for (let index = 0; index < nodes.length; index++) {
        const [, matrixIndex, colorIndex] = clip.frames[frame][index];
        if (nodes[index].getAttribute('transform') !== `matrix(${data.matrices[matrixIndex].join(' ')})`) throw new Error(`${prefix}: reduced-motion matrix mismatch at ${index}`);
        const expected = colorIndex ? `url(#${prefix}color-${colorIndex})` : null;
        if (nodes[index].getAttribute('filter') !== expected) throw new Error(`${prefix}: reduced-motion color mismatch at ${index}`);
      }
      return nodes.length;
    };
    const onceNodes = checkFrame(onceRoot, 199, 'vault-reduced-once-');
    const loopNodes = checkFrame(loopRoot, 0, 'vault-reduced-loop-');
    if (oncePlayer.diagnostics.running || loopPlayer.diagnostics.running || window.__nativeOnceClock.pending) {
      throw new Error('Reduced motion scheduled animation callbacks');
    }
    window.__nativeReducedFixture = { oncePlayer, loopPlayer, onceRoot, loopRoot, checkFrame };
    return { oncePoseFrame: 199, loopPoseFrame: 0, onceNodes, loopNodes };
  });
  report.checks.push({ name: 'Reduced motion settles once playback at its final pose and preserves frame zero for existing loops', ...reduced });

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => window.__nativeReducedFixture.loopPlayer.diagnostics.running);
  await page.evaluate(() => {
    const fixture = window.__nativeReducedFixture;
    window.__nativeOnceClock.step(10000); window.__nativeOnceClock.step(12000);
    fixture.checkFrame(fixture.onceRoot, 199, 'vault-reduced-once-');
    if (fixture.oncePlayer.diagnostics.running) throw new Error('Motion preference change replayed a completed once');
    fixture.checkFrame(fixture.loopRoot, 120, 'vault-reduced-loop-');
    fixture.oncePlayer.dispose(); fixture.loopPlayer.dispose();
    if (window.__nativeOnceClock.pending) throw new Error('Preference-change disposal left a callback');
  });
  report.checks.push({ name: 'Leaving reduced motion resumes existing loops without rewinding a settled one-shot' });

  assert.deepEqual(report.errors, [], 'browser page errors');
  assert.deepEqual(report.failures, [], 'failed HTTP responses');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = error?.stack ?? String(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, errors: report.errors, failures: report.failures, error: report.error }));
}
