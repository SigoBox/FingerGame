import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, PADS, SITES, LANES } from '../src/structures.js';
import { NEW_BUILDING_SITES } from '../src/extra-buildings.js';
import { overlapDepth } from '../src/physics/builder.ts';

const { builder, floors } = plan(() => 2);
const additions = ['barn', 'smithy', 'clocktower', 'market'];

test('all four added buildings have ground pads, floor surfaces and approach lanes', () => {
  for (const name of additions) {
    const [x, z] = SITES[name], pad = PADS.find(p => p.name === name);
    assert.ok(pad && Math.abs(x - pad.x) < pad.hx && Math.abs(z - pad.z) < pad.hz, name);
    assert.ok(floors.some(f => x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1), name);
    assert.ok(LANES.some(lane => lane.some(([lx, lz]) => Math.hypot(lx-x, lz-z) < 4)), name);
  }
});

test('new sites do not occupy existing building pads or the meadow edge', () => {
  for (const name of Object.keys(NEW_BUILDING_SITES)) {
    const own = PADS.find(p => p.name === name);
    assert.ok(Math.hypot(own.x, own.z + 4) + Math.hypot(own.hx, own.hz) < 84);
    for (const other of PADS.filter(p => p.name !== name)) {
      assert.ok(Math.abs(own.x-other.x) >= own.hx+other.hx || Math.abs(own.z-other.z) >= own.hz+other.hz,
        `${name} overlaps ${other.name}`);
    }
  }
});

test('new building pieces have finite positive bodies and valid weld references', () => {
  for (const piece of builder.pieces) {
    assert.ok([...piece.pos, ...piece.size, ...piece.rot].every(Number.isFinite));
    assert.ok(piece.size.every(n => n > 0));
  }
  for (const weld of builder.welds) {
    assert.ok(builder.pieces[weld.a] && builder.pieces[weld.b] && weld.a !== weld.b);
    assert.ok(weld.at.every(Number.isFinite));
  }
});

test('every clock tower and market piece is anchored through welds, not floating', () => {
  for (const name of Object.keys(NEW_BUILDING_SITES)) {
    const pieces = builder.pieces.filter(p => p.group === name);
    const ids = new Set(pieces.map(p => p.id)), reached = new Set(pieces.filter(p => p.fixed).map(p => p.id));
    let changed = true;
    while (changed) {
      changed = false;
      for (const w of builder.welds) {
        if (!ids.has(w.a) || !ids.has(w.b) || (!reached.has(w.a) && !reached.has(w.b))) continue;
        for (const id of [w.a, w.b]) if (!reached.has(id)) { reached.add(id); changed = true; }
      }
    }
    assert.equal(reached.size, pieces.length, name);
    assert.ok(pieces.filter(p => !p.fixed).length < 400, `${name} piece budget`);
  }
});

test('new dynamic pieces do not begin intersecting each other', () => {
  for (const name of Object.keys(NEW_BUILDING_SITES)) {
    const pieces = builder.pieces.filter(p => p.group === name && !p.fixed);
    for (let i=0;i<pieces.length;i++) for (let j=i+1;j<pieces.length;j++) {
      assert.ok(overlapDepth(pieces[i],pieces[j]) <= .015,
        `${name}: ${pieces[i].role} intersects ${pieces[j].role}`);
    }
  }
});

test('clock tower and market have distinct structure and roof silhouettes', () => {
  const clock = builder.pieces.filter(p => p.group === 'clocktower');
  const market = builder.pieces.filter(p => p.group === 'market');
  assert.equal(clock.filter(p => p.role === 'clock-face').length, 2);
  assert.equal(clock.filter(p => p.role === 'clock-hand').length, 4);
  assert.equal(clock.filter(p => p.role === 'belfry-post').length, 4);
  assert.ok(clock.some(p => p.role === 'spire'));
  assert.equal(market.filter(p => p.role === 'counter').length, 3);
  assert.equal(market.filter(p => p.role === 'post').length, 8);
  assert.equal(market.filter(p => ['banner','sail'].includes(p.role)).length, 24);
  assert.ok(market.some(p => p.role === 'ridge'));
});

test('generation is deterministic and uses the ground height at each new site', () => {
  const again = plan(() => 2).builder;
  assert.deepEqual(again.pieces, builder.pieces);
  assert.deepEqual(again.welds, builder.welds);
  const raised = plan(() => 9).builder;
  for (const name of Object.keys(NEW_BUILDING_SITES)) {
    const original = builder.pieces.filter(p => p.group === name);
    const shifted = raised.pieces.filter(p => p.group === name);
    assert.equal(original.length, shifted.length);
    for (let i=0;i<original.length;i++) {
      assert.ok(Math.abs(shifted[i].pos[2]-original[i].pos[2]-7) < 1e-9);
    }
  }
});
