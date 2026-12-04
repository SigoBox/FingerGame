// Camera-independent gesture interpretation. Nothing here starts a camera or casts a spell.
import { handShape } from './hand-shape.js';
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

export class GestureState {
  constructor({ close = 0.4, open = 0.5, stableMs = 70, pinchMs = 45, releaseMs = 140, lostGraceMs = 350, poseCancelMs = 140 } = {}) {
    this.close = close; this.open = open; this.stableMs = stableMs;
    this.pinchMs = pinchMs;
    this.releaseMs = releaseMs; this.lostGraceMs = lostGraceMs;
    this.poseCancelMs = poseCancelMs;
    this.reset();
  }

  reset() {
    this.pinched = false; this.armed = false; this.candidate = false;
    this.candidateSince = null; this.openSince = null; this.previousTime = null;
    this.cursor = null;
    this.lastValidAt = null; this.lastPoints = null; this.releaseSamples = 0; this.recovering = false;
    this.closeSamples = 0;
    this.blockedSince = null; this.blockedSamples = 0;
  }

  /** Keep a confirmed pinch briefly, but freeze its endpoint: never invent motion while blind. */
  missing(now) {
    this.candidate = this.pinched; this.candidateSince = null; this.releaseSamples = 0; this.closeSamples = 0;
    const age = this.lastValidAt === null ? Infinity : now - this.lastValidAt;
    if (Number.isFinite(now) && this.pinched && age >= 0 && age <= this.lostGraceMs) {
      this.recovering = true;
      return { tracked: false, coasting: true, pinched: true, armed: this.armed, event: null,
        cursor: { ...this.cursor }, points: this.lastPoints, staleMs: age };
    }
    const event = this.pinched ? 'cancel' : null;
    this.reset();
    return { tracked: false, coasting: false, pinched: false, event, cursor: null, points: null, armed: false };
  }

  update(points, now) {
    const shape = handShape(points);
    if (!shape || !Number.isFinite(now)) {
      return this.missing(now);
    }
    // A stalled worker may return a pinch after the grace deadline without ever reporting a miss.
    // Cancel that old gesture first. A fresh open hand is required before another cast.
    if (this.pinched && this.lastValidAt !== null && now - this.lastValidAt > this.lostGraceMs) return this.missing(now);
    const ratio = shape.ratio;
    const target = { x: clamp(1 - points[8].x * 2, -0.96, 0.96), y: clamp(1 - points[8].y * 2, -0.9, 0.9) };
    // A curled fist can put thumb and index tips together. Distance alone is not a pinch.
    // A single blurred fist-like sample freezes an existing spell; a held pose CANCELS, never fires.
    if (shape.pose) {
      if (this.pinched) {
        this.blockedSince ??= now; this.blockedSamples++;
        if (now - this.blockedSince < this.poseCancelMs || this.blockedSamples < 2) {
          return { ...this.missing(now), pose: shape.pose, blocked: true };
        }
      }
      const event = this.pinched ? 'cancel' : null;
      this.reset();
      return { tracked: true, coasting: false, pinched: false, armed: false, event, ratio,
        cursor: target, points, pose: shape.pose, blocked: true };
    }
    this.blockedSince = null; this.blockedSamples = 0;
    const dt = this.previousTime === null ? 100 : clamp(now - this.previousTime, 0, 150);
    this.cursor ??= { ...target };
    // During an unconfirmed release, retain the last pinched endpoint rather than trusting a blurred tip.
    if (!this.pinched || ratio < this.open) {
      const travel = Math.hypot(target.x - this.cursor.x, target.y - this.cursor.y);
      const deadBand = clamp(shape.scale * .04, .004, .01);
      if (travel > deadBand) {
        // Stronger filtering when nearly still; fast intentional strokes remain responsive.
        const speed = travel / Math.max(.001, dt / 1000);
        const blend = clamp((speed - .2) / 1.8, 0, 1);
        const alpha = 1 - Math.exp(-dt / (70 - 40 * blend));
        this.cursor.x += (target.x - this.cursor.x) * alpha;
        this.cursor.y += (target.y - this.cursor.y) * alpha;
      }
    }
    this.previousTime = now;
    this.lastValidAt = now; this.lastPoints = points; this.recovering = false;

    // Require an open hand first. Starting/restarting the camera with a pinch must never cast.
    if (!this.armed) {
      if (ratio >= this.open) {
        this.openSince ??= now;
        if (now - this.openSince >= this.stableMs) this.armed = true;
      } else this.openSince = null;
    }
    const next = this.pinched ? ratio < this.open : this.armed && ratio <= this.close;
    if (next !== this.candidate) { this.candidate = next; this.candidateSince = now; }
    this.releaseSamples = this.pinched && !next ? this.releaseSamples + 1 : 0;
    this.closeSamples = !this.pinched && next ? this.closeSamples + 1 : 0;
    let event = null;
    const stableFor = next ? this.pinchMs : this.releaseMs;
    if (next !== this.pinched && now - (this.candidateSince ?? now) >= stableFor &&
      (next ? this.closeSamples >= 2 : this.releaseSamples >= 2)) {
      this.pinched = next;
      event = next ? 'start' : 'end';
    }
    return { tracked: true, coasting: false, pinched: this.pinched, armed: this.armed, event, ratio,
      cursor: { ...this.cursor }, points };
  }
}

// Explicit mouse simulation, also used by automated tests. Not a camera detection result.
export function simulatedHand(x = 0, y = 0, pinch = false) {
  const cx = (1 - x) / 2, cy = (1 - y) / 2;
  const offsets = [[0.015, .2], [.07, .15], [.09, .1], [.07, .055], [.065, .015],
    [.015, .11], [.008, .065], [.004, .025], [0, 0], [-.025, .11], [-.03, .055], [-.035, .005], [-.038, -.035],
    [-.065, .12], [-.075, .065], [-.08, .02], [-.082, -.015], [-.1, .14], [-.12, .1], [-.13, .065], [-.135, .035]];
  const points = offsets.map(([dx, dy]) => ({ x: cx + dx, y: cy + dy, z: 0 }));
  if (pinch) points[4] = { x: cx + .018, y: cy + .012, z: 0 };
  return points;
}

// Explicit keyboard-driven fixtures for the camera command path; never mistaken for real detections.
export function simulatedCommandHand(number, x = 0, y = 0) {
  const points = simulatedHand(x, y, false);
  points[4] = { x: points[5].x - .01, y: points[5].y + .025, z: 0 };
  const fold = (base, pip, dip, tip) => {
    points[dip] = { x: points[base].x - .01, y: points[base].y + .015, z: -.005 };
    points[tip] = { x: points[base].x, y: points[base].y + .045, z: -.01 };
  };
  if (number === 2) fold(13,14,15,16);
  if (number === 2 || number === 3) fold(17,18,19,20);
  return points;
}

export function simulatedPoseHand(pose, x = 0, y = 0) {
  if (pose === 'thumb') return simulatedThumbHand('up', x, y);
  const points = simulatedCommandHand(2, x, y);
  for (const [base, dip, tip] of [[5, 7, 8], [9, 11, 12]]) {
    if (pose === 'point' && base === 5) continue;
    points[dip] = { x: points[base].x - .01, y: points[base].y + .015, z: -.005 };
    points[tip] = { x: points[base].x, y: points[base].y + .045, z: -.01 };
  }
  // Deliberately close to the index: this is the original false-positive case.
  if (pose === 'fist') points[4] = { ...points[8], x: points[8].x + .01 };
  return points;
}

export function simulatedThumbHand(direction = 'up', x = 0, y = 0) {
  const points = simulatedPoseHand('fist', x, y);
  const vectors = { up: [0, -.15], down: [0, .15], left: [.15, 0], right: [-.15, 0], diagonal: [-.106, -.106] };
  const [dx, dy] = vectors[direction] ?? vectors.up;
  points[3] = { x: points[2].x + dx * .5, y: points[2].y + dy * .5, z: 0 };
  points[4] = { x: points[2].x + dx, y: points[2].y + dy, z: 0 };
  return points;
}
