// Exercise the actual WebGPU buildings, without a webcam or pointer lock.
// Start the built site, set CHROME to a Chromium executable, then:
// node tools/buildings-smoke.mjs --url http://127.0.0.1:5553 --out shots/buildings
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const flag = (key, fallback) => {
  const at = args.indexOf(`--${key}`);
  return at < 0 ? fallback : args[at + 1];
};
const out = resolve(flag('out', 'shots/buildings'));
const url = new URL(flag('url', 'http://127.0.0.1:5553'));
url.search = 'capture&nowizard&first&nosound&nopad&shot';
assert.ok(process.env.CHROME, 'Set CHROME to a Chromium browser executable.');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true,
  args: ['--mute-audio', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu', '--enable-unsafe-webgpu'] });
const report = { checks: [], pageErrors: [], cameraRequests: 0 };
const check = (condition, name, detail) => {
  report.checks.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}: ${JSON.stringify(detail)}`);
};
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 740 } });
  page.on('pageerror', error => report.pageErrors.push(error.message));
  await page.addInitScript(() => {
    window.__cameraRequests = 0;
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
      window.__cameraRequests++;
      throw new Error('Building tests must not request a camera.');
    };
  });
  await page.goto(url.href);
  await page.waitForFunction(() => window.lab?.ready, null, { timeout: 180000 });
  assert.ok(await page.evaluate(() => Boolean(window.lab.ruin?.structure)), 'WebGPU destruction must be available.');
  await page.addStyleTag({ content: '#performance-hud,#note,#loading,#title { display:none!important; }' });
  await page.evaluate(() => {
    const L = window.lab, R = L.ruin;
    L.cameraBudget.setQuality('low');
    window.__buildingIndices = {};
    let k = 0;
    for (const p of R.structure.pieces) if (!p.fixed || p.role === 'tree') {
      (window.__buildingIndices[p.group] ??= []).push(k++);
    }
    window.__baseline = R.memory.pos.slice();
    window.__buildingState = name => {
      const pieces = R.structure.pieces.filter(p => p.group === name);
      let moved = 0, maxMove = 0;
      for (const i of window.__buildingIndices[name] ?? []) {
        const d = Math.hypot(...[0, 1, 2].map(a => R.memory.pos[i * 3 + a] - window.__baseline[i * 3 + a]));
        maxMove = Math.max(maxMove, d); if (d > .15) moved++;
      }
      const broken = R.structure.welds.reduce((n, w, i) => n +
        ((!R.structure.joints[i] && (R.structure.pieces[w.a].group === name || R.structure.pieces[w.b].group === name)) ? 1 : 0), 0);
      return { pieces: pieces.length, moved, maxMove: +maxMove.toFixed(4), broken };
    };
    window.__advanceBuildings = async count => {
      for (let frame = 0; frame < count; frame++) {
        L.step(1 / 60);
        await new Promise(resolve => setTimeout(resolve, 8));
      }
    };
  });
  await page.evaluate(() => window.__advanceBuildings(180));
  for (const name of ['barn', 'smithy', 'clocktower', 'market']) {
    const state = await page.evaluate(name => window.__buildingState(name), name);
    check(state.pieces > 100 && state.moved === 0 && state.broken === 0, `${name} loaded and idle`, state);
  }
  const collision = await page.evaluate(() => {
    const L = window.lab;
    const probe = (x, z) => {
      const p = new L.THREE.Vector3(x, L.ground(x, z) + .15, z), before = p.clone();
      L.ruin.block(p); return +p.distanceTo(before).toFixed(4);
    };
    return { clockWall: probe(-8.4, 49), clockDoor: probe(-10, 47.4),
      marketPost: probe(.5, 41), marketAisle: probe(5, 42.5) };
  });
  check(collision.clockWall > .1 && collision.marketPost > .1, 'solid walls and posts block the player', collision);
  check(collision.clockDoor === 0 && collision.marketAisle === 0, 'doorway and market aisle are passable', collision);
  const views = [
    ['clocktower', [-19, 9, 34], [-10, 8, 49]],
    ['market', [17, 9, 40], [5, 5.5, 43]],
    ['barn', [-41, 10, 42], [-28, 6, 30]],
    ['smithy', [6, 8, 22], [15, 5.5, 32]],
    ['overview', [-23, 25, 61], [-5, 3, 34]],
  ];
  for (const [name, eye, target] of views) {
    await page.evaluate(({ eye, target }) => { window.lab.view(eye, target); window.lab.step(1 / 60); }, { eye, target });
    await page.screenshot({ path: resolve(out, `${name}.png`) });
  }
  for (const [name, x, z] of [['clocktower', -10, 49], ['market', 5, 43], ['barn', -28, 30], ['smithy', 15, 32]]) {
    const reached = await page.evaluate(({ x, z }) => {
      const L = window.lab;
      return L.ruin.blast(new L.THREE.Vector3(x, L.ground(x, z) + 2, z), 5, 3);
    }, { x, z });
    await page.evaluate(() => window.__advanceBuildings(90));
    const hit = await page.evaluate(name => window.__buildingState(name), name);
    check(reached > 0 && hit.broken > 0 && hit.moved > 0, `${name} responds to blast`, { reached, ...hit });
    if (name === 'clocktower' || name === 'market') {
      const view = views.find(v => v[0] === name);
      await page.evaluate(({ eye, target }) => { window.lab.view(eye, target); window.lab.step(1 / 60); }, { eye: view[1], target: view[2] });
      await page.screenshot({ path: resolve(out, `${name}-broken.png`) });
    }
    const stale = await page.evaluate(() => {
      const S = window.lab.ruin.structure, old = S.joints.filter(Boolean);
      const start = performance.now(); window.lab.reset();
      const resetMs = +(performance.now() - start).toFixed(1);
      const before = S.broken;
      for (const j of old) S.markBroken(j);
      return { ignored: S.broken === before, resetMs };
    });
    check(stale.ignored, `${name} reset ignores old fracture callbacks`, stale);
    const immediately = await page.evaluate(name => window.__buildingState(name), name);
    await page.evaluate(() => window.__advanceBuildings(60));
    const reset = await page.evaluate(name => window.__buildingState(name), name);
    check(reset.moved === 0 && reset.broken === 0, `${name} resets`, { immediately, ...reset });
  }
  await page.evaluate(() => window.__advanceBuildings(180));
  for (const name of ['barn', 'smithy', 'clocktower', 'market']) {
    const state = await page.evaluate(name => window.__buildingState(name), name);
    check(state.moved === 0 && state.broken === 0, `${name} stays restored`, state);
  }
  report.cameraRequests = await page.evaluate(() => window.__cameraRequests);
  check(report.cameraRequests === 0, 'camera never requested', report.cameraRequests);
  check(report.pageErrors.length === 0, 'no browser runtime errors', report.pageErrors);
} catch (error) {
  report.error = error.stack;
  process.exitCode = 1;
} finally {
  report.ok = !report.error && report.checks.length > 0 && report.checks.every(check => check.ok);
  writeFileSync(resolve(out, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
if (!report.ok) process.exitCode = 1;
console.log(report.ok ? 'All building checks passed.' : `Building checks failed. Inspect ${resolve(out, 'report.json')}`);
