import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const output=process.env.BRAWL_PROBE_OUTPUT??'test-results/lobby-background-probe';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath: process.env.BRAWL_BROWSER_EXECUTABLE,headless:true,args:['--use-angle=default']});
try {
  const page=await browser.newPage({viewport:{width:1600,height:900},reducedMotion:'reduce'});
  if(process.env.BRAWL_LOBBY_ATLAS) await page.route('**/assets/native/background_thunderfrogs/atlas-0.webp',route=>route.fulfill({path:process.env.BRAWL_LOBBY_ATLAS,contentType:'image/webp'}));
  await page.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,name:'Colt comparison',selected:'colt',mode:'GemGrab',arena:'',difficulty:'Normal',trophies:{},wins:0,played:0,sound:false,music:false,volume:.35,history:[]})));
  await page.goto('http://127.0.0.1:5174');
  await page.waitForSelector('.native-home',{timeout:60000});
  await page.waitForTimeout(5000);
  await page.screenshot({path:`${output}/colt-idle.png`});
  await page.addStyleTag({content:'#app,#game,#labels{visibility:hidden!important}body::before,body::after{content:none!important}'});
  await page.screenshot({path:`${output}/no-legacy.png`});
  const data=await page.locator('#native-background [data-native-path="bgr_thunderfrogs"]').evaluate(root=>[...root.children].map(node=>({transform:node.getAttribute('transform'),filter:node.getAttribute('filter'),blend:node.getAttribute('style'),path:node.firstElementChild?.getAttribute('data-native-path')})));
  await writeFile(`${output}/placements.json`,JSON.stringify(data,null,2));
  const shadow=await page.addStyleTag({content:'#native-background [data-native-path="bgr_thunderfrogs/@11"]{display:none}'});
  await page.screenshot({path:`${output}/no-shadow.png`});
  await shadow.evaluate(node=>node.remove());
  const glow=await page.addStyleTag({content:'#native-background [data-native-path="bgr_thunderfrogs/@1"],#native-background [data-native-path="bgr_thunderfrogs/@2"],#native-background [data-native-path="bgr_thunderfrogs/@3"],#native-background [data-native-path="bgr_thunderfrogs/@4"]{display:none}'});
  await page.screenshot({path:`${output}/no-glow.png`});
  await glow.evaluate(node=>node.remove());
} finally {await browser.close();}
