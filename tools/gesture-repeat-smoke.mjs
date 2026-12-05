// Real controller, synthetic video/landmarks. Never opens a physical camera.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { simulatedHand, simulatedCommandHand } from '../src/gesture-state.js';

const base = process.env.GAME_URL ?? 'http://127.0.0.1:5555/';
const report = { url: base, syntheticRecognition: true, checks: [], errors: [] };
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true, args: ['--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  page.on('pageerror', error => report.errors.push(error.message));
  await page.goto(new URL('?sandbox&nowizard&first&nosound&nopad', base).href);
  await page.waitForFunction(() => window.lab?.ready, null, { timeout: 120000 });
  await page.locator('.hand-settings summary').click();
  await page.getByRole('combobox', { name: '游戏画质', exact: true }).selectOption('low');
  await page.getByRole('combobox', { name: '玩家手模型', exact: true }).selectOption('off');
  await page.evaluate(() => {
    const NativeWorker = window.Worker;
    window.__fixture = null;
    window.Worker = class {
      constructor(url, options) {
        if (!String(url).includes('hand-tracking/worker.js')) return new NativeWorker(url, options);
        this.ended = false;
      }
      postMessage(data) {
        data.frame?.close();
        setTimeout(() => {
          if (!this.ended) this.onmessage?.({ data: data.type === 'init' ? { type: 'ready' } :
            { type: 'result', points: window.__fixture, inferenceMs: 0, timestamp: data.timestamp } });
        }, 0);
      }
      terminate() { this.ended = true; }
    };
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480;
    const context = canvas.getContext('2d'); let frame = 0;
    window.__frames = setInterval(() => {
      context.fillStyle = ++frame % 2 ? '#777' : '#778'; context.fillRect(0, 0, 640, 480);
    }, 50);
    const stream = canvas.captureStream(20); window.__track = stream.getVideoTracks()[0];
    navigator.mediaDevices.getUserMedia = async () => stream;
    const originalSelect = lab.spells.select.bind(lab.spells);
    window.__selections = [];
    lab.spells.select = (...args) => {
      const result = originalSelect(...args);
      window.__selections.push({ at: performance.now(), spell: lab.spells.selected });
      return result;
    };
  });
  const feed = points => page.evaluate(points => { window.__fixture = points; }, points);
  const release = async () => { await feed(simulatedHand()); await page.waitForTimeout(650); };
  const selections = () => page.evaluate(() => window.__selections);
  await feed(simulatedHand());
  await page.getByRole('button', { name: '启用摄像头', exact: true }).click();
  await page.waitForFunction(() => lab.hands.state?.armed);
  await page.evaluate(() => { lab.spells.select(7); window.__selections = []; });
  await feed(simulatedCommandHand(3));
  await page.waitForFunction(() => window.__selections.length >= 4, null, { timeout: 10000 });
  await release();
  const held = await selections(), firstFour = held.slice(0, 4);
  assert.deepEqual(firstFour.map(event => event.spell), [8, 0, 1, 2]);
  const intervals = firstFour.slice(1).map((event, i) => +(event.at - firstFour[i].at).toFixed(1));
  assert.ok(intervals.every(ms => ms >= 990), `Repeated too quickly: ${intervals}`);
  report.intervalsMs = intervals;
  report.checks.push('held three repeatedly advances and wraps skills, with at least one second between repeats');
  const afterRelease = (await selections()).length;
  await page.waitForTimeout(1300);
  assert.equal((await selections()).length, afterRelease);
  report.checks.push('neutral hand stops repeated switching');

  await feed(simulatedCommandHand(3));
  await page.waitForFunction(count => window.__selections.length > count, afterRelease);
  await feed(null);
  await page.waitForTimeout(1300);
  const afterMissing = (await selections()).length;
  await page.waitForTimeout(1100);
  assert.equal((await selections()).length, afterMissing);
  report.checks.push('missing hand never drives a background repeat timer');

  await release(); await page.keyboard.press('p');
  assert.equal(await page.evaluate(() => lab.hands.paused), true);
  const paused = (await selections()).length;
  await feed(simulatedCommandHand(3)); await page.waitForTimeout(1700);
  assert.equal((await selections()).length, paused);
  report.checks.push('paused game does not switch skills');
  await release(); await page.keyboard.press('p');
  await page.getByRole('combobox', { name: '操作方式', exact: true }).selectOption('keyboard');
  const keyboard = (await selections()).length;
  await feed(simulatedCommandHand(3)); await page.waitForTimeout(1700);
  assert.equal((await selections()).length, keyboard);
  report.checks.push('keyboard mode does not switch skills from three');

  await release();
  await page.getByRole('combobox', { name: '操作方式', exact: true }).selectOption('gesture');
  await release(); await feed(simulatedCommandHand(4));
  await page.waitForFunction(() => lab.hands.mode === 'off');
  assert.equal(await page.evaluate(() => window.__track.readyState), 'ended');
  await page.evaluate(() => clearInterval(window.__frames));
  assert.deepEqual(report.errors, []);
  report.checks.push('camera closes cleanly and browser has no runtime errors');
  report.success = true;
} catch (error) {
  report.failure = error.stack; process.exitCode = 1;
} finally {
  await browser.close(); await fs.mkdir('shots', { recursive: true });
  await fs.writeFile(process.env.REPORT_PATH ?? 'shots/gesture-repeat-check.json', JSON.stringify(report, null, 2));
}
console.log(JSON.stringify(report, null, 2));
