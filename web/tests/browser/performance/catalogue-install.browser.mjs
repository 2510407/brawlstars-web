import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/catalogue-install';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ ...(process.env.BRAWL_ANGLE ? { args: [`--use-angle=${process.env.BRAWL_ANGLE}`] } : {}) });
const report = { status: 'running', actors: [], failures: [], errors: [], missing: [], scope: 'Sequential DEV SkinActorLibrary acquisition, menu/source drawing and disposal for every published actor. This is not a pixel comparison.' };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.missing.push(`${response.status()} ${response.url()}`); });
  await page.exposeFunction('catalogueProgress', row => {
    if (row.failure) report.failures.push(row); else report.actors.push(row);
    const count = report.actors.length + report.failures.length;
    if (count % 25 === 0 || row.failure) console.log(`Checked ${count} actors; ${report.failures.length} failures${row.failure ? ': ' + row.id + ': ' + row.failure : ''}`);
  });
  await page.goto(base); await page.locator('.native-home').waitFor({ timeout: 90000 });
  const transformed = await (await page.request.get(base + '/src/render/actors/models.ts')).text();
  const three = /from\s+["']([^"']*\/node_modules\/\.vite\/deps\/three\.js\?v=[^"']+)["']/.exec(transformed)?.[1];
  assert.ok(three);
  report.expected = await page.evaluate(async three => {
    const [{ SkinActorLibrary, SKIN_ACTOR_PACKAGES }, THREE] = await Promise.all([import('/src/render/actors/skin-actors.ts'), import(three)]);
    // Isolate this explicit drawing audit from the application's animated lobby.
    Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange'));
    const renderer = new THREE.WebGLRenderer({ antialias: false }); renderer.setSize(96, 96); renderer.setPixelRatio(1);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(33, 1, 0.001, 1000);
    const ids = Object.keys(SKIN_ACTOR_PACKAGES);
    for (const id of ids) {
      let library;
      try {
        library = await SkinActorLibrary.load(id);
        let draws = 0;
        for (const context of ['menu', 'source']) {
          const actor = library.models.sourceActor(id, context), box = new THREE.Box3().setFromObject(actor.root);
          if (box.isEmpty()) throw new Error('Empty actor geometry');
          const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
          const extent = Math.max(size.x, size.y, size.z, 0.1);
          camera.position.set(center.x, center.y, center.z + extent * 4); camera.near = extent * 0.005; camera.far = extent * 12; camera.lookAt(center); camera.updateProjectionMatrix();
          scene.add(actor.root); actor.play('idle'); actor.update(1 / 30); library.renderFaces(renderer); renderer.render(scene, camera);
          draws += renderer.info.render.calls; actor.stop(); scene.remove(actor.root);
        }
        if (!draws) throw new Error('Actor did not issue any draw calls');
        library.dispose();
        if (library.models.faces.diagnostics.active || library.models.materials.diagnostics.actors) throw new Error('Actor resources survived disposal');
        await window.catalogueProgress({ id, draws });
      } catch (error) { await window.catalogueProgress({ id, failure: String(error.stack ?? error) }); }
      finally { scene.clear(); library?.dispose(); renderer.renderLists.dispose(); }
    }
    renderer.dispose(); return ids.length;
  }, three);
  assert.equal(report.actors.length, report.expected);
  assert.deepEqual(report.failures, []); assert.deepEqual(report.errors, []); assert.deepEqual(report.missing, []);
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally { await browser.close(); await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2)); console.log(JSON.stringify({ ...report, actors: report.actors.length })); }
