import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROME,
  headless:true,args:['--enable-unsafe-webgpu']});
const report={rows:[],errors:[]};
try{
  const page=await browser.newPage({viewport:{width:1600,height:900},deviceScaleFactor:1.5});
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto((process.env.GAME_URL??'http://127.0.0.1:5550/')+'?sandbox&nowizard&first&nosound');
  await page.waitForFunction(()=>window.lab?.ready,null,{timeout:180000});
  await page.getByRole('button',{name:'鼠标模拟',exact:true}).click();
  assert.equal(await page.evaluate(()=>lab.gestureHand),null);
  for(const quality of ['original','auto','low']){
    await page.evaluate(q=>lab.cameraBudget.setQuality(q),quality);
    await page.waitForTimeout(1500);
    const row=await page.evaluate(async quality=>{
      let frames=0;const times=[],start=performance.now();
      const original=lab.post.render;
      lab.post.render=function(...args){times.push(performance.now());frames++;return original.apply(this,args);};
      await new Promise(r=>setTimeout(r,6000));lab.post.render=original;
      const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
      const g=lab.cameraBudget,r=lab.renderer;
      return{quality,fps:frames*1000/(performance.now()-start),p95Ms:gaps[Math.floor(gaps.length*.95)],
        displayed:lab.performance.fps,level:g.level,limits:g.limits,pixelRatio:r.getPixelRatio(),msaa:lab.post.samples,
        handAllocated:lab.gestureHand!==null,frameCount:frames};
    },quality);
    report.rows.push(row);
  }
  assert.ok(report.rows.every(r=>!r.handAllocated));
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>/gesture-hand-.*\.js|\.(wasm|task)(\?|$)/.test(r.name))),false);
  await page.getByRole('button',{name:'收起手势面板'}).click();
  assert.equal(await page.locator('#performance-hud').isVisible(),true);
  await page.screenshot({path:'shots/performance-hud.png'});
  report.success=report.errors.length===0;
}catch(e){report.failure=e.stack;process.exitCode=1;}
finally{await browser.close();await fs.writeFile('shots/runtime-perf.json',JSON.stringify(report,null,2));}
console.log(JSON.stringify(report,null,2));
