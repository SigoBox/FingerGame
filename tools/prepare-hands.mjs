// Bundle the runtime and pinned model locally; webcam frames never need a remote service.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = path.join(root, 'node_modules/@mediapipe/tasks-vision');
const dest = path.join(root, 'public/hand-tracking');
const modelURL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const expected = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1';
await fs.mkdir(dest, { recursive: true });
for (const name of ['vision_bundle.js', 'LICENSE', 'NOTICE']) await fs.copyFile(path.join(runtime, name), path.join(dest, name));
await fs.cp(path.join(runtime, 'wasm'), path.join(dest, 'wasm'), { recursive: true });
const modelPath = path.join(dest, 'hand_landmarker.task');
let model = await fs.readFile(modelPath).catch((e) => { if (e.code !== 'ENOENT') throw e; return null; });
if (!model) {
  console.log('Fetching the pinned MediaPipe hand model (7.8 MB)…');
  const response = await fetch(modelURL, { signal: AbortSignal.timeout(90000) });
  if (!response.ok) throw new Error(`Model download failed: HTTP ${response.status}`);
  model = Buffer.from(await response.arrayBuffer());
}
if (createHash('sha256').update(model).digest('hex') !== expected) throw new Error('Hand model checksum mismatch; no build was made.');
await fs.writeFile(modelPath, model);
// URLs change only when the bytes do, so repeat visits reuse the browser disk cache safely.
const files = ['vision_bundle.js', 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm', 'hand_landmarker.task'];
const assets = {};
for (const name of files) {
  const bytes = await fs.readFile(path.join(dest, name));
  assets[name] = { url: `${name}?v=${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}`, bytes: bytes.length };
}
await fs.writeFile(path.join(dest, 'assets.json'), JSON.stringify(assets, null, 2));
await fs.writeFile(path.join(dest, 'MODEL-SOURCE.txt'), `MediaPipe Hand Landmarker, float16, version 1\nSource: ${modelURL}\nSHA-256: ${expected}\nRuntime: @mediapipe/tasks-vision 1.3.0 (Apache-2.0); LICENSE and NOTICE are alongside this file.\n`);
console.log('Hand tracking assets prepared locally; model SHA-256 verified.');
