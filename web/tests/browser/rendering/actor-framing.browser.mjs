import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/actor-framing', timeout: 60000 };
const data = JSON.parse(await readFile(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const pets = JSON.parse(await readFile(new URL('../../../public/assets/presentation-actors.json', import.meta.url), 'utf8'));
const report = { status: 'running', build: data.build, checks: [], actors: [], errors: [], failures: [], injectedFailures: [], nativeAndroidComparison: 'unrun' };
const browser = await chromium.launch({ headless: true });
await mkdir(CONFIG.output, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400 && !(response.status() === 503 && response.url().endsWith('presentation_meg_pet.glb'))) report.failures.push(`${response.status()} ${response.url()}`);
  });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  let fail = true;
  await page.route('**/assets/models/presentation_meg_pet.glb', async route => {
    if (fail) { fail = false; report.injectedFailures.push('presentation_meg_pet.glb HTTP 503'); await route.fulfill({ status: 503, body: 'Injected companion failure' }); }
    else await route.continue();
  });
  await page.locator('[data-action=brawlers]').click(); await page.locator('#brawler-search').fill('meg');
  await page.locator('.native-brawler-card:not([hidden])').click(); await page.waitForSelector('.native-notice');
  assert.equal(await page.locator('.native-brawler-detail').count(), 0);
  assert.equal(await page.evaluate(() => window.__brawl.store.value.selected), 'shelly');
  await page.locator('.native-notice [data-action=close]').first().click();
  if (!await page.locator('.native-collection').count()) {
    await page.locator('[data-action=brawlers]').click(); await page.locator('#brawler-search').fill('meg');
  }
  await page.locator('.native-brawler-card:not([hidden])').click(); await page.waitForSelector('.native-brawler-detail');
  await page.locator('[data-action=select-current]').click(); await page.waitForSelector('.native-home');
  report.checks.push('Failed companion prevents partial selection; retry commits the complete pair');
  console.log('PASS companion failure and retry');

  for (const id of [...Object.keys(pets.owners), 'eve']) {
    await page.locator('[data-action=brawlers]').click(); await page.locator('#brawler-search').fill(id);
    await page.locator(`.native-brawler-card[data-value="${id}"]`).click(); await page.waitForSelector('.native-brawler-detail');
    const hero = await page.evaluate(() => {
      const actor = window.__brawl.renderer.lobbyActor;
      return actor.members.map(member => {
        member.root.updateMatrixWorld(true);
        let invalid = false;
        member.root.traverse(node => { if (!node.matrixWorld.elements.every(Number.isFinite)) invalid = true; });
        return { id: member.root.name, scale: member.root.scale.toArray(), position: member.root.position.toArray(), current: member.current, childPosition: member.root.children[0].position.toArray(), childScale: member.root.children[0].scale.toArray(), invalid,
          face: member.face?.diagnostics ?? null };
      });
    });
    assert.equal(hero.length, id === 'eve' ? 1 : 2, id);
    assert.ok(hero.every(member => [...member.scale, ...member.position].every(Number.isFinite)), id);
    assert.ok(hero.every(member => !member.invalid), `${id}: invalid posed world matrix`);
    if (pets.owners[id]) assert.equal(hero[1].id, pets.owners[id]);
    if (pets.actors[pets.owners[id]]?.face) assert.ok(hero[1].face?.meshes > 0, `${id}: missing native companion facial stencil`);
    assert.ok(hero.every(member => member.childScale.every(value => value === 1)), `${id}: source geometry must not be normalized`);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${CONFIG.output}/${id}-hero.png` });
    await page.locator('[data-action=select-current]').click(); await page.waitForSelector('.native-home');
    const home = await page.evaluate(() => window.__brawl.renderer.lobbyActor.members.map(member => ({ id: member.root.name, current: member.current })));
    const brawler = data.roster.find(b => b.id === id);
    assert.equal(home.length, brawler.character.AlwaysShowWithPet === 'true' ? 2 : 1, id);
    if (home.length === 2) await page.screenshot({ path: `${CONFIG.output}/${id}-home.png` });
    report.actors.push({ id, hero, home });
    console.log(`PASS ${id}: hero and home composition`);
  }
  report.checks.push('Ten source companions appear in hero detail; only AlwaysShowWithPet pairs appear at home; Eve keeps the source mesh transform');

  const sequence = await page.evaluate(async () => {
    const data = await fetch('/assets/game-data.json').then(r => r.json());
    const { library } = window.__brawl;
    const result = [];
    for (const id of ['jessie', 'nita', 'twins', 'kaze']) {
      await library.ensure([id]);
      const actor = library.presentation(id, 'result'); actor.sequence('win');
      const durations = actor.members.map(member => member.actions.get('win')?.getClip().duration ?? 0);
      actor.update(Math.max(...durations) + 0.1);
      result.push({ id, members: actor.members.map(member => ({ current: member.current, expected: member.actions.has('winLoop') ? 'winLoop' : 'idle', time: member.mixer.time })) });
      actor.stop();
      const times = actor.members.map(member => [...new Set(member.actions.values())].every(action => !action.isRunning()));
      result.at(-1).stopped = times;
    }
    return result;
  });
  for (const actor of sequence) { assert.ok(actor.members.every(member => member.current === member.expected), actor.id); assert.ok(actor.stopped.every(Boolean), actor.id); }
  report.checks.push({ name: 'Independent native win-to-loop transitions and full-pair teardown', sequence });

  await page.locator('[data-action=brawlers]').click(); await page.locator('#brawler-search').fill('nita');
  await page.locator('.native-brawler-card[data-value=nita]').click(); await page.waitForSelector('.native-brawler-detail');
  await page.locator('[data-action=select-current]').click(); await page.waitForSelector('.native-home');
  await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
  await page.evaluate(() => window.__brawl.match.finish(0, true, 1));
  await page.waitForSelector('.native-results[data-stage=team]');
  const results = await page.evaluate(() => window.__brawl.renderer.resultActors.find(actor => actor.root.name === 'nita:result').members.map(member => ({ id: member.root.name, position: member.root.position.toArray() })));
  assert.equal(results.length, 2); assert.equal(results[1].id, pets.owners.nita);
  await page.screenshot({ path: `${CONFIG.output}/nita-results.png` });
  await page.locator('[data-action=result-proceed]').click(); await page.waitForSelector('.native-results[data-stage=player]');
  assert.equal(await page.evaluate(() => window.__brawl.renderer.resultActors[0].members.length), 2);
  await page.locator('[data-action=lobby]').click(); await page.waitForSelector('.native-home');
  report.checks.push({ name: 'Induced local Nita match renders the pair in both team and personal result stages', results });

  await page.locator('[data-action=profile]').first().click(); await page.waitForSelector('.native-profile');
  await page.locator('[data-action=profile-favorite]').click(); await page.waitForSelector('.native-profile-favorites');
  await page.locator('[data-action=profile-favorite-select][data-value=nita]').click(); await page.waitForSelector('.native-profile');
  const profile = await page.evaluate(() => window.__brawl.renderer.resultActors[0].members.map(member => ({ id: member.root.name, current: member.current })));
  assert.equal(profile.length, 2); assert.ok(profile.every(member => member.current === 'lobbyLoop'));
  await page.screenshot({ path: `${CONFIG.output}/nita-profile.png` });
  report.checks.push({ name: 'Favorite card renders both Nita and Bruce using the source LobbyLoop binding', profile });
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error); throw error; }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify({ status: report.status, checks: report.checks.length, errors: report.errors, failures: report.failures })); }
