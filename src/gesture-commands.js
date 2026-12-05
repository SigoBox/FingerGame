// Static number poses reuse the existing 21 landmarks; no extra recognition model.
import { handShape } from './hand-shape.js';
export function commandNumber(points) {
  const shape = handShape(points);
  if (!shape || shape.ratio < .55) return 0; // a pinch is never a command
  // An easier alternative "3": thumb + index + middle, with ring/little curled.
  if (shape.thumbExtended && shape.fingers.join(',') === '1,1,-1,-1') return 3;
  // Ring finger is naturally harder to straighten, and the thumb need not be pressed flat.
  const ring = shape.fingerMetrics[2], little = shape.fingerMetrics[3];
  if (shape.fingers[0] === 1 && shape.fingers[1] === 1 && ring.reach > 1.08 && ring.length > .42 &&
      little.reach < 1.08 && little.length < .65 && shape.thumbCompact) return 3;
  // Require a folded thumb: a fully open palm must remain a neutral/aiming pose, not "4".
  if (!shape.thumbFolded) return 0;
  const pose = shape.fingers.join(',');
  return ({ '1,1,-1,-1': 2, '1,1,1,-1': 3, '1,1,1,1': 4 })[pose] ?? 0;
}

const COMMANDS = { 2: 'toggleInput', 3: 'next', 4: 'mouse' };
export class GestureCommands {
  constructor({ releaseMs = 300, maxGapMs = 400, repeatMs = 1000, holdMs = { 2: 650, 3: 300, 4: 1000 } } = {}) {
    this.releaseMs = releaseMs; this.maxGapMs = maxGapMs; this.repeatMs = repeatMs; this.holdMs = holdMs; this.reset();
  }
  reset() { this.candidate = 0; this.since = null; this.neutralSince = null; this.latched = false; this.latchedNumber = 0; this.firedAt = null; this.last = null; }
  update(points, now, { casting = false, paused = false, keyboard = false } = {}) {
    const number = commandNumber(points);
    const out = (phase, blockCast = false, action = null, progress = 0) => ({ phase, number, blockCast, action, progress });
    if (!Number.isFinite(now)) return out('idle');
    const missing = !Array.isArray(points) || points.length !== 21;
    if (missing) {
      // Missing detections interrupt a hold, but do not release a completed command's latch.
      this.candidate = 0; this.since = null; this.neutralSince = null; this.last = now;
      return out('idle', this.latched);
    }
    if (this.last !== null && now - this.last > this.maxGapMs) { this.candidate = 0; this.since = null; this.neutralSince = null; }
    this.last = now;
    const nextBlocked = casting || paused || keyboard;
    if (this.latched) {
      if (number) this.neutralSince = null;
      else {
        this.neutralSince ??= now;
        if (now - this.neutralSince >= this.releaseMs) {
          this.reset(); this.last = now;
          return out('idle');
        }
      }
      // Only 3 repeats. A new observation must still confirm 3; never queue
      // missed repeats or continue switching after loss, pause or an input handoff.
      if (this.latchedNumber === 3 && number === 3 && !nextBlocked) {
        if (this.candidate !== 3) { this.candidate = 3; this.since = now; }
        const progress = Math.min(1, (now - this.since) / this.holdMs[3], (now - this.firedAt) / this.repeatMs);
        if (progress >= 1) {
          this.firedAt = now;
          return out('triggered', true, COMMANDS[3], 1);
        }
        return out('holding', true, null, progress);
      }
      this.candidate = 0; this.since = null;
      return out('release', true);
    }
    if (!number || (number === 3 && nextBlocked)) {
      this.candidate = 0; this.since = null; return out('idle');
    }
    if (number !== this.candidate) { this.candidate = number; this.since = now; }
    const progress = Math.min(1, (now - this.since) / this.holdMs[number]);
    if (progress < 1) return out('holding', true, null, progress);
    this.latched = true; this.latchedNumber = number; this.firedAt = now; this.neutralSince = null;
    return out('triggered', true, COMMANDS[number], 1);
  }
}
