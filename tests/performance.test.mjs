import test from 'node:test';
import assert from 'node:assert/strict';
import { PerformanceMeter, QualityGovernor } from '../src/performance-meter.js';
import { createLazyHandRig } from '../src/lazy-hand-rig.js';

test('FPS counts submitted frames and falls to zero after pause', () => {
  const meter = new PerformanceMeter();
  for(let now=0;now<=1000;now+=20)meter.frame(now,3);
  assert.ok(Math.abs(meter.read(1000).fps-50)<.1);
  assert.equal(meter.read(1000).cpuMs,3);
  assert.equal(meter.read(1800).fps,0);
});
test('auto quality needs sustained slow windows, recovers slowly and stays bounded', () => {
  const g = new QualityGovernor(); assert.equal(g.observe(20),false); assert.equal(g.observe(20),true);
  assert.equal(g.level,1);
  for(let i=0;i<6;i++)g.observe(20);
  assert.equal(g.level,3);
  for(let i=0;i<7;i++)assert.equal(g.observe(60),false);
  assert.equal(g.observe(60),true); assert.equal(g.level,2);
  g.reset(); assert.equal(g.level,0);
});
test('mouse updates do not import or allocate a hand rig; camera imports only once', async () => {
  let loads=0, updates=0, disposed=0;
  const rig=createLazyHandRig(async()=>{loads++;return{resize(){},update(){updates++;},dispose(){disposed++;}};});
  rig.resize(1.6);rig.update({tracked:true});
  assert.equal(loads,0);assert.equal(rig.value,null);
  await Promise.all([rig.load(),rig.load()]);assert.equal(loads,1);
  rig.update({tracked:true});assert.equal(updates,1);
  rig.dispose();assert.equal(disposed,1);assert.equal(rig.value,null);
});
test('closing camera during lazy loading disposes the late result', async () => {
  let finish,disposed=0;
  const rig=createLazyHandRig(()=>new Promise(resolve=>finish=resolve));
  const loading=rig.load();await Promise.resolve();rig.dispose();
  finish({dispose(){disposed++;}});assert.equal(await loading,null);
  assert.equal(disposed,1);assert.equal(rig.value,null);
});
