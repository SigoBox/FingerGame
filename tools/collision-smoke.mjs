// Actual built world + Walker. Capture mode never opens a camera or locks the mouse.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright-core';

const base = process.env.GAME_URL ?? 'http://127.0.0.1:5556/';
const report = { url: base, checks: [], errors: [] };
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  page.on('pageerror', error => report.errors.push(error.message));
  await page.addInitScript(() => {
    window.__cameraRequests = 0;
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
      window.__cameraRequests++; throw new Error('No camera in collision checks');
    };
  });
  await page.goto(new URL('?capture&nowizard&first&nosound&nopad&shot', base).href);
  await page.waitForFunction(() => window.lab?.ready, null, { timeout: 180000 });
  assert.ok(await page.evaluate(() => Boolean(lab.ruin)));
  await page.evaluate(() => lab.cameraBudget.setQuality('low'));
  const checked = await page.evaluate(() => {
    const L = lab, R = L.ruin, W = L.walker, V = L.THREE.Vector3;
    const results = [], check = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });
    const none = { move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, jump: false, jumpHeld: false, sprint: false };
    const drop = (x, z, y) => {
      W.feet.set(x, y, z); W.vel.set(0, 0, 0); W.grounded = false;
      for (let i = 0; i < 240; i++) W.update(1 / 60, none);
      return { x: W.feet.x, y: W.feet.y, z: W.feet.z, grounded: W.grounded };
    };
    window.__roofChecks = [];
    for (const group of ['cottage', 'barn', 'smithy', 'market']) {
      const tiles = R.structure.pieces.filter(p => p.group === group && ['tile', 'tile-x'].includes(p.role));
      const centerX = tiles.reduce((v, p) => v + p.pos[0], 0) / tiles.length;
      const centerY = tiles.reduce((v, p) => v + p.pos[1], 0) / tiles.length;
      const top = Math.max(...tiles.map(p => p.pos[2]));
      const roof = tiles.filter(p => p.pos[2] > top - .1).sort((a, b) =>
        Math.hypot(a.pos[0] - centerX, a.pos[1] - centerY) - Math.hypot(b.pos[0] - centerX, b.pos[1] - centerY))[0];
      const x = roof.pos[0], z = -roof.pos[1], start = roof.pos[2] + 3;
      const landed = drop(x, z, start), expected = R.walk(landed.x, landed.z, landed.y, -1000);
      check(`${group}: land on roof and remain standing`, landed.grounded && landed.y > roof.pos[2] - 1 && Math.abs(landed.y - expected) < .03, { landed, expected });
      const slopeBefore = W.feet.clone();
      const axis = Math.abs(roof.rot[0]) > .1 ? 'z' : 'x';
      W.yaw = axis === 'z' ? 0 : Math.PI / 2;
      for (let i = 0; i < 20; i++) W.update(1 / 60, { ...none, move: { x: 0, y: 1 } });
      const supported = R.walk(W.feet.x, W.feet.z, W.feet.y, -1000);
      check(`${group}: movement follows roof instead of passing through`, W.feet.distanceTo(slopeBefore) > .05 && Math.abs(W.feet.y - supported) < .08,
        { at: W.feet.toArray(), supported });
      window.__roofChecks.push({ group, x, z, y: landed.y });
    }
    const bales = R.structure.pieces.filter(p => p.role === 'hay');
    const topHay = bales.reduce((a, b) => a.pos[2] > b.pos[2] ? a : b);
    const x = topHay.pos[0], z = -topHay.pos[1];
    const hayTop = topHay.pos[2] + topHay.size[2] / 2, hayBase = Math.min(...bales.map(p => p.pos[2] - p.size[2] / 2));
    const onHay = drop(x, z, hayTop + 3);
    check('haystack: land and stand on top', onHay.grounded && Math.abs(onHay.y - hayTop) < .02, { onHay, hayTop });
    const minX = Math.min(...bales.map(p => p.pos[0] - p.size[0] / 2));
    W.feet.set(minX - 1, L.world.walk(minX - 1, z, hayBase), z); W.vel.set(0, 0, 0); W.grounded = true;
    W.shove(5, 0);
    check('haystack: horizontal dash cannot pass through', W.feet.x < minX - .28, { x: W.feet.x, minX });
    const roof = window.__roofChecks.find(p => p.group === 'market');
    const below = new V(roof.x, L.ground(roof.x, roof.z) + .15, roof.z);
    const before = below.clone(), wanted = below.clone().setY(roof.y + 3);
    const hit = R.block(wanted, before);
    check('roof: upward dash hits underside', hit.ceiling && wanted.y < roof.y - 1, { at: wanted.toArray(), roofY: roof.y });
    const free = new V(5, L.ground(5, 42.5) + .15, 42.5), unchanged = free.clone();
    R.block(free);
    check('market aisle remains open', free.distanceTo(unchanged) < .01, free.toArray());
    const door = new V(-10, L.ground(-10, 47.4) + .15, 47.4), doorBefore = door.clone(); R.block(door);
    check('clocktower doorway remains open', door.distanceTo(doorBefore) < .01, door.toArray());
    window.__hayTarget = { x, z, hayTop };
    return results;
  });
  report.checks.push(...checked);
  await page.evaluate(async () => {
    const L = lab, target = window.__hayTarget;
    L.ruin.blast(new L.THREE.Vector3(target.x, target.hayTop - .6, target.z), 4, 3);
    for (let i = 0; i < 150; i++) { L.step(1 / 60); await new Promise(r => setTimeout(r, 8)); }
  });
  const destroyed = await page.evaluate(() => {
    const { x, z, hayTop } = window.__hayTarget;
    return { actual: lab.ruin.walk(x, z, hayTop, -1000), hayTop };
  });
  report.checks.push({ name: 'destroyed hay has no invisible support at its old location', ok: destroyed.actual < destroyed.hayTop - .3, detail: destroyed });
  await page.evaluate(async () => {
    lab.reset(); for (let i = 0; i < 60; i++) { lab.step(1 / 60); await new Promise(r => setTimeout(r, 8)); }
  });
  const reset = await page.evaluate(() => {
    const { x, z, hayTop } = window.__hayTarget;
    return { actual: lab.ruin.walk(x, z, hayTop, -1000), hayTop };
  });
  report.checks.push({ name: 'reset restores hay collision', ok: Math.abs(reset.actual - reset.hayTop) < .02, detail: reset });
  report.checks.push({ name: 'no camera access or browser errors', ok: await page.evaluate(() => window.__cameraRequests === 0) && report.errors.length === 0 });
  report.success = report.checks.every(c => c.ok);
} catch (error) { report.failure = error.stack; }
finally {
  await browser.close(); await fs.mkdir('shots', { recursive: true });
  await fs.writeFile(process.env.REPORT_PATH ?? 'shots/player-collision.json', JSON.stringify(report, null, 2));
}
console.log(JSON.stringify(report, null, 2));
if (!report.success) process.exitCode = 1;
