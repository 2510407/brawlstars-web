import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/actor-rotation';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const report = { status: 'running', checks: [], errors: [] };
let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true });
  page.setDefaultTimeout(60_000);
  page.on('pageerror', error => report.errors.push(error.message));
  await page.goto(url); await page.waitForSelector('.native-home');
  await page.waitForFunction(() => !!window.__brawl?.renderer);
  const angle = context => page.evaluate(context => {
    const renderer = window.__brawl.renderer;
    const actor = context === 'profile' ? renderer.resultActors[0] : renderer.lobbyActor;
    return actor.members.map(member => member.root.rotation.y);
  }, context);
  async function drag(context, touch = false) {
    const area = page.locator(`[data-actor-rotation="${context}"]`), box = await area.boundingBox();
    assert.ok(box?.width > 0 && box.height > 0, `${context}: source hit area`);
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const before = await angle(context);
    if (touch) {
      const session = await page.context().newCDPSession(page);
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 8; i++) {
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + i * 10, y }] });
        await page.waitForTimeout(25);
      }
      assert.ok((await angle(context)).every((v, i) => Math.abs(v - before[i]) > 0.1), `${context}: touch rotation`);
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await session.detach();
    } else {
      await page.mouse.move(x, y); await page.mouse.down();
      for (let i = 1; i <= 8; i++) { await page.mouse.move(x + i * 10, y); await page.waitForTimeout(25); }
      const during = await angle(context);
      assert.ok(during.every((v, i) => Math.abs(v - before[i]) > 0.1), `${context}: mouse rotation`);
      await page.mouse.up();
      await page.waitForTimeout(120);
      // Holding still before release can legitimately leave four zero velocity samples.
    }
    report.checks.push(`${context}: ${touch ? 'touch' : 'mouse'} drag rotates the displayed actor`);
  }
  await drag('home');
  await page.waitForTimeout(6500);
  assert.ok((await angle('home')).every(v => Math.min(Math.abs(v), Math.abs(v - 2 * Math.PI)) < 0.1));
  report.checks.push('The lobby actor returns to its initial facing after the native idle delay');
  // Losing the pointer must not leave a held gesture behind.
  const home = page.locator('[data-actor-rotation="home"]');
  const box = await home.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 25, box.y + box.height / 2); await page.waitForTimeout(40);
  await home.dispatchEvent('pointercancel', { pointerId: 1 });
  const cancelled = await angle('home'); await page.waitForTimeout(80);
  assert.deepEqual(await angle('home'), cancelled); await page.mouse.up();
  report.checks.push('Pointer cancellation clears capture and discards release inertia');
  await page.locator('[data-action=brawlers]').click();
  await page.locator('#brawler-search').fill('meg');
  await page.locator('.native-brawler-card:not([hidden])').first().click();
  await page.waitForSelector('.native-brawler-detail');
  assert.equal((await angle('hero')).length, 2);
  const heroHitPaths = await page.locator('.native-brawler-detail [data-native-path="hero_screen_center"] [data-native-path]').evaluateAll(nodes => nodes.map(node => node.dataset.nativePath));
  assert.ok(heroHitPaths.every(path => 'hero_screen_center/hero_item_1/hero_area/hero_rotate'.startsWith(path)), 'The interaction layer must not paint source glow or placeholder artwork');
  const positions = await page.evaluate(() => window.__brawl.renderer.lobbyActor.members.map(m => m.root.position.toArray()));
  await drag('hero');
  assert.deepEqual(await page.evaluate(() => window.__brawl.renderer.lobbyActor.members.map(m => m.root.position.toArray())), positions);
  report.checks.push('Companions rotate in place without orbiting or changing source offsets');
  await drag('hero', true);
  await page.locator('.native-brawler-detail [data-action=skin-selector]').click();
  const skin = page.locator('.native-skin-card[data-selected="false"][aria-disabled="false"]').first();
  await skin.waitFor();
  const skinName = await skin.getAttribute('data-selector-skin');
  await skin.click();
  await page.waitForFunction(name => window.__brawl.renderer.selectedPresentation?.skin === name, skinName);
  await drag('hero');
  report.checks.push('Equipped catalogue skins use the same rotation controller');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(200); await drag('hero', true);
  await page.locator('.native-brawler-detail [data-action=lobby]').click();
  await page.waitForSelector('.native-home');
  await page.locator('.native-home [data-action=profile]').first().click();
  await page.waitForSelector('.native-profile'); await drag('profile');
  await page.screenshot({ path: `${output}/profile.png` });
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  await page?.screenshot({ path: `${output}/failure.png` }).catch(() => {});
} finally {
  await browser.close();
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
