/* MediaPipe runs off the render thread. Frames never leave this browser. */
let detector = null;
self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      self.postMessage({ type: 'loading', phase: 'runtime' });
      const manifestResponse = await fetch('./assets.json', { cache: 'no-cache' });
      if (!manifestResponse.ok) throw new Error(`资源清单 HTTP ${manifestResponse.status}，请刷新后重试`);
      const assets = await manifestResponse.json();
      const url = name => new URL(assets[name].url, self.location.href).href;
      importScripts(url('vision_bundle.js'));
      const files = { wasmLoaderPath: url('wasm/vision_wasm_internal.js'), wasmBinaryPath: url('wasm/vision_wasm_internal.wasm') };
      self.postMessage({ type: 'loading', phase: 'model', loaded: 0, total: assets['hand_landmarker.task'].bytes });
      const response = await fetch(url('hand_landmarker.task'));
      if (!response.ok) throw new Error(`手部模型 HTTP ${response.status}`);
      const reader = response.body.getReader(), chunks = [];
      let length = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value); length += value.length;
        self.postMessage({ type: 'loading', phase: 'model', loaded: length, total: assets['hand_landmarker.task'].bytes });
      }
      if (length !== assets['hand_landmarker.task'].bytes) throw new Error('模型下载不完整，请重试');
      const model = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) { model.set(chunk, offset); offset += chunk.length; }
      self.postMessage({ type: 'loading', phase: 'wasm' });
      detector = await Vision.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: model, delegate: data.delegate === 'GPU' ? 'GPU' : 'CPU' },
        runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .65,
        minHandPresenceConfidence: .65, minTrackingConfidence: .65,
      });
      self.postMessage({ type: 'ready' });
    } catch (e) { self.postMessage({ type: 'error', message: String(e?.message ?? e) }); }
  } else if (data.type === 'frame') {
    try {
      const started = performance.now();
      const input = data.pixels ? new ImageData(new Uint8ClampedArray(data.pixels), data.width, data.height) : data.frame;
      const result = detector.detectForVideo(input, data.timestamp);
      self.postMessage({ type: 'result', points: result.landmarks[0] ?? null, timestamp: data.timestamp,
        inferenceMs: performance.now() - started });
    } catch (e) { self.postMessage({ type: 'error', message: String(e?.message ?? e) }); }
    finally { data.frame?.close(); }
  }
};
