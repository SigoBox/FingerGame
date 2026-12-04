import test from 'node:test';
import assert from 'node:assert/strict';
import { commandNumber, GestureCommands } from '../src/gesture-commands.js';
import { simulatedCommandHand, simulatedHand } from '../src/gesture-state.js';
const pose = n => simulatedCommandHand(n);
function hold(c, n, start = 0, duration = 1200, options) {
  const results = [];
  for (let t = start; t <= start + duration; t += 100) results.push(c.update(pose(n), t, options));
  return results;
}
function neutral(c, start) { for (let t = start; t <= start + 400; t += 100) c.update(simulatedHand(), t); }

test('exact number 2/3/4 poses have separate commands', () => {
  for (const n of [2,3,4]) assert.equal(commandNumber(pose(n)), n);
});
test('pointing, open palm, pinch and fist cannot trigger any command', () => {
  assert.equal(commandNumber(simulatedHand()), 0);
  assert.equal(commandNumber(simulatedHand(0,0,true)), 0);
  const one = pose(2); one[12] = { ...one[9], y: one[9].y + .04 };
  assert.equal(commandNumber(one), 0);
  assert.equal(commandNumber(Array(21).fill({x:.5,y:.5,z:0})), 0);
});
test('invalid landmarks are rejected', () => {
  for (const p of [null, [], pose(2).map(x => ({...x, z: NaN}))]) assert.equal(commandNumber(p), 0);
});
test('number 3 selects exactly once even if held', () => {
  const c = new GestureCommands(), results = hold(c,3,0,3000);
  assert.deepEqual(results.filter(r => r.action).map(r => r.action), ['next']);
});
test('number 2 pauses once and can resume only after neutral release', () => {
  const c = new GestureCommands();
  assert.equal(hold(c,2).filter(r=>r.action==='pause').length, 1);
  assert.equal(hold(c,2,1300,600,{paused:true}).filter(r=>r.action).length, 0);
  neutral(c,2000);
  assert.equal(hold(c,2,2500,900,{paused:true}).filter(r=>r.action==='pause').length, 1);
});
test('number 4 needs a deliberate one-second hold', () => {
  const c=new GestureCommands();
  assert.equal(hold(c,4,0,900).filter(r=>r.action).length,0);
  assert.equal(c.update(pose(4),1000).action,'mouse');
});
test('a transition from 2 to 3 restarts dwell rather than immediately firing', () => {
  const c=new GestureCommands();hold(c,2,0,400);
  assert.equal(c.update(pose(3),500).action,null);
  assert.equal(c.update(pose(3),700).action,null);
  assert.equal(c.update(pose(3),800).action,'next');
});

test('three tolerates a slightly bent ring finger and a relaxed thumb', () => {
  const points = pose(3);
  points[16].y += .055;
  // Keep thumb close to the palm, but no longer behind its preceding joint.
  points[4] = { ...points[4], y: points[4].y - .035 };
  assert.equal(commandNumber(points), 3);
});

test('three never steals an open palm, four, two or a pinch', () => {
  assert.equal(commandNumber(simulatedHand()), 0);
  assert.equal(commandNumber(simulatedHand(0, 0, true)), 0);
  assert.equal(commandNumber(pose(2)), 2);
  assert.equal(commandNumber(pose(4)), 4);
});

test('three now confirms after 300 ms, not from one transient observation', () => {
  const c = new GestureCommands();
  assert.equal(c.update(pose(3),0).action,null);
  assert.equal(c.update(pose(3),100).action,null);
  assert.equal(c.update(pose(3),200).action,null);
  assert.equal(c.update(pose(3),300).action,'next');
});
test('thumb plus index and middle is an alternative three, not pause', () => {
  const points=pose(2);
  points[4]={x:points[5].x+.165,y:points[5].y-.06,z:0};
  assert.equal(commandNumber(points),3);
  const c=new GestureCommands();c.update(points,0);c.update(points,100);c.update(points,200);
  assert.equal(c.update(points,300).action,'next');
});
test('a brief tracking gap cannot complete a previously half-held command', () => {
  const c=new GestureCommands();hold(c,3,0,300);
  c.update(null,400);assert.equal(c.update(pose(3),500).action,null);
  assert.equal(c.update(pose(3),800).action,null);
});
test('losing the hand cannot unlatch pause and toggle it again on reappearance', () => {
  const c=new GestureCommands();hold(c,2);
  c.update(null,1300);c.update(null,2300);
  assert.equal(hold(c,2,2400,1000,{paused:true}).filter(r=>r.action).length,0);
});
test('a different number does not release a previously completed command', () => {
  const c=new GestureCommands();hold(c,3);
  assert.equal(hold(c,4,1300,1600).filter(r=>r.action).length,0);
});
test('spells cannot switch while drawing or paused', () => {
  for(const options of [{casting:true},{paused:true}]) {
    const results=hold(new GestureCommands(),3,0,1500,options);
    assert.ok(results.every(r=>!r.action&&!r.blockCast));
  }
});
test('pause and mouse escape remain available during casting', () => {
  assert.equal(hold(new GestureCommands(),2,0,900,{casting:true}).filter(r=>r.action==='pause').length,1);
  assert.equal(hold(new GestureCommands(),4,0,1200,{casting:true}).filter(r=>r.action==='mouse').length,1);
});
test('low frame-rate gaps do not count toward the dwell', () => {
  const c=new GestureCommands();c.update(pose(3),0);
  assert.equal(c.update(pose(3),900).action,null);
});
test('command number is independent of mirroring and scale', () => {
  for(const n of [2,3,4]) {
    assert.equal(commandNumber(pose(n).map(p=>({...p,x:1-p.x}))),n);
    assert.equal(commandNumber(pose(n).map(p=>({x:p.x*.5,y:p.y*.5,z:p.z*.5}))),n);
  }
});
