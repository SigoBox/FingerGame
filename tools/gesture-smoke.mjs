// Headless integration checks. Never opens the real webcam; the permission test explicitly mocks a denial.
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { simulatedCommandHand, simulatedHand, simulatedPoseHand, simulatedThumbHand } from '../src/gesture-state.js';

const url = process.env.GAME_URL ?? 'http://127.0.0.1:5550/';
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  headless: true, args: ['--enable-unsafe-webgpu',
    ...(process.env.CONNECT_RULE ? [`--host-resolver-rules=${process.env.CONNECT_RULE}`, '--no-proxy-server'] : [])],
});
const report = { checks: [], errors: [], warnings: [], remoteRequests: [] };
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('request', (request) => { if (new URL(request.url()).origin !== new URL(url).origin) report.remoteRequests.push(request.url()); });
page.on('pageerror', (error) => report.errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'warning' || message.type() === 'error') report.warnings.push(message.text()); });
try {
  await page.goto(`${url}?sandbox&nowizard&first&nosound`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const worker = await page.evaluate(async () => {
    const worker = new Worker(new URL('hand-tracking/worker.js', document.baseURI));
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('worker timed out')), 180000);
        worker.onerror = (e) => { clearTimeout(timer); reject(new Error(e.message)); };
        worker.onmessage = async ({ data }) => {
          if (data.type === 'error') { clearTimeout(timer); reject(new Error(data.message)); }
          else if (data.type === 'ready') {
            const canvas = new OffscreenCanvas(640, 480); const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#777'; ctx.fillRect(0, 0, 640, 480);
            const frame = canvas.transferToImageBitmap();
            worker.postMessage({ type: 'frame', frame, timestamp: performance.now() }, [frame]);
          } else if (data.type === 'result') { clearTimeout(timer); resolve({ ready: true, emptyFrameHasNoHand: data.points === null }); }
        };
        worker.postMessage({ type: 'init' });
      });
    } finally { worker.terminate(); }
  });
  assert.equal(worker.emptyFrameHasNoHand, true); report.checks.push({ name: 'real-local-model-worker', ...worker });
  await page.waitForFunction(() => window.lab?.ready, null, { timeout: 150000 });
  assert.equal(await page.evaluate(() => lab.gestureHand), null);
  assert.equal(await page.evaluate(() => lab.cameraBudget.quality), 'auto');
  const size = await page.locator('#hand-controls').boundingBox();
  assert.ok(size.width <= 224 && size.height < 210);
  await page.getByRole('button', { name: '收起手势面板' }).click();
  assert.equal(await page.locator('#hand-body').isVisible(), false);
  assert.ok((await page.locator('#hand-controls').boundingBox()).height < 60);
  await page.screenshot({path:'shots/hand-panel-collapsed.png'});
  await page.getByRole('button', { name: '展开手势面板' }).click();
  await page.screenshot({path:'shots/hand-panel-compact.png'});
  report.checks.push({name:'compact-collapsible-panel',ok:true});
  await page.locator('.hand-settings summary').click();
  await page.getByRole('combobox', {name:'游戏画质',exact:true}).selectOption('original');
  const originalViewCounts = await page.evaluate(() => {
    const counts=[]; lab.scene.traverse(o=>{if(o.geometry?.userData?.vegetationRange)counts.push(o.geometry.instanceCount);});return counts;
  });
  await page.getByRole('slider',{name:'视野角度',exact:true}).fill('50');
  await page.getByRole('slider',{name:'草花细节范围',exact:true}).fill('50');
  assert.equal(await page.evaluate(()=>lab.world.fov),50);
  const smallerViewCounts=await page.evaluate(()=>{const a=[];lab.scene.traverse(o=>{if(o.geometry?.userData?.vegetationRange)a.push(o.geometry.instanceCount);});return a;});
  assert.deepEqual(smallerViewCounts,originalViewCounts.map(n=>Math.floor(n*.25)));
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('small-magic.view')).fov),50);
  await page.getByRole('button',{name:'恢复视野',exact:true}).click();
  assert.equal(await page.evaluate(()=>lab.world.fov),62);
  await page.locator('.hand-settings summary').click();
  report.checks.push({name:'adjustable-fov-and-real-vegetation-draw-reduction',ok:true});
  const originalRendering = await page.evaluate(() => ({ ratio: lab.renderer.getPixelRatio(), auto: lab.renderer.shadowMap.autoUpdate }));
  report.engine = await page.evaluate(() => ({ gpu: !!navigator.gpu, ruin: !!lab.ruin, counts: lab.counts,
    renderer: lab.renderer.getContext().getParameter(lab.renderer.getContext().RENDERER) }));
  await page.evaluate(() => {
    window.__inputTrace = [];
    for (const key of ['press', 'release', 'cancel']) {
      const original = lab.spells[key];
      lab.spells[key] = (...args) => {
        window.__inputTrace.push({ key, at: performance.now(), phase: lab.spells.cleave.phase,
          event: lab.hands.state?.event, coasting: lab.hands.state?.coasting });
        if (window.__inputTrace.length > 32) window.__inputTrace.shift();
        return original(...args);
      };
    }
  });
  await page.getByRole('button', { name: '鼠标模拟', exact: true }).click();
  await page.waitForFunction(() => lab.hands?.mode === 'simulate' && lab.hands.state?.armed);
  assert.equal(await page.evaluate(() => lab.gestureHand), null);
  assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some(r => /gesture-hand-.*\.js/.test(r.name))), false);
  await page.locator('#performance-hud').waitFor({state:'visible'});
  await page.waitForFunction(() => lab.performance.fps > 0);
  report.checks.push({name:'mouse-simulation-never-loads-hand-mesh-and-shows-actual-fps',ok:true});
  await page.evaluate(() => {
    lab.teleport(-4, -5, -22, 17);
    const eye = lab.walker.feet;
    lab.walker.pitch = -Math.atan2(lab.ground(-22, 17) + 4 - (eye.y + 1.66), Math.hypot(-22 - eye.x, 17 - eye.z));
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'shots/gesture-ready.png' });
  await page.mouse.move(440, 380); await page.waitForTimeout(180);
  await page.waitForFunction(() => lab.hands.state?.armed && !lab.hands.state.pinched);
  await page.mouse.down(); await page.waitForTimeout(200);
  await page.waitForFunction(() => lab.spells.cleave.phase === 'draw');
  report.checks.push({ name: 'one-pinch-starts-draw', ok: true });
  await page.mouse.move(840, 380, { steps: 20 }); await page.waitForTimeout(160);
  await page.screenshot({ path: 'shots/gesture-drawing.png' });
  await page.mouse.up();
  await page.waitForFunction(() => lab.spells.cleave.phase === 'strike', null, { timeout: 5000 });
  report.checks.push({ name: 'release-strikes', ok: true });
  await page.waitForTimeout(1400);
  report.cut = await page.evaluate(() => ({ ...lab.spells.cleave.stats }));
  assert.ok(report.cut.welds > 0 || report.cut.pieces > 0, 'The gesture must cut the actual keep, not only render a flash.');
  await page.screenshot({ path: 'shots/gesture-smoke.png' });
  await page.waitForFunction(() => lab.spells.cleave.phase === 'idle');
  await page.mouse.move(650, 280); await page.waitForTimeout(160); await page.mouse.down(); await page.waitForTimeout(180);
  await page.waitForFunction(() => lab.spells.cleave.phase === 'draw');
  await page.keyboard.press('p'); await page.mouse.up();
  assert.equal(await page.evaluate(() => lab.spells.cleave.phase), 'idle'); report.checks.push({ name: 'pause-cancels-without-strike', ok: true });
  await page.keyboard.press('p');
  const beforeSwitch = await page.evaluate(() => lab.spells.selected);
  await page.keyboard.down('c');
  await page.waitForFunction(before => lab.spells.selected !== before, beforeSwitch);
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => lab.spells.selected), (beforeSwitch + 1) % 9);
  await page.keyboard.up('c'); await page.waitForTimeout(450);
  report.checks.push({name:'three-fingers-switch-once',ok:true});
  await page.keyboard.down('z');
  await page.waitForFunction(() => lab.hands.paused === true);
  await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => lab.hands.paused), true);
  await page.keyboard.up('z'); await page.waitForTimeout(450);
  await page.keyboard.down('z');
  await page.waitForFunction(() => lab.hands.paused === false);
  await page.keyboard.up('z'); await page.waitForTimeout(450);
  report.checks.push({name:'two-fingers-pause-and-resume-without-loop',ok:true});
  await page.keyboard.down('x');
  await page.waitForFunction(() => lab.hands.mode === 'off');
  await page.keyboard.up('x');
  assert.equal(await page.evaluate(() => lab.hands.mode), 'off');
  assert.equal(await page.evaluate(() => lab.input.lockable), true);
  report.checks.push({name:'four-fingers-returns-to-mouse',ok:true});
  report.checks.push({ name: 'returns-to-keyboard', ok: true });
  // Original keyboard selection and the original two-press mouse API remain intact.
  await page.keyboard.press('9');
  await page.evaluate(() => { lab.spells.press(); lab.step(1 / 60); lab.spells.release(); lab.step(1 / 60); });
  assert.equal(await page.evaluate(() => lab.spells.cleave.phase), 'aim');
  await page.evaluate(() => lab.spells.cancel());
  report.checks.push({ name: 'original-two-press-control-preserved', ok: true });
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Test permission denied', 'NotAllowedError'); }; });
  await page.getByRole('button', { name: '启用摄像头', exact: true }).click();
  await page.getByRole('status').filter({ hasText: '摄像头权限未允许' }).waitFor();
  report.checks.push({ name: 'permission-denial-is-recoverable', ok: true });
  // Exercise acquisition, video frames, the real worker and shutdown using a generated blank video, not a webcam.
  await page.evaluate(() => {
    // The worker still executes the real model on blank frames. Replace only returned landmarks
    // for command-routing checks; these synthetic fixtures are NOT live recognition evidence.
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      set onmessage(handler) {
        window.__dispatchLandmarks = points => handler(new MessageEvent('message', {
          data: { type: 'result', points, inferenceMs: 0, timestamp: performance.now() },
        }));
        super.onmessage = event => {
          if (event.data.type === 'result' && Object.hasOwn(window, '__commandFixture')) {
            if (window.__dropResults) { window.__heldWorkerResult = () => handler(event); return; }
            handler(new MessageEvent('message', { data: { ...event.data, points: window.__commandFixture } }));
          } else handler(event);
        };
      }
    };
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480;
    const ctx = canvas.getContext('2d');
    const draw = () => { ctx.fillStyle = '#777'; ctx.fillRect(0, 0, 640, 480); };
    draw(); window.__testFrames = setInterval(draw, 50);
    const stream = canvas.captureStream(20); window.__testTrack = stream.getVideoTracks()[0];
    navigator.mediaDevices.getUserMedia = async () => stream;
  });
  await page.getByRole('button', { name: '启用摄像头', exact: true }).click();
  await page.waitForFunction(() => lab.hands?.mode === 'camera' && lab.hands.state?.tracked === false, null, { timeout: 60000 });
  report.checks.push({ name: 'camera-pipeline-with-synthetic-blank-video', ok: true });
  await page.locator('.hand-settings summary').click();
  await page.getByRole('combobox',{name:'识别分辨率',exact:true}).selectOption('320');
  await page.waitForFunction(()=>lab.hands.performance.inputWidth===320);
  assert.equal(await page.evaluate(()=>lab.hands.performance.inputHeight),240);
  await page.getByRole('combobox',{name:'识别分辨率',exact:true}).selectOption('480');
  await page.waitForFunction(()=>lab.hands.performance.inputWidth===480);
  await page.getByRole('combobox',{name:'识别分辨率',exact:true}).selectOption('auto');
  await page.waitForFunction(()=>lab.hands.performance.inputWidth===640);
  report.checks.push({name:'input-downsampling-and-automatic-recovery',ok:true});
  assert.equal(await page.evaluate(() => lab.cameraBudget.active), true);
  const cameraRatio = await page.evaluate(() => lab.renderer.getPixelRatio());
  assert.ok(cameraRatio < originalRendering.ratio);
  report.checks.push({ name: 'camera-budget-active-only-with-camera', ok: true });
  await page.getByRole('slider',{name:'草花细节范围',exact:true}).fill('60');
  await page.getByRole('combobox', { name: '摄像头性能', exact: true }).selectOption('fast');
  assert.equal(await page.evaluate(() => lab.cameraBudget.preset), 'fast');
  assert.ok(await page.evaluate(() => lab.renderer.getPixelRatio()) < cameraRatio);
  await page.getByRole('combobox', { name: '摄像头性能', exact: true }).selectOption('original');
  assert.equal(await page.evaluate(() => lab.renderer.getPixelRatio()), originalRendering.ratio);
  await page.getByRole('combobox', { name: '摄像头性能', exact: true }).selectOption('balanced');
  report.checks.push({ name: 'camera-quality-switching', ok: true });
  // Functional input deadlines must not be dominated by deliberately expensive 4x-MSAA graphics.
  // Performance under higher presets is covered separately by runtime-perf.mjs.
  await page.getByRole('combobox', {name:'游戏画质',exact:true}).selectOption('low');
  await page.getByRole('combobox', {name:'手势法术',exact:true}).selectOption('8');
  // Fist/thumb use the very same camera result path, not direct walker manipulation.
  await page.evaluate(points => window.__commandFixture = points, simulatedPoseHand('fist'));
  await page.waitForFunction(() => lab.hands.navigationMode === 'fist');
  assert.equal(await page.evaluate(() => lab.hands.state.pinched), false);
  assert.equal(await page.evaluate(() => lab.spells.cleave.phase), 'idle');
  const beforeWalk = await page.evaluate(() => ({ x: lab.walker.feet.x, z: lab.walker.feet.z }));
  await page.evaluate(points => window.__commandFixture = points, simulatedPoseHand('fist', 0, .6));
  await page.waitForFunction(before => Math.hypot(lab.walker.feet.x - before.x, lab.walker.feet.z - before.z) > .05, beforeWalk);
  await page.evaluate(points => window.__commandFixture = points, simulatedHand());
  await page.waitForFunction(() => lab.hands.navigationMode === null);
  report.checks.push({name:'closed-fist-moves-player-without-pinching',ok:true});
  for(const direction of ['up','down','left','right']) {
    await page.evaluate(points => window.__commandFixture = points, simulatedThumbHand(direction));
    await page.waitForFunction(d => lab.hands.navigationMode === 'thumb' && lab.hands.lookDirection === d, direction);
    const before = await page.evaluate(() => ({ yaw: lab.walker.yaw, pitch: lab.walker.pitch }));
    await page.waitForFunction(({before,direction}) => direction === 'up' ? lab.walker.pitch < before.pitch - .02 :
      direction === 'down' ? lab.walker.pitch > before.pitch + .02 : direction === 'left' ?
        lab.walker.yaw > before.yaw + .03 : lab.walker.yaw < before.yaw - .03, {before,direction});
  }
  await page.evaluate(() => window.__commandFixture = null);
  await page.waitForFunction(() => lab.hands.navigationMode === null);
  const stoppedLook = await page.evaluate(() => ({ yaw: lab.walker.yaw, pitch: lab.walker.pitch }));
  await page.waitForTimeout(350);
  assert.deepEqual(await page.evaluate(() => ({ yaw: lab.walker.yaw, pitch: lab.walker.pitch })), stoppedLook);
  report.checks.push({name:'thumb-points-in-four-directions-and-loss-stops-rotation',ok:true});
  await page.evaluate(points => window.__commandFixture = points, simulatedPoseHand('point',.6,.6));
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => lab.hands.navigationMode), null);
  assert.deepEqual(await page.evaluate(() => ({ yaw: lab.walker.yaw, pitch: lab.walker.pitch })), stoppedLook);
  report.checks.push({name:'old-single-index-no-longer-turns-view',ok:true});
  // A navigation-to-cast transition must first open the hand and re-arm.
  await page.evaluate(points => window.__commandFixture = points, simulatedHand(0, 0, true));
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => lab.spells.cleave.phase), 'idle');
  report.checks.push({name:'navigation-cannot-accidentally-cast-on-exit',ok:true});
  await page.evaluate(points => window.__commandFixture = points, simulatedHand(-.3, .05));
  await page.waitForFunction(() => lab.hands.state?.armed);
  const meshCheck = await page.evaluate(() => {
    const H=lab.gestureHand, first=H.stats; H.update(lab.hands.state);
    const sameFrameSkipped=H.stats.updates===first.updates;
    let finite=true;H.scene.traverse(o=>{if(o.geometry?.attributes.position)finite&&=[...o.geometry.attributes.position.array].every(Number.isFinite);});
    return {...H.stats,sameFrameSkipped,finite};
  });
  assert.ok(meshCheck.finite && meshCheck.sameFrameSkipped); assert.ok(meshCheck.drawGroups<=8);
  report.checks.push({name:'camera-only-hand-mesh-finite-and-update-deduplicated',...meshCheck});
  await page.evaluate(points => window.__commandFixture = points, simulatedHand(-.3, .05, true));
  await page.waitForFunction(() => lab.spells.cleave.phase === 'draw');
  await page.evaluate(() => {
    window.dispatchEvent(new MouseEvent('mouseup', {button: 0})); lab.step(1 / 60);
  });
  assert.equal(await page.evaluate(() => lab.spells.cleave.phase), 'draw');
  report.checks.push({name:'native-mouse-up-cannot-release-a-camera-owned-cast',ok:true});
  // Inject the gap synchronously so browser IPC/GPU scheduling does not inadvertently exceed
  // the 350 ms safety deadline. Exact elapsed-time boundaries are covered in unit tests.
  const gap = await page.evaluate(([before, after]) => {
    window.__dispatchLandmarks(before);lab.step(1/60);
    const cursor = {...lab.hands.state.cursor};
    window.__dispatchLandmarks(null);lab.step(1/60);
    const missed = {coasting:lab.hands.state.coasting,phase:lab.spells.cleave.phase,cursor:{...lab.hands.state.cursor}};
    window.__commandFixture = after;window.__dispatchLandmarks(after);lab.step(1/60);
    return { cursor, missed, resumed:{tracked:lab.hands.state.tracked,phase:lab.spells.cleave.phase} };
  }, [simulatedHand(-.3, .05, true), simulatedHand(.3, .05, true)]);
  assert.equal(gap.missed.coasting,true);assert.equal(gap.missed.phase,'draw');
  assert.deepEqual(gap.cursor,gap.missed.cursor);
  assert.equal(gap.resumed.tracked,true);assert.equal(gap.resumed.phase,'draw');
  // Let the real time-based smoothing reach the new point before opening the pinch.
  // A synchronous teleport followed immediately by release deliberately freezes a zero-length cut.
  await page.waitForFunction(() => lab.hands.state?.pinched && lab.hands.state.cursor.x > .15);
  await page.waitForTimeout(100);
  await page.evaluate(points => window.__commandFixture = points, simulatedHand(.3, .05));
  await page.waitForFunction(() => lab.spells.cleave.phase === 'strike');
  report.checks.push({name:'brief-missing-hand-resumes-the-same-cut-with-frozen-endpoint',ok:true});
  await page.waitForFunction(() => lab.spells.cleave.phase === 'idle');
  await page.waitForTimeout(1200);
  await page.evaluate(points => window.__commandFixture = points, simulatedHand(0, .05));
  await page.waitForFunction(() => lab.hands.state?.armed && !lab.hands.state.pinched);
  await page.evaluate(points => window.__commandFixture = points, simulatedHand(0, .05, true));
  await page.waitForFunction(() => lab.spells.cleave.phase === 'draw');
  await page.evaluate(() => window.__commandFixture = null);
  await page.waitForFunction(() => lab.spells.cleave.phase === 'idle');
  assert.equal(await page.evaluate(() => lab.hands.state?.pinched), false);
  await page.evaluate(points => window.__commandFixture = points, simulatedHand(.3, .05, true));
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => lab.spells.cleave.phase), 'idle');
  report.checks.push({name:'extended-missing-hand-cancels-and-requires-rearming',ok:true});
  await page.evaluate(points => window.__commandFixture = points, simulatedHand());
  await page.waitForFunction(() => lab.hands.state?.armed);
  await page.evaluate(points => window.__commandFixture = points, simulatedHand(0, .05, true));
  await page.waitForFunction(() => lab.spells.cleave.phase === 'draw');
  await page.evaluate(() => window.__dropResults = true);
  await page.waitForFunction(() => lab.spells.cleave.phase === 'idle');
  await page.evaluate(() => { window.__dropResults = false; window.__heldWorkerResult?.(); delete window.__heldWorkerResult; });
  await page.evaluate(points => window.__commandFixture = points, simulatedHand());
  await page.waitForFunction(() => lab.hands.state?.armed);
  report.checks.push({name:'silent-worker-timeout-cancels-held-cast',ok:true});
  const beforeFistCancel = await page.evaluate(() => ({...lab.spells.cleave.stats}));
  await page.evaluate(points => window.__commandFixture = points, simulatedHand(0, .05, true));
  await page.waitForFunction(() => lab.spells.cleave.phase === 'draw');
  await page.evaluate(points => window.__commandFixture = points, simulatedPoseHand('fist'));
  await page.waitForFunction(() => lab.spells.cleave.phase === 'idle' && !lab.hands.state?.pinched);
  assert.deepEqual(await page.evaluate(() => ({...lab.spells.cleave.stats})), beforeFistCancel);
  await page.evaluate(points => window.__commandFixture = points, simulatedHand(0, .05, true));
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(() => lab.spells.cleave.phase), 'idle');
  report.checks.push({name:'fist-during-cast-cancels-without-firing-or-rearming',ok:true});
  await page.getByRole('combobox', {name:'手势漫游',exact:true}).selectOption('off');
  await page.evaluate(points => window.__commandFixture = points, simulatedPoseHand('fist'));
  await page.waitForTimeout(450);
  assert.equal(await page.evaluate(() => lab.hands.navigationMode), null);
  await page.getByRole('combobox', {name:'手势漫游',exact:true}).selectOption('on');
  await page.evaluate(points => window.__commandFixture = points, simulatedHand());
  await page.waitForFunction(() => lab.hands.state?.armed);
  report.checks.push({name:'navigation-switch-disables-movement-but-keeps-fist-exclusion',ok:true});
  const cameraSpell = await page.evaluate(() => lab.spells.selected);
  await page.evaluate(points => window.__commandFixture = points, simulatedCommandHand(3));
  await page.waitForFunction(before => lab.spells.selected !== before, cameraSpell);
  await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => lab.spells.selected), (cameraSpell + 1) % 9);
  await page.evaluate(points => window.__commandFixture = points, simulatedHand());
  await page.waitForTimeout(700);
  await page.evaluate(points => window.__commandFixture = points, simulatedCommandHand(2));
  await page.waitForFunction(() => lab.hands.paused);
  await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => lab.hands.paused), true);
  await page.evaluate(points => window.__commandFixture = points, simulatedHand());
  await page.waitForTimeout(700);
  await page.evaluate(points => window.__commandFixture = points, simulatedCommandHand(2));
  await page.waitForFunction(() => !lab.hands.paused);
  await page.evaluate(points => window.__commandFixture = points, simulatedHand());
  await page.waitForTimeout(700);
  report.checks.push({name:'camera-landmark-command-routing-including-paused-resume',ok:true});
  await page.getByRole('combobox', {name:'游戏画质',exact:true}).selectOption('original');
  await page.getByRole('button', {name:'收起手势面板'}).click();
  await page.evaluate(points => window.__commandFixture = points, simulatedCommandHand(4));
  await page.waitForFunction(() => lab.hands.mode === 'off');
  await page.getByRole('button', {name:'展开手势面板'}).click();
  report.checks.push({name:'four-fingers-closes-camera-while-panel-collapsed',ok:true});
  assert.equal(await page.evaluate(() => window.__testTrack.readyState), 'ended');
  assert.equal(await page.evaluate(() => lab.gestureHand), null);
  await page.evaluate(() => clearInterval(window.__testFrames));
  report.checks.push({ name: 'camera-stop-releases-video-track', ok: true });
  assert.equal(await page.evaluate(() => lab.cameraBudget.active), false);
  assert.deepEqual(await page.evaluate(() => ({ ratio: lab.renderer.getPixelRatio(), auto: lab.renderer.shadowMap.autoUpdate })), originalRendering);
  report.checks.push({ name: 'camera-stop-restores-original-rendering', ok: true });
  const countsAfterCamera=await page.evaluate(()=>{const a=[];lab.scene.traverse(o=>{if(o.geometry?.userData?.vegetationRange)a.push(o.geometry.instanceCount);});return a;});
  assert.deepEqual(countsAfterCamera,originalViewCounts.map(n=>Math.floor(n*.6*.6)));
  await page.getByRole('button',{name:'恢复视野',exact:true}).click();
  report.checks.push({name:'camera-exit-preserves-user-detail-preference',ok:true});
  assert.deepEqual(report.remoteRequests, []);
  report.checks.push({ name: 'all-runtime-requests-stay-local', ok: true });
  assert.equal(report.errors.length, 0, report.errors.join('\n'));
  report.success = true;
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  report.failure = error.stack;
  report.finalState = await page.evaluate(() => ({ mode: window.lab?.hands?.mode, state: window.lab?.hands?.state,
    paused: window.lab?.hands?.paused, phase: window.lab?.spells?.cleave?.phase, trace: window.__inputTrace,
    navigation: window.lab?.hands?.navigationMode, direction: window.lab?.hands?.lookDirection,
    feet: window.lab?.walker?.feet, fps: window.lab?.performance?.fps })).catch(() => null);
  throw error;
} finally {
  await fs.mkdir('shots', { recursive: true });
  await fs.writeFile(process.env.REPORT_PATH ?? 'shots/gesture-smoke-report.json', JSON.stringify(report, null, 2));
  await browser.close();
}
