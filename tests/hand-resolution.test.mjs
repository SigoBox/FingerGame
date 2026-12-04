import test from 'node:test';
import assert from 'node:assert/strict';
import { HandResolution, inputDimensions } from '../src/hand-resolution.js';
import { simulatedHand } from '../src/gesture-state.js';
function hand(scale = 1) {
  const points=simulatedHand();points[4].x+=.1;
  return points.map(p=>({x:.5+(p.x-.5)*scale,y:.5+(p.y-.5)*scale,z:0}));
}

test('downsampling preserves aspect and never upscales',()=>{
  assert.deepEqual(inputDimensions(640,480,320),{width:320,height:240});
  assert.deepEqual(inputDimensions(1280,720,480),{width:480,height:270});
  assert.deepEqual(inputDimensions(240,180,640),{width:240,height:180});
  assert.equal(inputDimensions(0,0,320),null);
});
test('auto starts conservatively, and a stable large open hand drops to 320',()=>{
  const c=new HandResolution();assert.equal(c.width,480);
  for(let i=0;i<12;i++)c.observe(hand(3),i*100);
  assert.equal(c.width,320);
});
test('small hands receive high-resolution input',()=>{
  const c=new HandResolution();c.observe(hand(.7),0);assert.equal(c.width,640);
});
test('two missed frames restore high resolution instead of reducing detail',()=>{
  const c=new HandResolution();c.observe(null,0);assert.equal(c.width,480);
  c.observe(null,100);assert.equal(c.width,640);
});
test('a pinch cannot trigger a resolution downgrade',()=>{
  const c=new HandResolution();c.observe(hand(.5),0);assert.equal(c.width,640);
  for(let i=1;i<30;i++)c.observe(hand(3),i*100,true);
  assert.equal(c.width,640);
});
test('rapid pointing movement cannot trigger a downgrade',()=>{
  const c=new HandResolution();c.observe(null,0);c.observe(null,100);
  for(let i=0;i<30;i++){const p=hand(3);p[8].x=i%2?.1:.9;c.observe(p,200+i*100);}
  assert.equal(c.width,640);
});
test('manual modes remain fixed, including during detection loss',()=>{
  const c=new HandResolution('320');c.observe(null,100);c.observe(null,200);assert.equal(c.width,320);
  c.setMode('640');for(let i=0;i<20;i++)c.observe(hand(3),i*100);assert.equal(c.width,640);
});
test('reset clears tracking and invalid modes fall back to auto',()=>{
  const c=new HandResolution();c.observe(null,0);c.observe(null,100);c.reset();assert.equal(c.width,480);
  c.setMode('invalid');assert.equal(c.mode,'auto');assert.equal(c.successes,0);
});
