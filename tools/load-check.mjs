// Deployed loading/headers/real-model check; never requests a physical camera.
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const base = process.env.GAME_URL ?? 'http://127.0.0.1:5550/';
const browser = await chromium.launch({ executablePath: process.env.CHROME,
  headless: true, args: ['--enable-unsafe-webgpu'] });
const report = { url: base, checks: [], errors: [], headers: [], timings: {} };
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', r => {
    if (/assets\/index.*\.js|\.wasm|\.task/.test(r.url())) report.headers.push({ url: r.url(), status: r.status(),
      encoding: r.headers()['content-encoding'], cache: r.headers()['cache-control'], length: r.headers()['content-length'] });
  });
  const start = Date.now();
  await page.goto(base + '?sandbox&nowizard&first&nosound', { timeout: 120000 });
  await page.waitForFunction(() => window.lab?.ready, null, { timeout: 120000 });
  report.timings.firstReadyMs = Date.now() - start;
  assert.equal(await page.evaluate(() => isSecureContext), true);
  report.checks.push('HTTPS and game engine ready');
  report.initial = await page.evaluate(() => performance.getEntriesByType('resource').map(r => ({ name: r.name, transfer: r.transferSize })));
  assert.equal(report.initial.some(r => /\.(wasm|task)(\?|$)/.test(r.name)), false);
  report.checks.push('No hand model or WASM downloaded before request');
  await page.getByRole('button', { name: '鼠标模拟', exact: true }).click();
  await page.waitForFunction(() => window.lab?.performance?.fps > 0, null, { timeout: 30000 });
  assert.equal(await page.evaluate(() => lab.gestureHand), null);
  assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some(r => /gesture-hand-.*\.js/.test(r.name))), false);
  assert.equal(await page.locator('#performance-hud').isVisible(), true);
  assert.equal(await page.evaluate(() => lab.cameraBudget.quality), 'auto');
  report.checks.push('FPS visible and simulation does not load or allocate hand mesh');
  const loadWorker = async () => page.evaluate(async () => {
    const start = performance.now(), worker = new Worker('hand-tracking/worker.js'), stages = [];
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('model load timed out')), 240000);
        worker.onerror = e => { clearTimeout(timer); reject(new Error(e.message)); };
        worker.onmessage = ({ data }) => {
          if (data.type === 'loading') stages.push(data.phase);
          if (data.type === 'error') { clearTimeout(timer); reject(new Error(data.message)); }
          if (data.type === 'ready') {
            const canvas = new OffscreenCanvas(320, 240);
            canvas.getContext('2d').fillRect(0, 0, 320, 240);
            const frame = canvas.transferToImageBitmap();
            worker.postMessage({ type: 'frame', frame, timestamp: performance.now() }, [frame]);
          }
          if (data.type === 'result') {
            clearTimeout(timer); resolve({ ms: Math.round(performance.now() - start), blankHasNoHand: data.points === null,
              stages: [...new Set(stages)] });
          }
        };
        worker.postMessage({ type: 'init' });
      });
    } finally { worker.terminate(); }
  });
  report.coldModel = await loadWorker();
  assert.equal(report.coldModel.blankHasNoHand, true);
  report.checks.push('Real deployed recognition framework/model initialized and inferred');
  report.warmModel = await loadWorker();
  assert.equal(report.warmModel.blankHasNoHand, true);
  report.checks.push('Recognition framework reopens successfully');
  assert.ok(report.headers.filter(r => /\.(wasm|task)(\?|$)/.test(r.url)).every(r => !r.encoding));
  report.checks.push('Full uncompressed model and runtime served without Content-Encoding');
  const reload = Date.now(); await page.reload();
  await page.waitForFunction(() => window.lab?.ready, null, { timeout: 120000 });
  report.timings.repeatReadyMs = Date.now() - reload;
  report.repeat = await page.evaluate(() => performance.getEntriesByType('resource').map(r => ({ name: r.name, transfer: r.transferSize })));
  assert.ok(report.repeat.filter(r => /\/assets\/index.*\.js/.test(r.name)).every(r => r.transfer === 0));
  report.checks.push('Repeat main bundle loaded from browser cache');
  await page.screenshot({ path: 'shots/production-ready.png' });
  assert.deepEqual(report.errors, []);
  report.success = true;
} catch (e) { report.failure = e.stack; process.exitCode = 1; }
finally { await fs.writeFile(process.env.REPORT_PATH ?? 'shots/production-load-report.json', JSON.stringify(report, null, 2)); await browser.close(); }
console.log(JSON.stringify(report, null, 2));
