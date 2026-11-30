import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
const base=process.env.BRAWL_URL??'http://localhost:5173',output='test-results/themed-loading-probe';await mkdir(output,{recursive:true});
const gpuArt=process.env.BRAWL_LOADING_GPU_ART==='1';
const progress=Number(process.env.BRAWL_LOADING_PROGRESS??40);
if(!Number.isInteger(progress)||progress<0||progress>100)throw Error('Invalid loading probe progress');
const browser=await chromium.launch({executablePath: process.env.BRAWL_BROWSER_EXECUTABLE,headless:true});
try{
  const page=await browser.newPage({viewport:{width:1600,height:900}});
  await page.route(`${base}/__loading-probe`,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><style>@font-face{font-family:Lilita;src:url(/assets/font.ttf)}body{margin:0;background:black}#scene{position:fixed;inset:0}</style><div id="scene"></div>'}));
  await page.goto(`${base}/__loading-probe`);
  const result=await page.evaluate(async({gpuArt,progress})=>{
    const {loadThemedLoading}=await import('/src/ui/loading/themed-loading.ts');
    const {nativeViewport}=await import('/src/ui/core/native-viewport.ts');
    const {native}=await loadThemedLoading('Thunderfrogs'),root='loading_screen';
    await document.fonts.load('44px Lilita');
    const view=nativeViewport(innerWidth,innerHeight),hidden=new Set();
    for(const leaf of ['supercell_id','buttons_tencent','buttons_yoozoo','icon_prc_age','logo_KR','logo_JP','logo_CNT','logo_CNS','title_CNT','title_CNS'])hidden.add(root+'/'+leaf);
    hidden.add(root+'/loading_bar/progress_bar/spinner');
    const frames=new Map([[root+'/loading_bar/progress_bar',Math.floor(progress/100*99+.5)]]),text=new Map([[root+'/loading_bar/text',`${progress}%`]]);
    if(gpuArt)hidden.add(root+'/@0');
    document.querySelector('#scene').innerHTML=native.renderViewport(view.width,view.height,[{name:root,x:Math.floor(view.width/2),y:Math.floor(view.height/2)}],{hidden,frames,text});
    if(gpuArt){
      const {NativeBackgroundStage}=await import('/src/ui/core/native-background-stage.ts'),bitmaps=new Map();
      for(const [id,texture] of Object.entries(native.data.textures))bitmaps.set(Number(id),await createImageBitmap(await(await fetch(texture.path)).blob(),{premultiplyAlpha:'none',colorSpaceConversion:'none'}));
      const canvas=document.createElement('canvas');canvas.width=innerWidth;canvas.height=innerHeight;canvas.style='position:absolute;inset:0;width:100%;height:100%';
      const svg=document.querySelector('#scene>svg');svg.style.position='relative';document.querySelector('#scene').prepend(canvas);
      const stage=new NativeBackgroundStage(canvas,native.data,native.data.clips[native.data.exports[root]].children[0],bitmaps);
      stage.render(0,[view.scale,0,0,view.scale,Math.floor(view.width/2)*view.scale,Math.floor(view.height/2)*view.scale]);
      for(const image of bitmaps.values())image.close();
    }
    await Promise.all([...document.querySelectorAll('svg image')].map(image=>new Promise((resolve,reject)=>{const i=new Image();i.onload=resolve;i.onerror=reject;i.src=image.getAttribute('href')??image.getAttribute('xlink:href');})));
    await new Promise(requestAnimationFrame);
    const bounds=path=>{const node=document.querySelector(`[data-native-path="${path}"]`),r=node?.getBoundingClientRect();return r?{x:r.x,y:r.y,width:r.width,height:r.height}:null;};
    return{view,gpuArt,progress,root:bounds(root),bar:bounds(root+'/loading_bar'),text:bounds(root+'/loading_bar/text')};
  },{gpuArt,progress});
  const suffix=gpuArt?'-gpu-art':'';
  await page.screenshot({path:`${output}/1600-loading-${progress}${suffix}.png`});await writeFile(`${output}/probe-${progress}${suffix}.json`,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{await browser.close();}
