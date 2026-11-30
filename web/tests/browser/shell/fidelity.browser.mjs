import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/fidelity', timeout: 60000 };
const data = JSON.parse(await readFile(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const browser = await chromium.launch({ headless: true });
const errors = [], failures = [], checks = [];
await mkdir(CONFIG.output, { recursive: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', response => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  await page.evaluate(async ids => window.__brawl.library.ensure(ids), data.roster.map(b => b.id));
  const faces = await page.evaluate(async () => {
    const { hasNativeStencil } = await import('/src/render/actors/native-faces.ts');
    return [...window.__brawl.library.models].map(([id, gltf]) => {
      let stencilMeshes = 0;
      gltf.scene.traverse(node => {
        const materials = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
        if (materials.some(hasNativeStencil)) {
          if (!node.geometry?.hasAttribute('uv')) throw new Error(`Missing source stencil UV: ${id}/${node.name}`);
          stencilMeshes++;
        }
      });
      return { id, stencilMeshes, legacyDecal: !!gltf.scene.getObjectByName('facial_expression') };
    });
  });
  const faceManifest = JSON.parse(await readFile(new URL('../../../public/assets/faces/native-manifest.json', import.meta.url), 'utf8'));
  for (const brawler of data.roster.filter(b => !!faceManifest.actors[b.id])) assert.ok(faces.find(f => f.id === brawler.id)?.stencilMeshes > 0, `Missing source stencil surface: ${brawler.id}`);
  assert.ok(faces.every(face => !face.legacyDecal), 'Heuristic face decals must not remain');
  await page.screenshot({ path: `${CONFIG.output}/lobby.png` });
  await page.locator('[data-action=brawlers]').click();
  assert.equal(await page.locator('.native-brawler-card').count(), data.roster.length);
  await page.locator('#brawler-search').fill('colt');
  assert.equal(await page.locator('.native-brawler-card:visible').count(), 1);
  await page.locator('.native-brawler-card:visible').click();
  await page.waitForSelector('.native-brawler-detail');
  assert.equal(await page.locator('[data-native-path="hero_screen_hud_top_left/name_txt"]').textContent(), 'COLT');
  await page.screenshot({ path: `${CONFIG.output}/brawler.png` });
  await page.locator('[data-action=select-current]').click();
  assert.equal(await page.evaluate(() => window.__brawl.store.value.selected), 'colt');
  checks.push('Collection search, native brawler details and selection');
  await page.locator('[data-action=menu]').click();
  await page.waitForSelector('.native-nav-menu[data-animation=idle]');
  await page.locator('.native-nav-menu [data-action=settings]').click();
  const sound = await page.evaluate(() => window.__brawl.store.value.sound);
  await page.locator('[data-action="toggle:sound"]').click();
  assert.equal(await page.evaluate(() => window.__brawl.store.value.sound), !sound);
  await page.screenshot({ path: `${CONFIG.output}/settings.png` });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForSelector('.native-settings');
  assert.ok(await page.locator('[data-action="toggle:music"]').isVisible());
  await page.locator('[data-action=close]').click();
  await page.setViewportSize({ width: 1440, height: 900 });
  checks.push('Native settings toggles and open-screen resize');
  await page.locator('[data-action=modes]').click();
  assert.equal(await page.locator('.native-event-card').count(), data.maps.length);
  await page.screenshot({ path: `${CONFIG.output}/events.png` });
  await page.locator('.native-event-card').first().click();
  checks.push('APK event banners and map selection');
  await page.evaluate(async () => {
    const store = window.__brawl.store;
    store.value.trophies.shelly = 20; store.value.statistics.highestTrophies = 20; store.save();
    const { milestones } = await fetch('/assets/native/trophy_world_common/data.json').then(r => r.json());
    for (let i = 1; i <= 4; i++) await store.claimTrophyReward(milestones, i);
  });
  const memory = [];
  for (const map of data.maps) {
    await page.evaluate(map => { window.__brawl.store.value.mode = map.GameModeVariation; window.__brawl.store.value.arena = map.Name; }, map);
    await page.locator('[data-action=play]').click();
    await page.waitForSelector('.match-screen');
    const timer = page.locator('[data-native-path="ingame_hud_top/countdown_cont/countdown_text"] tspan');
    assert.equal(await page.locator('.native-match-hud').getAttribute('data-failure'), null);
    if (map.GameModeVariation === 'Showdown') {
      assert.equal(await page.locator('.native-match-timer').isVisible(), false);
    } else {
      assert.match(await timer.textContent(), /^\d+:\d{2}$/);
      assert.ok(await timer.isVisible());
      const timerBox = await timer.boundingBox();
      if (!timerBox || timerBox.y < 0 || timerBox.y + timerBox.height >= 120) {
        const state = await page.evaluate(() => ({ screen: window.__brawl.screen, paused: window.__brawl.paused,
          time: window.__brawl.match?.time, playerHp: window.__brawl.match?.player.hp,
          result: window.__brawl.match?.result, timerNodes: document.querySelectorAll('[data-native-path="ingame_hud_top/countdown_cont/countdown_text"]').length }));
        await page.screenshot({ path: `${CONFIG.output}/timer-failure.png` });
        assert.fail(`Native timer must remain inside the upper viewport: ${JSON.stringify({ map: map.Name, timerBox, state })}`);
      }
    }
    await page.waitForTimeout(150);
    const state = await page.evaluate(() => ({ name: window.__brawl.match.arena.Name, actors: window.__brawl.renderer.actors.size, diagnostics: window.__brawl.diagnostics }));
    assert.equal(state.name, map.Name);
    assert.equal(state.actors, map.GameModeVariation === 'Showdown' ? 10 : 6);
    if (map.LocationTheme === 'BBArena') {
      const lights = await page.evaluate(() => {
        const result = [];
        window.__brawl.library.models.get('env_bgr_bb_arena_geo').scene.traverse(node => {
          const materials = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
          for (const material of materials) if (material.name === 'light_gradient_1') result.push({ alphaTest: material.alphaTest, transparent: material.transparent, castShadow: node.castShadow, texture: !!(material.uniforms?.nativeDiffuse?.value ?? material.map) });
        });
        return result;
      });
      assert.ok(lights.length); assert.ok(lights.every(light => light.alphaTest === 0 && light.transparent && !light.castShadow && light.texture), 'Source light gradients must retain their low alpha and texture');
    }
    assert.ok(state.diagnostics.drawCalls > 0 && state.diagnostics.triangles > 0);
    const ground = data.themes.find(t => t.source.Name === map.LocationTheme).models.GroundModel;
    assert.equal(await page.evaluate(id => {
      const name = window.__brawl.library.models.get(id).scene.children[0].name;
      return !!window.__brawl.renderer.world.getObjectByName(name);
    }, ground), true);
    memory.push({ name: map.Name, ...state.diagnostics });
    await page.screenshot({ path: `${CONFIG.output}/${map.Name.replace(/[^a-z0-9]/gi, '-')}.png` });
    await page.keyboard.press('Escape');
    await page.locator('[data-action=exit]').click();
  }
  checks.push('All forty APK maps render with their theme, enter combat and exit');
  await page.locator('[data-action=brawlers]').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForSelector('.native-collection');
  await page.screenshot({ path: `${CONFIG.output}/collection-portrait.png` });
  await page.locator('[data-action=close]').click();
  checks.push('Collection portrait resize and back navigation');
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, []);
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify({ target: data.build, checks, faces, maps: memory, errors, failures, nativeAndroidComparison: 'unrun' }, null, 2));
  checks.forEach(check => console.log(`PASS ${check}`));
  console.log('PASS no uncaught browser errors or HTTP failures');
} finally {
  await browser.close();
}
