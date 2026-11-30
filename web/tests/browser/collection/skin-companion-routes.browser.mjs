import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const output = new URL('../../../test-results/skin-companion-routes/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const cases = [];
try {
  for (const [brawler, skin, pet, search] of [['nita', 'ShamanPanda', 'ShamanBearPanda', 'nita'], ['mr.p', 'SpawnerDudeAgentP', 'SpawnerDudeTurretAgentP', 'mr']]) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } }), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const profile = { version: 1, selected: brawler, music: false, sound: false,
      skinPossession: { sourceBuild: { version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88' }, ownedSkinNames: [skin] },
      skinPreferences: { selectedSkinByBrawler: { [brawler]: skin } } };
    await page.addInitScript(value => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify(value)), profile);
    await page.goto(base);
    await page.waitForSelector('.native-home');
    await page.waitForFunction(id => window.__brawl?.diagnostics.presentationActor === id, skin);
    const snapshot = () => page.evaluate(() => {
      const actor = window.__brawl.renderer.lobbyActor;
      const background = document.querySelector('#native-hero-background');
      const rightRoot = 'hero_screen_buddy_hud_right';
      const equipmentY = name => document.querySelector(`[data-native-path="${rightRoot}/equipment_buttons/${name}"]`)?.getScreenCTM()?.f ?? null;
      return { members: actor.members.map(member => ({ id: member.root.userData.sourceActorId,
        scale: member.root.scale.toArray(), position: member.root.position.toArray(),
        facialRenders: member.face?.diagnostics.renders ?? null })),
        backgroundVisible: !!background && !background.hidden,
        titleLines: [...document.querySelectorAll('[data-native-path="hero_screen_hud_top_left/name_txt"] tspan')].map(line => line.textContent),
        rightHud: { current: !!document.querySelector(`[data-native-path="${rightRoot}"]`),
          legacy: !!document.querySelector('[data-native-path="hero_screen_hud_right"]'),
          gearY: equipmentY('button_gear1'), starPowerY: equipmentY('button_sp'),
          health: document.querySelector(`[data-native-path="${rightRoot}/stats_box/stat_health/txt"]`)?.textContent ?? null } };
    });
    const home = await snapshot();
    assert.deepEqual(home.members.map(member => member.id), brawler === 'nita' ? [skin, pet] : [skin]);
    await page.locator('[data-action=brawlers]').click();
    await page.locator('#brawler-search').fill(search);
    await page.locator(`.native-brawler-card[data-value="${brawler}"]`).click();
    await page.waitForSelector('.native-brawler-detail');
    await page.waitForFunction(() => window.__brawl.renderer.lobbyActor.members.length === 2
      && document.querySelector('#native-hero-background canvas')
      && [...window.__brawl.renderer.lobbyActor.members].every(member => !member.face || member.face.diagnostics.renders > 0));
    const hero = await snapshot();
    assert.deepEqual(hero.members.map(member => member.id), [skin, pet]);
    assert.equal(hero.backgroundVisible, true);
    assert.equal(hero.rightHud.current, true);
    assert.equal(hero.rightHud.legacy, false);
    assert.equal(typeof hero.rightHud.gearY, 'number');
    assert.equal(typeof hero.rightHud.starPowerY, 'number');
    assert.ok(hero.rightHud.gearY < hero.rightHud.starPowerY, 'Native buddy HUD puts gears above Star Power');
    assert.match(hero.rightHud.health, /^\d/);
    if (skin === 'ShamanPanda') assert.deepEqual(hero.titleLines, ['PANDA', 'NITA']);
    await page.screenshot({ path: new URL(skin + '-hero.png', output).pathname.replace(/^\/(\w:)/, '$1') });
    await page.locator('[data-action=select-current]').click();
    await page.waitForSelector('.native-home');
    await page.waitForFunction(() => document.querySelector('#native-hero-background')?.hidden === true);
    const returned = await snapshot();
    assert.deepEqual(returned.members.map(member => member.id), home.members.map(member => member.id));
    assert.equal(returned.backgroundVisible, false);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')));
    assert.deepEqual(saved.skinPreferences, profile.skinPreferences);
    assert.deepEqual(saved.skinPossession, profile.skinPossession);
    assert.deepEqual(errors, []);
    cases.push({ brawler, skin, pet, home, hero, returned, errors }); await page.close();
  }
  const sources = {};
  for (const name of ['main.ts', 'render/core/renderer.ts', 'render/actors/skin-actors.ts', 'render/actors/skin-actor-packages.ts', 'render/actors/models.ts', 'render/actors/native-faces.ts', 'ui/collection/hero-background-build.ts', 'ui/collection/hero-skin-title.ts', 'ui/collection/hero-right-hud-build.ts', 'ui/shell/native-assets.ts', 'ui/core/native-screens.ts', 'platform/profile/equipped-skin.ts'])
    sources[name] = createHash('sha256').update(await readFile(new URL('../src/' + name, new URL("../../", import.meta.url)))).digest('hex');
  await writeFile(new URL('verification.json', output), JSON.stringify({ status: 'passed', base, sources, cases,
    limits: ['Actual DEV application routes with explicit synthetic local inventory. Native account ownership and Android pixel parity are not inferred.'] }, null, 2));
  console.log('Paired equipped skins passed actual lobby, hero and return routes.');
} finally { await browser.close(); }
