import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {assertCompiledEntry} from '../../support/compiled-entry.mjs';
const url=process.env.BRAWL_URL??'http://127.0.0.1:5174',output='test-results/lobby-actor';
await mkdir(output,{recursive:true});
const report={status:'running',url,runnerSha256:createHash('sha256').update(await readFile('tests/browser/shell/lobby-actor.browser.mjs')).digest('hex'),cases:[],bundleChecks:[],errors:[],scope:'Actual compiled Colt rendering, source area anchor and bounded native-observation silhouette gates at three viewports; no full actor material/animation/device pixel parity claim.'};
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--use-angle=default']});
try{
  for(const viewport of [{width:1600,height:900},{width:1280,height:720},{width:844,height:390}]){
    const page=await browser.newPage({viewport});page.on('pageerror',e=>report.errors.push(e.message));
    await page.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,name:'Actor verification',selected:'colt',mode:'GemGrab',arena:'',difficulty:'Normal',trophies:{},wins:0,played:0,sound:false,music:false,volume:.35,history:[]})));
    await page.goto(url);await page.locator('.native-home').waitFor({timeout:60000});
    report.bundleChecks.push({...await assertCompiledEntry(page),viewport});
    await page.waitForTimeout(5000);
    const result=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
      const canvas=document.querySelector('#game'),gl=canvas.getContext('webgl2'),pixels=new Uint8Array(canvas.width*canvas.height*4);
      gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      let left=canvas.width,right=-1,bottom=-1,top=canvas.height;
      for(let i=3;i<pixels.length;i+=4)if(pixels[i]>16){const index=(i-3)/4,x=index%canvas.width,y=canvas.height-1-Math.floor(index/canvas.width);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
      const area=document.querySelector('.native-home [data-native-path="mainscreen_center/player_1_area/area"]'),m=area.getScreenCTM();
      resolve({bounds:[left,top,right+1,bottom+1],drawingBuffer:[canvas.width,canvas.height],area:{a:m.a,b:m.b,e:m.e,f:m.f},png:canvas.toDataURL('image/png'),glError:gl.getError()});
    })));
    assert.equal(result.glError,0);
    const [left,top,right,bottom]=result.bounds,[width,height]=result.drawingBuffer;
    assert.ok(right>left&&bottom>top,'Colt must be drawn');
    assert.ok((bottom-top)/height>.58&&(bottom-top)/height<.64,`Colt silhouette height: ${JSON.stringify(result.bounds)}`);
    assert.ok(top/height>.17&&top/height<.22);assert.ok(bottom/height>.79&&bottom/height<.82);
    assert.ok(left/width>.3&&right/width<.7);
    await writeFile(`${output}/${viewport.width}-actor.png`,Buffer.from(result.png.split(',')[1],'base64'));delete result.png;
    await page.screenshot({path:`${output}/${viewport.width}-lobby.png`});
    report.cases.push({viewport,...result});await page.close();
  }
  assert.deepEqual(report.errors,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=String(error.stack??error);process.exitCode=1;}
finally{await writeFile(`${output}/verification.json`,JSON.stringify(report,null,2)+'\n');await browser.close();console.log(JSON.stringify(report));}
