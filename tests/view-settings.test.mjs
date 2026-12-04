import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeViewSettings, createVegetationRange, createViewSettings } from '../src/view-settings.js';

test('view settings clamp invalid or extreme values', () => {
  assert.deepEqual(normalizeViewSettings(), { fov: 62, detail: 100 });
  assert.deepEqual(normalizeViewSettings({ fov: 180, detail: -1 }), { fov: 90, detail: 50 });
  assert.deepEqual(normalizeViewSettings({ fov: 'bad', detail: Infinity }), { fov: 62, detail: 100 });
});
function rangeFixture() {
  const geometries = [{ userData: {}, instanceCount: 400 }, { userData: {}, instanceCount: 400 }];
  const uniforms = { uTile: { value: { set(...v) { this.values = v; } } }, uFade: { value: { set(...v) { this.values = v; } } } };
  const range = createVegetationRange(geometries, { count: 400, tile: 40, fade: [10,20,4,-100], uniforms });
  return { geometries, uniforms, range };
}
test('half vegetation distance submits a quarter of original instances', () => {
  const { range, geometries, uniforms } = rangeFixture(); range.setScale(.5);
  assert.equal(geometries[0].instanceCount, 100); assert.equal(geometries[1].instanceCount, 100);
  assert.deepEqual(uniforms.uTile.value.values, [20,0]);
  assert.deepEqual(uniforms.uFade.value.values, [5,10,2,-50]);
});
test('camera density and user detail range compose and restore independently', () => {
  const { range, geometries } = rangeFixture();
  range.setScale(.5); range.setDensity(.25); assert.equal(geometries[0].instanceCount, 25);
  range.setDensity(1); assert.equal(geometries[0].instanceCount, 100);
  range.setScale(1); assert.equal(geometries[0].instanceCount, 400);
});
test('FOV changes preserve an active spell camera offset and persist preferences', () => {
  const { range, geometries } = rangeFixture(); const world = { fov: 62 }, camera = { fov: 76, updates: 0, updateProjectionMatrix() { this.updates++; } };
  let stored; const storage = { getItem() { return null; }, setItem(k,v) { stored=JSON.parse(v); } };
  const scene = { traverse(fn) { geometries.forEach(geometry => fn({ geometry })); } };
  const view = createViewSettings({ world, camera, scene, storage });
  view.set({ fov: 50, detail: 60 }); assert.equal(world.fov, 50); assert.equal(camera.fov, 64);
  assert.equal(range.scale, .6); assert.equal(geometries[0].instanceCount, 144);
  assert.deepEqual(stored, { fov: 50, detail: 60 });
  view.reset(); assert.equal(world.fov, 62); assert.equal(camera.fov, 76); assert.equal(range.scale, 1);
});
test('unavailable local storage is nonfatal', () => {
  const view=createViewSettings({ world:{fov:62}, camera:{fov:62,updateProjectionMatrix(){}}, scene:{traverse(){}},
    storage:{getItem(){throw Error('denied');},setItem(){throw Error('denied');}} });
  assert.deepEqual(view.set({fov:70}),{fov:70,detail:100});
});
