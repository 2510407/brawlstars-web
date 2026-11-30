import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const output = new URL('../../../test-results/hero-background-gpu/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const errors = [], samples = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.route(base + '/__hero-background-fixture', route => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0">' }));
  await page.goto(base + '/__hero-background-fixture');
  const blend = await page.evaluate(async () => {
    const { NativeBackgroundStage } = await import('/src/ui/core/native-background-stage.ts');
    const bitmaps = new Map();
    for (const [index, rgb] of [[0,[128,64,32]], [1,[64,96,128]], [2,[20,30,40]]]) {
      const pixels = new ImageData(new Uint8ClampedArray([...rgb,255]),1,1);
      bitmaps.set(index, await createImageBitmap(pixels, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    }
    const quad = (left, right, texture) => [{ texture, vertices: [[left,0,0,0],[left,8,0,0],[right,0,0,0],[right,8,0,0]] }];
    const clip = (children, blending) => ({ children, blending, names: children.map(String), labels: {}, fps: 60,
      scalingGrid: null, frames: [children.map((_,i) => [i,0,0])] });
    const data = { source: {}, exports: { root: 10 }, texts: {}, modifiers: {}, matrices: [[1,0,0,1,0,0]],
      colors: [[255,255,255,255,0,0,0]], textures: { 0:{},1:{},2:{} },
      shapes: { 1:quad(0,8,0), 2:quad(0,8,1), 3:quad(4,8,2) },
      clips: { 10:clip([1,11,3],[0,4,0]), 11:clip([2],[8]) } };
    const canvas = document.createElement('canvas'); canvas.width=canvas.height=8;
    const stage = new NativeBackgroundStage(canvas,data,'root',bitmaps);
    stage.render(0,[1,0,0,1,0,0]);
    const gl=canvas.getContext('webgl2'), pixels=new Uint8Array(8*8*4);
    gl.readPixels(0,0,8,8,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    const left=[...pixels.slice((4*8+2)*4,(4*8+2)*4+4)];
    const right=[...pixels.slice((4*8+6)*4,(4*8+6)*4+4)];
    const error=gl.getError(); stage.dispose(); for(const bitmap of bitmaps.values())bitmap.close();
    return { left, right, error };
  });
  assert.deepEqual(blend.left, [160,136,144,255]);
  assert.deepEqual(blend.right, [20,30,40,255]); assert.equal(blend.error,0);
  const blendModes = await page.evaluate(async () => {
    const { NativeBackgroundStage } = await import('/src/ui/core/native-background-stage.ts');
    const dst=[128,64,32,128],src=[64,96,128,128],bitmaps=new Map();
    for(const [index,rgba] of [[0,dst],[1,src]])
      bitmaps.set(index,await createImageBitmap(new ImageData(new Uint8ClampedArray(rgba),1,1),{premultiplyAlpha:'none',colorSpaceConversion:'none'}));
    const clip=(children,blending)=>({children,blending,names:children.map(String),labels:{},fps:60,scalingGrid:null,frames:[children.map((_,i)=>[i,0,0])]});
    const shape=texture=>[{texture,vertices:[[0,0,0,0],[0,8,0,0],[8,0,0,0],[8,8,0,0]]}];
    const cases=[];
    for(const [mode,parent,child] of [[0,0,0],[128,0,8],[256,0,3],[384,4,8],[512,12,0],[640,12,8],[768,12,3]]) {
      const data={source:{},exports:{root:10},texts:{},modifiers:{},matrices:[[1,0,0,1,0,0]],colors:[[255,255,255,255,0,0,0]],textures:{0:{},1:{}},shapes:{1:shape(0),2:shape(1)},clips:{10:clip([1,11],[0,parent]),11:clip([2],[child])}};
      const canvas=document.createElement('canvas');canvas.width=canvas.height=8;
      const stage=new NativeBackgroundStage(canvas,data,'root',bitmaps,{transparent:true});stage.render(0,[1,0,0,1,0,0]);
      const gl=canvas.getContext('webgl2'),actual=new Uint8Array(4);gl.readPixels(4,4,1,1,gl.RGBA,gl.UNSIGNED_BYTE,actual);
      const expected=src.map((s,i)=>{
        if(mode===128)return i===3?dst[i]:Math.min(255,s+dst[i]);
        const sourceFactor=mode===256?dst[i]/255:mode>=640?src[3]/255:1;
        const destinationFactor=mode===384?1-src[i]/255:mode===768?1:1-src[3]/255;
        return Math.round(Math.min(255,s*sourceFactor+dst[i]*destinationFactor));
      });
      cases.push({mode,parent,child,actual:[...actual],expected,error:gl.getError()});stage.dispose();
    }
    for(const bitmap of bitmaps.values())bitmap.close();return cases;
  });
  for(const sample of blendModes) { assert.equal(sample.error,0); assert.ok(sample.actual.every((value,i)=>Math.abs(value-sample.expected[i])<=1),JSON.stringify(sample)); }
  for (const skinName of [undefined, 'BullGuyFootbull']) {
    const sample = await page.evaluate(async skinName => {
      window.__heroOwner?.dispose();
      const { loadHeroBackground } = await import('/src/ui/collection/hero-background.ts');
      const { LobbyBackgroundCanvas } = await import('/src/ui/lobby/lobby-background-canvas.ts');
      const source=await loadHeroBackground(skinName);
      const host=document.createElement('div'); host.style='position:fixed;inset:0'; document.body.replaceChildren(host);
      const failures=[];
      const owner=await LobbyBackgroundCanvas.create(host,source.data,source.root,error=>failures.push(error.message),'screen-center');
      window.__heroOwner=owner;
      const canvas=host.querySelector('canvas'), gl=canvas.getContext('webgl2');
      owner.update(0,true,false,false);
      const frames=[];
      for(const time of [0,500,2000,9000,10000]) {
        owner.update(time,false,false,false);
        const pixels=new Uint8Array(canvas.width*canvas.height*4);
        gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))].map(n=>n.toString(16).padStart(2,'0')).join('');
        frames.push({ time, sha256:digest, error:gl.getError() });
      }
      return { skinName, root:source.root, width:canvas.width,height:canvas.height,frames,failures };
    }, skinName);
    assert.deepEqual(sample.failures,[]); assert.ok(sample.frames.every(frame=>frame.error===0));
    assert.ok(new Set(sample.frames.map(frame=>frame.sha256)).size>1);
    await page.screenshot({path:new URL((skinName?'superbowl':'default')+'.png',output).pathname.replace(/^\/(\w:)/,'$1')});
    samples.push(sample);
  }
  await page.evaluate(()=>window.__heroOwner.dispose()); assert.deepEqual(errors,[]);
  const sources={};
  for(const name of ['ui/collection/hero-background.ts','ui/collection/hero-background-build.ts','ui/lobby/lobby-background-canvas.ts','ui/core/native-background-stage.ts','ui/core/native-viewport.ts'])
    sources[name]=createHash('sha256').update(await readFile(new URL('../src/'+name,new URL("../../", import.meta.url)))).digest('hex');
  await writeFile(new URL('verification.json',output),JSON.stringify({status:'passed',scope:'Real GPU blend arithmetic/order and two source scene playback fixtures; Android parity separate',base,sources,blend,blendModes,samples,errors},null,2));
  console.log('Hero background: screen blend, return to normal blend and two source animated scenes passed.');
} finally { await browser.close(); }
