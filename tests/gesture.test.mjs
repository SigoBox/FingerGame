import test from 'node:test';
import assert from 'node:assert/strict';
import { GestureState, simulatedHand, simulatedPoseHand, simulatedThumbHand } from '../src/gesture-state.js';
import { GestureBridge } from '../src/gesture-bridge.js';
import { handShape } from '../src/hand-shape.js';

const open = () => simulatedHand(0, 0, false), pinch = () => simulatedHand(0, 0, true);
function armed() { const state = new GestureState(); state.update(open(), 0); state.update(open(), 80); return state; }
function pinching() { const state = armed(); state.update(pinch(), 100); state.update(pinch(), 180); return state; }
function partialPinch(ratio) {
  const points=pinch(),scale=handShape(points).scale;
  points[4]={...points[8],x:points[8].x+scale*ratio};
  return points;
}

test('a relaxed pinch is accepted sooner, but still requires two valid samples',()=>{
  const state=armed();
  assert.equal(state.update(partialPinch(.37),100).event,null);
  assert.equal(state.update(partialPinch(.37),140).event,null);
  assert.equal(state.update(partialPinch(.37),145).event,'start');
});
test('fingers still too far apart cannot accidentally start a cast',()=>{
  const state=armed();
  for(const t of [100,160,230,300])assert.equal(state.update(partialPinch(.44),t).pinched,false);
});
test('the more sensitive pinch does not use a missing frame as confirmation',()=>{
  const state=armed();state.update(partialPinch(.37),100);state.update(null,130);
  assert.equal(state.update(partialPinch(.37),200).event,null);assert.equal(state.pinched,false);
});
test('tiny cursor tremor is suppressed, while a fast stroke still covers distance',()=>{
  const state=pinching(),before={...state.cursor};
  for(const t of [200,220,240,260])state.update(simulatedHand(.002,-.002,true),t);
  assert.deepEqual(state.cursor,before);
  state.update(simulatedHand(.7,0,true),300);
  assert.ok(state.cursor.x>.45);assert.equal(state.pinched,true);
});

test('a fist never arms or starts a pinch even with thumb and index touching', () => {
  for (const state of [new GestureState(), armed()]) for (const now of [100, 200, 300, 500]) {
    const result = state.update(simulatedPoseHand('fist'), now);
    assert.equal(result.event, null); assert.equal(result.pinched, false); assert.equal(result.armed, false);
  }
});
test('brief fist-like blur holds a cast and freezes its endpoint', () => {
  const state = pinching(), cursor = { ...state.cursor };
  const blurred = state.update(simulatedPoseHand('fist', .7, .7), 230);
  assert.equal(blurred.coasting, true); assert.equal(blurred.event, null); assert.deepEqual(blurred.cursor, cursor);
  assert.equal(state.update(pinch(), 300).pinched, true);
});
test('sustained fist cancels rather than releases; direct pinch cannot re-arm', () => {
  const state = pinching();
  assert.equal(state.update(simulatedPoseHand('fist'), 200).event, null);
  assert.equal(state.update(simulatedPoseHand('fist'), 340).event, 'cancel');
  assert.equal(state.update(pinch(), 400).pinched, false);
  assert.equal(state.update(pinch(), 480).pinched, false);
  state.update(open(), 500); state.update(open(), 580); state.update(pinch(), 600);
  assert.equal(state.update(pinch(), 680).event, 'start');
});
test('a single-finger view pose cannot arm or trigger casting', () => {
  const state = armed();
  assert.equal(state.update(simulatedPoseHand('point'), 100).armed, false);
  assert.equal(state.update(pinch(), 200).event, null);
  assert.equal(state.update(pinch(), 280).pinched, false);
});
test('all thumb view directions are excluded from pinch casting',()=>{
  for(const direction of ['up','down','left','right']){
    const state=armed();
    for(const now of [100,200,300]){
      const result=state.update(simulatedThumbHand(direction),now);
      assert.equal(result.event,null);assert.equal(result.pinched,false);assert.equal(result.armed,false);
    }
  }
});
test('thumb view during casting safely cancels rather than releasing a spell',()=>{
  const state=pinching();state.update(simulatedThumbHand('up'),200);
  assert.equal(state.update(simulatedThumbHand('up'),340).event,'cancel');
  assert.equal(state.update(pinch(),400).pinched,false);
});

test('camera starting on a closed hand does not cast', () => {
  const state = new GestureState();
  for (const t of [0, 100, 200, 500]) assert.equal(state.update(pinch(), t).event, null);
  assert.equal(state.armed, false);
});
test('a stable open hand arms, stable pinch starts and stable release ends', () => {
  const state = armed(); assert.equal(state.armed, true);
  assert.equal(state.update(pinch(), 100).event, null);
  assert.equal(state.update(pinch(), 180).event, 'start');
  assert.equal(state.update(pinch(), 190).event, null);
  assert.equal(state.update(open(), 200).event, null);
  assert.equal(state.update(open(), 280).event, null);
  assert.equal(state.update(open(), 350).event, 'end');
  assert.equal(state.update(open(), 400).event, null);
});
test('brief pinch noise cannot cast', () => {
  const state = armed(); state.update(pinch(), 100);
  assert.equal(state.update(open(), 130).event, null); assert.equal(state.pinched, false);
});
test('hysteresis retains a pinch between the two thresholds', () => {
  const state = pinching(), points = pinch();
  const scale = Math.hypot(points[5].x - points[17].x, points[5].y - points[17].y);
  points[4] = { x: points[8].x + scale * .4, y: points[8].y, z: 0 };
  assert.equal(state.update(points, 400).pinched, true);
});
test('long-lost tracking cancels, never releases a spell', () => {
  const state = pinching(); assert.equal(state.update(null, 200).coasting, true);
  assert.equal(state.update(null, 540).event, 'cancel');
  assert.equal(state.update(null, 550).event, null); assert.equal(state.armed, false);
  assert.equal(state.update(pinch(), 600).event, null);
});

test('one missing frame preserves pinch and resumes without a second start', () => {
  const state=pinching(), cursor={...state.cursor};
  const missing=state.update(null,230);
  assert.equal(missing.tracked,false);assert.equal(missing.coasting,true);
  assert.equal(missing.pinched,true);assert.equal(missing.event,null);assert.deepEqual(missing.cursor,cursor);
  const back=state.update(simulatedHand(.8,0,true),350);
  assert.equal(back.event,null);assert.equal(back.pinched,true);assert.equal(back.coasting,false);
  assert.ok(back.cursor.x>cursor.x);
});
test('several missing frames do not renew the grace deadline', () => {
  const state=pinching();
  for(const now of [220,300,400,500,530])assert.equal(state.update(null,now).coasting,true);
  assert.equal(state.update(null,531).event,'cancel');
});
test('stalled-worker timeout cannot restart a pinch that returned too late', () => {
  const state=pinching();
  assert.equal(state.update(pinch(),600).event,'cancel');
  assert.equal(state.update(pinch(),680).event,null);assert.equal(state.pinched,false);
});
test('one falsely open frame cannot release and does not move the endpoint', () => {
  const state=pinching(), cursor={...state.cursor};
  assert.equal(state.update(simulatedHand(.9,0,false),250).event,null);
  assert.deepEqual(state.cursor,cursor);
  assert.equal(state.update(pinch(),330).event,null);assert.equal(state.pinched,true);
});
test('a miss interrupts release confirmation rather than counting as open time', () => {
  const state=pinching();state.update(open(),200);state.update(null,260);
  assert.equal(state.update(open(),310).event,null);
  assert.equal(state.update(open(),400).event,null);
  assert.equal(state.update(open(),451).event,'end');
});
test('noise before a confirmed pinch never starts or holds a cast', () => {
  const state=armed();state.update(pinch(),100);
  const missing=state.update(null,140);
  assert.equal(missing.coasting,false);assert.equal(missing.event,null);assert.equal(state.armed,false);
});
test('grace and release timing can be tuned independently', () => {
  const state=new GestureState({lostGraceMs:200,releaseMs:100});
  state.update(open(),0);state.update(open(),80);state.update(pinch(),100);state.update(pinch(),180);
  assert.equal(state.update(null,380).coasting,true);
  assert.equal(state.update(null,381).event,'cancel');
});

test('slow valid observations can confirm release without a false stale timeout', () => {
  const state=pinching();
  assert.equal(state.update(open(),360).event,null);
  assert.equal(state.update(open(),550).event,'end');
});
test('bad, incomplete and degenerate landmarks are rejected', () => {
  for (const points of [[], Array(21).fill({ x: .5, y: .5 }), [{ x: NaN, y: 0 }], Array(21).fill({ x: Infinity, y: 0 })]) {
    assert.equal(new GestureState().update(points, 0).tracked, false);
  }
});
test('coordinates are mirrored and clamped to the visible canvas', () => {
  const state = new GestureState(); const result = state.update(simulatedHand(.8, .5), 0);
  assert.ok(Math.abs(result.cursor.x - .8) < .0001); assert.ok(Math.abs(result.cursor.y - .5) < .0001);
  const far = state.update(simulatedHand(10, 10), 1000); assert.ok(Math.abs(far.cursor.x) <= .96); assert.ok(Math.abs(far.cursor.y) <= .9);
});
test('position smoothing avoids a full-screen jump', () => {
  const state = new GestureState(); state.update(simulatedHand(-.8, 0), 0);
  const next = state.update(simulatedHand(.8, 0), 10); assert.ok(next.cursor.x > -.8 && next.cursor.x < .8);
});
test('reset requires opening before the next cast', () => {
  const state = pinching(); state.reset(); state.update(pinch(), 500);
  assert.equal(state.update(pinch(), 800).event, null);
});

function rig(key = 'cleave', accepted = true) {
  const calls = [], spells = { selected: 8, key, aimAt: (v) => calls.push(['aim', v]), press: () => calls.push(['press']),
    release: () => calls.push(['release']), cancel: () => calls.push(['cancel']) };
  const cleave = { point: () => {}, beginStroke: () => { calls.push(['begin']); return accepted; } };
  return { bridge: new GestureBridge(spells, cleave), calls, spells };
}
const sample = (event) => ({ tracked: true, cursor: { x: .3, y: .1 }, event });
test('one pinch begins drawing through the real API before pressing', () => {
  const { bridge, calls } = rig(); bridge.apply(sample('start')); bridge.apply(sample(null)); bridge.apply(sample('end'));
  assert.deepEqual(calls.filter(([kind]) => kind !== 'aim').map(([kind]) => kind), ['begin', 'press', 'release']);
});
test('lost hand uses cancel, not release', () => {
  const { bridge, calls } = rig(); bridge.apply(sample('start')); bridge.apply({ tracked: false });
  assert.equal(calls.filter(([kind]) => kind === 'cancel').length, 1);
  assert.equal(calls.some(([kind]) => kind === 'release'), false);
});

test('coasting bridge leaves an existing cast and cursor untouched', () => {
  const {bridge,calls}=rig();bridge.apply(sample('start'));
  const count=calls.length;
  bridge.apply({tracked:false,coasting:true,event:null,pinched:true,cursor:{x:1,y:1}});
  assert.equal(calls.length,count);assert.equal(bridge.casting,true);
  bridge.apply(sample(null));bridge.apply(sample('end'));
  assert.deepEqual(calls.filter(([kind])=>['press','release','cancel'].includes(kind)).map(([kind])=>kind),['press','release']);
});
test('coasting cannot start a cast or evade an explicit pause/cancel', () => {
  const {bridge,calls}=rig();bridge.apply({tracked:false,coasting:true,event:null});
  assert.equal(bridge.casting,false);assert.ok(!calls.some(([kind])=>kind==='press'));
  bridge.apply(sample('start'));bridge.apply({tracked:false,coasting:true,event:null},false);
  assert.equal(bridge.casting,false);assert.ok(calls.some(([kind])=>kind==='cancel'));
});
test('switching spells while coasting still cancels immediately', () => {
  const {bridge,spells}=rig();bridge.apply(sample('start'));spells.selected=0;
  bridge.apply({tracked:false,coasting:true,event:null});assert.equal(bridge.casting,false);
});
test('pausing a gesture cancels safely', () => {
  const { bridge, calls } = rig(); bridge.apply(sample('start')); bridge.apply(sample(null), false);
  assert.equal(calls.at(-2)[0], 'cancel'); assert.equal(bridge.casting, false);
});
test('a busy cut cannot start another cast', () => {
  const { bridge, calls } = rig('cleave', false); bridge.apply(sample('start')); bridge.apply(sample('end'));
  assert.equal(calls.some(([kind]) => kind === 'press' || kind === 'release'), false);
});
test('other spells charge and release without arming the cutting tool', () => {
  const { bridge, calls } = rig('fire'); bridge.apply(sample('start')); bridge.apply(sample('end'));
  assert.equal(calls.some(([kind]) => kind === 'begin'), false);
  assert.deepEqual(calls.filter(([kind]) => ['press', 'release'].includes(kind)).map(([kind]) => kind), ['press', 'release']);
});
test('switching spells mid gesture cancels instead of firing the new spell', () => {
  const { bridge, calls, spells } = rig(); bridge.apply(sample('start')); spells.selected = 0; bridge.apply(sample(null));
  assert.equal(calls.filter(([kind]) => kind === 'cancel').length, 1); assert.equal(bridge.casting, false);
});
