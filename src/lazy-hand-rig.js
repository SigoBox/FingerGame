// Neither the hand mesh module nor its textures/geometries exist before camera use.
export function createLazyHandRig(factory) {
  let value = null, pending = null, generation = 0, aspect = 1;
  return {
    get value() { return value; },
    async load() {
      if (value) return value;
      if (pending) return pending;
      const token = generation;
      const task = Promise.resolve().then(factory).then(rig => {
        if (generation !== token) { rig.dispose?.(); return null; }
        value = rig; rig.resize(aspect); return rig;
      }).finally(() => { if (pending === task) pending = null; });
      pending = task; return task;
    },
    resize(next) { aspect = next; value?.resize(next); },
    update(state) { value?.update(state); },
    dispose() { generation++; pending = null; value?.dispose?.(); value = null; },
  };
}
