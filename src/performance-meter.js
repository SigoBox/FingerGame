// Counts real submitted game frames, never the unrelated preview/DOM animation loop.
export class PerformanceMeter {
  constructor() { this.frames = []; this.last = null; }
  frame(now, cpuMs = 0) {
    if (!Number.isFinite(now)) return;
    this.frames.push({ at: now, cpu: Math.max(0, cpuMs) }); this.last = now;
    this.trim(now);
  }
  trim(now) { while (this.frames.length && now - this.frames[0].at > 1500) this.frames.shift(); }
  read(now) {
    this.trim(now);
    if (this.last === null || now - this.last > 700 || this.frames.length < 2) return { fps: 0, cpuMs: 0 };
    const span = now - this.frames[0].at;
    return { fps: (this.frames.length - 1) * 1000 / Math.max(1, span),
      cpuMs: this.frames.reduce((n, f) => n + f.cpu, 0) / this.frames.length };
  }
}

export class QualityGovernor {
  constructor() { this.reset(); }
  reset() { this.level = 0; this.slow = 0; this.fast = 0; }
  observe(fps, target = 60) {
    if (!(fps > 0)) { this.slow = this.fast = 0; return false; }
    this.slow = fps < target * .78 ? this.slow + 1 : 0;
    this.fast = fps > target * .95 ? this.fast + 1 : 0;
    if (this.slow >= 2 && this.level < 3) { this.level++; this.slow = this.fast = 0; return true; }
    if (this.fast >= 8 && this.level > 0) { this.level--; this.slow = this.fast = 0; return true; }
    return false;
  }
}
