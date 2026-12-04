// Repeatable real requestAnimationFrame measurements. No camera access, one browser, one scene.
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';

const browser = await chromium.launch({ executablePath: process.env.CHROME,
  headless: true, args: ['--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.5 });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5550/?sandbox&nowizard&first&nosound', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.lab?.ready, null, { timeout: 180000 });
  await page.getByRole('button', {name:'鼠标模拟',exact:true}).click();
  await page.getByRole('button', {name:'关闭模拟',exact:true}).click();
  const result = await page.evaluate(async () => {
    const L = lab, gl = L.renderer.getContext(), extension = gl.getExtension('WEBGL_debug_renderer_info');
    const inventory = [];
    L.scene.traverse((o) => { if (o.geometry) inventory.push({ type: o.type, material: o.material?.type,
      attrs: Object.keys(o.geometry.attributes), instances: o.geometry.instanceCount, vertices: o.geometry.attributes.position?.count,
      castShadow: o.castShadow, name: o.name }); });
    const baselinePixel = L.renderer.getPixelRatio(), shadow = L.renderer.shadowMap;
    const measure = async (name) => {
      await new Promise((r) => setTimeout(r, 1200));
      const samples = [], parts = {}, restore=[];
      for(const [label,obj,key] of [['draw',L.post,'render'],['physics',L.ruin,'update'],['world',L.world,'update'],['history',L.time,'after'],['fire',L.fire,'step']]) {
        if (!obj || typeof obj[key] !== 'function') continue;
        const fn=obj[key];parts[label]=0;
        obj[key]=function(...args){const t=performance.now();const result=fn.apply(this,args);parts[label]+=performance.now()-t;return result;};
        restore.push(()=>obj[key]=fn);
      }
      await new Promise((resolve)=>{
        let previous=performance.now(),start=previous;
        const frame=(now)=>{samples.push(now-previous);previous=now;if(now-start<4000)requestAnimationFrame(frame);else resolve();};
        requestAnimationFrame(frame);
      });
      restore.forEach(fn=>fn());
      samples.sort((a,b)=>a-b);
      return { name, medianMs: +samples[Math.floor(samples.length*.5)].toFixed(2), p95Ms: +samples[Math.floor(samples.length*.95)].toFixed(2),
        avgFps: +(samples.length*1000/samples.reduce((a,b)=>a+b,0)).toFixed(1),
        partsMs:Object.fromEntries(Object.entries(parts).map(([k,v])=>[k,+(v/samples.length).toFixed(2)])) };
    };
    const rows = [];
    rows.push(await measure('baseline'));
    const restoreResize = () => { L.renderer.setPixelRatio(baselinePixel); L.renderer.setSize(innerWidth, innerHeight); L.post.resize(); };
    L.renderer.setPixelRatio(.75); L.renderer.setSize(innerWidth,innerHeight); L.post.resize();
    rows.push(await measure('render-scale-.75')); restoreResize();
    const foliage = []; L.scene.traverse((o) => { if (o.geometry?.isInstancedBufferGeometry && o.geometry.attributes.seed) {
      foliage.push([o.geometry, o.geometry.instanceCount]); o.geometry.instanceCount = Math.floor(o.geometry.instanceCount * .2);
    } });
    rows.push(await measure('foliage-20-percent')); foliage.forEach(([g,n])=>g.instanceCount=n);
    shadow.autoUpdate = false; shadow.needsUpdate = true;
    rows.push(await measure('cached-shadows')); shadow.autoUpdate = true;
    const lights=[]; L.scene.traverse((o)=>{if(o.isLight&&o.castShadow){lights.push([o,o.shadow.mapSize.x]);o.shadow.map?.dispose();o.shadow.map=null;o.shadow.mapPass?.dispose();o.shadow.mapPass=null;o.shadow.mapSize.set(1024,1024);}});
    rows.push(await measure('shadows-1024')); lights.forEach(([o,n])=>{o.shadow.map?.dispose();o.shadow.map=null;o.shadow.mapPass?.dispose();o.shadow.mapPass=null;o.shadow.mapSize.set(n,n);});
    const timeAfter=L.time.after; L.time.after=()=>{}; rows.push(await measure('without-history-recording')); L.time.after=timeAfter;
    const ruinUpdate=L.ruin?.update; if (L.ruin) { L.ruin.update=()=>{};rows.push(await measure('without-ruin-update'));L.ruin.update=ruinUpdate; }
    L.renderer.setPixelRatio(.75); L.renderer.setSize(innerWidth,innerHeight);L.post.resize();
    foliage.forEach(([g,n])=>g.instanceCount=Math.floor(n*.2)); shadow.autoUpdate=false; shadow.needsUpdate=true;
    rows.push(await measure('combined-scaled-foliage-cached-shadow'));
    return { gpu: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : 'unavailable',
      dimensions:[innerWidth,innerHeight], pixelRatio:baselinePixel, rows, inventory };
  });
  result.errors=errors;
  await fs.mkdir('shots',{recursive:true});
  await fs.writeFile(`shots/perf-${process.env.PERF_LABEL ?? 'baseline'}.json`,JSON.stringify(result,null,2));
  console.log(JSON.stringify({gpu:result.gpu,dimensions:result.dimensions,pixelRatio:result.pixelRatio,rows:result.rows,errors},null,2));
} finally { await browser.close(); }
