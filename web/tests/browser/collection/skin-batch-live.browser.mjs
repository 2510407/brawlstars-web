import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';

const base = process.env.BRAWL_URL ?? 'http://localhost:5174';
const candidate = process.env.BRAWL_CANDIDATE === '1';
const pointer = JSON.parse(await readFile(new URL('../../../../research/verification/local-server/release-pointer.json', import.meta.url)));
const output = candidate ? new URL('../../../test-results/skin-title-compiled/', import.meta.url)
  : new URL('../../research/verification/' + pointer.releaseId + '/live-skin-batch/', new URL("../../", import.meta.url));
await mkdir(output, { recursive: true });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const html = await (await fetch(base)).text();
const entry = /src="(\/assets\/index-[\w-]+\.js)"/.exec(html)?.[1];
assert.ok(entry);
const bundle = { path: entry, sha256: sha(Buffer.from(await (await fetch(base + entry)).arrayBuffer())) };
if (candidate) {
  const dist = await readFile(new URL('../../../dist/index.html', import.meta.url), 'utf8');
  assert.equal(entry, /src="(\/assets\/index-[\w-]+\.js)"/.exec(dist)?.[1]);
  assert.equal(bundle.sha256, sha(await readFile(new URL('../dist' + entry, new URL("../../", import.meta.url)))));
} else {
  assert.deepEqual(bundle, { path: '/' + pointer.bundlePath.replace(/^\/+/, ''), sha256: pointer.bundleSha256 });
}
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const cases = [];
try {
  for (const [id, skin, search] of [['nita', 'ShamanPanda', 'nita'], ['mr.p', 'SpawnerDudeAgentP', 'mr']]) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } }), errors = [], packages = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.url().endsWith('/package.json') && response.url().includes('/skin_actor_batches/')) packages.push({ path: new URL(response.url()).pathname, status: response.status() }); });
    await page.addInitScript(({ id, skin }) => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: id, sound: false, music: false,
      skinPossession: { sourceBuild: { version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88' }, ownedSkinNames: [skin] },
      skinPreferences: { selectedSkinByBrawler: { [id]: skin } } })), { id, skin });
    await page.goto(base); await page.waitForSelector('.native-home');
    await page.locator('[data-action=brawlers]').click(); await page.locator('#brawler-search').fill(search);
    await page.locator(`.native-brawler-card[data-value="${id}"]`).click();
    await page.waitForSelector('.native-brawler-detail');
    await page.waitForSelector('#native-hero-background:not([hidden]) canvas');
    const title = await page.locator('[data-native-path="hero_screen_hud_top_left/name_txt"]').textContent();
    const titleLines = await page.locator('[data-native-path="hero_screen_hud_top_left/name_txt"] tspan').allTextContents();
    const rightHud = await page.evaluate(() => {
      const root = 'hero_screen_buddy_hud_right';
      const y = name => document.querySelector(`[data-native-path="${root}/equipment_buttons/${name}"]`)?.getScreenCTM()?.f ?? null;
      return { current: !!document.querySelector(`[data-native-path="${root}"]`),
        legacy: !!document.querySelector('[data-native-path="hero_screen_hud_right"]'),
        gearY: y('button_gear1'), starPowerY: y('button_sp') };
    });
    assert.ok(title?.trim());
    if (candidate && skin === 'ShamanPanda') assert.deepEqual(titleLines, ['PANDA', 'NITA']);
    if (candidate) {
      assert.equal(rightHud.current, true); assert.equal(rightHud.legacy, false);
      assert.equal(typeof rightHud.gearY, 'number'); assert.equal(typeof rightHud.starPowerY, 'number');
      assert.ok(rightHud.gearY < rightHud.starPowerY);
    }
    await page.screenshot({ path: new URL(skin + '.png', output).pathname.replace(/^\/(\w:)/, '$1') });
    await page.locator('[data-action=select-current]').click(); await page.waitForSelector('.native-home');
    await page.waitForFunction(() => document.querySelector('#native-hero-background')?.hidden === true);
    assert.equal(packages.length, 2); assert.ok(packages.every(item => item.status === 200));
    assert.deepEqual(errors, []);
    cases.push({ id, skin, title, titleLines, rightHud, packages, errors, returnedToLobby: true }); await page.close();
  }
  const sources = {};
  for (const name of ['ui/collection/hero-skin-title.ts', 'ui/collection/hero-right-hud-build.ts', 'ui/core/native-screens.ts', 'ui/shell/native-assets.ts', 'render/actors/skin-actors.ts', 'render/core/renderer.ts', 'render/actors/native-faces.ts'])
    sources[name] = sha(await readFile(new URL('../src/' + name, new URL("../../", import.meta.url))));
  await writeFile(new URL('verification.json', output), JSON.stringify({ status: 'passed', base, candidate, bundle, cases, sources,
    runnerSha256: sha(await readFile(new URL(import.meta.url))),
    limits: ['Actual archived compiled application with explicit synthetic local inventory; internal member counts are separately checked on DEV. Android pixel parity remains open.'] }, null, 2));
  console.log('Live archived bundle passed both paired skin hero/return routes.');
} finally { await browser.close(); }
