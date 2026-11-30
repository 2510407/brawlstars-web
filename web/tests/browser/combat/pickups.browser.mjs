import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/pickups', timeout: 60000 };
const manifest = JSON.parse(await readFile(new URL('../../../public/assets/pickups/manifest.json', import.meta.url), 'utf8'));
const report = { build: manifest.build, checks: [], errors: [], failures: [], injected: [], nativeAndroidComparison: 'unrun' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;
try {
  for (const [kind, mode] of [['gem', 'GemGrab'], ['power', 'Showdown']]) {
    page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); page.setDefaultTimeout(CONFIG.timeout);
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && /WebGL|shader|THREE/.test(m.text())) report.errors.push(m.text()); });
    page.on('response', r => { if (r.status() >= 400 && !(r.status() === 503 && r.url().includes('/assets/pickups/graphs/'))) report.failures.push(`${r.status()} ${r.url()}`); });
    await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
    await page.evaluate(mode => {
      const { store, ui } = window.__brawl;
      store.value.mode = mode; store.value.arena = ui.data.maps.find(m => m.GameModeVariation === mode).Name;
    }, mode);
    const graphPath = Object.values(manifest.graphs)[0].path;
    if (kind === 'gem') {
      await page.route('**' + graphPath, route => route.fulfill({ status: 503, body: 'Injected graph failure' }), { times: 1 });
      await page.locator('[data-action=play]').click(); await page.waitForSelector('dialog[open]');
      assert.match(await page.locator('dialog[open]').textContent(), /COULD NOT LOAD/);
      assert.equal(await page.evaluate(()=>window.__brawl.match),null);
      report.injected.push('Pickup graph HTTP 503 prevented match entry');
      await page.locator('dialog[open] [data-action=close]').first().click();
      let release; const gate = new Promise(resolve=>{ release=resolve; });
      await page.route('**' + graphPath, async route=>{ await gate; await route.continue(); }, { times: 1 });
      await page.locator('[data-action=play]').click(); await page.waitForSelector('.asset-loading');
      await page.locator('[data-action=cancel-load]').click(); release();
      await page.waitForFunction(()=>window.__brawl.renderer.pickupGraphics.diagnostics.prepared.includes('gem'));
      assert.equal(await page.evaluate(()=>window.__brawl.match),null);
      report.checks.push('Cancelled acquisition never commits a match; valid resources remain reusable');
    } else {
      const model = Object.values(manifest.models)[0].model;
      await page.route('**'+model, async route=>{ const response=await route.fetch(); const body=await response.body(); body[body.length-1]^=1; await route.fulfill({response,body}); }, {times:1});
      await page.locator('[data-action=play]').click(); await page.waitForSelector('dialog[open]');
      assert.match(await page.locator('dialog[open]').textContent(),/identity changed/);
      assert.equal(await page.evaluate(()=>window.__brawl.match),null);
      report.injected.push('Changed model SHA-256 prevented match entry before parsing');
      await page.locator('dialog[open] [data-action=close]').first().click();
    }
    await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
    const fixture = await page.evaluate(kind=>{
      const {match:m,renderer:r}=window.__brawl;
      m.time=5; m.presentationTime=5; m.step=()=>{}; m.pickups.length=0; m.events.length=0;
      r.effectGraphics.clear(); const sounds=[]; r.effectGraphics.setSoundHandler(name=>sounds.push(name));
      for (const f of m.fighters) { f.cooldown=9999; f.nextThink=Infinity; f.statuses=[]; }
      m.pickups.push({id:9000000,kind,amount:1,age:0,x:m.player.x+1.2,y:m.player.y-2},{id:9000001,kind,amount:1,age:.5,x:m.player.x-1.2,y:m.player.y-2});
      r.render(0,m,null,false,false);
      const inspect=()=>[...r.pickupGraphics.instances.values()].map(i=>{
        i.root.updateMatrixWorld(true);
        const matrices=[]; let nativeMaterials=0;
        i.root.traverse(n=>{ if(n.isMesh) { matrices.push(n.matrixWorld.toArray()); for(const material of Array.isArray(n.material)?n.material:[n.material]) if(material.userData.nativeActorMaterial)nativeMaterials++; } });
        return {name:i.root.name,children:i.root.children.map(n=>n.name),matrices,nativeMaterials,parts:i.displays.flatMap(d=>d.display.lastParts),time:i.mixer?.time,duration:i.duration};
      });
      const first=inspect();
      m.presentationTime+=.25; for(const p of m.pickups)p.age+=.25;
      r.render(0,m,null,false,false); const later=inspect();
      return {first,later,sounds,diagnostics:r.pickupGraphics.diagnostics,effects:r.effectGraphics.diagnostics};
    },kind);
    assert.equal(fixture.diagnostics.instances,2); assert.ok(fixture.diagnostics.parts>0);
    assert.equal(fixture.first[0].name,`source-pickup:${kind==='gem'?'Point':'BattleRoyaleBuff'}`);
    for (const actor of fixture.first) {
      assert.ok(actor.matrices.flat().every(Number.isFinite));
      assert.ok(actor.children.some(name=>name.startsWith('native-clip:')));
    }
    if (kind === 'power') {
      assert.ok(fixture.first.every(i=>i.nativeMaterials>0 && i.duration===2));
      assert.notEqual(fixture.later[0].time,fixture.later[1].time);
      assert.notDeepEqual(fixture.first[0].matrices,fixture.later[0].matrices);
    } else assert.ok(fixture.first.every(i=>i.children.includes('native-clip:blob_pickup') && i.children.includes('native-clip:pickup_glow')));
    assert.ok(fixture.effects.instances>=2); assert.deepEqual(fixture.effects.unresolved,[]);
    assert.deepEqual(fixture.sounds,['Orb_spawn','Orb_spawn']);
    report.checks.push({name:`${kind}: original geometry/materials, independent instances and source clocks`,fixture});
    await page.screenshot({path:`${CONFIG.output}/${kind}.png`});
    await page.setViewportSize({width:844,height:390}); await page.waitForTimeout(100);
    await page.screenshot({path:`${CONFIG.output}/${kind}-landscape.png`});
    const collection=await page.evaluate(()=>{
      const {match:m,renderer:r}=window.__brawl;
      m.pickups.length=1; const p=m.pickups[0]; p.age=1; p.x=m.player.x; p.y=m.player.y;
      r.render(0,m,null,false,false);
      const before={gems:m.player.gems,power:m.player.power};
      m.stepPickups(0); r.render(0,m,null,false,false);
      m.presentationTime+=10; r.render(0,m,null,false,false);
      return {before,after:{gems:m.player.gems,power:m.player.power},pickups:m.pickups.length,graphics:r.pickupGraphics.diagnostics,effects:r.effectGraphics.diagnostics};
    });
    assert.equal(collection.pickups,0); assert.equal(collection.graphics.instances,0); assert.equal(collection.effects.instances,0);
    assert.equal(collection.after[kind==='gem'?'gems':'power'],collection.before[kind==='gem'?'gems':'power']+1);
    await page.keyboard.press('Escape'); await page.locator('[data-action=exit]').click(); await page.waitForSelector('.native-home');
    assert.equal(await page.evaluate(()=>window.__brawl.renderer.pickupGraphics.diagnostics.instances),0);
    report.checks.push({name:`${kind}: collection, emitter drain, landscape resize and exit cleanup`,collection});
    const disposal=await page.evaluate(async ({mode,path})=>{
      const {PickupGraphics}=await import('/src/render/combat/pickups.ts');
      const graphics=new PickupGraphics(), original=window.fetch;
      let open, reached; const gate=new Promise(resolve=>{open=resolve;}), started=new Promise(resolve=>{reached=resolve;});
      window.fetch=async (...args)=>{ if(new URL(String(args[0]),location.href).pathname===path) {reached(); await gate;} return original(...args); };
      try {
        const pending=graphics.ensure(mode,window.__brawl.ui.data,'').then(()=>null,error=>String(error));
        await started; graphics.dispose(); open(); const error=await pending;
        await Promise.allSettled([...graphics.pending.values()]);
        return {error,diagnostics:graphics.diagnostics,materials:graphics.materials.diagnostics};
      } finally {window.fetch=original; graphics.dispose();}
    },{mode,path:kind==='gem'?graphPath:Object.values(manifest.models)[0].model});
    assert.match(disposal.error,/after disposal/);
    assert.deepEqual(disposal.diagnostics,{instances:0,models:0,graphs:0,prepared:[],parts:0});
    assert.deepEqual(disposal.materials,{actors:0,textures:0});
    report.checks.push({name:`${kind}: disposal during acquisition prevents late cache publication`,disposal});
    await page.close();
  }
  assert.deepEqual(report.errors,[]); assert.deepEqual(report.failures,[]);
  report.status='passed';
  console.log(`PASS ${report.checks.length} pickup checks; ${report.injected.length} injected failures; no unexpected browser errors/HTTP failures`);
} catch(error) {
  report.status='failed'; report.error=String(error);
  await page?.screenshot({path:`${CONFIG.output}/failure.png`}).catch(()=>{});
  throw error;
} finally {await writeFile(`${CONFIG.output}/verification.json`,JSON.stringify(report,null,2)); await browser.close();}
