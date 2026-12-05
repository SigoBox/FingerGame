// Original, piece-built additions. They use the same breakable bodies, welds and materials as the hamlet.
export const NEW_BUILDING_SITES = { clocktower: [-10, 49], market: [5, 43] };
export const NEW_BUILDING_PADS = [
  { name: 'clocktower', x: -10, z: 49, hx: 3.4, hz: 3.4, fall: 2.5 },
  { name: 'market', x: 5, z: 43, hx: 5.6, hz: 3.4, fall: 2.5 },
];
export const NEW_BUILDING_LANES = [
  [[0, 36], [-2, 40], [-6, 44], [-10, 46.5]],
  [[0, 36], [2, 38], [5, 40.8]],
];
export const NEW_BUILDING_YARDS = [[-13.2, 45.8, -6.8, 47.1], [-.3, 39.9, 10.3, 41.1]];

export function buildExtraBuildings({ site, ring, gable }) {
  // A square clock tower: masonry shaft, two readable faces, open timber belfry and stepped tiled spire.
  {
    const s = site('clocktower');
    s.foot(-2.15, -2.15, 2.15, 2.15);
    ring(s, { n: 4, L: .9, H: .45, courses: 16, bands: [1, 8, 15], openings: [
      { wall: 'y+', c0: 0, c1: 5, w: 1.15 },
      { wall: 'x-', c0: 6, c1: 9, w: .45 },
      { wall: 'x+', c0: 6, c1: 9, w: .45 },
    ] });
    // An actual doorway, not a wall textured to look like one; the lintel carries the courses above.
    s.box('timber', -.575, 1.35, 2.07, .575, 1.80, 2.25, { role: 'lintel' });
    // Faces and hands are separate attached pieces, and fall with the wall when it is cut.
    for (const e of [-1, 1]) {
      const faceY = e * 1.87, trimY = e * 1.99;
      s.box('plaster', -.84, faceY - .07, 5.30, .84, faceY + .07, 6.98, { role: 'clock-face' });
      for (const x of [-.90, .90]) s.box('timber', x - .06, faceY - .07, 5.18, x + .06, faceY + .07, 7.10, { role: 'clock-frame' });
      for (const z of [5.24, 7.04]) s.box('timber', -.84, faceY - .07, z - .06, .84, faceY + .07, z + .06, { role: 'clock-frame' });
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6, x = Math.sin(a) * .65, z = 6.14 + Math.cos(a) * .65;
        s.box('timber', x - .045, trimY - .05, z - .045, x + .045, trimY + .05, z + .045, { role: 'clock-mark' });
      }
      s.box('timber', -.045, trimY - .05, 6.14, .045, trimY + .05, 6.69, { role: 'clock-hand' });
      s.box('timber', -.46, trimY - .05, 6.095, -.045, trimY + .05, 6.185, { role: 'clock-hand' });
    }
    ring(s, { n: 5, L: .84, H: .3, courses: 1, z0: 7.2, role: 'band' });
    s.box('board', -1.52, -1.52, 7.20, 1.52, 1.52, 7.50, { role: 'floor' });
    for (const x of [-1.37, 1.37]) for (const y of [-1.37, 1.37]) {
      s.box('timber', x - .14, y - .14, 7.50, x + .14, y + .14, 9.45, { role: 'belfry-post' });
    }
    for (const e of [-1, 1]) {
      s.box('timber', -1.51, e * 1.37 - .14, 9.45, 1.51, e * 1.37 + .14, 9.65, { role: 'plate' });
      s.box('timber', e * 1.37 - .14, -1.23, 9.45, e * 1.37 + .14, 1.23, 9.65, { role: 'plate' });
    }
    // Seven overlapping square courses narrow to a cap. Every roof course touches its supporting course.
    for (let k = 0; k < 7; k++) {
      const outer = 2.02 - k * .24, inner = outer - .60, z = 9.65 + k * .25;
      if (inner <= 0) { s.box('tile', -outer, -outer, z, outer, outer, z + .25, { role: 'spire-cap' }); continue; }
      for (const e of [-1, 1]) {
        s.box('tile', -outer, e > 0 ? inner : -outer, z, outer, e > 0 ? outer : -inner, z + .25, { role: 'spire' });
        s.box('tile', e > 0 ? inner : -outer, -inner, z, e > 0 ? outer : -inner, inner, z + .25, { role: 'spire-x' });
      }
    }
    s.box('stone', -.23, -.23, 11.40, .23, .23, 11.65, { role: 'finial' });
  }

  // An open market hall: two rows of posts, a pitched roof, three counters and striped hanging valances.
  {
    const s = site('market');
    s.foot(-4.8, -2.3, 4.8, 2.3);
    for (const x of [-4.5, -1.5, 1.5, 4.5]) for (const y of [-2, 2]) {
      s.box('stone', x - .25, y - .25, 0, x + .25, y + .25, .45, { role: 'foot' });
      s.box('timber', x - .14, y - .14, .45, x + .14, y + .14, 3.30, { role: 'post' });
    }
    for (const y of [-2, 2]) for (let k = 0; k < 3; k++) {
      s.box('timber', -4.64 + k * 3.0933333333, y - .14, 3.30,
        -4.64 + (k + 1) * 3.0933333333, y + .14, 3.58, { role: 'plate' });
    }
    for (const x of [-4.5, -1.5, 1.5, 4.5]) {
      s.box('timber', x - .14, -1.86, 3.30, x + .14, 1.86, 3.58, { role: 'beam' });
    }
    gable(s, { h: 2, a0: -4.5, a1: 4.5, z0: 3.58, wall: 'board', over: .25 });
    for (const [a, z] of [[-4.22, -.75], [-1.22, -.75], [1.78, -.75]]) {
      for (const x of [a + .15, a + 2.29]) for (const y of [z - .60, z]) {
        s.box('timber', x - .07, y - .07, 0, x + .07, y + .07, 1.05, { role: 'counter-leg' });
      }
      s.box('board', a, z - .76, 1.05, a + 2.44, z + .16, 1.20, { role: 'counter' });
      // Produce crates sit on the counters without becoming floating decorations.
      s.box('board', a + .25, z - .55, 1.20, a + .90, z, 1.57, { role: 'crate' });
      s.box('board', a + 1.20, z - .55, 1.20, a + 1.94, z, 1.47, { role: 'crate' });
    }
    for (const e of [-1, 1]) for (let k = 0; k < 12; k++) {
      s.box('board', -4.5 + k * .75, e * 2.18 - .04, 2.74, -3.75 + k * .75, e * 2.18 + .04, 3.47,
        { role: k % 2 ? 'sail' : 'banner' });
    }
    // A tiled ridge, airy sides and a walk-through front distinguish it from a closed cottage.
  }
}
