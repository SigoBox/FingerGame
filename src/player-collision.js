// An upright player capsule against the actual boxes used to build the village.
// `manual` describes weld generation, not whether a piece is solid to a player.
export const PLAYER_RADIUS = .3;
export const PLAYER_HEIGHT = 1.8;
const SKIN = .001, STEP = .3, CELL = 4, MAX_MOVE = .12, WALKABLE = .55;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (x, half) => Math.max(-half, Math.min(half, x));
const physicsToWorld = ([x, y, z]) => [x, z, -y];

function rotate(q, v) {
  const [x, y, z, w] = q, [a, b, c] = v;
  const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx];
}
const axesOf = q => [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(v => physicsToWorld(rotate(q, v)));
const local = (box, point) => {
  const delta = point.map((v, i) => v - box.center[i]);
  return box.axes.map(axis => dot(axis, delta));
};
const direction = (box, v) => [0, 1, 2].map(i => box.axes[0][i] * v[0] + box.axes[1][i] * v[1] + box.axes[2][i] * v[2]);

// Along a segment, squared distance to a box is a piecewise quadratic. Checking
// each interval gives an exact capsule/box distance, including edges and corners.
function intervals(a, d, half, end = 1) {
  const times = [0, end];
  for (let i = 0; i < 3; i++) if (Math.abs(d[i]) > 1e-10) {
    for (const face of [-half[i], half[i]]) {
      const t = (face - a[i]) / d[i];
      if (t > 0 && t < end) times.push(t);
    }
  }
  return times.sort((x, y) => x - y);
}
function coefficients(a, d, half, middle) {
  let A = 0, B = 0, C = 0;
  for (let i = 0; i < 3; i++) {
    const p = a[i] + d[i] * middle;
    if (Math.abs(p) <= half[i]) continue;
    const offset = a[i] - Math.sign(p) * half[i];
    A += d[i] ** 2; B += 2 * d[i] * offset; C += offset ** 2;
  }
  return [A, B, C];
}
function closestSegment(a, d, half) {
  const times = intervals(a, d, half);
  let best = Infinity, difference = [0, 0, 0];
  const sample = t => {
    const delta = a.map((v, i) => v + d[i] * t - clamp(v + d[i] * t, half[i]));
    const distance = dot(delta, delta);
    if (distance < best) { best = distance; difference = delta; }
  };
  for (let j = 1; j < times.length; j++) {
    const lo = times[j - 1], hi = times[j], [A, B] = coefficients(a, d, half, (lo + hi) / 2);
    sample(lo); sample(hi);
    if (A > 1e-12) sample(Math.max(lo, Math.min(hi, -B / (2 * A))));
  }
  return { distance: Math.sqrt(best), difference };
}

function penetration(box, feet) {
  const lower = local(box, [feet.x, feet.y + PLAYER_RADIUS, feet.z]);
  const length = PLAYER_HEIGHT - 2 * PLAYER_RADIUS;
  const delta = box.axes.map(axis => axis[1] * length);
  const near = closestSegment(lower, delta, box.half);
  if (near.distance >= PLAYER_RADIUS) return null;
  if (near.distance > 1e-7) return {
    depth: PLAYER_RADIUS - near.distance,
    normal: direction(box, near.difference.map(v => v / near.distance)),
  };
  // An already embedded capsule: choose the smallest separating face rather
  // than assigning an arbitrary vertical direction or leaving it in the box.
  const center = lower.map((v, i) => v + delta[i] / 2);
  let depth = Infinity, normal = null;
  for (let i = 0; i < 3; i++) {
    const overlap = box.half[i] + PLAYER_RADIUS + Math.abs(delta[i]) / 2 - Math.abs(center[i]);
    if (overlap < depth) { depth = overlap; normal = box.axes[i].map(v => v * (Math.sign(center[i]) || 1)); }
  }
  return { depth, normal };
}

// First contact of the capsule's lower sphere moving down. This yields the
// rounded support height on pitched roofs without treating their AABB as solid.
function supportOn(box, x, z, top, bottom) {
  const a = local(box, [x, top + PLAYER_RADIUS, z]), d = box.axes.map(axis => -axis[1]);
  const end = top - bottom, times = intervals(a, d, box.half, end), radius2 = PLAYER_RADIUS ** 2;
  for (let j = 1; j < times.length; j++) {
    const lo = times[j - 1], hi = times[j], [A, B, C0] = coefficients(a, d, box.half, (lo + hi) / 2);
    const C = C0 - radius2;
    let t = null;
    if (A * lo * lo + B * lo + C <= 1e-10) t = lo;
    else if (A > 1e-12) {
      const determinant = B * B - 4 * A * C;
      if (determinant >= 0) {
        const root = (-B - Math.sqrt(determinant)) / (2 * A);
        if (root >= lo - 1e-8 && root <= hi + 1e-8) t = Math.max(lo, root);
      }
    }
    if (t === null) continue;
    const q = a.map((v, i) => v + d[i] * t - clamp(v + d[i] * t, box.half[i]));
    const distance = Math.hypot(...q);
    if (distance < 1e-7) return null; // below/inside a roof is not standing above it
    const normal = direction(box, q.map(v => v / distance));
    return normal[1] >= WALKABLE ? top - t + SKIN : null;
  }
  return null;
}

export function createPlayerCollision({ pieces, ids, positions, rotations }) {
  const grid = new Map(), boxes = [];
  for (const [slot, id] of ids.entries()) {
    const piece = pieces[id];
    if (piece.role === 'tree' || piece.mat === 'ground' || piece.mat === 'earth') continue;
    const center = physicsToWorld(piece.pos), axes = axesOf(piece.rot), half = piece.size.map(v => v / 2);
    const extent = [0, 1, 2].map(i => axes.reduce((n, axis, j) => n + Math.abs(axis[i]) * half[j], .2));
    const box = { slot, piece, half, center, axes, original: center, seen: 0, extent };
    boxes.push(box);
    for (let x = Math.floor((center[0] - extent[0]) / CELL); x <= Math.floor((center[0] + extent[0]) / CELL); x++) {
      for (let z = Math.floor((center[2] - extent[2]) / CELL); z <= Math.floor((center[2] + extent[2]) / CELL); z++) {
        const key = `${x},${z}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(box);
      }
    }
  }
  let queryId = 0;
  function nearby(x, z, radius = PLAYER_RADIUS) {
    const list = [], stamp = ++queryId;
    for (let ix = Math.floor((x - radius) / CELL); ix <= Math.floor((x + radius) / CELL); ix++) {
      for (let iz = Math.floor((z - radius) / CELL); iz <= Math.floor((z + radius) / CELL); iz++) {
        for (const box of grid.get(`${ix},${iz}`) ?? []) {
          if (box.seen === stamp) continue;
          box.seen = stamp;
          const { slot, piece } = box, at = slot * 3, turn = slot * 4;
          const current = [positions[at], positions[at + 2], -positions[at + 1]];
          // Preserve destruction: displaced/tumbling debris must not leave an
          // invisible collider at its old position. Reset restores these poses.
          if (Math.hypot(...current.map((v, i) => v - box.original[i])) > .15) continue;
          const rot = Array.from(rotations.subarray(turn, turn + 4));
          if (Math.abs(dotQuaternion(rot, piece.rot)) < .995) continue;
          box.center = current; box.axes = axesOf(rot);
          list.push(box);
        }
      }
    }
    return list;
  }
  function move(feet, previous = feet, { stepUp = false } = {}) {
    const from = { x: previous.x, y: previous.y, z: previous.z };
    const delta = { x: feet.x - from.x, y: feet.y - from.y, z: feet.z - from.z };
    const steps = Math.max(1, Math.ceil(Math.hypot(delta.x, delta.y, delta.z) / MAX_MOVE));
    let dy = delta.y / steps;
    const result = { floor: false, ceiling: false, wall: false };
    feet.x = from.x; feet.y = from.y; feet.z = from.z;
    for (let step = 0; step < steps; step++) {
      feet.x += delta.x / steps; feet.y += dy; feet.z += delta.z / steps;
      if (stepUp && Math.abs(delta.y) < 1e-7 && Math.hypot(delta.x, delta.z) > 1e-7) {
        const raised = support(feet.x, feet.z, feet.y, feet.y);
        if (raised > feet.y + SKIN && raised <= feet.y + STEP) {
          const candidate = { x: feet.x, y: raised, z: feet.z };
          const clear = nearby(feet.x, feet.z).every(box => (penetration(box, candidate)?.depth ?? 0) < SKIN);
          if (clear) { feet.y = raised; result.floor = true; }
        }
      }
      for (let pass = 0; pass < 5; pass++) {
        let corrected = false;
        for (const box of nearby(feet.x, feet.z)) {
          if (feet.y > box.center[1] + box.extent[1] + .2 || feet.y + PLAYER_HEIGHT < box.center[1] - box.extent[1] - .2) continue;
          const hit = penetration(box, feet);
          if (!hit || hit.depth < 1e-7) continue;
          const [x, y, z] = hit.normal, depth = hit.depth + SKIN;
          feet.x += x * depth; feet.y += y * depth; feet.z += z * depth;
          result.floor ||= y >= WALKABLE;
          result.ceiling ||= y <= -WALKABLE;
          result.wall ||= Math.abs(y) < WALKABLE;
          // Do not keep feeding gravity/jump displacement into a supporting
          // plane: that would slide a landed player off a roof in one frame.
          if ((y >= WALKABLE && dy < 0) || (y <= -WALKABLE && dy > 0)) dy = 0;
          corrected = true;
        }
        if (!corrected) break;
      }
    }
    return result;
  }
  function support(x, z, y, ground = -1000) {
    const top = y + STEP;
    let height = ground;
    for (const box of nearby(x, z)) {
      if (box.center[1] - box.extent[1] > top + PLAYER_RADIUS || box.center[1] + box.extent[1] < height) continue;
      const hit = supportOn(box, x, z, top, height);
      if (hit !== null && hit > height && hit <= top) height = hit;
    }
    return height;
  }
  return { move, support, get count() { return boxes.length; } };
}

const dotQuaternion = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
