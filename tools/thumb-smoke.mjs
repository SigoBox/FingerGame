// Targeted browser regression with synthetic input; no webcam and no model download.
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

const url=process.env.GAME_URL??'http://127.0.0.1:5550/';
const report={url,checks:[],errors:[]};
const browser=await chromium.launch({executablePath:process.env.CHROME,headless:true,args:['--enable-unsafe-webgpu']});
try {
  const page=await browser.newPage({viewport:{width:1000,height:700}});
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto(url+'?sandbox&nowizard&first&nosound');
  await page.waitForFunction(()=>window.lab?.ready,null,{timeout:120000});
  await page.locator('.hand-settings summary').click();
  await page.getByRole('combobox',{name:'游戏画质',exact:true}).selectOption('low');
  await page.locator('.hand-settings summary').click();
  await page.getByRole('button',{name:'鼠标模拟',exact:true}).click();
  await page.keyboard.down('v');
  for(const [direction,x,y] of [['up',500,80],['down',500,610],['left',70,350],['right',930,350]]) {
    await page.mouse.move(x,y);
    await page.waitForFunction(d=>lab.hands.navigationMode==='thumb'&&lab.hands.lookDirection===d,direction);
    const before=await page.evaluate(()=>({yaw:lab.walker.yaw,pitch:lab.walker.pitch,selected:lab.spells.selected}));
    await page.waitForFunction(({direction,before})=>direction==='up'?lab.walker.pitch<before.pitch-.025:
      direction==='down'?lab.walker.pitch>before.pitch+.025:direction==='left'?lab.walker.yaw>before.yaw+.025:
      lab.walker.yaw<before.yaw-.025,{direction,before});
    assert.equal(await page.evaluate(()=>lab.spells.cleave.phase),'idle');
    assert.equal(await page.evaluate(()=>lab.spells.selected),before.selected);
    report.checks.push({name:`thumb-${direction}-changes-camera-not-spell`,ok:true});
  }
  await page.keyboard.up('v');
  await page.waitForFunction(()=>lab.hands.navigationMode===null);
  const stopped=await page.evaluate(()=>({yaw:lab.walker.yaw,pitch:lab.walker.pitch}));
  await page.waitForTimeout(350);
  assert.deepEqual(await page.evaluate(()=>({yaw:lab.walker.yaw,pitch:lab.walker.pitch})),stopped);
  report.checks.push({name:'release-stops-look',ok:true});
  assert.equal(await page.evaluate(()=>lab.gestureHand),null);
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>/gesture-hand-.*\.js|\.(wasm|task)(\?|$)/.test(r.name))),false);
  report.checks.push({name:'simulation-still-loads-no-hand-assets',ok:true});
  assert.deepEqual(report.errors,[]);report.success=true;
}catch(e){report.failure=e.stack;process.exitCode=1;}
finally{await browser.close();await fs.writeFile(process.env.REPORT_PATH??'shots/thumb-navigation-check.json',JSON.stringify(report,null,2));}
console.log(JSON.stringify(report,null,2));
