import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG={url:process.env.BRAWL_URL??'http://127.0.0.1:5173',output:'test-results/movement-charge',timeout:60000,clickHoldMs:100};
const SOURCE=JSON.parse(await readFile('src/game/combat/movement-charge-values.json','utf8'));
const report={status:'running',checks:[],errors:[],failures:[],scope:'Real local match simulation and original Super control. Native Android comparison and full native movement integration unrun.'};
await mkdir(CONFIG.output,{recursive:true});const browser=await chromium.launch({headless:true});
try{
  for(const id of ['max','bolt','shelly']){
    const context=await browser.newContext({viewport:{width:1280,height:720}});
    await context.addInitScript(id=>localStorage.setItem('brawlstars.dev.profile.v1',JSON.stringify({version:1,selected:id,mode:'GemGrab',name:'Movement test'})),id);
    const page=await context.newPage();page.setDefaultTimeout(CONFIG.timeout);
    page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.status()>=400)report.failures.push(`${r.status()} ${r.url()}`);});
    await page.goto(CONFIG.url);await page.waitForSelector('.native-home');await page.locator('[data-action=play]').click();await page.waitForSelector('.match-screen');
    const actual=await page.evaluate(id=>{
      const {match:m}=window.__brawl;window.__moveStep=m.step.bind(m);m.step=(_dt,input)=>{if(input?.super)window.__moveSuperInput=structuredClone(input);};
      if(m.player.brawler.id!==id)throw new Error('Actual selected brawler mismatch');
      for(const row of m.grid.cells)row.fill('.');m.grid.revision++;m.bullets.length=m.events.length=m.pickups.length=0;
      for(const f of m.fighters)Object.assign(f,{cooldown:9999,nextThink:Infinity,path:[],target:null,hp:1e6,maxHp:1e6,shield:0});
      const start={x:m.player.x,y:m.player.y,charge:m.player.superCharge};
      const input={move:{x:0,y:1},aim:null,shoot:false,super:false,auto:false};
      for(let i=0;i<60;i++)window.__moveStep(1/60,input);
      const moving=m.player.superCharge;for(let i=0;i<60;i++)window.__moveStep(1/60);
      return {id,start,moving,idle:m.player.superCharge,unresolved:[...m.unresolvedEffects]};
    },id);
    assert.equal(actual.start.charge,0);assert.equal(actual.moving>0,id!=='shelly');assert.equal(actual.idle,actual.moving);
    await page.waitForFunction(()=>document.querySelector('[data-control=super]')?.dataset.nativeState==='not_ready');
    actual.partialControl=await page.locator('[data-control=super]').evaluate(e=>({frame:Number(e.dataset.chargeFrame),state:e.dataset.nativeState,disabled:e.disabled}));
    assert.equal(actual.partialControl.state,'not_ready');assert.equal(actual.partialControl.disabled,true);
    if(id!=='shelly'){
      actual.full=await page.evaluate(source=>{
        const {match:m}=window.__brawl,input={move:{x:1,y:0},aim:null,shoot:false,super:false,auto:false};
        const binding=source.bindings[m.player.brawler.id],limit=Math.ceil(source.chargeCapacity*binding.distanceUnits/Number(m.player.brawler.character.Speed)*60)+120;
        for(let i=0;i<limit&&m.player.superCharge<1;i++){input.move.x=Math.floor(i/60)%2===0?1:-1;window.__moveStep(1/60,input);}
        return {charge:m.player.superCharge,result:m.result,unresolved:[...m.unresolvedEffects]};
      },SOURCE);
      assert.equal(actual.full.charge,1);assert.equal(actual.full.result,null);
      await page.waitForFunction(()=>document.querySelector('[data-control=super]')?.dataset.nativeState==='ready');
      actual.readyControl=await page.locator('[data-control=super]').evaluate(e=>({state:e.dataset.nativeState,disabled:e.disabled}));assert.equal(actual.readyControl.disabled,false);
      await page.screenshot({path:`${CONFIG.output}/${id}-ready.png`});
      await page.evaluate(()=>{const m=window.__brawl.match;m.player.cooldown=0;m.player.burst=null;m.player.dash=null;delete window.__moveSuperInput;});
      await page.keyboard.press('KeyE');
      await page.mouse.click(640,250,{delay:CONFIG.clickHoldMs});
      await page.waitForFunction(()=>!!window.__moveSuperInput);
      actual.afterUse=await page.evaluate(()=>{window.__moveStep(1/60,window.__moveSuperInput);const m=window.__brawl.match;return{charge:m.player.superCharge,unresolved:[...m.unresolvedSkills],skill:m.player.brawler.super.Name,behavior:m.player.brawler.super.BehaviorType};});
      assert.equal(actual.afterUse.charge,0);assert.ok(!actual.afterUse.unresolved.includes(actual.afterUse.skill));
    }
    assert.ok(!actual.unresolved.some(s=>s.startsWith('movement-charge:')));
    report.checks.push(actual);console.log(`PASS ${id}: movement/idle/source Super control${id==='shelly'?' negative control':'/full charge from walking'}`);await context.close();
  }
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failures,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);throw error;}
finally{await writeFile(`${CONFIG.output}/report.json`,JSON.stringify(report,null,2));await browser.close();}
