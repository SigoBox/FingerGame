// Compare inference and image transfer backends while the same game keeps drawing.
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const browser=await chromium.launch({executablePath:process.env.CHROME,headless:true,args:['--enable-unsafe-webgpu']});
try {
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const photo=await fs.readFile(path.join(os.tmpdir(),'codex-mediapipe-right-hands.jpg'));
  await page.route('**/__test-hand.jpg',route=>route.fulfill({body:photo,contentType:'image/jpeg'}));
  await page.goto('http://127.0.0.1:5550/?sandbox&nowizard&first&nosound');
  await page.waitForFunction(()=>window.lab?.ready,null,{timeout:180000});
  await page.getByRole('button',{name:'鼠标模拟',exact:true}).click();
  await page.getByRole('button',{name:'关闭模拟',exact:true}).click();
  const rows=await page.evaluate(async()=>{
    const image=new Image();image.src='/__test-hand.jpg';await image.decode();const rows=[];
    for (const [delegate,kind,width] of [['CPU','bitmap',640],['CPU','pixels',320],['GPU','bitmap',320],['GPU','pixels',320]]) {
      const worker=new Worker('/hand-tracking/worker.js');
      const source=new OffscreenCanvas(width,width*3/4),ctx=source.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(image,0,0,source.width,source.height);
      try {
        await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('init timeout')),30000);worker.onmessage=({data})=>{if(data.type==='ready'){clearTimeout(t);resolve();}else if(data.type==='error'){clearTimeout(t);reject(Error(data.message));}};worker.onerror=e=>{clearTimeout(t);reject(Error(e.message));};worker.postMessage({type:'init',delegate});});
        const infer=[],round=[],copy=[];let tracked=0,start=performance.now();
        while(performance.now()-start<6000){
          const t=performance.now();let data,transfer;
          if(kind==='pixels'){const pixels=ctx.getImageData(0,0,source.width,source.height);data={pixels:pixels.data.buffer,width:source.width,height:source.height};transfer=[pixels.data.buffer];}
          else {const frame=await createImageBitmap(source);data={frame};transfer=[frame];}
          copy.push(performance.now()-t);
          const result=await new Promise((resolve,reject)=>{worker.onmessage=({data})=>data.type==='error'?reject(Error(data.message)):resolve(data);worker.postMessage({type:'frame',timestamp:t,...data},transfer);});
          round.push(performance.now()-t);infer.push(result.inferenceMs);tracked+=Boolean(result.points);
          await new Promise(r=>setTimeout(r,60));
        }
        const med=a=>a.sort((a,b)=>a-b)[Math.floor(a.length*.5)];
        rows.push({delegate,kind,width,samples:infer.length,tracked,inferenceMs:med(infer),roundTripMs:med(round),copyMs:med(copy)});
      } catch(e){rows.push({delegate,kind,width,error:e.message});}finally{worker.terminate();}
    }
    return rows;
  });
  await fs.writeFile('shots/hand-backends.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));
}finally{await browser.close();}
