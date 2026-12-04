// Exercise the real controller/game with synthetic landmark results. Never opens a physical webcam.
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { simulatedHand, simulatedPoseHand, simulatedThumbHand } from '../src/gesture-state.js';
import { handShape } from '../src/hand-shape.js';

const url=process.env.GAME_URL??'http://127.0.0.1:5550/';
const report={url,checks:[],errors:[],syntheticRecognition:true};
const browser=await chromium.launch({executablePath:process.env.CHROME,headless:true,args:['--enable-unsafe-webgpu']});
try {
  const page=await browser.newPage({viewport:{width:1000,height:700}});
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto(url+'?sandbox&nowizard&first&nosound');
  await page.waitForFunction(()=>window.lab?.ready,null,{timeout:120000});
  await page.locator('.hand-settings summary').click();
  await page.getByRole('combobox',{name:'游戏画质',exact:true}).selectOption('low');
  await page.getByRole('combobox',{name:'玩家手模型',exact:true}).selectOption('off');
  await page.evaluate(()=>{
    const NativeWorker=window.Worker;
    window.__fixture=null;
    window.Worker=class {
      constructor(url,options){
        if(!String(url).includes('hand-tracking/worker.js'))return new NativeWorker(url,options);
        this.ended=false;
      }
      postMessage(data){
        data.frame?.close();
        setTimeout(()=>{
          if(this.ended)return;
          this.onmessage?.({data:data.type==='init'?{type:'ready'}:
            {type:'result',points:window.__fixture,inferenceMs:0,timestamp:data.timestamp}});
        },0);
      }
      terminate(){this.ended=true;}
    };
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;
    const ctx=canvas.getContext('2d');let frame=0;
    window.__frameTimer=setInterval(()=>{ctx.fillStyle=++frame%2?'#777':'#778';ctx.fillRect(0,0,640,480);},50);
    const stream=canvas.captureStream(20);
    navigator.mediaDevices.getUserMedia=async()=>stream;
  });
  const feed=points=>page.evaluate(points=>window.__fixture=points,points);
  await feed(simulatedHand());
  await page.getByRole('button',{name:'启用摄像头',exact:true}).click();
  await page.waitForFunction(()=>lab.hands.mode==='camera'&&lab.hands.state?.armed);
  const partial=simulatedHand(0,0,true),scale=handShape(partial).scale;
  partial[4]={...partial[8],x:partial[8].x+scale*.37};
  await feed(partial);
  await page.waitForFunction(()=>lab.hands.state?.pinched&&lab.spells.cleave.phase==='draw');
  report.checks.push({name:'relaxed-037-pinch-starts-real-cast',ok:true});
  await feed(simulatedPoseHand('fist'));
  await page.waitForFunction(()=>lab.spells.cleave.phase==='idle'&&lab.hands.navigationMode==='fist');
  assert.equal(await page.evaluate(()=>lab.hands.state.pinched),false);
  report.checks.push({name:'fist-still-cancels-cast-without-firing',ok:true});
  const before=await page.evaluate(()=>({x:lab.walker.feet.x,z:lab.walker.feet.z}));
  for(let i=0;i<8;i++){await feed(simulatedPoseHand('fist',i%2?.08:-.08,0));await page.waitForTimeout(100);}
  const after=await page.evaluate(()=>({x:lab.walker.feet.x,z:lab.walker.feet.z}));
  assert.ok(Math.hypot(after.x-before.x,after.z-before.z)<.015);
  report.checks.push({name:'neutral-hand-jitter-does-not-walk',ok:true});
  await feed(simulatedPoseHand('fist',0,.5));
  await page.waitForFunction(before=>Math.hypot(lab.walker.feet.x-before.x,lab.walker.feet.z-before.z)>.06,before);
  report.checks.push({name:'deliberate-held-motion-still-walks',ok:true});
  await feed(null);
  await page.waitForFunction(()=>lab.hands.navigationMode===null);
  report.checks.push({name:'lost-hand-stops-movement-command',ok:true});
  await feed(simulatedThumbHand('up'));
  await page.waitForFunction(()=>lab.hands.lookDirection==='up');
  await feed(null);
  await page.waitForFunction(()=>lab.hands.navigationMode===null);
  report.checks.push({name:'thumb-look-and-lost-hand-stop-still-work',ok:true});
  await page.getByRole('button',{name:'关闭摄像头',exact:true}).click();
  await page.evaluate(()=>clearInterval(window.__frameTimer));
  assert.deepEqual(report.errors,[]);report.success=true;
}catch(e){report.failure=e.stack;process.exitCode=1;}
finally{await browser.close();await fs.writeFile(process.env.REPORT_PATH??'shots/gesture-tuning-check.json',JSON.stringify(report,null,2));}
console.log(JSON.stringify(report,null,2));
