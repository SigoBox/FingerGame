// Same controller as the game, synthetic video/results only; never opens a real camera.
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { simulatedHand, simulatedCommandHand, simulatedPoseHand, simulatedThumbHand } from '../src/gesture-state.js';

const base=process.env.GAME_URL??'http://127.0.0.1:5550/';
const browser=await chromium.launch({executablePath:process.env.CHROME,headless:true,args:['--enable-unsafe-webgpu']});
const report={url:base,syntheticRecognition:true,checks:[],errors:[]};
try {
  const page=await browser.newPage({viewport:{width:1000,height:700}});
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto(base+'?sandbox&nowizard&first&nosound&nopad');
  await page.waitForFunction(()=>window.lab?.ready,null,{timeout:120000});
  await page.locator('.hand-settings summary').click();
  await page.getByRole('combobox',{name:'游戏画质',exact:true}).selectOption('low');
  await page.getByRole('combobox',{name:'玩家手模型',exact:true}).selectOption('off');
  await page.evaluate(()=>{
    const NativeWorker=window.Worker;window.__fixture=null;
    window.Worker=class {
      constructor(url,options){if(!String(url).includes('hand-tracking/worker.js'))return new NativeWorker(url,options);this.ended=false;}
      postMessage(data){data.frame?.close();setTimeout(()=>{if(!this.ended)this.onmessage?.({data:data.type==='init'?{type:'ready'}:
        {type:'result',points:window.__fixture,inferenceMs:0,timestamp:data.timestamp}});},0);}
      terminate(){this.ended=true;}
    };
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;
    const ctx=canvas.getContext('2d');let n=0;
    window.__frames=setInterval(()=>{ctx.fillStyle=++n%2?'#777':'#778';ctx.fillRect(0,0,640,480);},50);
    const stream=canvas.captureStream(20);window.__track=stream.getVideoTracks()[0];
    navigator.mediaDevices.getUserMedia=async()=>stream;
  });
  const feed=points=>page.evaluate(p=>window.__fixture=p,points);
  const neutral=async()=>{await feed(simulatedHand());await page.waitForTimeout(650);};
  await feed(simulatedHand());
  await page.getByRole('button',{name:'启用摄像头',exact:true}).click();
  await page.waitForFunction(()=>lab.hands.state?.armed);
  await feed(simulatedHand(0,0,true));
  await page.waitForFunction(()=>lab.spells.cleave.phase==='draw');
  await feed(simulatedCommandHand(2));
  await page.waitForFunction(()=>lab.hands.inputMode==='keyboard');
  assert.equal(await page.evaluate(()=>lab.hands.paused),false);
  assert.equal(await page.evaluate(()=>lab.spells.cleave.phase),'idle');
  assert.equal(await page.evaluate(()=>lab.hands.active),false);
  assert.equal(await page.evaluate(()=>lab.input.lockable),true);
  assert.equal(await page.evaluate(()=>window.__track.readyState),'live');
  assert.equal(await page.evaluate(()=>lab.gestureHand),null);
  report.checks.push('2 cancels casting and enables keyboard without pausing or closing camera');
  await page.waitForTimeout(950);
  assert.equal(await page.evaluate(()=>lab.hands.inputMode),'keyboard');
  report.checks.push('holding 2 does not repeatedly toggle');
  await neutral();
  const selected=await page.evaluate(()=>lab.spells.selected);
  await feed(simulatedCommandHand(3));await page.waitForTimeout(700);
  assert.equal(await page.evaluate(()=>lab.spells.selected),selected);
  for(const p of [simulatedHand(.6,.6,true),simulatedPoseHand('fist',.6,.6),simulatedThumbHand('right')]){
    await feed(p);await page.waitForTimeout(300);
    assert.equal(await page.evaluate(()=>lab.spells.cleave.phase),'idle');
    assert.equal(await page.evaluate(()=>lab.hands.navigationMode),null);
  }
  report.checks.push('keyboard mode ignores gesture spells, navigation and 3');
  await feed(simulatedHand(0,0,true));
  await page.mouse.click(650,300);
  await page.waitForFunction(()=>document.pointerLockElement!==null);
  await page.evaluate(()=>{lab.spells.cancel();lab.step(1/60);});
  await page.mouse.down();await page.waitForTimeout(550);
  assert.equal(await page.evaluate(()=>lab.spells.cleave.phase),'aim');
  await page.mouse.up();
  await page.evaluate(()=>lab.spells.cancel());
  const before=await page.evaluate(()=>({x:lab.walker.feet.x,z:lab.walker.feet.z}));
  await page.keyboard.down('w');
  await page.waitForFunction(p=>Math.hypot(lab.walker.feet.x-p.x,lab.walker.feet.z-p.z)>.04,before);
  await page.keyboard.up('w');
  report.checks.push('native input is not cancelled by ongoing recognition');
  await neutral();await feed(simulatedCommandHand(2));
  await page.waitForFunction(()=>lab.hands.inputMode==='gesture');
  assert.equal(await page.evaluate(()=>lab.input.lockable),false);
  await page.waitForFunction(()=>document.pointerLockElement===null);
  assert.equal(await page.evaluate(()=>lab.hands.paused),false);
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(()=>lab.hands.inputMode),'gesture');
  await neutral();await page.waitForFunction(()=>lab.hands.state?.armed);
  await feed(simulatedHand(0,0,true));await page.waitForFunction(()=>lab.spells.cleave.phase==='draw');
  report.checks.push('2 returns to gesture mode and re-armed casting works');
  await page.keyboard.press('p');assert.equal(await page.evaluate(()=>lab.hands.paused),true);
  await neutral();await feed(simulatedCommandHand(2));
  await page.waitForFunction(()=>lab.hands.inputMode==='keyboard');
  assert.equal(await page.evaluate(()=>lab.hands.paused),true);
  await neutral();await feed(simulatedCommandHand(2));
  await page.waitForFunction(()=>lab.hands.inputMode==='gesture');
  assert.equal(await page.evaluate(()=>lab.hands.paused),true);
  report.checks.push('2 leaves an existing pause unchanged in both directions');
  await page.getByRole('combobox',{name:'操作方式',exact:true}).selectOption('keyboard');
  assert.equal(await page.evaluate(()=>lab.hands.inputMode),'keyboard');
  await neutral();await feed(simulatedCommandHand(4));
  await page.waitForFunction(()=>lab.hands.mode==='off');
  assert.equal(await page.evaluate(()=>window.__track.readyState),'ended');
  assert.equal(await page.getByRole('combobox',{name:'操作方式',exact:true}).isDisabled(),true);
  report.checks.push('4 fully closes camera even in keyboard mode');
  await page.evaluate(()=>clearInterval(window.__frames));
  assert.deepEqual(report.errors,[]);report.success=true;
}catch(e){report.failure=e.stack;process.exitCode=1;}
finally {await browser.close();await fs.mkdir('shots',{recursive:true});await fs.writeFile(process.env.REPORT_PATH??'shots/input-toggle-check.json',JSON.stringify(report,null,2));}
console.log(JSON.stringify(report,null,2));
