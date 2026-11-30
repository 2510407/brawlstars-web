import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/skin-model-parity';
const backup = process.env.BRAWL_SKIN_BACKUP;
assert.ok(backup, 'Set BRAWL_SKIN_BACKUP to the optimizer backup JSON');
const original = JSON.parse(await readFile(backup, 'utf8')).registry;
const ids = process.env.BRAWL_SKINS?.split(',') ?? ['CactusPink', 'GunSlingerRockstar', 'RocketGirlBeach', 'BullGuyFootbull', 'AlternatorCybernoodles', 'ControllerBrawlacademy'];
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ ...(process.env.BRAWL_ANGLE ? { args: [`--use-angle=${process.env.BRAWL_ANGLE}`] } : {}) });
const report = { status: 'running', comparisons: [], errors: [], missing: [] };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.missing.push(response.url()); });
  await page.goto(base); await page.locator('.native-home').waitFor({ timeout: 90000 });
  const transformed = await (await page.request.get(base + '/src/render/actors/models.ts')).text();
  const three = /from\s+["']([^"']*\/node_modules\/\.vite\/deps\/three\.js\?v=[^"']+)["']/.exec(transformed)?.[1]; assert.ok(three);
  report.comparisons = await page.evaluate(async ({ original, ids, three }) => {
    const [{ SkinActorLibrary, SKIN_ACTOR_PACKAGES }, THREE] = await Promise.all([import('/src/render/actors/skin-actors.ts'), import(three)]);
    Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange'));
    const current = { ...SKIN_ACTOR_PACKAGES }, renderer = new THREE.WebGLRenderer({ antialias: false });
    renderer.setSize(256, 256); renderer.setPixelRatio(1);
    const target = new THREE.WebGLRenderTarget(256, 256), camera = new THREE.PerspectiveCamera(33, 1, 0.001, 1000);
    const rows = [];
    async function draw(id, pins) {
      Object.assign(SKIN_ACTOR_PACKAGES, pins);
      const library = await SkinActorLibrary.load(id), images = [];
      try {
        for (const context of ['menu', 'source']) {
          const actor = library.models.sourceActor(id, context), scene = new THREE.Scene();
          const box = new THREE.Box3().setFromObject(actor.root), center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
          const extent = Math.max(size.x, size.y, size.z, 0.1);
          camera.position.set(center.x + extent * 0.08, center.y + extent * 0.12, center.z + extent * 3.6);
          camera.near = extent * 0.005; camera.far = extent * 12; camera.lookAt(center); camera.updateProjectionMatrix();
          scene.add(actor.root); actor.play('idle'); actor.update(0.37);
          renderer.setRenderTarget(target); renderer.setClearColor(0x182334, 1); renderer.clear(); library.renderFaces(renderer); renderer.render(scene, camera);
          const pixels = new Uint8Array(256 * 256 * 4); renderer.readRenderTargetPixels(target, 0, 0, 256, 256, pixels); images.push(pixels);
          actor.stop(); scene.clear(); renderer.renderLists.dispose();
        }
      } finally { library.dispose(); }
      return images;
    }
    try {
      for (const id of ids) {
        const before = await draw(id, original), after = await draw(id, current);
        for (let context = 0; context < 2; context++) {
          let changed = 0, maxDifference = 0;
          for (let i = 0; i < before[context].length; i++) {
            const difference = Math.abs(before[context][i] - after[context][i]);
            if (difference) changed++; maxDifference = Math.max(maxDifference, difference);
          }
          rows.push({ id, context: context ? 'source' : 'menu', changedChannels: changed, maxDifference });
        }
      }
    } finally { Object.assign(SKIN_ACTOR_PACKAGES, current); renderer.setRenderTarget(null); target.dispose(); renderer.dispose(); }
    return rows;
  }, { original, ids, three });
  assert.ok(report.comparisons.every(row => row.changedChannels === 0), JSON.stringify(report.comparisons));
  assert.deepEqual(report.errors, []); assert.deepEqual(report.missing, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally { await browser.close(); await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2)); console.log(JSON.stringify(report)); }
