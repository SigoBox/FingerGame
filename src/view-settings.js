export const VIEW_DEFAULTS = { fov: 62, detail: 100 };
const bounded = (value, min, max, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};
export function normalizeViewSettings(value = {}) {
  return { fov: bounded(value.fov ?? VIEW_DEFAULTS.fov, 45, 90, VIEW_DEFAULTS.fov),
    detail: bounded(value.detail ?? VIEW_DEFAULTS.detail, 50, 100, VIEW_DEFAULTS.detail) };
}

// Scene detail is a distance/area reduction, not just hiding fragments in a shader.
// A smaller tile needs proportionally fewer instances to retain the same local grass density.
export function createVegetationRange(geometries, { count, tile, fade, uniforms }) {
  let scale = 1, density = 1;
  function apply() {
    uniforms.uTile.value.set(tile * scale, 0);
    uniforms.uFade.value.set(...fade.map(value => value * scale));
    for (const geometry of geometries) geometry.instanceCount = Math.floor(count * scale * scale * density);
  }
  const control = {
    get scale() { return scale; }, get density() { return density; }, get originalCount() { return count; },
    setScale(value) { scale = bounded(value, .5, 1, 1); apply(); },
    setDensity(value) { density = bounded(value, 0, 1, 1); apply(); },
  };
  for (const geometry of geometries) geometry.userData.vegetationRange = control;
  return control;
}

export function createViewSettings({ world, camera, scene, storage }) {
  const controls = new Set();
  scene.traverse(object => {
    const control = object.geometry?.userData?.vegetationRange;
    if (control) controls.add(control);
  });
  let initial = VIEW_DEFAULTS;
  try { initial = normalizeViewSettings(JSON.parse(storage?.getItem('small-magic.view') ?? '{}')); } catch { /* unavailable storage */ }
  let current = { ...VIEW_DEFAULTS };
  const api = {
    get value() { return { ...current }; },
    set(update, persist = true) {
      const next = normalizeViewSettings({ ...current, ...update });
      // Preserve the current spell's FOV offset; the next tick uses this same new base.
      camera.fov += next.fov - world.fov; world.fov = next.fov; camera.updateProjectionMatrix();
      for (const control of controls) control.setScale(next.detail / 100);
      current = next;
      if (persist) { try { storage?.setItem('small-magic.view', JSON.stringify(next)); } catch { /* optional */ } }
      return api.value;
    },
    reset() { return api.set(VIEW_DEFAULTS); },
  };
  api.set(initial, false);
  return api;
}
