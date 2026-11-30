import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch(), page = await browser.newPage();
try {
  await page.route(base + '/__face-mask', route => route.fulfill({ contentType: 'text/html', body: '<body>' }));
  await page.goto(base + '/__face-mask');
  const result = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { CombatGraphLibrary } = await import('/src/render/combat/combat-clip.ts');
    const { NativeFaceInstance, prepareFaceGraph } = await import('/src/render/actors/native-faces.ts');
    const rect = width => [{ texture: 0, vertices: [[0,0,0,0],[width,0,1,0],[0,-512,0,1],[width,-512,1,1]] }];
    const graph = { source:'fixture', sourceSha256:'fixture', exports:{ face:1 }, clips:{1:{ children:[10,2,11,3,12], names:[], blending:[0,0,0,0,0], frames:[[[0,0,0],[1,0,0],[2,0,0],[3,0,0],[4,0,0]]], fps:1, labels:{} }},
      shapes:{2:rect(256),3:rect(512)}, matrices:[[1,0,0,1,0,0]], colors:[[255,255,255,255,0,0,0]], modifiers:{10:38,11:39,12:40}, texts:{}, textures:[] };
    const texture = new T.DataTexture(new Uint8Array([255,0,0,255]),1,1); texture.needsUpdate=true;
    const library = new CombatGraphLibrary(prepareFaceGraph(graph),[texture],true);
    const mixer = new T.AnimationMixer(new T.Group()), action = mixer.clipAction(new T.AnimationClip('idle',1,[])); action.play();
    const instance = new NativeFaceInstance('masked-fixture', { extent:512, wholeTexture:false, scaledUpTexture:false, uvTransform:[2,2,0,-1],
      bindings:{idle:{ reference:'fixture', export:'face', freezeFrame:0, faceField:'IdleFace' }}, graph:{path:'fixture',sha256:'fixture',sourceSha256:'fixture'} }, library,
      () => ({ current:'idle',time:0,actions:new Map([['idle',action]]) }), () => {});
    const renderer = new T.WebGLRenderer({alpha:true});
    instance.render(renderer);
    const pixel = x => { const p=new Uint8Array(4); renderer.readRenderTargetPixels(instance.target,x,256,1,1,p); return [...p]; };
    const first={left:pixel(128),right:pixel(384)};
    const diagnostics=instance.diagnostics;
    const maskPixels=instance.maskPool.map(item => { const p=new Uint8Array(4); renderer.readRenderTargetPixels(item.target,128,256,1,1,p); return [...p]; });
    instance.render(renderer); const second={left:pixel(128),right:pixel(384)};
    const error=renderer.getContext().getError(); instance.dispose(); library.dispose(); texture.dispose(); renderer.dispose(); renderer.forceContextLoss();
    return {first,second,error,diagnostics,maskPixels};
  });
  console.log(JSON.stringify(result));
  assert.deepEqual(result.first,{left:[255,0,0,255],right:[0,0,0,0]});
  assert.deepEqual(result.second,result.first); assert.equal(result.error,0);
  await mkdir('test-results/native-face-mask',{recursive:true});
  await writeFile('test-results/native-face-mask/verification.json',JSON.stringify({status:'passed',...result},null,2));
  console.log(JSON.stringify(result));
} finally { await browser.close(); }
