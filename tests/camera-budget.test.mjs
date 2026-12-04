import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMERA_PRESETS, cameraPixelRatio, createCameraBudget } from '../src/camera-budget.js';

test('camera render budget limits high DPI and total pixels', () => {
  const p = cameraPixelRatio(1.5, 2880, 1920, CAMERA_PRESETS.balanced);
  assert.ok(p < .5); assert.ok(2880 * 1920 * p * p <= 1050001);
  assert.equal(cameraPixelRatio(1, 600, 400, CAMERA_PRESETS.balanced), .8);
});
test('original mode does not increase native pixel ratio', () => {
  assert.equal(cameraPixelRatio(1.5, 1600, 900, CAMERA_PRESETS.original), 1.5);
});
function fixture() {
  const renderer={ratio:1.5,shadowMap:{autoUpdate:true,needsUpdate:false},getPixelRatio(){return this.ratio;},setPixelRatio(v){this.ratio=v;},setSize(){}};
  const attr=(array,itemSize)=>({array,itemSize,isInstancedBufferAttribute:true,normalized:false});
  const leaf={isInstancedBufferGeometry:true,instanceCount:100,attributes:{dabB:attr(Float32Array.from({length:100},(_,i)=>i),1)},setAttribute(k,a){this.attributes[k]=a;}};
  const grass={isInstancedBufferGeometry:true,instanceCount:100,attributes:{seed:attr(new Float32Array(400),4)}};
  const scene={traverse(fn){fn({geometry:leaf});fn({geometry:grass});}};
  const budget=createCameraBudget({renderer,scene,dimensions:()=>[1600,900],makeAttribute:attr,resized(){}});
  return {budget,renderer,leaf,grass};
}
test('only active camera mode lowers resources; turning it off restores originals exactly',()=>{
  const {budget,renderer,leaf,grass}=fixture(), original=leaf.attributes.dabB;
  assert.equal(budget.active,false);assert.equal(renderer.ratio,1.5);
  budget.activate(); assert.equal(budget.active,true);assert.equal(grass.instanceCount,25);assert.equal(leaf.instanceCount,35);
  assert.ok(leaf.attributes.dabB.array.at(-1)>90,'samples must cover all trees, not truncate to the first trees');
  assert.equal(renderer.shadowMap.autoUpdate,false);
  budget.setPreset('fast');assert.equal(grass.instanceCount,12);assert.equal(leaf.instanceCount,20);
  budget.deactivate();assert.equal(leaf.attributes.dabB,original);assert.equal(leaf.instanceCount,100);assert.equal(grass.instanceCount,100);
  assert.equal(renderer.ratio,1.5);assert.equal(renderer.shadowMap.autoUpdate,true);
});
test('camera frame pacing caps rendering without disabling physics or cutting',()=>{
  const {budget}=fixture();budget.activate();
  assert.equal(budget.beforeFrame(100),true);assert.equal(budget.beforeFrame(108),false);assert.equal(budget.beforeFrame(117),true);
  budget.deactivate();assert.equal(budget.beforeFrame(135),true);
});

test('global automatic quality applies without a camera and composes with camera limits',()=>{
  const {budget,renderer,grass}=fixture();budget.setQuality('auto');
  assert.equal(budget.active,false);assert.equal(grass.instanceCount,42);assert.ok(renderer.ratio<1);
  budget.activate();assert.equal(grass.instanceCount,25);
  budget.setQuality('low');assert.equal(grass.instanceCount,12);
  budget.deactivate();assert.equal(grass.instanceCount,12);assert.equal(budget.active,false);
  budget.setQuality('original');assert.equal(grass.instanceCount,100);assert.equal(renderer.ratio,1.5);
});
