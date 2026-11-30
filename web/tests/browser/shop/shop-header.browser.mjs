import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/shop-header';
const report = { status: 'running', url, cases: [], errors: [], expectedAudioAborts: [], bundle: null,
  limits: ['Browser logical viewport with zero safe-area insets and identity parent projection.', 'Original ARM fixtures verify child arithmetic; Android matrices, rendering and background getters remain unverified.'] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let active;
const f = Math.fround;
try {
  for (const viewport of [{ name: 'desktop', width: 1280, height: 720, touch: false }, { name: 'touch', width: 844, height: 390, touch: true }]) {
    const context = await browser.newContext({ viewport, hasTouch: viewport.touch, isMobile: viewport.touch, reducedMotion: 'reduce' });
    const page = active = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => report.errors.push({ type: 'page', message: error.message }));
    page.on('response', response => { if (response.status() >= 400) report.errors.push({ type: 'http', url: response.url(), status: response.status() }); });
    page.on('requestfailed', request => {
      const row = { path: new URL(request.url()).pathname, error: request.failure()?.errorText };
      if (row.error === 'net::ERR_ABORTED' && /^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(row.path)) report.expectedAudioAborts.push(row);
      else report.errors.push({ type: 'request', ...row });
    });
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.native-home');
      const entry = await page.locator('script[type=module][src^="/assets/index-"]').getAttribute('src');
      assert.ok(entry, 'Compiled entry is served');
      const bytes = await (await page.request.get(new URL(entry, url).href)).body();
      const hash = createHash('sha256').update(bytes).digest('hex');
      assert.equal(hash, createHash('sha256').update(await readFile(`dist${entry}`)).digest('hex'));
      const bundle = { path: entry, sha256: hash };
      if (report.bundle) assert.deepEqual(bundle, report.bundle); else report.bundle = bundle;
      const before = await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1'));
      const graph = await (await page.request.get(new URL('/assets/native/shop/ui.json', url).href)).json();
      const root = graph.clips[graph.exports.shop_screen_header];
      const authored = name => {
        const slot = root.names.indexOf(name), placement = root.frames[0].find(e => e[0] === slot);
        return graph.matrices[placement[1]];
      };
      const check = async () => {
        const header = page.locator('.native-shop .native-header');
        const width = await header.locator('svg').first().evaluate(svg => Math.ceil(svg.viewBox.baseVal.width));
        const half = f(f(width) * .5), left = -half, right = f(width - half);
        const actual = {};
        for (const name of ['button_back', 'button_home', 'title_txt', 'button_value_list', 'header_gem_resource', 'header_power_points_resource', 'header_craft_resource', 'header_cosmetic_coins_resource']) {
          const source = authored(name), title = name === 'title_txt';
          const expected = [...source];
          if (name === 'button_back' || name === 'button_home') {
            expected[4] = Math.floor(name === 'button_back' ? left : right); expected[5] = 0;
          } else {
            expected[4] = Math.floor(f(f(f(source[4]) - f(authored(title ? 'button_back' : 'button_home')[4])) + (title ? left : right)));
            expected[5] = Math.floor(f(source[5]));
          }
          const matrix = await header.locator(`[data-native-path="shop_screen_header/${name}"]`).first().evaluate(element => {
            const m = element.parentElement.transform.baseVal.consolidate().matrix;
            return [m.a,m.b,m.c,m.d,m.e,m.f];
          });
          assert.deepEqual(matrix.map(x => x === 0 ? 0 : x), expected.map(x => x === 0 ? 0 : x), name);
          actual[name] = matrix;
        }
        for (const [name, action] of [['button_back', 'close'], ['button_home', 'lobby']]) {
          const button = header.locator(`[data-native-path="shop_screen_header/${name}"][data-action="${action}"]`);
          assert.equal(await button.count(), 1);
          const box = await button.locator(`[data-native-path="shop_screen_header/${name}/@1"]`).boundingBox();
          assert.ok(box && box.x < page.viewportSize().width && box.x+box.width > 0 && box.y < page.viewportSize().height && box.y+box.height > 0, `${name} visible glyph intersects viewport`);
        }
        assert.match(await header.locator('[data-native-path="shop_screen_header/title_txt"]').textContent(), /SHOP/);
        return { logicalWidth: width, children: actual };
      };
      const open = async () => {
        const button = page.locator('.native-home [data-action=shop]');
        if (viewport.touch) await button.tap(); else await button.click();
        await page.waitForSelector('.native-shop');
      };
      await open();
      const initial = await check();
      await page.screenshot({ path: `${output}/${viewport.name}-header.png` });
      const back = page.locator('.native-shop [data-native-path="shop_screen_header/button_back"]');
      await back.focus();
      await page.setViewportSize({ width: viewport.width + 37, height: viewport.height });
      await page.waitForFunction(width => document.querySelector('.native-shop .native-header svg')?.viewBox.baseVal.width !== width, initial.logicalWidth);
      await check();
      await page.locator('.native-shop [data-native-path="shop_screen_header/button_back"]').focus();
      await page.keyboard.press('Enter');
      await page.waitForSelector('.native-shop', { state: 'detached' });
      assert.equal(await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1')), before);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await open();
      await check();
      const home = page.locator('.native-shop [data-native-path="shop_screen_header/button_home/@1"]');
      const box = await home.boundingBox(); assert.ok(box);
      const x = Math.max(1, Math.min(viewport.width-1, box.x+box.width/2));
      const y = Math.max(1, Math.min(viewport.height-1, box.y+box.height/2));
      if (viewport.touch) await page.touchscreen.tap(x,y); else await page.mouse.click(x,y);
      await page.waitForSelector('.native-shop', { state: 'detached' });
      assert.equal(await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1')), before);
      report.cases.push({ viewport, initial, backEnter: true, homePointer: true, resize: true, profilePreserved: true, status: 'passed' });
    } catch (error) {
      await page.screenshot({ path: `${output}/${viewport.name}-failure.png` }).catch(() => {});
      throw error;
    } finally { await context.close(); active = null; }
  }
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error);
  if (active) await active.screenshot({ path: `${output}/failure.png` }).catch(() => {});
  throw error;
} finally {
  await writeFile(`${output}/verification.json`, JSON.stringify(report,null,2));
  await browser.close();
  console.log(JSON.stringify(report));
}
