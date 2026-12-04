import test from 'node:test';
import assert from 'node:assert/strict';
import { GestureNavigation, applyNavigation, thumbDirection } from '../src/gesture-navigation.js';
import { simulatedHand, simulatedPoseHand, simulatedCommandHand, simulatedThumbHand } from '../src/gesture-state.js';
import { commandNumber } from '../src/gesture-commands.js';
import { handShape } from '../src/hand-shape.js';

const pose = (kind, x = 0, y = 0) => simulatedPoseHand(kind, x, y);
function thumb(direction) {
  const nav = new GestureNavigation();
  for(const t of [0,100,200])nav.observe(simulatedThumbHand(direction),t);
  return nav;
}
function engage(kind = 'fist', x = 0, y = 0) {
  const nav = new GestureNavigation();
  nav.observe(pose(kind, x, y), 0); nav.observe(pose(kind, x, y), 100); nav.observe(pose(kind, x, y), 200);
  assert.equal(nav.mode, kind); return nav;
}

test('geometry separates fist, thumb direction, single finger, pinch and number commands', () => {
  assert.equal(handShape(pose('fist')).pose, 'fist');
  assert.equal(handShape(pose('point')).pose, 'point');
  assert.equal(handShape(simulatedHand(0, 0, true)).pose, null);
  for (const kind of ['fist', 'point', 'thumb']) assert.equal(commandNumber(pose(kind)), 0);
  for(const direction of ['up','down','left','right'])assert.equal(handShape(simulatedThumbHand(direction)).pose,'thumb');
  for (const n of [2, 3, 4]) {
    assert.equal(handShape(simulatedCommandHand(n)).pose, null);
    assert.equal(commandNumber(simulatedCommandHand(n)), n);
  }
});
test('fist is invariant to mirroring, rotation, translation and scale', () => {
  for (const flip of [-1, 1]) for (const angle of [-1, 0, 1]) {
    const points = pose('fist').map(p => ({ x: (p.x * Math.cos(angle) - p.y * Math.sin(angle)) * .6 * flip + .5,
      y: (p.x * Math.sin(angle) + p.y * Math.cos(angle)) * .6 + .2, z: p.z * .6 }));
    assert.equal(handShape(points).pose, 'fist');
  }
});
test('short poses do not engage; entry position is neutral even off-centre', () => {
  const nav = new GestureNavigation(); nav.observe(pose('fist'), 0); nav.observe(pose('fist'), 180);
  assert.equal(nav.read(180, .03).mode, null);
  const active = engage('fist', .5, -.5);
  assert.deepEqual(active.read(200, .03).move, { x: 0, y: 0 });
});
test('fist moves forward, backward and sideways, with a dead zone and bounded speed', () => {
  for (const [x, y] of [[0, .5], [0, -.5], [.5, 0], [-.5, 0], [.8, .8]]) {
    const nav = engage(); nav.observe(pose('fist', x, y), 350); nav.observe(pose('fist', x, y), 450);
    const out = nav.read(450, .03);
    if (x) assert.equal(Math.sign(out.move.x), Math.sign(x));
    if (y) assert.equal(Math.sign(out.move.y), Math.sign(y));
    assert.ok(Math.hypot(out.move.x, out.move.y) <= .7 + 1e-12);
    assert.deepEqual(out.look, { x: 0, y: 0 });
  }
  const nav = engage(); nav.observe(pose('fist', .03, -.03), 350);
  assert.deepEqual(nav.read(350, .03).move, { x: 0, y: 0 });
});
test('thumb points in four directions without moving the hand or walking', () => {
  for(const direction of ['up','down','left','right']) {
    const nav=thumb(direction), a=nav.read(200,1/60), b=nav.read(200,1/30);
    assert.equal(nav.mode,'thumb');assert.equal(nav.direction,direction);
    assert.deepEqual(a.move,{x:0,y:0});
    if(direction==='up')assert.ok(a.look.y<0&&a.look.x===0);
    if(direction==='down')assert.ok(a.look.y>0&&a.look.x===0);
    if(direction==='left')assert.ok(a.look.x<0&&a.look.y===0);
    if(direction==='right')assert.ok(a.look.x>0&&a.look.y===0);
    assert.ok(Math.abs(b.look.x-a.look.x*2)<1e-10&&Math.abs(b.look.y-a.look.y*2)<1e-10);
    assert.ok(Math.abs(nav.read(200,100).look.x)<=1.6*.05);
  }
});
test('moving the whole hand does not change a thumb-directed look',()=>{
  const nav=thumb('up');nav.observe(simulatedThumbHand('up',.7,-.6),350);
  assert.equal(nav.direction,'up');assert.ok(nav.read(350,.03).look.y<0);
  assert.equal(nav.read(350,.03).look.x,0);
});
test('single index is no longer a navigation pose',()=>{
  const nav=thumb('up');nav.observe(pose('point',.7,.7),300);nav.observe(pose('point',.9,.9),500);
  assert.equal(nav.mode,null);assert.deepEqual(nav.read(500,.03).look,{x:0,y:0});
});
test('thumb direction changes stop the old direction and require confirmation',()=>{
  const nav=thumb('up');nav.observe(simulatedThumbHand('right'),300);
  assert.equal(nav.direction,null);assert.deepEqual(nav.read(300,.03).look,{x:0,y:0});
  nav.observe(simulatedThumbHand('right'),400);assert.equal(nav.direction,null);
  nav.observe(simulatedThumbHand('right'),480);assert.equal(nav.direction,'right');
  assert.ok(nav.read(480,.03).look.x>0);
});

test('stronger movement dead zone ignores hand tremor near the neutral anchor',()=>{
  const nav=engage();
  for(let t=300;t<=1400;t+=100){
    const offset=t%200===0?.10:-.10;
    nav.observe(pose('fist',offset,offset),t);
    assert.deepEqual(nav.read(t,.03).move,{x:0,y:0});
  }
});
test('a single large position spike cannot start walking',()=>{
  const nav=engage();nav.observe(pose('fist',.7,0),300);
  assert.deepEqual(nav.read(300,.03).move,{x:0,y:0});
  nav.observe(pose('fist'),400);assert.deepEqual(nav.read(400,.03).move,{x:0,y:0});
});
test('sustained motion starts after confirmation; returning to centre bypasses filter tail',()=>{
  const nav=engage();nav.observe(pose('fist',.5,0),300);nav.observe(pose('fist',.5,0),400);
  assert.ok(nav.read(400,.03).move.x>0);
  nav.observe(pose('fist'),500);
  assert.ok(nav.position.x>nav.anchor.x);
  assert.deepEqual(nav.read(500,.03).move,{x:0,y:0});
});
test('opposite jitter stops but does not instantly reverse movement',()=>{
  const nav=engage();nav.observe(pose('fist',.5,0),300);nav.observe(pose('fist',.5,0),400);
  assert.ok(nav.read(400,.03).move.x>0);
  nav.observe(pose('fist',-.5,0),500);assert.equal(nav.read(500,.03).move.x,0);
  for(const t of [600,700,800])nav.observe(pose('fist',-.5,0),t);
  assert.ok(nav.read(800,.03).move.x<0);
});
test('changing from thumb back to fist cannot reuse an old walking direction',()=>{
  const nav=engage();nav.observe(pose('fist',.5,0),300);nav.observe(pose('fist',.5,0),400);
  nav.observe(simulatedThumbHand('up'),500);nav.observe(simulatedThumbHand('up'),700);
  nav.observe(pose('fist',.5,0),800);nav.observe(pose('fist',.5,0),1000);
  assert.deepEqual(nav.read(1000,.03).move,{x:0,y:0});
});
test('one short thumb-direction flicker cannot turn the view in the wrong direction',()=>{
  const nav=thumb('up');nav.observe(simulatedThumbHand('right'),300);
  assert.deepEqual(nav.read(300,.03).look,{x:0,y:0});
  nav.observe(simulatedThumbHand('up'),380);
  assert.deepEqual(nav.read(380,.03).look,{x:0,y:0});
  nav.observe(simulatedThumbHand('up'),560);assert.ok(nav.read(560,.03).look.y<0);
});
test('ambiguous diagonal and foreshortened directions are neutral, with angular hysteresis',()=>{
  const nav=thumb('diagonal');assert.equal(nav.direction,null);
  assert.deepEqual(nav.read(200,.03).look,{x:0,y:0});
  assert.equal(thumbDirection({x:.001,y:0}),null);
  assert.equal(thumbDirection({x:.12,y:.09}),null);
  assert.equal(thumbDirection({x:.12,y:.09},{previous:'right'}),'right');
  assert.equal(thumbDirection({x:.08,y:.1},{aspect:2}),'right');
});
test('left and right mirror with the camera preview, independent of handedness',()=>{
  const original=simulatedThumbHand('left');
  const mirrored=original.map(p=>({...p,x:1-p.x}));
  assert.equal(thumbDirection(handShape(original).thumbVector),'left');
  assert.equal(thumbDirection(handShape(mirrored).thumbVector),'right');
});
test('lost thumb tracking stops immediately and reacquisition must settle again',()=>{
  const nav=thumb('up');nav.observe(null,250);assert.equal(nav.mode,null);
  nav.observe(simulatedThumbHand('up'),300);assert.equal(nav.read(300,.03).mode,null);
  assert.equal(thumb('right').read(451,.03).mode,null);
});
test('missing, open, pinch, numeric commands and blocked state immediately stop navigation', () => {
  for (const points of [null, simulatedHand(), simulatedHand(0, 0, true), ...[2, 3, 4].map(n => simulatedCommandHand(n))]) {
    const nav = engage(); nav.observe(pose('fist', .7, .7), 300); nav.observe(points, 350);
    assert.equal(nav.read(350, .03).mode, null);
  }
  const nav = engage(); nav.observe(pose('fist', .7, .7), 350, { blocked: true });
  assert.equal(nav.mode, null);
});
test('worker silence stops movement and reacquisition requires a fresh neutral anchor', () => {
  const nav = engage(); nav.observe(pose('fist', .7, .7), 300);
  assert.equal(nav.read(551, .03).mode, null);
  nav.observe(pose('fist', .7, .7), 560); nav.observe(pose('fist', .7, .7), 760);
  assert.deepEqual(nav.read(760, .03).move, { x: 0, y: 0 });
});
test('a different navigation pose must settle again before controlling anything', () => {
  const nav = engage(); nav.observe(simulatedThumbHand('left'), 300);
  assert.equal(nav.mode, null); nav.observe(simulatedThumbHand('left'), 500);
  assert.equal(nav.mode, 'thumb'); assert.ok(nav.read(500, .03).look.x < 0);
});
test('navigation composes with keyboard without overflow or replacing native look', () => {
  const inp = { move: { x: 1, y: 0 }, look: { x: .1, y: 0 } };
  applyNavigation(inp, { move: { x: .5, y: .7 }, look: { x: .02, y: -.01 } });
  assert.ok(Math.abs(Math.hypot(inp.move.x, inp.move.y) - 1) < 1e-12);
  assert.ok(Math.abs(inp.look.x - .12) < 1e-12); assert.equal(inp.look.y, -.01);
});
