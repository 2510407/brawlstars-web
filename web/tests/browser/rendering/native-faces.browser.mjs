import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/native-faces', timeout: 60000 };
const report = { status: 'running', checks: [], errors: [], consoleErrors: [], failures: [], injectedFailures: [], nativeAndroidComparison: 'unrun' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.location().url.endsWith('/faces/native/actors/colt.json')) report.consoleErrors.push(message.text());
  });
  page.on('response', response => {
    if (response.status() >= 400 && !(response.status() === 500 && response.url().endsWith('/faces/native/actors/colt.json'))) report.failures.push(`${response.status()} ${response.url()}`);
  });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const coverage = await page.evaluate(async () => {
    const { Color } = await import('/node_modules/three/build/three.module.js');
    const { renderer, library } = window.__brawl, actor = renderer.lobbyActor.members[0], face = actor.face, gpu = renderer.renderer;
    actor.mixer.stopAllAction(); actor.play('idle'); actor.mixer.update(0.25); actor.mixer.timeScale = 0;
    renderer.render(0, null, null, false, false);
    const canvas = document.createElement('canvas'); canvas.width = renderer.canvas.width; canvas.height = renderer.canvas.height;
    const ctx = canvas.getContext('2d');
    const pixels = () => { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(renderer.canvas, 0, 0); return ctx.getImageData(0, 0, canvas.width, canvas.height).data; };
    const before = pixels(), head = actor.root.getObjectByName('head_s'), point = head.position.clone();
    const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    actor.root.updateMatrixWorld(true);
    actor.root.traverse(node => {
      if (!node.isSkinnedMesh) return;
      const joint = node.skeleton.bones.indexOf(head); if (joint < 0) return;
      const indices = node.geometry.getAttribute('skinIndex'), weights = node.geometry.getAttribute('skinWeight');
      for (let i = 0; i < indices.count; i++) {
        if (![0, 1, 2, 3].some(k => indices.getComponent(i, k) === joint && weights.getComponent(i, k) > 0.5)) continue;
        node.getVertexPosition(i, point).applyMatrix4(node.matrixWorld).project(renderer.lobbyCamera);
        const x = (point.x + 1) * canvas.width / 2, y = (1 - point.y) * canvas.height / 2;
        bounds.left = Math.min(bounds.left, x); bounds.right = Math.max(bounds.right, x); bounds.top = Math.min(bounds.top, y); bounds.bottom = Math.max(bounds.bottom, y);
      }
    });
    const clearColor = gpu.getClearColor(new Color()), clearAlpha = gpu.getClearAlpha(), target = gpu.getRenderTarget();
    gpu.setRenderTarget(face.target); gpu.setClearColor(0, 0); gpu.clear(); gpu.setRenderTarget(target); gpu.setClearColor(clearColor, clearAlpha);
    gpu.render(renderer.lobby, renderer.lobbyCamera);
    const after = pixels(); let changed = 0, onHead = 0;
    for (let i = 0; i < before.length; i += 4) if (Math.abs(before[i] - after[i]) + Math.abs(before[i + 1] - after[i + 1]) + Math.abs(before[i + 2] - after[i + 2]) > 9) {
      changed++; const pixel = i / 4, x = pixel % canvas.width, y = Math.floor(pixel / canvas.width);
      if (x >= bounds.left - 2 && x <= bounds.right + 2 && y >= bounds.top - 2 && y <= bounds.bottom + 2) onHead++;
    }
    face.dirty = true; library.renderFaces(gpu); gpu.render(renderer.lobby, renderer.lobbyCamera);
    return { changed, onHead, ratioOnHead: onHead / changed, headBounds: bounds, face: face.diagnostics, legacyDecalPresent: !!actor.root.getObjectByName('facial_expression') };
  });
  assert.ok(coverage.changed > 50, 'Native stencil must change real rendered model pixels');
  assert.ok(coverage.ratioOnHead > 0.9, 'The native UV target must place its pixels on the source head, not another atlas island');
  assert.equal(coverage.legacyDecalPresent, false);
  await page.screenshot({ path: `${CONFIG.output}/native-stencil-home.png` });
  report.checks.push({ name: 'Real GPU stencil changes pixels on the source head; heuristic decal is absent', coverage });

  const clocks = await page.evaluate(async () => {
    const { renderer, library } = window.__brawl, actor = renderer.lobbyActor.members[0], face = actor.face;
    const graph = await fetch('/assets/faces/native/actors/shelly.json').then(r => r.json());
    const root = graph.clips[graph.exports.shelly_face], nested = root.children.map(id => graph.clips[id]).find(clip => clip?.frames.length > 1);
    const pixels = new Uint8Array(face.data.extent ** 2 * 4), origin = actor.mixer.time, hashes = new Set(), frames = new Set();
    const checksum = () => { renderer.renderer.readRenderTargetPixels(face.target, 0, 0, face.data.extent, face.data.extent, pixels); let value = 2166136261; for (let i = 0; i < pixels.length; i++) value = Math.imul(value ^ pixels[i], 16777619); return value >>> 0; };
    for (let frame = 0; frame < nested.frames.length; frame++) {
      actor.mixer.time = origin + frame / nested.fps; library.renderFaces(renderer.renderer);
      frames.add(face.diagnostics.rootFrame); hashes.add(checksum());
    }
    const baseline = library.faces.diagnostics.active;
    await library.ensure(['poco']); const fixed = library.presentation('poco', 'hero'), fixedFace = fixed.members[0].face;
    library.renderFaces(renderer.renderer);
    const before = fixedFace.diagnostics; fixed.update(2); library.renderFaces(renderer.renderer); const after = fixedFace.diagnostics; fixed.stop();
    return { rootFrames: root.frames.length, nestedFrames: nested.frames.length, distinctTargetHashes: hashes.size, sampledRootFrames: [...frames], fixedBefore: before, fixedAfter: after, activeBefore: baseline, activeAfter: library.faces.diagnostics.active };
  });
  assert.equal(clocks.rootFrames, 1); assert.deepEqual(clocks.sampledRootFrames, [0]); assert.ok(clocks.distinctTargetHashes > 1);
  assert.equal(clocks.fixedBefore.frozen, true); assert.equal(clocks.fixedAfter.renders, clocks.fixedBefore.renders);
  assert.equal(clocks.activeAfter, clocks.activeBefore);
  report.checks.push({ name: 'Nested blinking changes the actual target beneath a one-frame root; native frozen poses stop nested animation', clocks });

  const clones = await page.evaluate(() => {
    const { library, renderer } = window.__brawl, gpu = renderer.renderer;
    const before = library.faces.diagnostics.active, texturesBefore = gpu.info.memory.textures;
    const a = library.presentation('shelly', 'result'), b = library.presentation('shelly', 'result');
    a.play('win', true); b.play('lose', true); a.update(0.25); b.update(0.25); library.renderFaces(gpu);
    a.update(0.5); b.update(0.5); library.renderFaces(gpu);
    const checksum = face => { const pixels = new Uint8Array(face.data.extent ** 2 * 4); gpu.readRenderTargetPixels(face.target, 0, 0, face.data.extent, face.data.extent, pixels); let value = 2166136261; for (const byte of pixels) value = Math.imul(value ^ byte, 16777619); return value >>> 0; };
    const materialIds = actor => { const ids = []; actor.root.traverse(node => { if (node.isMesh) for (const m of Array.isArray(node.material) ? node.material : [node.material]) if (m.userData.nativeFaceStencil) ids.push(m.uuid); }); return ids; };
    const first = a.members[0].face, second = b.members[0].face;
    const result = { first: first.diagnostics, second: second.diagnostics, firstTarget: first.target.texture.uuid, secondTarget: second.target.texture.uuid,
      firstHash: checksum(first), secondHash: checksum(second), firstMaterials: materialIds(a), secondMaterials: materialIds(b), before, texturesBefore };
    a.stop(); b.stop(); result.after = library.faces.diagnostics.active; result.texturesAfter = gpu.info.memory.textures;
    return result;
  });
  assert.equal(clones.first.action, 'win'); assert.equal(clones.second.action, 'lose'); assert.notEqual(clones.firstTarget, clones.secondTarget); assert.notEqual(clones.firstHash, clones.secondHash);
  assert.ok(clones.firstMaterials.every(id => !clones.secondMaterials.includes(id))); assert.equal(clones.after, clones.before); assert.equal(clones.texturesAfter, clones.texturesBefore);
  report.checks.push({ name: 'Duplicate character instances keep independent expressions, materials and targets; disposal releases their GPU targets', clones });

  const openCard = async id => { await page.locator('[data-action=brawlers]').click(); await page.locator('#brawler-search').fill(id); await page.locator(`.native-brawler-card[data-value="${id}"]`).click(); };
  const closeNotice = async () => { await page.locator('.native-notice [data-action=close]').first().click(); await page.waitForSelector('.native-home'); };
  let fail = true;
  await page.route('**/faces/native/actors/colt.json', async route => {
    if (fail) { fail = false; report.injectedFailures.push('colt facial graph HTTP 500'); await route.fulfill({ status: 500, body: 'Injected face acquisition failure' }); }
    else await route.continue();
  });
  await openCard('colt'); await page.waitForSelector('.native-notice');
  assert.equal(await page.evaluate(() => window.__brawl.library.models.has('colt')), false); assert.equal(await page.locator('.native-brawler-detail').count(), 0);
  await closeNotice(); await openCard('colt'); await page.waitForSelector('.native-brawler-detail');
  await page.locator('[data-action=select-current]').click(); await page.waitForSelector('.native-home');
  let corrupt = true;
  await page.route('**/faces/native/actors/bull.json', async route => {
    if (corrupt) { corrupt = false; report.injectedFailures.push('bull facial graph SHA mismatch'); await route.fulfill({ status: 200, contentType: 'application/json', body: '{"corrupt":true}' }); }
    else await route.continue();
  });
  await openCard('bull'); await page.waitForSelector('.native-notice'); assert.match(await page.locator('.native-notice').textContent(), /identity changed/i);
  assert.equal(await page.evaluate(() => window.__brawl.library.models.has('bull')), false);
  await closeNotice(); await openCard('bull'); await page.waitForSelector('.native-brawler-detail'); await page.locator('[data-action=select-current]').click(); await page.waitForSelector('.native-home');
  report.checks.push('HTTP failures and changed graph bytes prevent model publication; both retries succeed through the real UI');

  await openCard('frogwizard'); await page.waitForSelector('.native-brawler-detail'); await page.waitForTimeout(2200);
  const full = await page.evaluate(() => window.__brawl.renderer.lobbyActor.members[0].face.diagnostics);
  assert.equal(full.extent, 1024); assert.deepEqual(full.uvTransform, [1, -1, 0, 1]); assert.ok(full.parts > 0 && full.renders > 0);
  await page.screenshot({ path: `${CONFIG.output}/whole-texture-hero.png` });
  await page.locator('[data-action=select-current]').click(); await page.waitForSelector('.native-home');
  report.checks.push({ name: 'Source whole-texture/upscaled path uses a 1024 target and its own UV transform', full });
  for (let cycle = 0; cycle < 2; cycle++) {
    const before = await page.evaluate(() => window.__brawl.library.faces.diagnostics.active);
    await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
    const during = await page.evaluate(() => window.__brawl.library.faces.diagnostics.active); assert.ok(during > before);
    await page.keyboard.press('Escape'); await page.locator('[data-action=exit]').click(); await page.waitForSelector('.native-home');
    assert.equal(await page.evaluate(() => window.__brawl.library.faces.diagnostics.active), before);
  }
  report.checks.push('Two local match/exit cycles release every combat face instance and retain the home instance');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.consoleErrors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error);
  if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
  throw error;
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close();
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, errors: report.errors, consoleErrors: report.consoleErrors, failures: report.failures }));
}
