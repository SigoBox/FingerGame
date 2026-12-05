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
test('number 3 first confirms after 300 ms, then repeats every second while held', () => {
  const c = new GestureCommands(), results = hold(c,3,0,3500);
  assert.deepEqual(results.flatMap((r,i) => r.action ? [[i * 100, r.action]] : []),
    [[300,'next'],[1300,'next'],[2300,'next'],[3300,'next']]);
});

test('repeat cadence is based on actual trigger time, never a catch-up burst', () => {
  const c = new GestureCommands(); hold(c,3,0,1200);
  assert.equal(c.update(pose(3),1375).action,'next');
  for(let t=1475;t<=2374;t+=100) assert.equal(c.update(pose(3),t).action,null);
  assert.equal(c.update(pose(3),2375).action,'next');
  assert.equal(c.update(pose(3),2376).action,null);
  assert.equal(c.update(pose(3),7000).action,null); // no observations during the gap
  assert.equal(c.update(pose(3),7100).action,null);
  assert.equal(c.update(pose(3),7200).action,null);
  assert.equal(c.update(pose(3),7300).action,'next');
  assert.equal(c.update(pose(3),7301).action,null);
});

test('missing or briefly neutral observations stop repeats and require a fresh dwell', () => {
  for(const interrupted of [null,simulatedHand()]) {
    const c = new GestureCommands(); hold(c,3,0,1100);
    assert.equal(c.update(interrupted,1200).action,null);
    assert.equal(c.update(pose(3),1300).action,null);
    assert.equal(c.update(pose(3),1500).action,null);
    assert.equal(c.update(pose(3),1600).action,'next');
  }
});

test('pause, casting and keyboard mode stop repeating three until newly confirmed', () => {
  for(const blocked of [{paused:true},{casting:true},{keyboard:true}]) {
    const c = new GestureCommands(); hold(c,3,0,1000);
    assert.ok(hold(c,3,1100,1600,blocked).every(r=>r.action===null));
    assert.equal(c.update(pose(3),2800).action,null);
    assert.equal(c.update(pose(3),3000).action,null);
    assert.equal(c.update(pose(3),3100).action,'next');
  }
});

test('two and four never acquire the repeat behavior of three', () => {
  for(const n of [2,4]) assert.equal(hold(new GestureCommands(),n,0,5000).filter(r=>r.action).length,1);
});

test('releasing three resets its first-trigger timing and reset clears repeat state', () => {
  const c = new GestureCommands(); hold(c,3,0,1500); neutral(c,1600);
  assert.equal(c.update(pose(3),2100).action,null);
  assert.equal(c.update(pose(3),2400).action,'next');
  c.reset();
  assert.equal(c.update(pose(3),2500).action,null);
  assert.equal(c.update(pose(3),2800).action,'next');
});
test('number 2 toggles input only once and can toggle back after neutral release', () => {
  const c = new GestureCommands();
  assert.equal(hold(c,2).filter(r=>r.action==='toggleInput').length, 1);
  assert.equal(hold(c,2,1300,600,{paused:true}).filter(r=>r.action).length, 0);
  neutral(c,2000);
  assert.equal(hold(c,2,2500,900,{keyboard:true}).filter(r=>r.action==='toggleInput').length, 1);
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
test('thumb plus index and middle is an alternative three, not input toggle', () => {
  const points=pose(2);
  points[4]={x:points[5].x+.165,y:points[5].y-.06,z:0};
  assert.equal(commandNumber(points),3);
  const c=new GestureCommands();c.update(points,0);c.update(points,100);c.update(points,200);
  assert.equal(c.update(points,300).action,'next');
});
test('a brief tracking gap cannot complete a previously half-held command', () => {
  const c=new GestureCommands();hold(c,3,0,200);
  c.update(null,300);assert.equal(c.update(pose(3),400).action,null);
  assert.equal(c.update(pose(3),600).action,null);
  assert.equal(c.update(pose(3),700).action,'next');
});
test('losing the hand cannot unlatch input toggle and repeat it on reappearance', () => {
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
test('input toggle and mouse escape remain available during casting', () => {
  assert.equal(hold(new GestureCommands(),2,0,900,{casting:true}).filter(r=>r.action==='toggleInput').length,1);
  assert.equal(hold(new GestureCommands(),4,0,1200,{casting:true}).filter(r=>r.action==='mouse').length,1);
});

test('keyboard mode ignores three but still permits two and four',()=>{
  assert.ok(hold(new GestureCommands(),3,0,1500,{keyboard:true}).every(r=>!r.action&&!r.blockCast));
  assert.equal(hold(new GestureCommands(),2,0,900,{keyboard:true}).filter(r=>r.action==='toggleInput').length,1);
  assert.equal(hold(new GestureCommands(),4,0,1200,{keyboard:true}).filter(r=>r.action==='mouse').length,1);
});
test('two can switch input while paused but never returns a pause action',()=>{
  const results=hold(new GestureCommands(),2,0,900,{paused:true,keyboard:true});
  assert.equal(results.filter(r=>r.action==='toggleInput').length,1);
  assert.ok(results.every(r=>r.action!=='pause'));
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
