import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/character-compositor', timeout: 60000 };
const report = { checks: [], errors: [], consoleErrors: [], failures: [], nativeAndroidComparison: 'unrun' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') report.consoleErrors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) report.failures.push(`${r.status()} ${r.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const gpu = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { CharacterCompositor } = await import('/src/render/actors/character-compositor.ts');
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: false }); renderer.setSize(64, 64);
    const compositor = new CharacterCompositor(), target = new T.WebGLRenderTarget(64, 64);
    const scene = new T.Scene(), camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 10); camera.position.z = 2;
    const material = new T.ShaderMaterial({ blending: T.NoBlending,
      uniforms: { alpha: { value: 1 } },
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float alpha; void main() { gl_FragColor = vec4(0.25, 0.5, 0.75, alpha); }' });
    const geometry = new T.PlaneGeometry(1, 1); scene.add(new T.Mesh(geometry, material));
    const input = new Uint8Array(64 * 64 * 4), pixels = new Uint8Array(input.length), cases = [];
    const directions = [[.9238799810409546,.38268300890922546],[.38268300890922546,.9238799810409546],[-.38268300890922546,.9238799810409546],[-.9238799810409546,.38268300890922546],[-.9238799810409546,-.38268300890922546],[-.38268300890922546,-.9238799810409546],[.38268300890922546,-.9238799810409546],[.9238799810409546,-.38268300890922546]];
    const bilinearAlpha = (x, y) => {
      const x0 = Math.floor(x), y0 = Math.floor(y), dx = x - x0, dy = y - y0;
      const a = (i, j) => input[(Math.max(0, Math.min(63, j)) * 64 + Math.max(0, Math.min(63, i))) * 4 + 3] / 255;
      return a(x0,y0)*(1-dx)*(1-dy)+a(x0+1,y0)*dx*(1-dy)+a(x0,y0+1)*(1-dx)*dy+a(x0+1,y0+1)*dx*dy;
    };
    for (const opaque of [false, true]) for (const alpha of [0, .05, .1, .5, 1]) for (const radius of [0, 2, 4]) {
      material.uniforms.alpha.value = alpha; compositor.setOpaque(opaque);
      renderer.setRenderTarget(target); renderer.setClearColor(0,0); renderer.clear(); renderer.render(scene,camera);
      renderer.readRenderTargetPixels(target,0,0,64,64,input);
      renderer.clear(); compositor.render(renderer,scene,camera,radius); renderer.readRenderTargetPixels(target,0,0,64,64,pixels);
      let maxError = 0, colored = 0, worst;
      for (let y=0; y<64; y++) for (let x=0; x<64; x++) {
        const at=(y*64+x)*4, a=input[at+3]/255;
        let expected = Array.from(input.slice(at,at+4),v=>v/255);
        if (!(opaque ? a===1 : a>.1)) {
          const sum=directions.reduce((total,d)=>total+bilinearAlpha(x+d[0]*radius,y+d[1]*radius),0);
          const outAlpha=opaque ? Math.min(a+Math.min(sum,1),1) : sum>=.1 ? 1 : 0;
          expected=[input[at]/255*outAlpha,input[at+1]/255*outAlpha,input[at+2]/255*outAlpha,outAlpha];
        }
        if (pixels[at+3]) colored++;
        for (let c=0;c<4;c++) {const error=Math.abs(pixels[at+c]-Math.round(expected[c]*255)); if(error>maxError){maxError=error;worst={x,y,c,input:[...input.slice(at,at+4)],actual:[...pixels.slice(at,at+4)],expected};}}
      }
      cases.push({opaque,alpha,radius,maxError,colored,worst});
    }
    compositor.setOpaque(false); material.uniforms.alpha.value=.5;
    renderer.setClearColor(0x0000ff,1); renderer.clear(); compositor.render(renderer,scene,camera,2);
    renderer.readRenderTargetPixels(target,0,0,64,64,pixels);
    const backdrop={center:[...pixels.slice((32*64+32)*4,(32*64+32)*4+4)],outside:[...pixels.slice(0,4)],outline:[...pixels.slice((32*64+15)*4,(32*64+15)*4+4)]};
    renderer.setViewport(3,4,21,22); renderer.setScissor(5,6,19,20); renderer.setScissorTest(true); renderer.setClearColor(0x123456,.3); renderer.autoClear=false;
    const state = () => ({ viewport: renderer.getViewport(new T.Vector4()).toArray(), scissor:renderer.getScissor(new T.Vector4()).toArray(), scissorTest:renderer.getScissorTest(), alpha:renderer.getClearAlpha(), color:renderer.getClearColor(new T.Color()).getHex(), autoClear:renderer.autoClear, target:renderer.getRenderTarget()===target });
    const before=state(); compositor.render(renderer,scene,camera,2); const after=state();
    const render=renderer.render; renderer.render=()=>{throw new Error('Injected GPU draw failure');};
    let failure=''; try {compositor.render(renderer,scene,camera,2);} catch(e){failure=e.message;} renderer.render=render;
    const afterFailure=state(); let invalid=''; try {compositor.render(renderer,scene,camera,NaN);} catch(e){invalid=e.message;}
    compositor.release(); const released=compositor.diagnostics;
    renderer.setRenderTarget(null); renderer.setScissorTest(false); renderer.setViewport(0,0,80,40); renderer.setSize(80,40);
    compositor.render(renderer,scene,camera,2); const resized=compositor.diagnostics;
    compositor.dispose(); let disposed=''; try {compositor.render(renderer,scene,camera,2);} catch(e){disposed=e.message;}
    geometry.dispose(); material.dispose(); target.dispose(); renderer.dispose();
    return {cases,backdrop,before,after,afterFailure,failure,invalid,released,resized,disposed};
  });
  for (const fixture of gpu.cases) assert.ok(fixture.maxError<=2,JSON.stringify(fixture));
  assert.deepEqual(gpu.backdrop.outside,[0,0,255,255]); assert.deepEqual(gpu.backdrop.outline,[0,0,0,255]);
  assert.ok(Math.abs(gpu.backdrop.center[0]-64)<=1 && Math.abs(gpu.backdrop.center[1]-128)<=1 && gpu.backdrop.center[2]===255 && gpu.backdrop.center[3]===255);
  assert.deepEqual(gpu.before,gpu.after); assert.deepEqual(gpu.before,gpu.afterFailure);
  assert.equal(gpu.failure,'Injected GPU draw failure'); assert.match(gpu.invalid,/invalid/); assert.match(gpu.disposed,/disposed/);
  assert.equal(gpu.released.allocated,false); assert.deepEqual(gpu.resized,{allocated:true,width:80,height:40});
  report.checks.push({name:'30 GPU fixtures compared pixel by pixel with source alpha arithmetic; state restoration, injected failure, release, resize and disposal',gpu});
  await page.screenshot({path:`${CONFIG.output}/lobby.png`});
  await page.locator('[data-action=brawlers]').click(); await page.locator('.native-brawler-card').first().click(); await page.waitForSelector('.native-brawler-detail');
  await page.screenshot({path:`${CONFIG.output}/detail.png`});
  await page.setViewportSize({width:844,height:390});
  await page.waitForFunction(()=>window.__brawl.renderer.characterCompositor.diagnostics.width===844);
  await page.screenshot({path:`${CONFIG.output}/landscape.png`});
  report.checks.push({name:'Actual lobby/detail rendering and landscape target resize'});
  await page.locator('[data-action=select-current]').click();
  await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
  assert.equal(await page.evaluate(()=>window.__brawl.renderer.characterCompositor.diagnostics.allocated),false);
  await page.keyboard.press('Escape'); await page.locator('[data-action=exit]').click();
  await page.waitForSelector('.native-home');
  await page.waitForFunction(()=>window.__brawl.renderer.characterCompositor.diagnostics.allocated);
  report.checks.push({name:'Actual match entry releases the target and lobby return reacquires it'});
  assert.deepEqual(report.errors,[]); assert.deepEqual(report.consoleErrors,[]); assert.deepEqual(report.failures,[]);
  report.status='passed'; await writeFile(`${CONFIG.output}/verification.json`,JSON.stringify(report,null,2));
  console.log(`PASS ${report.checks.map(c=>c.name).join('\nPASS ')}`);
} finally {await browser.close();}
