// Spatial downsampling, not JPEG/video encoding: preserve the full field of view and aspect ratio.
// These conservative rules are not a confidence/accuracy guarantee; true quality needs a live camera test.
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
export const INPUT_MODES = new Set(['auto', '320', '480', '640']);

export function inputDimensions(sourceWidth, sourceHeight, requestedWidth) {
  if (!(sourceWidth > 0 && sourceHeight > 0)) return null;
  // Never upscale a low-resolution camera. Scaling cannot create fingertip detail.
  const width = Math.max(1, Math.min(Math.floor(sourceWidth), requestedWidth));
  return { width, height: Math.max(1, Math.round(sourceHeight * width / sourceWidth)) };
}

export class HandResolution {
  constructor(mode = 'auto') { this.reset(mode); }
  reset(mode = this.mode) {
    this.mode = INPUT_MODES.has(mode) ? mode : 'auto';
    this.width = this.mode === 'auto' ? 480 : Number(this.mode);
    this.successes = 0; this.misses = 0; this.changedAt = -Infinity;
    this.previous = null; this.reason = this.mode === 'auto' ? '获取手部' : '手动指定';
  }
  setMode(mode) { this.reset(mode); }
  observe(points, now, pinched = false) {
    if (this.mode !== 'auto') return;
    const valid = Array.isArray(points) && points.length === 21 && points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y));
    const palm = valid ? Math.max(distance(points[0], points[9]), distance(points[5], points[17])) : 0;
    if (!valid || !Number.isFinite(palm) || palm < .02) {
      this.previous = null; this.successes = 0; this.misses++;
      if (this.misses >= 2) this.change(640, now, '丢失跟踪，高清重检');
      return;
    }
    this.misses = 0; this.successes++;
    const tip = points[8], movement = this.previous ? Math.hypot(tip.x - this.previous.x, tip.y - this.previous.y) : 0;
    this.previous = tip;
    const closeFingers = distance(points[4], tip) / palm < .65;
    const desired = palm < .18 ? 640 : palm < .26 ? 480 : 320;
    // Upgrade promptly for distant/small hands. Don't throw away detail during a pinch or fast stroke.
    if (desired > this.width) this.change(desired, now, '手部偏小，保留指尖细节');
    else if (desired < this.width && this.successes >= 8 && now - this.changedAt >= 1600 && !pinched && !closeFingers && movement < .06) {
      this.change(desired, now, '跟踪稳定，缩小识别输入');
    } else if (pinched || closeFingers) this.reason = '捏合期间保持分辨率';
  }
  change(width, now, reason) {
    if (width !== this.width) { this.width = width; this.changedAt = now; }
    this.reason = reason;
  }
}
