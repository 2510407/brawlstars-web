import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const base=process.env.BRAWL_URL??'http://127.0.0.1:5173';
const output=process.env.BRAWL_OUTPUT??'../test-results/lobby-background-gpu';await mkdir(output,{recursive:true});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const report={status:'running',url:base,scope:'Isolated DEV-module rendering and real WebGL lifecycle; application activation and compiled-bundle checks are separate.',errors:[],console:[]};
const prototype=await readFile('../research/native/lobby-background-runtime/webgl-prototype/stage.mjs','utf8');
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--use-angle=default']});
try{
  const page=await browser.newPage({viewport:{width:1600,height:900}});page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',message=>{if(['warning','error'].includes(message.type()))report.console.push({type:message.type(),text:message.text()});});
  await page.route(`${base}/__gpu-fixture`,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body style="margin:0"></body></html>'}));
  await page.goto(`${base}/__gpu-fixture`);
  await page.addScriptTag({type:'module',content:prototype+'\nwindow.BackgroundStageTrial=BackgroundStageTrial;'});
  await page.waitForFunction(()=>!!window.BackgroundStageTrial);
  report.rendering=await page.evaluate(async()=>{
    const {NativeBackgroundStage}=await import('/src/ui/core/native-background-stage.ts');
    const {LobbyBackgroundCanvas}=await import('/src/ui/lobby/lobby-background-canvas.ts');
    const data=await(await fetch('/assets/native/background_thunderfrogs/ui.json')).json();
    const bitmap=await createImageBitmap(await(await fetch(data.textures[0].path)).blob(),{premultiplyAlpha:'none',colorSpaceConversion:'none'});
    const referenceCanvas=document.createElement('canvas'),canvas=document.createElement('canvas');
    for(const c of [referenceCanvas,canvas]){c.width=1600;c.height=900;}
    const reference=new window.BackgroundStageTrial(referenceCanvas,data,bitmap);
    const native=new NativeBackgroundStage(canvas,data,'bgr_thunderfrogs',new Map([[0,bitmap]]));
    const gl=canvas.getContext('webgl2'),samples=[];
    const read=target=>{const context=target.getContext('webgl2'),bytes=new Uint8Array(target.width*target.height*4);context.readPixels(0,0,target.width,target.height,context.RGBA,context.UNSIGNED_BYTE,bytes);return bytes;};
    const compare=(a,b)=>{let changed=0,max=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i]){changed++;max=Math.max(max,Math.abs(a[i]-b[i]));}return{changedChannels:changed,maxByteError:max};};
    const sample=time=>{
      const scale=Math.max(canvas.width/1024,canvas.height/576);
      reference.draw(time,true);native.render(time,[scale,0,0,scale,canvas.width/2,canvas.height/2]);
      const comparison=compare(read(referenceCanvas),read(canvas));
      samples.push({time,width:canvas.width,height:canvas.height,...comparison});
    };
    for(const time of [0,1/60,1,3.5,7.99,8,8.1,8.6,9,10,13.99,14,23.3])sample(time);
    referenceCanvas.width=canvas.width=320;referenceCanvas.height=canvas.height=180;
    for(let tick=0;tick<840;tick++)sample((tick+.25)/60);
    const renderError=gl.getError();native.dispose();native.dispose();reference.dispose();bitmap.close();

    const originalBitmap=window.createImageBitmap,owned=[];
    window.createImageBitmap=async(...args)=>{const b=await originalBitmap(...args);owned.push(b);return b;};
    const host=document.createElement('div');host.style='position:fixed;inset:0';document.body.append(host);
    const failures=[];const owner=await LobbyBackgroundCanvas.create(host,data,'bgr_thunderfrogs',error=>failures.push(error.message));
    const actualCanvas=host.querySelector('canvas'),actualGL=actualCanvas.getContext('webgl2');
    const sourceBitmap=await originalBitmap(await(await fetch(data.textures[0].path)).blob(),{premultiplyAlpha:'none',colorSpaceConversion:'none'});
    const expectedCanvas=document.createElement('canvas');expectedCanvas.width=1600;expectedCanvas.height=900;
    const expected=new window.BackgroundStageTrial(expectedCanvas,data,sourceBitmap);sourceBitmap.close();
    let draws=0;const originalDraw=actualGL.drawArrays.bind(actualGL);actualGL.drawArrays=(...args)=>{draws++;return originalDraw(...args);};
    const check=time=>{expected.draw(time,true);const result=compare(read(expectedCanvas),read(actualCanvas));if(result.changedChannels)throw Error('Lifecycle pixels differ at '+time+': '+JSON.stringify(result));};
    check(0);
    owner.update(0,true,false,false);owner.update(1000,false,false,false);owner.update(1100,false,false,false);check(.1);
    const beforeCover=draws;owner.update(1200,false,true,false);const coveredDraws=draws-beforeCover;check(.1);
    owner.update(1300,false,false,false);check(.3);
    owner.update(1400,true,false,false);owner.update(2000,true,false,false);owner.update(2100,false,false,false);check(.3);
    owner.update(2200,false,false,false);check(.4);
    owner.update(2300,false,false,true);check(0);const beforeReduced=draws;owner.update(2400,false,false,true);const reducedDraws=draws-beforeReduced;
    owner.update(2500,false,false,false);check(.4);
    const extension=actualGL.getExtension('WEBGL_lose_context');if(!extension)throw Error('Context-loss fixture unavailable');
    const waitEvent=name=>Promise.race([new Promise(resolve=>actualCanvas.addEventListener(name,resolve,{once:true})),new Promise((_,reject)=>setTimeout(()=>reject(Error('Missing '+name)),10000))]);
    const lost=waitEvent('webglcontextlost');extension.loseContext();
    owner.update(2500,false,false,false);
    if(failures.length)throw Error('Driver loss before event dispatch became a fatal draw error');
    await lost;
    owner.update(2600,false,false,false);
    await new Promise(resolve=>setTimeout(resolve,100));
    const restored=waitEvent('webglcontextrestored');extension.restoreContext();await restored;
    owner.update(2700,false,false,false);check(.4);
    const afterRestore=actualGL.getError();owner.dispose();owner.dispose();const afterDispose=draws;owner.update(2800,false,false,false);
    expected.dispose();window.createImageBitmap=originalBitmap;
    window.__gpuFixture={data,LobbyBackgroundCanvas};
    return{samples,renderError,lifecycle:{coveredDraws,reducedDraws,contextRestored:true,afterRestore,disposedCanvasDetached:!actualCanvas.isConnected,disposedUpdateDraws:draws-afterDispose,decodedBitmaps:owned.length,allOwnedBitmapsClosed:owned.every(bitmap=>bitmap.width===0&&bitmap.height===0),failures}};
  });
  await page.setViewportSize({width:997,height:613});
  report.resize=await page.evaluate(async()=>{
    const {data,LobbyBackgroundCanvas}=window.__gpuFixture;
    const {NativeBackgroundStage}=await import('/src/ui/core/native-background-stage.ts');
    const {nativeViewport}=await import('/src/ui/core/native-viewport.ts');
    const originalDpr=Object.getOwnPropertyDescriptor(window,'devicePixelRatio');
    Object.defineProperty(window,'devicePixelRatio',{configurable:true,value:3});
    const host=document.createElement('div');host.style='position:fixed;inset:0';document.body.append(host);
    const failures=[];const owner=await LobbyBackgroundCanvas.create(host,data,'bgr_thunderfrogs',error=>failures.push(error.message));
    const canvas=host.querySelector('canvas');const gl=canvas.getContext('webgl2');
    const bitmap=await createImageBitmap(await(await fetch(data.textures[0].path)).blob(),{premultiplyAlpha:'none',colorSpaceConversion:'none'});
    const referenceCanvas=document.createElement('canvas');
    const reference=new NativeBackgroundStage(referenceCanvas,data,'bgr_thunderfrogs',new Map([[0,bitmap]]));bitmap.close();
    const read=target=>{const context=target.getContext('webgl2'),bytes=new Uint8Array(target.width*target.height*4);context.readPixels(0,0,target.width,target.height,context.RGBA,context.UNSIGNED_BYTE,bytes);return bytes;};
    const compare=(a,b)=>{let changed=0,max=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i]){changed++;max=Math.max(max,Math.abs(a[i]-b[i]));}return{changedChannels:changed,maxByteError:max};};
    const verify=(label)=>{
      const width=innerWidth,height=innerHeight,ratio=Math.min(devicePixelRatio||1,2);
      const expectedWidth=Math.max(1,Math.round(width*ratio)),expectedHeight=Math.max(1,Math.round(height*ratio));
      owner.update(0,true,false,false);
      if(canvas.width!==expectedWidth||canvas.height!==expectedHeight)throw Error(`${label}: backing dimensions ${canvas.width}x${canvas.height}; expected ${expectedWidth}x${expectedHeight} (DPR ${devicePixelRatio}, cap 2)`);
      const view=nativeViewport(width,height),scale=view.scale*ratio,cover=Math.max(view.width/1024,view.height/576);
      referenceCanvas.width=expectedWidth;referenceCanvas.height=expectedHeight;
      reference.render(0,[scale*cover,0,0,scale*cover,view.width/2*scale,view.height/2*scale]);
      const result=compare(read(referenceCanvas),read(canvas));
      if(result.changedChannels)throw Error(`${label}: resized pixels differ at phase 0: ${JSON.stringify(result)}`);
      return{width,height,dpr:devicePixelRatio,dprCap:ratio,canvasWidth:canvas.width,canvasHeight:canvas.height,rootMatrix:[scale*cover,0,0,scale*cover,view.width/2*scale,view.height/2*scale],...result};
    };
    const first=verify('initial resize viewport');
    window.__gpuResizeTrial={verify,cleanup:()=>{reference.dispose();owner.dispose();host.remove();if(originalDpr)Object.defineProperty(window,'devicePixelRatio',originalDpr);else delete window.devicePixelRatio;}};
    return{initial:first,failures};
  });
  await page.setViewportSize({width:1111,height:701});
  report.resize.resized=await page.evaluate(()=>{const result=window.__gpuResizeTrial.verify('changed resize viewport');window.__gpuResizeTrial.cleanup();delete window.__gpuResizeTrial;return result;});
  assert.deepEqual(report.resize.failures,[]);assert.equal(report.resize.initial.dprCap,2);assert.equal(report.resize.resized.dprCap,2);
  assert.equal(report.resize.initial.changedChannels,0);assert.equal(report.resize.resized.changedChannels,0);
  report.permanentFailure=await page.evaluate(async()=>{
    const {data,LobbyBackgroundCanvas}=window.__gpuFixture,host=document.createElement('div');document.body.append(host);
    const original=window.createImageBitmap,owned=[],failures=[];
    window.createImageBitmap=async(...args)=>{const image=await original(...args);owned.push(image);return image;};
    try{
      const owner=await LobbyBackgroundCanvas.create(host,data,'bgr_thunderfrogs',error=>failures.push(error.message));
      owner.update(NaN,false,false,false);owner.update(NaN,false,false,false);
      const closedBeforeDispose=owned.length>0&&owned.every(image=>image.width===0&&image.height===0);
      owner.dispose();return{closedBeforeDispose,failures:failures.length};
    }finally{window.createImageBitmap=original;host.remove();}
  });
  assert.equal(report.permanentFailure.closedBeforeDispose,true);assert.equal(report.permanentFailure.failures,1);
  assert.equal(report.rendering.samples.length,853);
  assert.ok(report.rendering.samples.every(s=>s.changedChannels===0));assert.equal(report.rendering.renderError,0);
  const life=report.rendering.lifecycle;assert.equal(life.coveredDraws,0);assert.equal(life.reducedDraws,0);assert.equal(life.afterRestore,0);
  assert.equal(life.disposedCanvasDetached,true);assert.equal(life.disposedUpdateDraws,0);assert.equal(life.allOwnedBitmapsClosed,true);assert.deepEqual(life.failures,[]);
  report.acquisition=[];
  for(const fault of ['http','hash']){
    await page.route('**/assets/native/background_thunderfrogs/atlas-0.webp',route=>fault==='http'?route.fulfill({status:503,body:'injected texture failure'}):route.fulfill({status:200,contentType:'image/webp',body:'injected corrupt texture'}));
    const result=await page.evaluate(async()=>{
      const {data,LobbyBackgroundCanvas}=window.__gpuFixture,host=document.createElement('div');host.textContent='retained';document.body.append(host);
      let rejected=false,cause='';try{await LobbyBackgroundCanvas.create(host,data,'bgr_thunderfrogs',()=>{});}catch(error){rejected=true;cause=error.cause?.message??error.message;}
      const preserved=host.textContent==='retained'&&!host.querySelector('canvas');host.remove();return{rejected,preserved,cause};
    });
    assert.equal(result.rejected,true);assert.equal(result.preserved,true);await page.unroute('**/assets/native/background_thunderfrogs/atlas-0.webp');
    const recovered=await page.evaluate(async()=>{
      const {data,LobbyBackgroundCanvas}=window.__gpuFixture,host=document.createElement('div');document.body.append(host);
      const owner=await LobbyBackgroundCanvas.create(host,data,'bgr_thunderfrogs',()=>{});const ready=!!host.querySelector('canvas');owner.dispose();host.remove();return ready;
    });assert.equal(recovered,true);report.acquisition.push({fault,...result,recovered});
  }
  report.sourceHashes=Object.fromEntries(await Promise.all(['src/ui/core/native-background-stage.ts','src/ui/lobby/lobby-background-canvas.ts','src/ui/core/native-viewport.ts','public/assets/native/background_thunderfrogs/ui.json'].map(async path=>[path,sha(await readFile(path))])));
  assert.deepEqual(report.errors,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=String(error.stack??error);process.exitCode=1;}
finally{await writeFile(`${output}/verification.json`,JSON.stringify(report,null,2)+'\n');await browser.close();console.log(JSON.stringify({status:report.status,failure:report.failure,samples:report.rendering?.samples.length,lifecycle:report.rendering?.lifecycle,acquisition:report.acquisition}));}
