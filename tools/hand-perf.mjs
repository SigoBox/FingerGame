// Actual model + synthetic video from Google's test photo. Does not access a physical camera.
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const browser = await chromium.launch({ executablePath: process.env.CHROME,
  headless: true, args: ['--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const photo = await fs.readFile(process.env.HAND_IMAGE ?? path.join(os.tmpdir(), 'codex-mediapipe-right-hands.jpg'));
  await page.route('**/__test-hand.jpg', route => route.fulfill({ body: photo, contentType: 'image/jpeg' }));
  await page.goto('http://127.0.0.1:5550/?sandbox&nowizard&first&nosound');
  await page.waitForFunction(()=>window.lab?.ready,null,{timeout:180000});
  await page.getByRole('button',{name:'鼠标模拟',exact:true}).click();
  const measure = async name => {
    await page.waitForTimeout(1500);
    return page.evaluate(async name => {
      const frames=[], inference=[], copy=[], latency=[]; let renders=0, lastFrame=0;
      const old=lab.post.render;lab.post.render=function(...args){renders++;return old.apply(this,args);};
      lastFrame=lab.hands.performance.frames;
      const start=performance.now();let previous=start;
      await new Promise(resolve=>{const tick=now=>{frames.push(now-previous);previous=now;
        const s=lab.hands.performance;
        if(s.frames!==lastFrame){lastFrame=s.frames;inference.push(s.inferenceMs);copy.push(s.copyMs);latency.push(s.latencyMs);}
        if(now-start<5000)requestAnimationFrame(tick);else resolve();};requestAnimationFrame(tick);});
      lab.post.render=old;
      const stat=a=>{a.sort((x,y)=>x-y);return a.length?{median:+a[Math.floor(a.length*.5)].toFixed(1),p95:+a[Math.floor(a.length*.95)].toFixed(1)}:null;};
      return {name,uiFps:+(frames.length*1000/(performance.now()-start)).toFixed(1),gameFps:+(renders*1000/(performance.now()-start)).toFixed(1),
        detectionHz:+(inference.length*1000/(performance.now()-start)).toFixed(1),frameMs:stat(frames),inferenceMs:stat(inference),copyMs:stat(copy),latencyMs:stat(latency),tracked:lab.hands.state?.tracked};
    },name);
  };
  const rows=[]; rows.push(await measure('simulation-hand-render-only'));
  await page.getByRole('button',{name:'关闭模拟',exact:true}).click();rows.push(await measure('game-only'));
  await page.evaluate(async()=>{
    const image=new Image();image.src='/__test-hand.jpg';await image.decode();
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;
    const ctx=canvas.getContext('2d');window.__blank=true;
    const draw=()=>{ctx.fillStyle='#888';ctx.fillRect(0,0,640,480);if(!window.__blank)ctx.drawImage(image,0,0,640,480);};
    draw();window.__captureTimer=setInterval(draw,50);const stream=canvas.captureStream(20);
    navigator.mediaDevices.getUserMedia=async()=>stream;
  });
  await page.getByRole('button',{name:'启用摄像头',exact:true}).click();
  await page.waitForFunction(()=>lab.hands.mode==='camera',null,{timeout:60000});
  rows.push(await measure('game-plus-blank-video-detection'));
  await page.evaluate(()=>window.__blank=false);
  rows.push(await measure('game-plus-real-hand-photo-tracking'));
  await page.locator('.hand-settings summary').click();
  await page.getByRole('combobox',{name:'玩家手模型',exact:true}).selectOption('off');
  rows.push(await measure('game-plus-real-tracking-without-hand-mesh'));
  await page.getByRole('combobox',{name:'玩家手模型',exact:true}).selectOption('on');
  await page.locator('.hand-settings summary').click();
  await page.keyboard.press('p');rows.push(await measure('paused-plus-real-hand-photo-tracking'));
  await page.keyboard.press('p');
  await page.getByRole('button',{name:'关闭摄像头',exact:true}).click();
  await page.evaluate(()=>clearInterval(window.__captureTimer));
  await fs.writeFile(`shots/hand-perf-${process.env.PERF_LABEL??'before'}.json`,JSON.stringify(rows,null,2));
  console.log(JSON.stringify(rows,null,2));
} finally {await browser.close();}
