import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { createPlayerCollision, PLAYER_HEIGHT, PLAYER_RADIUS } from '../src/player-collision.js';
import { Walker } from '../src/player.js';
import { plan } from '../src/structures.js';

function fixture(pieces) {
  pieces = pieces.map(p => ({ role: 'wall', mat: 'stone', manual: false, rot: [0, 0, 0, 1], ...p }));
  const positions = new Float32Array(pieces.flatMap(p => p.pos));
  const rotations = new Float32Array(pieces.flatMap(p => p.rot));
  return { positions, rotations, collision: createPlayerCollision({ pieces, ids: pieces.map((_, i) => i), positions, rotations }) };
}
const flat = { pos: [0, 0, 2], size: [8, 8, .2], mat: 'tile', role: 'ridge', manual: true };
const incline = { pos: [0, 0, 3], size: [4, 5, .16], mat: 'tile', role: 'tile', manual: true,
  rot: [Math.sin(Math.PI / 8), 0, 0, Math.cos(Math.PI / 8)] };
const close = (actual, expected, tolerance = .02) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);

test('manual hay bales and crates block side entry, including fast motion', () => {
  for (const role of ['hay', 'crate', 'barrel']) {
    const { collision } = fixture([{ pos: [0, 0, .6], size: [1.2, 1, 1.2], role, manual: true }]);
    const before = new Vector3(-2, 0, 0), after = new Vector3(2, 0, 0);
    const hit = collision.move(after, before);
    assert.ok(hit.wall); assert.ok(after.x <= -.6 - PLAYER_RADIUS + .01);
  }
});

test('falling onto flat roofing lands on its upper surface without tunnelling', () => {
  const { collision } = fixture([flat]);
  const after = new Vector3(0, 0, 0);
  assert.ok(collision.move(after, new Vector3(0, 5, 0)).floor);
  close(after.y, 2.101);
  close(collision.support(0, 0, after.y, 0), 2.101);
});

test('ascending into a roof stops the head underneath it', () => {
  const { collision } = fixture([flat]);
  const after = new Vector3(0, 5, 0);
  assert.ok(collision.move(after, new Vector3(0, 0, 0)).ceiling);
  assert.ok(after.y + PLAYER_HEIGHT <= 1.9 + .005);
});

test('rotated roof supports falling players and keeps the true slope', () => {
  const { collision } = fixture([incline]);
  const heights = [];
  for (const z of [-.8, 0, .8]) {
    const after = new Vector3(0, 0, z);
    const hit = collision.move(after, new Vector3(0, 6, z));
    assert.ok(hit.floor);
    const h = collision.support(after.x, after.z, after.y, 0);
    close(after.y, h);
    heights.push(h);
  }
  assert.ok(Math.abs(heights[2] - heights[0]) > 1, JSON.stringify(heights));
});

test('space below a sloped roof remains traversable instead of becoming an AABB wall', () => {
  const { collision } = fixture([incline]);
  const after = new Vector3(0, 0, .3), before = new Vector3(0, 0, -.3);
  collision.move(after, before);
  close(after.z, .3); close(after.y, 0);
  assert.equal(collision.support(0, 0, 0, 0), 0);
});

test('sloped roof blocks upward dashes', () => {
  const { collision } = fixture([incline]);
  const after = new Vector3(0, 6, 0);
  const hit = collision.move(after, new Vector3(0, 0, 0));
  assert.ok(hit.ceiling);
  assert.ok(after.y < 2);
});

test('displaced or rotated destruction pieces lose stale colliders and reset restores them', () => {
  const { collision, positions, rotations } = fixture([flat]);
  close(collision.support(0, 0, 2.1, 0), 2.101);
  positions[0] = 3;
  assert.equal(collision.support(0, 0, 2.1, 0), 0);
  positions[0] = 0; rotations.set([1, 0, 0, 0]);
  assert.equal(collision.support(0, 0, 2.1, 0), 0);
  rotations.set([0, 0, 0, 1]);
  close(collision.support(0, 0, 2.1, 0), 2.101);
});

test('tree, ground and dormant earth are not duplicated as player prop collision', () => {
  const { collision } = fixture([
    { pos: [0, 0, 1], size: [3, 3, 2], role: 'tree' },
    { pos: [0, 0, -1], size: [3, 3, 2], mat: 'ground' },
    { pos: [0, 0, 1], size: [3, 3, 2], mat: 'earth' },
  ]);
  assert.equal(collision.count, 0);
});

test('capsule corners are rounded, not a square expanded footprint', () => {
  const { collision } = fixture([{ pos: [0, 0, 1], size: [2, 2, 2] }]);
  const after = new Vector3(1.25, 0, 1.25);
  collision.move(after);
  close(after.x, 1.25); close(after.z, 1.25);
});

test('real roof tiles and all seven manual hay bales become collidable', () => {
  const { builder } = plan(() => 0);
  const pieces = builder.pieces.filter(p => !p.fixed && (p.role === 'hay' || p.role === 'tile'));
  const { collision } = fixture(pieces);
  assert.equal(pieces.filter(p => p.role === 'hay').length, 7);
  assert.equal(collision.count, pieces.length);
  for (const p of pieces.filter(p => p.role === 'hay')) {
    const x = p.pos[0], z = -p.pos[1], top = p.pos[2] + p.size[2] / 2;
    assert.ok(collision.support(x, z, top, -1) >= top - .01);
  }
});

function walking(collision) {
  const world = { start: { x: 0, z: 0, yaw: 0 }, ground: () => 0, colliders: [], home: [0, 0], edge: 100,
    blockers: (f, prev, options) => collision.move(f, prev, options), walk: (x, z, y) => collision.support(x, z, y, 0) };
  return new Walker(world);
}
const input = () => ({ look: { x: 0, y: 0 }, move: { x: 0, y: 0 }, jump: false, jumpHeld: false, sprint: false });

test('Walker lands and stays on a roof, then falls when leaving its edge', () => {
  const { collision } = fixture([flat]);
  const walker = walking(collision); walker.feet.set(0, 5, 0); walker.grounded = false;
  for (let i = 0; i < 150; i++) walker.update(1 / 60, input());
  close(walker.feet.y, 2.101); assert.ok(walker.grounded);
  walker.shove(6, 0);
  walker.update(1 / 60, input()); assert.equal(walker.grounded, false);
  for (let i = 0; i < 90; i++) walker.update(1 / 60, input());
  close(walker.feet.y, 0);
});

test('Walker jump and vertical shove do not go through overhead roof', () => {
  const { collision } = fixture([flat]);
  const walker = walking(collision);
  let highest = 0;
  for (let i = 0; i < 60; i++) { const p = input(); p.jump = i === 0; walker.update(1 / 60, p); highest = Math.max(highest, walker.feet.y); }
  assert.ok(highest + PLAYER_HEIGHT <= 1.905);
  walker.shove(0, 0, 5);
  assert.ok(walker.feet.y + PLAYER_HEIGHT <= 1.905);
});

test('grounded player can step over a low roof ridge but not a hay bale', () => {
  const { collision } = fixture([flat, { pos: [0, 0, 2.17], size: [8, .2, .14], role: 'ridge', manual: true }]);
  const walker = walking(collision); walker.feet.set(0, 2.101, -1); walker.grounded = true;
  walker.shove(0, 2);
  assert.ok(walker.feet.z > .5, JSON.stringify(walker.feet));
  const { collision: blocked } = fixture([{ pos: [0, 0, .6], size: [1.2, 1, 1.2], role: 'hay', manual: true }]);
  const other = walking(blocked); other.feet.set(-2, 0, 0); other.shove(4, 0);
  assert.ok(other.feet.x < -.89);
});

test('walking repeatedly into a coursed wall cannot climb or cross it', () => {
  const wall = Array.from({ length: 12 }, (_, i) => ({ pos: [0, 0, .225 + .45 * i], size: [.45, 6, .45] }));
  const { collision } = fixture(wall);
  const walker = walking(collision); walker.feet.set(-2, 0, 0); walker.yaw = Math.PI / 2;
  for (let i = 0; i < 180; i++) walker.update(1 / 60, { ...input(), move: { x: 0, y: 1 } });
  assert.ok(walker.feet.x < -.5); close(walker.feet.y, 0);
});
