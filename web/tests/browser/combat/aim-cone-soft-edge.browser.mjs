import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = resolve(process.env.BRAWL_OUTPUT ?? '../research/verification/aim-cone-soft-edge');
const sourcePaths = ['src/render/combat/aim-material.ts', 'src/render/combat/aim-geometry.ts', 'src/render/combat/aim-prediction.ts', 'src/render/core/renderer.ts'];
const sha = data => createHash('sha256').update(data).digest('hex');
const report = { status: 'running', base, sources: {}, checks: [], errors: [] };
for (const path of sourcePaths) report.sources[path] = sha(await readFile(resolve(fileURLToPath(new URL("../../", import.meta.url)), '..', path)));
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
let page;
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.on('console', message => {
    if (message.type() === 'error' && /THREE\.WebGL|shader|GL_INVALID|WebGL/i.test(message.text())) report.errors.push(message.text());
  });
  await page.goto(base);
  await page.evaluate(async () => {
    const [{ Match }, { aimPrediction }, { aimConeGeometry }, { aimConeRenderBounds, createAimConeMaterial }, THREE] = await Promise.all([
      import('/src/game/core/match.ts'), import('/src/render/combat/aim-prediction.ts'), import('/src/render/combat/aim-geometry.ts'),
      import('/src/render/combat/aim-material.ts'), import('/node_modules/three/build/three.module.js')
    ]);
    const data = await (await fetch('/assets/game-data.json')).json();
    const arena = { Name: 'aim-soft-edge-fixture', Map: '', displayName: 'Aim', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 40 }, () => '.'.repeat(40)) };
    const cases = [
      { id: 'shelly-attack', brawler: 'shelly', ultimate: false, color: '#ffffff' },
      { id: 'shelly-super', brawler: 'shelly', ultimate: true, color: '#ffe352' },
      { id: 'poco-attack', brawler: 'poco', ultimate: false, color: '#ffffff' }
    ];
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#805f6d');
    const camera = new THREE.OrthographicCamera(-16, 16, 9, -9, 0.1, 100);
    camera.up.set(0, 0, -1); camera.position.set(0, 30, 0); camera.lookAt(0, 0, 0);
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(1280, 720); renderer.setPixelRatio(1);
    document.body.replaceChildren(renderer.domElement); document.body.style.cssText = 'margin:0;background:#805f6d;overflow:hidden';
    scene.add(new THREE.HemisphereLight(0xffffff, 0x302530, 2));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), new THREE.MeshBasicMaterial({ color: '#805f6d' }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.08; scene.add(floor);
    for (const [x, z, w, h] of [[-1, 2, 1.2, 0.6], [5, -2, 1.8, 0.8], [7, 2, 1.5, 0.6], [0, -2, 1.1, 0.6]]) {
      const block = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, h), new THREE.MeshBasicMaterial({ color: '#bd5665' }));
      block.position.set(x, 0, z); scene.add(block);
    }
    const playerX = -5.5;
    for (const item of cases) {
      const match = new Match(data, arena, item.brawler, 'Normal', 1);
      const prediction = aimPrediction(match, { x: match.player.x + 12, y: match.player.y }, item.ultimate);
      if (prediction.form !== 'cone') throw new Error(`${item.id} expected a sourced cone, got ${prediction.form}`);
      const bounds = aimConeRenderBounds(prediction.range, prediction.halfAngle);
      const geometry = aimConeGeometry(bounds.range, bounds.halfAngle);
      geometry.setAttribute('aimLocalPosition', geometry.getAttribute('position').clone());
      geometry.rotateX(Math.PI / 2); geometry.rotateY(Math.PI / 2 - prediction.angle);
      const mesh = new THREE.Mesh(geometry, createAimConeMaterial(prediction.range, prediction.halfAngle, item.color));
      mesh.position.set(playerX, 0.09, 0); scene.add(mesh);
      const actor = new THREE.Mesh(new THREE.CircleGeometry(0.82, 48), new THREE.MeshBasicMaterial({ color: '#4bcc3a' }));
      actor.rotation.x = -Math.PI / 2; actor.position.set(playerX, 0.12, 0); scene.add(actor);
      renderer.render(scene, camera);
      const glError = renderer.getContext().getError();
      if (glError !== renderer.getContext().NO_ERROR) throw new Error(`${item.id} WebGL error ${glError}`);
      const png = renderer.domElement.toDataURL('image/png');
      const response = await fetch(png); const bytes = new Uint8Array(await response.arrayBuffer());
      window.__aimConeShots ??= {}; window.__aimConeShots[item.id] = Array.from(bytes);
      scene.remove(mesh, actor); mesh.geometry.dispose(); mesh.material.dispose(); actor.geometry.dispose(); actor.material.dispose();
      window.__aimConeCases ??= []; window.__aimConeCases.push({ id: item.id, form: prediction.form, range: prediction.range, halfAngle: prediction.halfAngle, feather: bounds.feather });
    }
    const direct = new Match(data, arena, 'shelly', 'Normal', 1);
    direct.player.brawler.weapon = { ...direct.player.brawler.weapon, Spread: '0' };
    const dynamike = new Match(data, arena, 'dynamike', 'Normal', 1);
    window.__aimConeOtherForms = [aimPrediction(direct, { x: 4, y: 2 }, false).form, aimPrediction(dynamike, { x: 4, y: 2 }, false).form];
    renderer.dispose();
  });
  const results = await page.evaluate(() => ({ shots: window.__aimConeShots, cases: window.__aimConeCases, otherForms: window.__aimConeOtherForms }));
  for (const item of results.cases) {
    const bytes = Buffer.from(item && results.shots[item.id]);
    await writeFile(resolve(output, `${item.id}.png`), bytes);
    assert.equal(item.form, 'cone');
  }
  assert.deepEqual(results.cases.map(item => item.id), ['shelly-attack', 'shelly-super', 'poco-attack']);
  assert.notEqual(results.cases[0].halfAngle, results.cases[2].halfAngle, 'Poco retains its wider source Spread');
  assert.deepEqual(results.otherForms, ['line', 'lob'], 'zero-spread direct and lob skills do not receive a cone');
  assert.deepEqual(report.errors, []);
  report.checks = [...results.cases, { forms: results.otherForms }]; report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error);
  if (page) await page.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
  throw error;
} finally {
  await writeFile(resolve(output, 'verification.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
