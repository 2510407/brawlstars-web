import {chromium} from '@playwright/test';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const base=process.env.BRAWL_URL??'http://127.0.0.1:5173',out=process.env.BRAWL_OUTPUT??'test-results/agentp-pose-current';
const runner=await readFile(new URL(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
await mkdir(out,{recursive:true});const browser=await chromium.launch({headless:true});const report={base,runnerSha256:sha(runner),samples:[],errors:[]};
try{
 const page=await browser.newPage({viewport:{width:1600,height:900}});page.setDefaultTimeout(60000);page.on('pageerror',e=>report.errors.push(e.message));
 await page.addInitScript(()=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:'mr.p',music:false,sound:false,skinPreferences:{selectedSkinByBrawler:{'mr.p':'SpawnerDudeAgentP'}}})));
 await page.goto(base);await page.locator('.native-home').waitFor();await page.locator('[data-action=brawlers]').click();await page.locator('#brawler-search').fill('mr');await page.locator('[data-action=inspect-brawler][data-value="mr.p"]').click();await page.locator('.native-brawler-detail').waitFor();
 for(const wait of [0,1000,3000,5000]){
  if(wait)await page.waitForTimeout(wait);
  report.samples.push(await page.evaluate(async()=>{
   const {Box3}=await import('/node_modules/three/build/three.module.js');
   const actor=window.__brawl.renderer.lobbyActor;
   return actor.members.map(a=>{a.root.updateMatrixWorld(true);const meshes=[];a.root.traverse(m=>{if(m.isMesh){const box=new Box3().setFromObject(m,true);meshes.push({name:m.name,min:box.min.toArray(),max:box.max.toArray(),visible:m.visible});}});return {id:a.root.userData.sourceActorId,current:a.current,mixerTime:a.mixer.time,actions:[...a.actions].filter(([,x])=>x.isScheduled()).map(([name,x])=>({name,time:x.time,weight:x.getEffectiveWeight(),enabled:x.enabled,paused:x.paused,duration:x.getClip().duration})),face:a.face?{alias:a.face.alias,binding:a.face.binding,diagnostics:a.face.diagnostics}:null,meshes};});
  }));
 }
 await page.screenshot({path:out+'/hero-final.png'});report.status='observed';
}catch(e){report.status='failed';report.error=String(e.stack??e);throw e;}
finally{await browser.close();await writeFile(out+'/runner.mjs',runner);await writeFile(out+'/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
