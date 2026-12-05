import { GestureState, simulatedHand, simulatedCommandHand, simulatedPoseHand, simulatedThumbHand } from './gesture-state.js';
import { GestureBridge } from './gesture-bridge.js';
import { HandResolution, inputDimensions } from './hand-resolution.js';
import { GestureCommands } from './gesture-commands.js';
import { GestureNavigation, applyNavigation } from './gesture-navigation.js';
import './hand-controls.css';

export function createHandControls({ spells, cleave, rig, canvas, onEnter, canAct, budget, isPaused, onMouse, viewSettings }) {
  const tracker = new GestureState(), bridge = new GestureBridge(spells, cleave);
  const resolution = new HandResolution();
  const commands = new GestureCommands();
  const navigation = new GestureNavigation();
  let mode = 'off', worker = null, stream = null, generation = 0, frameLoop = 0, busy = false;
  let latest = null, queue = [], lastResult = 0, lastSent = 0, videoTime = -1, simulatedDown = false;
  let simulatedPoint = { x: .55, y: -.05 }, permissionPending = false;
  let simulatedNumber = 0, simulationTimer = 0, gestureEnabled = true, inputEpoch = 0;
  const performanceStats = { frames: 0, inferenceMs: 0, copyMs: 0, latencyMs: 0,
    sourceWidth: 0, sourceHeight: 0, inputWidth: 0, inputHeight: 0 };
  let averageInference = 0, metricsAt = 0, lastMetricFrames = 0, lastMetricTime = 0, detectionHz = 0, lastDetection = 0;
  const panel = document.createElement('section'); panel.id = 'hand-controls';
  panel.innerHTML = `<header class="hand-title"><span class="hand-led"></span><b>手势</b><span class="hand-mode">鼠标</span><button type="button" class="hand-toggle" aria-label="收起手势面板" aria-expanded="true" aria-controls="hand-body">−</button></header>
    <div id="hand-body">
    <div class="hand-preview" hidden><video muted autoplay playsinline></video><canvas width="640" height="480"></canvas></div>
    <p class="hand-status" role="status"></p>
    <div class="hand-actions"><button type="button" data-action="camera">启用摄像头</button><button type="button" data-action="simulate">鼠标模拟</button></div>
    <label class="hand-spell">法术 <select aria-label="手势法术"><option value="8">切割</option><option value="0">火球</option><option value="1">冰霜</option><option value="2">风</option><option value="3">生长</option><option value="4">爆破</option><option value="5">黑洞</option><option value="6">龙卷风</option><option value="7">时间</option></select></label>
    <details class="hand-settings"><summary>设置</summary>
    <label class="hand-spell">游戏画质 <select aria-label="游戏画质"><option value="auto">自动流畅</option><option value="low">低画质</option><option value="original">原画质</option></select></label>
    <label class="hand-spell">操作 <select aria-label="操作方式" disabled><option value="gesture">手势</option><option value="keyboard">键鼠</option></select></label>
    <label class="hand-spell">漫游 <select aria-label="手势漫游"><option value="on">开启</option><option value="off">关闭</option></select></label>
    <label class="hand-spell">摄像头预算 <select aria-label="摄像头性能"><option value="balanced">均衡</option><option value="fast">低延迟</option><option value="original">原画质</option></select></label>
    <label class="hand-spell">输入 <select aria-label="识别分辨率"><option value="auto">自动</option><option value="640">640</option><option value="480">480</option><option value="320">320</option></select></label>
    <label class="hand-spell">手模型 <select aria-label="玩家手模型"><option value="on">显示</option><option value="off">不显示</option></select></label>
    <label class="hand-range">视野 <output data-value="fov">62°</output><input type="range" aria-label="视野角度" min="45" max="90" step="1" value="62"></label>
    <label class="hand-range">细节范围 <output data-value="detail">100%</output><input type="range" aria-label="草花细节范围" min="50" max="100" step="5" value="100"></label>
    <button type="button" class="view-reset">恢复视野</button>
    <output class="hand-metrics"></output></details></div>`;
  document.body.append(panel);
  const status = panel.querySelector('.hand-status'), video = panel.querySelector('video');
  const preview = panel.querySelector('.hand-preview'), overlay = panel.querySelector('canvas'), ctx = overlay.getContext('2d');
  const cameraButton = panel.querySelector('[data-action="camera"]'), simButton = panel.querySelector('[data-action="simulate"]');
  const select = panel.querySelector('select');
  const performanceSelect = panel.querySelector('[aria-label="摄像头性能"]'), metrics = panel.querySelector('.hand-metrics');
  const inputSelect = panel.querySelector('[aria-label="识别分辨率"]');
  const inputModeSelect = panel.querySelector('[aria-label="操作方式"]');
  inputModeSelect.addEventListener('change', () => setGestureEnabled(inputModeSelect.value === 'gesture'));
  const handSelect = panel.querySelector('[aria-label="玩家手模型"]');
  handSelect.addEventListener('change', async () => {
    if (handSelect.value === 'off') { rig.dispose(); return; }
    if (mode !== 'camera' || !gestureEnabled) return;
    const token = generation, epoch = inputEpoch;
    try {
      await rig.load();
      if (token !== generation || epoch !== inputEpoch) return;
      if (handSelect.value === 'off' || !gestureEnabled) rig.dispose();
    } catch (e) { label(`手模型加载失败：${e.message}`, true); }
  });
  const graphicsSelect = panel.querySelector('[aria-label="游戏画质"]');
  graphicsSelect.value = budget.quality;
  graphicsSelect.addEventListener('change', () => {
    budget.setQuality(graphicsSelect.value);
    try { localStorage.setItem('small-magic.graphics', graphicsSelect.value); } catch { /* optional */ }
  });
  const navigationSelect = panel.querySelector('[aria-label="手势漫游"]');
  navigationSelect.addEventListener('change', () => navigation.reset());
  const modeBadge = panel.querySelector('.hand-mode'), toggle = panel.querySelector('.hand-toggle'), body = panel.querySelector('#hand-body');
  const fovSlider = panel.querySelector('[aria-label="视野角度"]'), detailSlider = panel.querySelector('[aria-label="草花细节范围"]');
  const refreshView = () => {
    const value = viewSettings.value;
    fovSlider.value = String(value.fov); detailSlider.value = String(value.detail);
    panel.querySelector('[data-value="fov"]').textContent = `${value.fov}°`;
    panel.querySelector('[data-value="detail"]').textContent = `${value.detail}%`;
  };
  fovSlider.addEventListener('input', () => { viewSettings.set({ fov: Number(fovSlider.value) }); refreshView(); });
  detailSlider.addEventListener('input', () => { viewSettings.set({ detail: Number(detailSlider.value) }); refreshView(); });
  panel.querySelector('.view-reset').addEventListener('click', () => { viewSettings.reset(); refreshView(); });
  refreshView();
  toggle.addEventListener('click', () => {
    body.hidden = !body.hidden; panel.classList.toggle('collapsed', body.hidden);
    toggle.textContent = body.hidden ? '+' : '−';
    toggle.setAttribute('aria-expanded', String(!body.hidden));
    toggle.setAttribute('aria-label', body.hidden ? '展开手势面板' : '收起手势面板');
  });
  performanceSelect.addEventListener('change', () => budget?.setPreset(performanceSelect.value));
  inputSelect.addEventListener('change', () => resolution.setMode(inputSelect.value));
  const label = (text, error = false) => {
    if (status.textContent !== text) status.textContent = text;
    panel.classList.toggle('has-error', error); modeBadge.title = text;
  };
  const lost = () => { tracker.reset(); bridge.cancel(); navigation.reset(); latest = null; queue = []; rig.update(null); };
  function setGestureEnabled(enabled) {
    if (mode === 'off' || gestureEnabled === enabled) return;
    inputEpoch++; gestureEnabled = enabled;
    simulatedDown = false;
    // Never turn an input hand-off (from either device) into a release/fire action.
    lost(); spells.cancel(); spells.aimAt(null);
    spells.externalInput = enabled;
    canvas.classList.toggle('hand-input', enabled);
    inputModeSelect.value = enabled ? 'gesture' : 'keyboard';
    preview.hidden = mode !== 'camera' || !enabled;
    if (!enabled) {
      rig.dispose(); modeBadge.textContent = '键鼠 · 识别中';
      label('键鼠操作；摄像头低频识别 2 切回手势，4 彻底关闭摄像头'); onMouse();
    } else {
      modeBadge.textContent = mode === 'camera' ? '摄像头' : '模拟';
      label('已切回手势，请先张开手准备施法'); onEnter({ resume: false });
      if (mode === 'camera' && handSelect.value !== 'off') {
        const token = generation, epoch = inputEpoch;
        rig.load().catch(e => { if (token === generation && epoch === inputEpoch) label(`手模型加载失败：${e.message}`, true); });
      }
    }
  }
  // Do not let control-panel clicks become the game's global start/lock/cast events.
  for (const event of ['pointerdown', 'mousedown', 'mouseup', 'wheel']) panel.addEventListener(event, (e) => e.stopPropagation());
  for (const event of ['keydown', 'keyup']) panel.addEventListener(event, (e) => {
    if (e.target.tagName === 'SELECT' || ['Enter', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.stopPropagation();
  });
  function stop(message = '鼠标模式', error = false) {
    generation++; inputEpoch++; gestureEnabled = true; permissionPending = false; clearTimeout(frameLoop);
    clearInterval(simulationTimer); simulationTimer = 0;
    budget?.deactivate();
    worker?.terminate(); worker = null;
    stream?.getTracks().forEach((track) => track.stop()); stream = null;
    video.srcObject = null; preview.hidden = true; busy = false; mode = 'off'; simulatedDown = false; simulatedNumber = 0;
    averageInference = detectionHz = lastDetection = 0; metrics.textContent = ''; modeBadge.textContent = '鼠标';
    resolution.reset(inputSelect.value);
    canvas.classList.remove('hand-input'); panel.classList.remove('on');
    cameraButton.disabled = simButton.disabled = false; cameraButton.textContent = '启用摄像头'; simButton.textContent = '鼠标模拟';
    inputModeSelect.disabled = true; inputModeSelect.value = 'gesture';
    lost(); spells.cancel(); spells.externalInput = false; commands.reset(); label(message, error); onMouse();
    rig.dispose();
  }
  function choose() { lost(); spells.cancel(); spells.select(Number(select.value)); }
  function startMode(next) {
    stop(); mode = next; canvas.classList.add('hand-input'); panel.classList.add('on');
    inputModeSelect.disabled = false;
    modeBadge.textContent = next === 'simulate' ? '模拟' : '摄像头';
    choose(); spells.externalInput = true; onEnter();
    if (next === 'simulate') simulationTimer = setInterval(() => {
      const direction = Math.abs(simulatedPoint.x) > Math.abs(simulatedPoint.y) ? (simulatedPoint.x > 0 ? 'right' : 'left') :
        (simulatedPoint.y > 0 ? 'up' : 'down');
      receive(simulatedNumber === 'thumb' ? simulatedThumbHand(direction, simulatedPoint.x, simulatedPoint.y) :
        typeof simulatedNumber === 'string' ? simulatedPoseHand(simulatedNumber, simulatedPoint.x, simulatedPoint.y) :
        simulatedNumber ? simulatedCommandHand(simulatedNumber, simulatedPoint.x, simulatedPoint.y) : simulatedHand(simulatedPoint.x, simulatedPoint.y, simulatedDown));
    }, 50);
  }
  select.addEventListener('change', choose);
  cameraButton.addEventListener('click', () => mode === 'camera' || permissionPending ? stop() : startCamera());
  simButton.addEventListener('click', () => {
    if (mode === 'simulate') return stop();
    startMode('simulate'); simButton.textContent = '关闭模拟';
    label('鼠标模拟：按住左键划线，松手切割（未启用摄像头）。');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (mode !== 'simulate' || !gestureEnabled) return;
    const box = canvas.getBoundingClientRect();
    simulatedPoint = { x: (e.clientX - box.left) / box.width * 2 - 1, y: 1 - (e.clientY - box.top) / box.height * 2 };
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (mode !== 'simulate' || !gestureEnabled || e.button !== 0) return;
    simulatedDown = true; canvas.setPointerCapture(e.pointerId); e.preventDefault();
  });
  canvas.addEventListener('pointerup', (e) => { if (e.button === 0) simulatedDown = false; });
  canvas.addEventListener('pointercancel', () => { simulatedDown = false; lost(); });
  canvas.addEventListener('lostpointercapture', () => { simulatedDown = false; });
  // Explicit simulation shortcuts; do not steal the original digit keys or camera input.
  const simulationKeys = { KeyZ: 2, KeyC: 3, KeyX: 4, KeyB: 'fist', KeyV: 'thumb' };
  addEventListener('keydown', (e) => { if (mode === 'simulate' && simulationKeys[e.code]) simulatedNumber = simulationKeys[e.code]; });
  addEventListener('keyup', (e) => { if (simulationKeys[e.code] === simulatedNumber) simulatedNumber = 0; });
  addEventListener('blur', () => { simulatedDown = false; simulatedNumber = 0; commands.reset(); lost(); });
  addEventListener('pagehide', () => stop());
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode !== 'off') stop('页面已进入后台，摄像头和施法均已停止。'); });

  function receive(points) {
    lastResult = performance.now();
    const wasCasting = tracker.pinched || bridge.casting;
    // Keep 2/4 available while paused or using keyboard input, but never let these samples steer/cast.
    const selection = commands.update(points, lastResult, {
      casting: tracker.pinched || bridge.casting || cleave?.busy, paused: isPaused(), keyboard: !gestureEnabled,
    });
    if (selection.action === 'mouse') { stop(); return; }
    if (selection.action === 'toggleInput') { setGestureEnabled(!gestureEnabled); return; }
    if (!gestureEnabled) {
      // Do not call bridge.cancel() here: native mouse input may be holding its own spell.
      latest = null; queue = []; navigation.reset();
      modeBadge.textContent = '键鼠 · 识别中'; return;
    }
    if (selection.action === 'next') {
      spells.release(); spells.select(spells.selected + 1); select.value = String(spells.selected);
    }
    if (!canAct()) { lost(); if (mode === 'camera') drawPreview(points); modeBadge.textContent = isPaused() ? '暂停' : '摄像头'; return; }
    // A single blurred frame can resemble 2/4. Confirm the command without releasing an active spell.
    if (selection.blockCast && wasCasting && !selection.action) {
      navigation.reset();
      latest = tracker.missing(lastResult); queue.push(latest); drawPreview(null);
      modeBadge.textContent = latest.coasting ? '防抖' : '寻手';
      return;
    }
    if(selection.blockCast) {
      navigation.reset();
      tracker.reset();bridge.cancel();queue=[];
      if (!points || points.length !== 21) { latest = null; rig.update(null); return; }
      latest={tracked:true,pinched:false,armed:false,event:null,points,cursor:{x:1-points[8].x*2,y:1-points[8].y*2},selecting:true};
      drawPreview(points);
      modeBadge.textContent = selection.phase === 'holding' ? `${selection.number} · ${Math.round(selection.progress * 100)}%` : '就绪';
      label(selection.action === 'next' ? `已选择：${select.selectedOptions[0]?.textContent}` : '手势指令');
      return;
    }
    latest = tracker.update(points, lastResult); queue.push(latest);
    navigation.observe(points, lastResult, { blocked: navigationSelect.value === 'off' || latest.pinched || latest.coasting || !!cleave?.busy,
      aspect: mode === 'camera' ? video.videoWidth / video.videoHeight : 1 });
    if (queue.length > 6) { lost(); return; }
    if (mode === 'camera') {
      drawPreview(points);
      const arrow = { up: '↑', down: '↓', left: '←', right: '→' }[navigation.direction] ?? '·';
      modeBadge.textContent = latest.coasting ? '防抖' : navigation.mode === 'fist' ? '移动' : navigation.mode === 'thumb' ? `${arrow} 视角` : latest.tracked ? (latest.pinched ? '施法' : '就绪') : '寻手';
      label(latest.coasting ? '短暂丢失：保留施法，等待恢复' : navigation.mode === 'thumb' ?
        '拇指指向控制视角，收起拇指停止转动' : navigation.mode === 'fist' ? '握拳移动，回到中心停止' :
        !latest.tracked ? '没有检测到手，请将手放在摄像头前。' : !latest.armed ? '请先张开手指，准备施法。' :
        latest.pinched ? '正在施法 · 松开捏合即可释放' : '已就绪 · 捏合拇指与食指开始');
    }
  }
  function drawPreview(points) {
    if (body.hidden || mode !== 'camera' || !gestureEnabled) return;
    ctx.clearRect(0, 0, 640, 480);
    if (!points) return;
    const edges = [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]];
    ctx.strokeStyle = '#ffe6a7'; ctx.lineWidth = 3;
    for (const chain of edges) { ctx.beginPath(); chain.forEach((i, n) => ctx[n ? 'lineTo' : 'moveTo'](points[i].x * 640, points[i].y * 480)); ctx.stroke(); }
    ctx.fillStyle = '#fff'; for (const p of points) { ctx.beginPath(); ctx.arc(p.x * 640, p.y * 480, 4, 0, Math.PI * 2); ctx.fill(); }
  }
  async function startCamera() {
    if (!isSecureContext || !navigator.mediaDevices?.getUserMedia) { label('摄像头需要 HTTPS 或 localhost。', true); return; }
    stop(); permissionPending = true; const token = generation;
    cameraButton.textContent = '取消启动'; simButton.disabled = true; label('等待摄像头授权，并加载本地手部模型…');
    try {
      const acquired = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 },
        frameRate: { ideal: 15, max: 24 }, facingMode: 'user' }, audio: false });
      if (token !== generation) { acquired.getTracks().forEach((track) => track.stop()); return; }
      stream = acquired; video.srcObject = stream; await video.play();
      if (token !== generation) return;
      stream.getVideoTracks()[0].addEventListener('ended', () => { if (token === generation) stop('摄像头连接已断开，施法已取消。'); });
      worker = new Worker(new URL('hand-tracking/worker.js', document.baseURI));
      await new Promise((resolve, reject) => {
        // A first download over 1 Mbps can take well over 45 seconds. Report progress instead of failing silently.
        const timeout = setTimeout(() => reject(new Error('手部模型加载超时，请检查网络并重试')), 300000);
        worker.onerror = (event) => { clearTimeout(timeout); reject(new Error(event.message || '手部识别进程无法启动')); };
        worker.onmessage = ({ data }) => {
          if (token !== generation) return;
          if (data.type === 'ready') { clearTimeout(timeout); resolve(); }
          else if (data.type === 'error') { clearTimeout(timeout); reject(new Error(data.message)); }
          else if (data.type === 'loading') {
            const text = data.phase === 'model' ? `模型 ${Math.min(100, Math.round(data.loaded / data.total * 100))}%` :
              data.phase === 'wasm' ? '启动识别' : '加载框架';
            modeBadge.textContent = text;
            label(`${text}，首次加载较慢，之后会复用浏览器缓存。`);
          }
        };
        worker.postMessage({ type: 'init' });
      });
      if (token !== generation) return;
      if (handSelect.value !== 'off') await rig.load();
      if (token !== generation) return;
      mode = 'camera'; permissionPending = false; busy = false; lastSent = 0; videoTime = -1; lastResult = performance.now();
      inputModeSelect.disabled = false;
      budget?.activate(performanceSelect.value); lastMetricTime = performance.now(); lastMetricFrames = performanceStats.frames;
      canvas.classList.add('hand-input'); panel.classList.add('on'); preview.hidden = false; modeBadge.textContent = '摄像头';
      choose(); spells.externalInput = true; onEnter(); cameraButton.textContent = '关闭摄像头'; simButton.disabled = false;
      worker.onmessage = ({ data }) => {
        if (token !== generation) return;
        busy = false;
        if (data.type === 'result') {
          const now = performance.now();
          if (lastDetection && now - lastDetection < 2000) {
            const hz = 1000 / Math.max(1, now - lastDetection);
            detectionHz = detectionHz ? detectionHz * .75 + hz * .25 : hz;
          }
          lastDetection = now;
          performanceStats.frames++;
          performanceStats.inferenceMs = data.inferenceMs;
          averageInference = averageInference ? averageInference * .8 + data.inferenceMs * .2 : data.inferenceMs;
          performanceStats.latencyMs = performance.now() - data.timestamp;
          resolution.observe(data.points, performance.now(), latest?.pinched);
          receive(data.points);
        }
        else if (data.type === 'error') stop('识别已停止：' + data.message, true);
      };
      worker.onerror = () => { if (token === generation) stop('识别错误，摄像头已关闭。', true); };
      const frames = async (now) => {
        if (token !== generation || mode !== 'camera') return;
        // A timer decouples camera scheduling from a slow WebGL animation frame. Never queue a second inference.
        frameLoop = setTimeout(() => frames(performance.now()), 16);
        const interval = Math.max(budget?.detectionMs ?? 84, averageInference * 1.25,
          !gestureEnabled ? 150 : canAct() ? (latest?.tracked || latest?.coasting ? 0 : 140) : 160);
        if (busy || now - lastSent < interval || video.readyState < 2 || video.currentTime === videoTime) return;
        busy = true; lastSent = now; videoTime = video.currentTime;
        try {
          const dimensions = inputDimensions(video.videoWidth, video.videoHeight, resolution.width);
          if (!dimensions) { busy = false; return; }
          const { width, height } = dimensions;
          performanceStats.sourceWidth = video.videoWidth; performanceStats.sourceHeight = video.videoHeight;
          performanceStats.inputWidth = width; performanceStats.inputHeight = height;
          const bitmap = await createImageBitmap(video, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' });
          performanceStats.copyMs = performance.now() - now;
          if (token !== generation) { bitmap.close(); return; }
          worker.postMessage({ type: 'frame', frame: bitmap, timestamp: now }, [bitmap]);
        } catch (e) { if (token === generation) stop('无法读取摄像头画面：' + e.message, true); }
      };
      frameLoop = setTimeout(() => frames(performance.now()), 0);
    } catch (e) {
      if (token !== generation) return;
      const message = e.name === 'NotAllowedError' ? '摄像头权限未允许。仍可使用鼠标模拟。' : e.name === 'NotFoundError' ? '没有找到摄像头。仍可使用鼠标模拟。' : '摄像头启动失败：' + e.message;
      stop(message, true);
    }
  }
  return {
    get active() { return mode !== 'off' && gestureEnabled; }, get mode() { return mode; },
    get inputMode() { return mode !== 'off' && gestureEnabled ? 'gesture' : 'keyboard'; },
    get paused() { return isPaused(); },
    get performance() { return { ...performanceStats, hz: performance.now() - lastDetection < 1500 ? detectionHz : 0 }; },
    get inputQuality() { return { mode: resolution.mode, width: resolution.width, reason: resolution.reason }; },
    get state() { return latest; }, stop,
    get navigationMode() { return navigation.mode; },
    get lookDirection() { return navigation.direction; },
    navigate(input, dt, active) {
      if (!active || mode === 'off' || !gestureEnabled || navigationSelect.value === 'off' || tracker.pinched || bridge.casting || cleave?.busy) {
        navigation.reset(); return;
      }
      applyNavigation(input, navigation.read(performance.now(), dt));
    },
    update(dt, active) {
      if (mode === 'off') return;
      const now = performance.now();
      if (mode === 'camera' && now - metricsAt > 1000) {
        const hz = (performanceStats.frames - lastMetricFrames) * 1000 / Math.max(1, now - lastMetricTime);
        const { sourceWidth: sw, sourceHeight: sh, inputWidth: iw, inputHeight: ih } = performanceStats;
        const saving = sw * sh ? Math.round((1 - iw * ih / (sw * sh)) * 100) : 0;
        metrics.textContent = `游戏 ${Math.round(budget?.fps ?? 0)} FPS · 识别 ${hz.toFixed(1)} Hz · 推理 ${Math.round(averageInference)} ms\n输入 ${sw}×${sh} → ${iw}×${ih}（少 ${saving}% 像素）`;
        metrics.title = resolution.reason;
        metricsAt = lastMetricTime = now; lastMetricFrames = performanceStats.frames;
      }
      if (Number(select.value) !== spells.selected) select.value = String(spells.selected);
      if (!gestureEnabled) return;
      if (!active) { lost(); return; }
      for (const state of queue.splice(0)) bridge.apply(state, active);
      // Wall-clock watchdog: missing worker responses obey the same non-renewable grace deadline.
      if (mode === 'camera' && (now - lastResult > tracker.lostGraceMs ||
        (latest?.coasting && now - tracker.lastValidAt > tracker.lostGraceMs))) {
        latest = tracker.missing(now); bridge.apply(latest, active);
        modeBadge.textContent = latest.coasting ? '防抖' : '寻手';
        if (!latest.coasting) label('识别超时，施法已取消');
      }
      // Tracking continues to update the hand and target even if no gesture edge arrived this render frame.
      if (mode === 'camera' && !latest?.coasting) rig.update(latest);
    },
    cancel() { lost(); },
  };
}
