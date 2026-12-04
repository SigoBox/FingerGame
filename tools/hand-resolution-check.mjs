// Quality sanity check, not a live-camera accuracy benchmark. Uses Google's public test image.
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROME,headless:true});
try{
  const page=await browser.newPage();
  const photo=await fs.readFile(path.join(os.tmpdir(),'codex-mediapipe-right-hands.jpg'));
  await page.route('**/__test-hand.jpg',route=>route.fulfill({body:photo,contentType:'image/jpeg'}));
  await page.route('**/__test-harness',route=>route.fulfill({body:'<!doctype html><title>Local model test</title>',contentType:'text/html'}));
  await page.goto('http://127.0.0.1:5550/__test-harness');
  const result=await page.evaluate(async()=>{
    const image=new Image();image.src='/__test-hand.jpg';await image.decode();const rows=[];
    for(const width of [640,480,320]){
      const worker=new Worker('/hand-tracking/worker.js');
      const wait=()=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('timeout')),30000);worker.onmessage=({data})=>{clearTimeout(timer);data.type==='error'?reject(Error(data.message)):resolve(data);};worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message));};});
      try{
        const ready=wait();worker.postMessage({type:'init'});await ready;
        const source=new OffscreenCanvas(width,Math.round(width*.75)),ctx=source.getContext('2d');
        // One isolated hand, same field of view at each input resolution.
        ctx.drawImage(image,image.width*.51,0,image.width*.49,image.height,0,0,source.width,source.height);
        let points=null;const timings=[];
        for(let i=0;i<5;i++){
          const frame=source.transferToImageBitmap(),done=wait();
          worker.postMessage({type:'frame',frame,timestamp:performance.now()},[frame]);
          const r=await done;points=r.points;timings.push(r.inferenceMs);
          ctx.drawImage(image,image.width*.51,0,image.width*.49,image.height,0,0,source.width,source.height);
        }
        rows.push({width,points,inferenceMs:timings.slice(1)});
      }finally{worker.terminate();}
    }
    const reference=rows[0].points;
    return rows.map(({width,points,inferenceMs})=>({width,landmarks:points?.length??0,
      fingertipDifferenceFrom640:reference&&points?Math.hypot(reference[8].x-points[8].x,reference[8].y-points[8].y):null,
      averageInferenceMs:inferenceMs.reduce((a,b)=>a+b,0)/inferenceMs.length}));
  });
  result.forEach(row=>assert.equal(row.landmarks,21,`hand not detected at ${row.width}`));
  await fs.writeFile('shots/hand-resolution-check.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}finally{await browser.close();}
