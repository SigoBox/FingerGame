import { handShape } from './hand-shape.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const centre = points => {
  const ids = [0, 5, 9, 13, 17];
  return { x: 1 - 2 * ids.reduce((sum, i) => sum + points[i].x, 0) / ids.length,
    y: 1 - 2 * ids.reduce((sum, i) => sum + points[i].y, 0) / ids.length };
};
const DIRECTIONS = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, up: { x: 0, y: 1 }, down: { x: 0, y: -1 } };

// Screen-space direction, including the same horizontal mirror as the camera preview.
// Reject foreshortened/diagonal observations and use a wider exit angle to avoid edge chatter.
export function thumbDirection(vector, { aspect = 1, previous = null } = {}) {
  if (!vector || !Number.isFinite(vector.x) || !Number.isFinite(vector.y)) return null;
  const x = vector.x * (Number.isFinite(aspect) && aspect > 0 ? aspect : 1), y = vector.y;
  const length = Math.hypot(x, y);
  if (length < .01) return null;
  const nx = x / length, ny = y / length, old = DIRECTIONS[previous];
  if (old && nx * old.x + ny * old.y >= .72) return previous;
  if (Math.abs(nx) >= .82) return nx > 0 ? 'right' : 'left';
  if (Math.abs(ny) >= .82) return ny > 0 ? 'up' : 'down';
  return null;
}

// A held-pose joystick. Lost tracking stops locomotion immediately, unlike spell coasting.
export class GestureNavigation {
  constructor({ holdMs = 200, directionMs = 160, moveConfirmMs = 90, smoothingMs = 120,
    maxGapMs = 250, deadZone = .13, range = .44 } = {}) {
    this.holdMs = holdMs; this.maxGapMs = maxGapMs; this.deadZone = deadZone; this.range = range;
    this.directionMs = directionMs; this.moveConfirmMs = moveConfirmMs; this.smoothingMs = smoothingMs;
    this.reset();
  }
  reset() {
    this.mode = null; this.candidate = null; this.since = null; this.last = null;
    this.anchor = null; this.position = null;
    this.direction = null; this.directionCandidate = null; this.directionSince = null;
    this.moveAxes = { x: { sign: 0, candidate: 0, since: null, samples: 0 },
      y: { sign: 0, candidate: 0, since: null, samples: 0 } };
  }
  observe(points, now, { blocked = false, aspect = 1 } = {}) {
    const shape = handShape(points), pose = shape?.pose;
    if (blocked || !['fist', 'thumb'].includes(pose) || !Number.isFinite(now)) { this.reset(); return; }
    if (this.last !== null && now - this.last > this.maxGapMs) this.reset();
    const dt = this.last === null ? 0 : Math.max(0, now - this.last);
    this.last = now;
    const p = centre(points);
    if (pose !== this.candidate) {
      this.mode = null; this.candidate = pose; this.since = now;
      this.anchor = null; this.position = p;
      this.direction = null; this.directionCandidate = null; this.directionSince = null;
      for (const axis of Object.values(this.moveAxes)) Object.assign(axis, { sign: 0, candidate: 0, since: null, samples: 0 });
    }
    if (pose === 'thumb') {
      const next = thumbDirection(shape.thumbVector, { aspect, previous: this.direction });
      if (next !== this.directionCandidate) {
        this.directionCandidate = next; this.directionSince = now; this.direction = null;
      }
      if (next && now - this.directionSince >= this.directionMs) this.direction = next;
    }
    if (!this.mode) {
      if (now - this.since >= this.holdMs) {
        this.mode = pose; this.anchor = { ...p }; this.position = p;
      }
      return;
    }
    const alpha = 1 - Math.exp(-dt / this.smoothingMs);
    this.position.x += (p.x - this.position.x) * alpha;
    this.position.y += (p.y - this.position.y) * alpha;
    if (pose === 'fist') {
      for (const key of ['x', 'y']) {
        const axis = this.moveAxes[key], raw = p[key] - this.anchor[key], offset = this.position[key] - this.anchor[key];
        // Stop from the fresh observation, not a lagging filter tail. A reversal cannot carry on in the old direction.
        if (Math.abs(raw) <= this.deadZone * .7 || (axis.sign && Math.sign(raw) !== axis.sign)) {
          Object.assign(axis, { sign: 0, candidate: 0, since: null, samples: 0 });
          if (Math.abs(raw) <= this.deadZone * .7) continue;
        }
        if (axis.sign) continue;
        const next = Math.abs(offset) >= this.deadZone && Math.sign(offset) === Math.sign(raw) ? Math.sign(offset) : 0;
        if (!next) { Object.assign(axis, { candidate: 0, since: null, samples: 0 }); continue; }
        if (next !== axis.candidate) { axis.candidate = next; axis.since = now; axis.samples = 1; }
        else axis.samples++;
        if (axis.samples >= 2 && now - axis.since >= this.moveConfirmMs) axis.sign = next;
      }
    }
  }
  read(now, dt) {
    const out = { mode: null, move: { x: 0, y: 0 }, look: { x: 0, y: 0 } };
    if (!Number.isFinite(now) || this.last === null || now - this.last > this.maxGapMs) { this.reset(); return out; }
    if (!this.mode) return out;
    out.mode = this.mode;
    if (this.mode === 'fist') {
      const axis = key => {
        const offset = this.position[key] - this.anchor[key], sign = this.moveAxes[key].sign;
        if (!sign || Math.sign(offset) !== sign) return 0;
        // Smaller exit threshold and quadratic response avoid start/stop chatter near the boundary.
        const amount = clamp((Math.abs(offset) - this.deadZone * .7) / (this.range - this.deadZone * .7), 0, 1);
        return sign * amount * amount;
      };
      const x = axis('x'), y = axis('y');
      const size = Math.max(1, Math.hypot(x, y));
      out.move = { x: x / size * .7, y: y / size * .7 };
    } else {
      const seconds = Number.isFinite(dt) ? clamp(dt, 0, .05) : 0;
      const direction = DIRECTIONS[this.direction];
      if (direction) out.look = { x: direction.x * 1.6 * seconds, y: -direction.y * 1.1 * seconds };
    }
    return out;
  }
}

export function applyNavigation(input, motion) {
  for (const axis of ['x', 'y']) {
    if (Math.abs(motion.move[axis]) > Math.abs(input.move[axis])) input.move[axis] = motion.move[axis];
    input.look[axis] += motion.look[axis];
  }
  const size = Math.max(1, Math.hypot(input.move.x, input.move.y));
  input.move.x /= size; input.move.y /= size;
}
