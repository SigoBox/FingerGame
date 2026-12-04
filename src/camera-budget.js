import { QualityGovernor } from './performance-meter.js';
// Global graphics quality and optional camera budget compose; neither can restore past the other.
export const CAMERA_PRESETS = {
  balanced: { label: '均衡', pixelRatio: .8, pixels: 800000, vegetation: .25, leaves: .35, fps: 60, shadowHz: 8, detectionMs: 84 },
  fast: { label: '低延迟', pixelRatio: .65, pixels: 500000, vegetation: .12, leaves: .2, fps: 60, shadowHz: 5, detectionMs: 100 },
  original: { label: '原画质', pixelRatio: Infinity, pixels: Infinity, vegetation: 1, leaves: 1, fps: Infinity, shadowHz: Infinity, detectionMs: 84 },
};
export const GRAPHICS_LEVELS = [
  { pixelRatio: .9, pixels: 1200000, vegetation: .42, leaves: .55, fps: 60, shadowHz: 10, samples: 0 },
  { pixelRatio: .78, pixels: 900000, vegetation: .30, leaves: .42, fps: 60, shadowHz: 8, samples: 0 },
  { pixelRatio: .65, pixels: 650000, vegetation: .20, leaves: .30, fps: 60, shadowHz: 6, samples: 0 },
  { pixelRatio: .55, pixels: 450000, vegetation: .12, leaves: .20, fps: 60, shadowHz: 4, samples: 0 },
];

export function cameraPixelRatio(original, width, height, preset) {
  return Math.min(original, preset.pixelRatio, Math.sqrt(preset.pixels / Math.max(1, width * height)));
}

export function createCameraBudget({ renderer, scene, makeAttribute, resized, qualityChanged = () => {}, dimensions = () => [innerWidth, innerHeight] }) {
  let saved = null, presetName = 'balanced', nextFrame = 0, nextShadow = 0, gameFrames = 0, spanStart = 0, fps = 0;
  let cameraOn = false, quality = 'original';
  const governor = new QualityGovernor();
  function effective() {
    const base = quality === 'original' ? { pixelRatio: Infinity, pixels: Infinity, vegetation: 1, leaves: 1, fps: Infinity, shadowHz: Infinity, samples: 4 } :
      GRAPHICS_LEVELS[quality === 'low' ? 3 : governor.level];
    if (!cameraOn) return base;
    const camera = CAMERA_PRESETS[presetName];
    return Object.fromEntries(Object.entries(base).map(([key, value]) => [key, key in camera ? Math.min(value, camera[key]) : value]));
  }
  let dimensionsKey = '';
  const sparseLeaves = new WeakMap();
  function restoreFoliage() {
    if (!saved) return;
    for (const item of saved.foliage) {
      if (item.range) item.range.setDensity(item.density);
      else item.geometry.instanceCount = item.count;
      if (item.attributes) for (const [key, attr] of Object.entries(item.attributes)) item.geometry.setAttribute(key, attr);
    }
  }
  function sparse(item, fraction) {
    let byRatio = sparseLeaves.get(item.geometry);
    if (!byRatio) { byRatio = new Map(); sparseLeaves.set(item.geometry, byRatio); }
    if (byRatio.has(fraction)) return byRatio.get(fraction);
    // Select across the WHOLE buffer, not its prefix: every tree keeps an evenly spread canopy.
    const count = Math.max(1, Math.floor(item.count * fraction)), attributes = {};
    for (const [key, attr] of Object.entries(item.attributes)) {
      const array = new attr.array.constructor(count * attr.itemSize);
      for (let i = 0; i < count; i++) {
        const at = Math.min(item.count - 1, Math.floor(i * item.count / count)) * attr.itemSize;
        array.set(attr.array.subarray(at, at + attr.itemSize), i * attr.itemSize);
      }
      attributes[key] = makeAttribute(array, attr.itemSize, attr.normalized);
    }
    const compact = { count, attributes }; byRatio.set(fraction, compact); return compact;
  }
  function resize() {
    if (!saved) return;
    const [w, h] = dimensions(), preset = effective();
    dimensionsKey = `${w}x${h}`;
    renderer.setPixelRatio(cameraPixelRatio(saved.pixelRatio, w, h, preset));
    renderer.setSize(w, h); resized();
  }
  function apply(name = presetName) {
    presetName = CAMERA_PRESETS[name] ? name : 'balanced';
    if (!saved) return;
    restoreFoliage();
    const preset = effective();
    for (const item of saved.foliage) {
      if (item.range) item.range.setDensity(item.density * preset.vegetation);
      else if (item.attributes && preset.leaves < 1) {
        const compact = sparse(item, preset.leaves);
        for (const [key, attr] of Object.entries(compact.attributes)) item.geometry.setAttribute(key, attr);
        item.geometry.instanceCount = compact.count;
      } else if (!item.attributes) item.geometry.instanceCount = Math.floor(item.count * preset.vegetation);
    }
    renderer.shadowMap.autoUpdate = preset.shadowHz === Infinity ? saved.shadowAutoUpdate : false;
    renderer.shadowMap.needsUpdate = true; nextShadow = nextFrame = 0;
    qualityChanged(preset);
    resize();
  }
  function capture() {
    if (saved) return;
    const foliage = [], seen = new Set();
    scene.traverse((o) => {
      const geometry = o.geometry;
      if (!geometry?.isInstancedBufferGeometry || seen.has(geometry)) return;
      if (!geometry.attributes.seed && !geometry.attributes.dabB) return;
      seen.add(geometry);
      const attributes = geometry.attributes.dabB ? Object.fromEntries(Object.entries(geometry.attributes).filter(([,a])=>a.isInstancedBufferAttribute)) : null;
      const range = geometry.userData?.vegetationRange;
      foliage.push({ geometry, count: geometry.instanceCount, attributes, range, density: range?.density ?? 1 });
    });
    saved = { pixelRatio: renderer.getPixelRatio(), shadowAutoUpdate: renderer.shadowMap.autoUpdate, foliage };
  }
  return {
    get active() { return cameraOn; }, get preset() { return presetName; }, get fps() { return fps; },
    get quality() { return quality; }, get level() { return governor.level; },
    get limits() { return { ...effective() }; },
    setQuality(name) {
      quality = ['auto', 'low', 'original'].includes(name) ? name : 'auto';
      governor.reset(); capture(); spanStart = 0; gameFrames = 0; apply();
    },
    get detectionMs() { return CAMERA_PRESETS[presetName].detectionMs; },
    setPreset(name) { apply(name); },
    activate(name = presetName) {
      capture(); cameraOn = true;
      spanStart = 0; gameFrames = 0; apply(name);
    },
    deactivate() {
      if (!saved) return;
      cameraOn = false; spanStart = 0; gameFrames = 0; fps = 0; apply();
    },
    beforeFrame(now) {
      if (!saved) return true;
      const [w,h] = dimensions(); if (`${w}x${h}` !== dimensionsKey) resize();
      const preset = effective();
      if (now + .5 < nextFrame) return false;
      nextFrame = now + (preset.fps === Infinity ? 0 : 1000 / preset.fps - 1);
      if (now >= nextShadow) { renderer.shadowMap.needsUpdate = true; nextShadow = now + 1000 / preset.shadowHz; }
      spanStart ||= now; gameFrames++;
      if (now - spanStart >= 1500) {
        const elapsed = now - spanStart;
        fps = gameFrames * 1000 / elapsed; spanStart = now; gameFrames = 0;
        // Do not interpret a paused/background interval or initial shader compilation as sustained load.
        if (quality === 'auto' && elapsed < 2400 && governor.observe(fps, Math.min(60, preset.fps))) apply();
      }
      return true;
    },
  };
}
