// Magic: a meadow, seen through the eyes of whoever is walking in it, staff in hand.
//   ?capture       no clock: window.lab.step(dt, n) advances it (for stills and films)
//   ?patch-test=1  as Patch's test opens it: it begins by itself once loaded, never pauses, and reads no controller;
//                  the rival walks about and never attacks, so whoever is walked by the test's keys is never down
//   ?nostaff       the staff is not drawn
//   ?marks         a burnt patch and a frozen one by the start
//   ?noruin        no ruin (the thing there is to break), and so no physics
//   ?sandbox       no duel: the meadow as it was, with all eight spells and the buildings, and a wizard who rehearses
//   ?bot=0..1      how well the other wizard fights (0.2)
//   ?calm          the other wizard begins calm: he moves and never attacks
//   ?asleep        he begins still: he stands where he is and does nothing (T goes round: fights, calm, still)
//   ?nowizard      no wizards: neither the one by the start nor your own
//   ?still         the wizard by the start stands still (for stills of him)
//   ?first         begins seen through your own eyes, not from behind your wizard (V changes the view)
import * as THREE from 'three';
import { createAir, SUN } from './air.js';
import { createWorld } from './meadow/world.js';
import { createStaff } from './staff.js';
import { createPage } from './page.js';
import { Walker } from './player.js';
import { Input } from './input.js';
import { createFx } from './fx.js';
import { createFire } from './fire.js';
import { createFlames } from './flames.js';
import { createBeam } from './beam.js';
import { createRuin } from './ruin.js';
import { createBlast } from './blast.js';
import { createHole } from './hole.js';
import { createTwister } from './twister.js';
import { createSpells, SPELLS, COLOSSUS } from './spells.js';
import { createSound } from './sound.js';
import { createTime } from './time.js';
import { spellBar } from './hud.js';
import { loadWizard, rehearse } from './wizard.js';
import { createDuel, RULES } from './duel.js';
import { createNet } from './net.js';
import { createMenu } from './menu.js';
import { createMusic } from './music.js';
import { glyph, kindOf, padNow, KINDS } from './pads.js';
import { createCleave } from './cleave.js';
import { createGiant } from './giant.js';
import { createLazyHandRig } from './lazy-hand-rig.js';
import { PerformanceMeter } from './performance-meter.js';
import { createHandControls } from './hand-controls.js';
import { createCameraBudget } from './camera-budget.js';
import { createViewSettings } from './view-settings.js';

const q = new URLSearchParams(location.search);
const performanceMeter = new PerformanceMeter();
const fpsHud = document.createElement('output');
fpsHud.id = 'performance-hud'; fpsHud.setAttribute('aria-label', '游戏帧率'); fpsHud.textContent = 'FPS —';
document.body.appendChild(fpsHud);
const fpsTimer = setInterval(() => {
  const stats = performanceMeter.read(performance.now());
  const recognition = hands?.mode === 'camera' ? hands.performance : null;
  fpsHud.textContent = (paused ? 'FPS 0 · 暂停' : `FPS ${Math.round(stats.fps)}`) +
    (recognition ? ` · 手势 ${Math.round(recognition.hz)} Hz` : '');
  fpsHud.title = `CPU ${stats.cpuMs.toFixed(1)} ms / frame · ${cameraBudget?.quality ?? '加载中'}` +
    (recognition ? ` · 推理 ${Math.round(recognition.inferenceMs)} ms` : '');
}, 500);
addEventListener('pagehide', () => clearInterval(fpsTimer), { once: true });
const capture = q.has('capture'), testing = q.has('patch-test');
// ?dev: what is there for making the game, kept from players: the rule sets (a Rules page, the keys 5 to 0 and their name
// under the round), the rival calmed or stilled with T, and Settings' menu sounds and looking about.
const dev = q.has('dev');
if (dev) document.body.classList.add('dev');
// A duel, unless the sandbox is asked for: no buildings to break, and the duel's own spells in place of the sandbox's.
// (And unless there is no wizard to fight as: a copy of the repository has none, and is the sandbox. Said further down.)
let duelling = !q.has('sandbox') && !q.has('nowizard');
// What is missing from this copy, said where it is seen: one line at the foot of the page.
const lacking = [];
const lack = (text) => { lacking.push(text); const note = document.getElementById('note'); if (note) { note.textContent = lacking.join(' · '); note.hidden = false; } };
if (q.has('shot')) document.body.classList.add('shot');
const timings = {};
let mark = performance.now();
const lap = (name) => { const now = performance.now(); timings[name] = Math.round(now - mark); mark = now; };
const loading = document.getElementById('loading');
// The cover is over everything while the meadow is made, and until they begin.
const title = document.getElementById('title'), bar = document.getElementById('sigil');
if (capture) title?.remove();
let shown = true, loaded = false, told = 0.02, begun = capture, paused = false;
// (the title, where the game is a duel: the meadow is alive behind the menu, and seen from an eye that goes slowly by)
let titled = false, titleT = 0, leaveTitle = null, menuUp = false;
// (a menu over a game: what is typed and moved is the menu's, not the wizard's, whether or not the game has stopped)
let deaf = false;
let hands = null, enterHands = () => {}, exitHands = () => {}, cameraBudget = null;
const titleEye = { position: new THREE.Vector3(), target: new THREE.Vector3() };
const say = (text) => { told = Math.min(0.95, told + 0.1); if (loading) loading.textContent = text; bar?.style.setProperty('--p', told); };
const turn = () => new Promise((resolve) => setTimeout(resolve, 0));
// If making the game fails, they are told so, and are not left looking at a circle that will never close.
let ready = false;
const failed = (e) => { if (ready || !loading?.isConnected) return; loading.textContent = 'Could not start: reload the page'; loading.classList.add('failed'); console.error('loading failed:', e?.reason ?? e?.error ?? e?.message ?? e); };
addEventListener('error', failed);
addEventListener('unhandledrejection', failed);

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(capture ? 1 : Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.autoClear = false;
// A browser with its hardware acceleration off draws on the processor: a frame takes seconds, and loading minutes.
// They are told what to change, at once, and nothing more is made. (?slow: go on all the same.)
{
  const gl = renderer.getContext(), named = gl.getExtension('WEBGL_debug_renderer_info');
  const card = named ? String(gl.getParameter(named.UNMASKED_RENDERER_WEBGL)) : '';
  if (!capture && !q.has('slow') && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(card)) {
    if (loading) { loading.textContent = 'Turn on hardware acceleration in your browser'; loading.classList.add('failed'); }
    console.warn('drawn on the processor:', card);
    await new Promise(() => {});
  }
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.getElementById('view').appendChild(renderer.domElement);
// Listened for from the start, not once loaded: the page may go fullscreen while the world is still being made.
const fitting = [];
let fitW = 0, fitH = 0;
function fitView() {
  fitW = innerWidth; fitH = innerHeight;
  const now = renderer.getSize(new THREE.Vector2());
  if (now.x !== innerWidth || now.y !== innerHeight) renderer.setSize(innerWidth, innerHeight);
  for (const fit of fitting) fit();
}
addEventListener('resize', fitView);

const scene = new THREE.Scene();
lap('start');
const air = createAir();
const world = await createWorld({ air, renderer, scene, say, turn });
const camera = new THREE.PerspectiveCamera(world.fov, innerWidth / innerHeight, 0.12, world.far);
// Visual preferences are independent of input mode; keep captures and tests deterministic.
let viewStorage = null;
try { if (!capture && !testing) viewStorage = localStorage; } catch { /* disabled storage */ }
const viewSettings = createViewSettings({ world, camera, scene, storage: viewStorage });
fitting.push(() => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
// ?marks: a burnt patch and a frozen one by the start, to see that the ground takes what magic will write to it
if (q.has('marks')) { world.mark(-5, 27, 4.5, 0, 1); world.mark(5.5, 26, 4.5, 1, 1); }
lap('world');

say('Taking up the staff');
await turn();
const walker = new Walker(world);
const staff = q.has('nostaff') ? null : createStaff({ air, atlas: world.atlas });
if (staff) { staff.resize(innerWidth / innerHeight); fitting.push(() => staff.resize(innerWidth / innerHeight)); }
// Wizards: the figure every player is seen as. One is your own, seen only when the view is from behind him (V);
// the other stands for another player, and for now goes through what a player does by himself, a few paces along the way.
const wizards = q.has('nowizard') ? null : await loadWizard({ air, world, scene }).catch((e) => { console.warn('no wizard:', e?.message ?? e); return null; });
// (no wizard in this copy: then there is no duel, and it is the sandbox whole, with its spells and its buildings)
if (duelling && !wizards) {
  duelling = false;
  lack('No duel here: the wizard is not in this copy (MISSING_ASSETS.md says how to get him)');
  console.info('Duel: none, since public/people/wizard.glb is not here. MISSING_ASSETS.md in the repo says what he is and how to get him. The sandbox plays as it is.');
}
const other = wizards?.make() ?? null, me = wizards?.make() ?? null;
if (other) { const s = world.start; other.place(s.x + Math.sin(s.yaw) * 7, s.z + Math.cos(s.yaw) * 7, s.yaw + Math.PI); }
const drill = other && !q.has('still') && !duelling ? rehearse(other, world) : null;
if (me) me.body.visible = false;
let third = !q.has('first');
// (what the spell in hand is doing, as the staff is told it: your own wizard is told the same)
const spellNow = { colour: '#58d8ff', power: 1, circle: 0, kick: 0 };
if (staff) {
  const cast0 = staff.cast, tip0 = staff.tip;
  staff.cast = (colour, power, circle, kick, dt, sides) => { spellNow.colour = colour; spellNow.power = power; spellNow.circle = circle; spellNow.kick = kick; cast0(colour, power, circle, kick, dt, sides); };
  // (seen from behind, a spell leaves the staff he holds, not the one before the eye)
  staff.tip = (eye, out) => (third && me ? me.held.heart(out) : tip0(eye, out));
}
const input = new Input(renderer.domElement, { pads: !capture && !testing && !q.has('nopad') });
const post = createPage(renderer);
// magic: what is seen of it in the air, the fire that spreads by itself, and the spells
const fx = createFx(air);
scene.add(fx.group);
// things to break: what is built in the meadow, standing on Patch's destruction physics. Where there is no WebGPU, none.
// (They are raised before the fire is made: nothing grows through their paving, so nothing burns there.)
say('Raising the walls');
await turn();
const ruin = q.has('noruin') || duelling ? null : await createRuin({ air, meadow: world, scene, fx, say, turn }).catch((e) => { console.warn('no buildings:', e); return null; });
if (ruin) {
  world.blockers = (f, previous, options) => { const hit = ruin.block(f, previous, options); world.capBlock?.(f); return hit; };
  const terrainWalk = world.walk.bind(world);
  world.walk = (x, z, y) => ruin.walk(x, z, y, terrainWalk(x, z, y));
}
// (no WebGPU, or it failed: the meadow and the spells are all there, the buildings are not, and they are told why)
else if (!q.has('noruin') && !duelling) lack('No buildings here: this browser has no WebGPU');
lap('ruin');
const flames = createFlames(air);
scene.add(flames.mesh);
const fire = createFire({ world, air, fx, flames });
const spellsBar = spellBar(document.getElementById('spells'), SPELLS);
const beam = createBeam(air);
scene.add(beam.mesh);
// (the ground is dug where there are no duels: in one, both would have to see the same holes)
world.digs = !duelling && !q.has('nodig');
const blast = createBlast({ air, world, fx, fire, ruin, scene });
const hole = createHole({ air, world, fx, fire, ruin, scene });
const twister = createTwister({ air, world, fx, fire, ruin, scene });
const time = createTime({ air, world, fx, fire, ruin, blast, hole, twister, scene });
fitting.push(() => time.resize(innerHeight * renderer.getPixelRatio()));
// (the Cleave draws its stroke in the scene and runs its own instant; its sounds go to the sound, which is made further down)
const cutTip = document.getElementById('cut-tip');
const giant = staff && !duelling && COLOSSUS ? createGiant({ air, world, ruin, fx, scene, wizards, heard: (what, o) => sound?.cue(what, o) }) : null;
const cleave = staff && !duelling ? createCleave({ air, world, ruin, fx, scene, camera, heard: (what, o) => sound?.cue(what, o) }) : null;
const spells = staff && !duelling ? createSpells({ world, air, fx, fire, staff, beam, ruin, blast, hole, twister, time, cleave, giant, camera, walker, dom: renderer.domElement, onSelect: (i) => spellsBar.select(i) }) : null;
const gestureHand = createLazyHandRig(async () => {
  const { createGestureHand } = await import('./gesture-hand.js');
  return createGestureHand();
});
gestureHand.resize(innerWidth / innerHeight); fitting.push(() => gestureHand.resize(innerWidth / innerHeight));
cameraBudget = createCameraBudget({ renderer, scene,
  makeAttribute: (array, size, normalized) => new THREE.InstancedBufferAttribute(array, size, normalized),
  resized: () => { for (const fit of fitting) fit(); },
  qualityChanged: (preset) => post.setSamples(preset.samples),
});
spellsBar.select(spells?.selected ?? 0);
fitting.push(() => post.resize());
let initialQuality = capture || testing ? 'original' : 'auto';
try { if (!capture && !testing) initialQuality = localStorage.getItem('small-magic.graphics') ?? 'auto'; } catch { /* optional */ }
cameraBudget.setQuality(initialQuality);
lap('staff');

// Sound. A film of the game is made with no clock and no sound card: then the sound is worked out alongside, frame by
// frame, only when it is asked for (?capture&sound=<seconds>).
// (If a browser will not make it, the game is played without: it is never a reason not to load.)
let onQuiet = null;
const sound = q.has('nosound') || (capture && !q.get('sound')) ? null : (() => { try { return createSound({ offline: capture ? Number(q.get('sound')) : 0 }); } catch (e) { console.warn('no sound:', e); return null; } })();
if (sound && !capture) {
  for (const what of ['pointerdown', 'keydown']) addEventListener(what, () => sound.wake());
  addEventListener('keydown', (e) => { if (e.code === 'KeyM') { sound.quiet = !sound.quiet; onQuiet?.(sound.quiet); } });
}

if (sound && spells) spells.hear = (what, o) => sound.cue(what, o);

// The duel: you and the other wizard, by the same rules.
const duel = duelling && me && other ? createDuel({ world, air, fx, scene, camera, walker, staff, me, other, sound, dom: capture ? null : renderer.domElement, view: () => third, skill: q.has('bot') ? Math.min(1, Math.max(0, Number(q.get('bot')))) : 0.2, calm: q.has('calm') || testing, asleep: q.has('asleep'), dev, set: q.get('rules') ?? 'duel' }) : null;
// Another player to fight, where the game is played on Patch (net.js); what the page does about it is said further down.
let onNet = null;
const net = duel ? createNet({ duel, onChange: (s) => onNet?.(s) }) : null;
if (duel) { document.getElementById('spells').hidden = true; const h = document.getElementById('hint'); if (h) h.innerHTML = `WASD move &middot; Space jumps, again in the air &middot; Shift dashes, upward with Space<br>Left button throws fire, hold for more &middot; Right button wards &middot; F raises a wall &middot; Q or the wheel sets an explosion &middot; hold E for frost${dev ? ' &middot; T calms or stills the rival' : ''} &middot; V changes the view &middot; P pauses &middot; H hides this${dev ? '<br>5 6 7 8 9 0 change the rules' : ''}`; }

// The one clock. Everything that moves is a function of it; `pace` is how fast it runs (1 as a rule).
const clock = { pace: 1 };
let padCast = false;
let free = null;
let shaking = 0;
const blastAt = new THREE.Vector3(), behind = new THREE.Vector3(), anchor = new THREE.Vector3(), eyeAt = { position: new THREE.Vector3() };
// The sandbox put back as it was: the buildings raised again, every tree standing, the ground unburnt and unfrozen,
// the earth untorn, no fire anywhere, nothing in the air. Whoever plays stays where they stand. (R, or the top button held.)
const state0 = world.state.data.slice(), woods0 = world.trees.map((t) => (t ? [t.burnt ?? 0, t.frost ?? 0] : null));
const resetTip = document.getElementById('reset-tip');
if (resetTip) resetTip.hidden = Boolean(duel) || !spells || capture;
const wideQ = new THREE.Quaternion(), wideM = new THREE.Matrix4();
function resetMeadow() {
  if (!spells || duel) return;
  if (resetTip) { resetTip.classList.add('done'); setTimeout(() => resetTip.classList.remove('done'), 450); }
  spells.reset();
  time.forget();
  // (the ground first, filled where it was dug: then what stands on it is put back)
  world.unbare(0);
  ruin?.reset();
  fire.reset();
  world.state.data.set(state0); world.state.touch();
  world.trees.forEach((t, i) => { if (!t || !woods0[i]) return; t.burnt = woods0[i][0]; t.frost = woods0[i][1]; t.burning = 0; t.warm = 0; t.shake = 0; world.treeChanged(t); });
}
// The sandbox has the duel's dash: the same bound on a gust, as far and as fast (duel.js, RULES.dash), upward with a
// jump held, and one to spend at a time. Shift, or the right one of a pad's four. It has no medallion: it is not a spell.
const hop = { t: 0, way: [0, 0], up: 0, far: 0, wait: 0, since: 9 }, HOP_COLOUR = [0.75, 0.95, 1];
function gustOn(dt, inp) {
  const D = RULES.dash;
  hop.wait = Math.max(0, hop.wait - dt);
  if (inp.dash && hop.t <= 0 && hop.wait <= 0 && !paused) {
    const sy = Math.sin(walker.yaw), cy = Math.cos(walker.yaw), x = inp.move.y * sy - inp.move.x * cy, z = inp.move.y * cy + inp.move.x * sy, l = Math.hypot(x, z);
    if (inp.jumpHeld) { hop.up = l > 0.1 ? 0.87 : 1; hop.way = l > 0.1 ? [(x / l) * 0.5, (z / l) * 0.5] : [0, 0]; hop.far = D.up; }
    else { hop.up = 0; hop.way = l > 0.1 ? [x / l, z / l] : [sy, cy]; hop.far = D.far; }
    hop.t = D.takes; hop.wait = D.every;
    // (where he left: a ring of runes, and the grass's leaves thrown up)
    const f = walker.feet;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; fx.spawn({ kind: 7, x: f.x + Math.cos(a) * 0.7, y: f.y + 0.25, z: f.z + Math.sin(a) * 0.7, vx: Math.cos(a) * 1.5, vy: 0.8, vz: Math.sin(a) * 1.5, life: 0.5, size: [0.2, 0.3], colour: HOP_COLOUR }); }
    for (let i = 0; i < 14; i++) fx.spawn({ kind: 4, x: f.x + fx.rnd(0.5), y: f.y + 0.2, z: f.z + fx.rnd(0.5), vx: -hop.way[0] * 3 + fx.rnd(2), vy: 2 + 2 * Math.random(), vz: -hop.way[1] * 3 + fx.rnd(2), life: 0.9 + 0.6 * Math.random(), size: [0.07, 0.07], colour: [0.36, 0.7, 0.24], grav: -6, drag: 1, spin: fx.rnd(8) });
    sound?.cue('windThrow', { charge: 0 });
  }
  if (hop.t > 0) {
    // (fastest as it takes him, easing as it sets him down; he does not fall while it has him)
    const sp = (hop.far / D.takes) * 3 * (hop.t / D.takes) ** 2, f = walker.feet;
    walker.shove(hop.way[0] * sp * dt, hop.way[1] * sp * dt, hop.up * sp * dt);
    walker.vel.y = 0; walker.hang = true;
    if (hop.up > 0) walker.grounded = false;
    // (the gust he rides is seen: a ribbon of light and moving air where he has just been)
    for (let q = Math.max(2, sp * dt * 7); q > 0; q--) {
      const back = Math.random() * sp * dt, x = f.x - hop.way[0] * back, z = f.z - hop.way[1] * back, y = f.y + 0.25 + 1.5 * Math.random();
      fx.spawn({ kind: 3, x: x + fx.rnd(0.25), y, z: z + fx.rnd(0.25), vx: hop.way[0] * 2 + fx.rnd(0.6), vy: fx.rnd(0.6), vz: hop.way[1] * 2 + fx.rnd(0.6), life: 0.45 + 0.4 * Math.random(), size: [0.14, 0.03], colour: HOP_COLOUR });
      if (q % 2 < 1) fx.spawn({ kind: 5, x, y, z, vx: hop.way[0] * 20, vy: 0, vz: hop.way[1] * 20, life: 0.22 + 0.15 * Math.random(), size: [0.016, 0.016], colour: [0.92, 1, 0.96], alpha: 0.6, rot: 30 + 30 * Math.random() });
    }
    fx.spawn({ kind: 6, x: f.x, y: f.y + 1.0, z: f.z, life: 0.32, size: [1.5, 0.5], colour: HOP_COLOUR, alpha: 0.22 });
  }
  const rode = hop.t; hop.t = Math.max(0, hop.t - dt);
  // (as it sets him down he keeps some of its speed: a jump made then goes far)
  if (rode > 0 && hop.t <= 0) { walker.vel.x += hop.way[0] * D.carry; walker.vel.z += hop.way[1] * D.carry; if (hop.up > 0) walker.vel.y = 2; walker.hang = false; }
  hop.since = hop.t > 0 ? 0 : hop.since + dt;
}
function tick(dt) {
  dt = Math.min(dt, 1 / 20);
  // (a blast all but stops time for the instant it lands)
  // (and the spell of time stops it, and winds it back)
  // (and the Cleave stops it for its instant)
  const pace = clock.pace * blast.pace * hole.pace * time.pace * (cleave?.pace ?? 1) * (giant?.pace ?? 1), back = time.back;
  // (a singularity opens the eye wider)
  const fovNow = world.fov + hole.fov + (duel?.fov ?? 0) + (cleave?.fov ?? 0) + (giant?.fov ?? 0) + (duel ? 0 : 9 * Math.sin(Math.PI * Math.min(1, hop.t / RULES.dash.takes)));
  if (Math.abs(camera.fov - fovNow) > 0.01) { camera.fov = fovNow; camera.updateProjectionMatrix(); }
  air.uniforms.uNow.value += dt * pace - dt * back;
  const inp = input.read(dt);
  hands?.update(dt, begun && shown && !paused && !deaf);
  hands?.navigate(inp, dt, begun && shown && !paused && !deaf);
  input.lockable = !hands?.active;
  if (hands?.active) { inp.cast = null; inp.spell = 0; }
  if (deaf) { inp.move.x = inp.move.y = 0; inp.look.x = inp.look.y = 0; inp.jump = inp.jumpHeld = false; inp.sprint = false; inp.cast = null; inp.spell = 0; inp.zoom = 0; inp.duel = null; inp.view = false; }
  if (inp.view && me) third = !third;
  duel?.shape(inp);
  if (inp.cast !== null && spells) { if (inp.cast !== padCast) { padCast = inp.cast; if (padCast) spells.press(); else spells.release(); } if (inp.spell) spells.select(spells.selected + inp.spell); }
  if (inp.any) sound?.wake();
  if (inp.reset && !deaf) resetMeadow();
  if (resetTip && !resetTip.hidden) resetTip.style.setProperty('--g', inp.resetHold ?? 0);
  // (while the Cleave is drawn the look moves its brush, and the view holds still)
  // (and while its brush is out he stands where he is; the right button, or a pad's left trigger, puts it away)
  if (cleave?.locked && inp.strafe) cleave.cancel();
  if (cleave?.steer(inp.look.x, inp.look.y)) { inp.look.x = 0; inp.look.y = 0; inp.move.x = 0; inp.move.y = 0; inp.jump = inp.jumpHeld = false; inp.sprint = false; inp.dash = false; inp.spell = 0; }
  if (cutTip) cutTip.hidden = cleave?.phase !== 'aim';
  // (while the giant stands they stand where they are, and turn: he turns with them)
  if (giant?.locked) { inp.move.x = 0; inp.move.y = 0; inp.jump = inp.jumpHeld = false; inp.sprint = false; inp.dash = false; inp.spell = 0; }
  // (the Cleave's stopped and slowed time is his as well: he walks, jumps and falls as slowly as the world goes, and
  // only his look is his own. Otherwise he ran about at full speed among things hanging in the air.)
  walker.update(dt * (cleave?.pace ?? 1), inp);
  if (spells && !duel) gustOn(dt * (cleave?.pace ?? 1), inp);
  // (the title's eye: behind your own wizard and to his left, a little above his shoulder, swaying slowly. It looks
  // along the way he faces and a little to the left of it, so that he stands large in the right of the view with
  // his rival beyond him, and the menu has the left.)
  if (titled && duel) {
    titleT += dt;
    const a = duel.you.feet, b = duel.foe.feet, far = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / far, dz = (b.z - a.z) / far, lx = dz, lz = -dx;
    const back = 4.3 + 0.35 * Math.sin(titleT * 0.05), side = 2.5 + 0.45 * Math.sin(titleT * 0.071 + 1), ex = a.x - dx * back + lx * side, ez = a.z - dz * back + lz * side;
    titleEye.position.set(ex, Math.max(world.ground(ex, ez) + 0.9, a.y + 1.75 + 0.12 * Math.sin(titleT * 0.09)), ez);
    titleEye.target.set(a.x + dx * 10 + lx * 4.2, a.y + 1.45, a.z + dz * 10 + lz * 4.2);
  }
  if (free) { camera.position.copy(free.position); camera.lookAt(free.target); } else walker.look(camera);
  eyeAt.position.copy(walker.feet).setY(walker.feet.y + 1.66);
  // (from behind your own wizard: back along the way you look, a little over his right shoulder, never under the ground)
  if (third && me && !free) {
    // (in a dash the eye is left behind a moment and comes after, so that he is seen to go)
    const keep = duel?.follow ?? (hop.since > 0.7 ? 0 : 6 + 39 * (hop.since / 0.7));
    if (keep > 0) camera.position.copy(anchor.lerp(camera.position, 1 - Math.exp(-dt * keep))); else anchor.copy(camera.position);
    camera.updateMatrixWorld(true);
    camera.position.addScaledVector(behind.setFromMatrixColumn(camera.matrixWorld, 2), 3.3).addScaledVector(behind.setFromMatrixColumn(camera.matrixWorld, 0), 0.62);
    camera.position.y = Math.max(camera.position.y + 0.22, world.ground(camera.position.x, camera.position.z) + 0.35);
  }
  // (the giant: the eye is taken back and up behind him, so that he, they and what he strikes are all in it)
  const wide = !free && giant ? giant.view.k : 0;
  if (wide > 0) { camera.updateMatrixWorld(true); wideQ.setFromRotationMatrix(wideM.lookAt(giant.view.eye, giant.view.target, camera.up)); camera.position.lerp(giant.view.eye, wide); camera.quaternion.slerp(wideQ, wide); }
  // (and shakes the eye)
  if (blast.shake + hole.shake + twister.shake + (duel?.shake ?? 0) + (cleave?.shake ?? 0) + (giant?.shake ?? 0) > 0.002) { const s = blast.shake + hole.shake + twister.shake * 0.5 + (duel?.shake ?? 0) + (cleave?.shake ?? 0) * 0.8 + (giant?.shake ?? 0) * 0.6; shaking += dt; camera.rotateX(Math.sin(shaking * 61) * Math.sin(shaking * 37 + 1) * 0.03 * s); camera.rotateY(Math.sin(shaking * 53 + 2) * Math.sin(shaking * 29) * 0.03 * s); camera.rotateZ(Math.sin(shaking * 47 + 4) * 0.018 * s); }
  // (and the Cleave's blows)
  if (cleave && (cleave.jolt.x || cleave.jolt.y || cleave.jolt.z)) { camera.rotateX(cleave.jolt.x); camera.rotateY(cleave.jolt.y); camera.rotateZ(cleave.jolt.z); }
  camera.updateMatrixWorld(true);
  world.update(dt, walker.feet, camera, walker.speed);
  staff?.update(dt, walker, camera, world.sunAt?.(camera.position) ?? 1);
  if (me && !duel) {
    me.body.visible = third || wide > 0.03;
    if (me.body.visible) {
      // (a spell that is poured is neither gathered nor thrown: his arms are not raised for it)
      const pours = Boolean(SPELLS[spells?.selected ?? 0]?.pour);
      me.drive({ x: walker.feet.x, y: walker.feet.y, z: walker.feet.z, yaw: walker.yaw, vx: walker.vel.x, vz: walker.vel.z, grounded: walker.grounded, circle: pours ? 0 : spellNow.circle, kick: pours ? 0 : spellNow.kick, pour: Boolean(spells?.cast.pour), colour: spellNow.colour, power: spellNow.power });
      me.update(dt * pace, camera);
    }
  }
  drill?.update(dt * pace, eyeAt);
  if (!duel) other?.update(dt * pace, camera);
  time.before(dt);
  ruin?.update(dt * pace);
  // (what the Cleave cut off the land: hung by the clock on the wall, slid by the world's)
  world.slide?.(dt * pace, dt, fx, ruin?.heave);
  if (spells) spells.update(dt * pace, dt); else { blast.update(dt * pace, dt, camera.position); hole.update(dt * pace, dt, camera.position); twister.update(dt * pace, dt, camera.position); }
  fire.step(dt * pace, camera.position);
  // (what the Cleave's blast throws is not slowed by the Cleave's own slowing of the world: by everything else, it is)
  { const cp = cleave?.pace ?? 1; fx.update(dt * pace - time.went, cp > 0.02 ? (dt * pace) / cp - time.went : dt * pace - time.went); }
  time.after(dt * pace);
  duel?.update(dt * pace);
  sound?.update(dt, { blast, hole, twister, time, ruin, camera, fire, cast: duel ? duel.cast : spells?.cast, theirs: duel?.theirs, world, walker });
  // (the rim of the spell in hand fills as it is gathered, and stands full while it is poured or held open)
  if (spells) { const c = spells.cast; spellsBar.charge(time.phase !== 'idle' ? time.left : c.holding ? c.charge : blast.charge > 0 ? blast.charge : cleave?.charge > 0 ? cleave.charge : giant?.charge > 0 ? giant.charge : c.pour || hole.phase === 'open' || twister.phase === 'gather' || twister.phase === 'live' ? 1 : 0); }
  // (the day goes dark red for a blast being gathered, and violet for a singularity)
  // (and the grey of a storm for a whirlwind)
  // (and the cold silver of stopped time, gold while it is wound back)
  post.doomWarm = time.dark > Math.max(twister.dark, hole.dark, blast.dark) ? 1 : 0;
  if (time.dark > Math.max(twister.dark, hole.dark, blast.dark)) { post.doom = time.dark; const c = time.tint; post.doomTint(c[0], c[1], c[2], c[3]); }
  else if (twister.dark > hole.dark && twister.dark > blast.dark) { post.doom = twister.dark; post.doomTint(0.2 + 0.3 * twister.fire, 0.25 - 0.08 * twister.fire, 0.34 - 0.24 * twister.fire, 0.3); }
  else if (hole.dark > blast.dark) { post.doom = hole.dark; const g = hole.gone; post.doomTint(0.07 * (1 - g), 0.035 * (1 - g), 0.3 * (1 - 0.9 * g), 0.22 * (1 - g)); } else { post.doom = blast.dark; post.doomTint(0.5, 0.06, 0.05); }
  post.ink = blast.ink !== 0 ? blast.ink : time.ink; post.wave = time.wave; post.rewind = time.streak; post.white = Math.max(blast.white, hole.white, twister.white, time.white, duel?.white ?? 0); post.blaze = blast.blaze * (1 - 0.88 * time.on);
  if (time.shockP > 0) post.shock(camera, time.centre, time.shockR, time.shockP);
  else if (hole.shockP > 0) post.shock(camera, hole.centre, hole.shockR, hole.shockP); else post.shock(camera, blastAt.copy(blast.centre).setY(blast.centre.y + 3), blast.shockR, blast.shockP);
  post.hole(camera, hole.centre, hole.radius, hole.power, hole.blur, hole.reach * 1.05);
  if (cleave) post.cleave(cleave.post);
  // (in stopped time the eye has all the time it wants to get used to a glare: the blaze over the whole view and the closing of the eye for fire ease off)
  post.heat = Math.min(1, fire.glare * 0.85 + (spells?.glare ?? 0) * 0.6) * (1 - 0.6 * time.on);
  post.render(scene, camera, free || (third && me) || (giant?.view.k ?? 0) > 0.03 ? null : gestureHand.value?.visible ? gestureHand.value : staff, SUN);
}

// (the measuring tools were written for a figure seen from behind: these are the same handles on one seen from within)
const head = new THREE.Vector3();
const lab = window.lab = {
  cameraBudget,
  viewSettings,
  get gestureHand() { return gestureHand.value; },
  get performance() { return performanceMeter.read(performance.now()); },
  giant, THREE, camera, input, post, renderer, scene, timings, world, walker, clock, air, fx, fire, flames, spells, ruin, blast, hole, twister, time, wizard: other, me, drill, duel, net, set third(v) { third = Boolean(v); }, get third() { return third; }, way: world.way, heightAt: world.ground, ground: world.ground, counts: world.counts,
  player: walker,
  follow: { get yaw() { return walker.yaw; }, set yaw(v) { walker.yaw = v; }, get pitch() { return walker.pitch; }, set pitch(v) { walker.pitch = v; }, want: 0, distance: 0, pivot: new THREE.Vector3() },
  doll: { man: { bones: { Head: { getWorldPosition: (v) => v.copy(walker.feet).setY(walker.feet.y + 1.66) } } } },
  step(dt = 1 / 60, n = 1) { for (let i = 0; i < n; i++) tick(dt); },
  sound,
  /** One frame, and the sound of it worked out before the next (films with sound). */
  async stepSound(dt = 1 / 60) { tick(dt); await sound.advance(dt); },
  setInput(fn) { input.override = fn; },
  /** Puts them at (x, z), facing (fx, fz). */
  teleport(x, z, fx, fz) { walker.place(x, z, Math.atan2(fx - x, fz - z)); tick(1 / 60); },
  /** A fixed view for stills: eye and what it looks at. Call with nothing to see through their eyes again. */
  view(eye, target) { free = eye ? { position: new THREE.Vector3(...eye), target: new THREE.Vector3(...target) } : null; },
};
void head;

say('Letting the light in');
await turn();
if (!capture) await post.compile(scene, camera, staff);
lap('shaders');
// The first frames are drawn before Patch is told the demo is ready, and each is waited for: the card builds a
// good deal the first time it draws a thing, after JavaScript has gone on, and that must not land after ready.
function gpuDone() {
  const gl = renderer.getContext(), sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  return new Promise((resolve) => {
    const poll = () => {
      if (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) return void setTimeout(poll, 4);
      gl.deleteSync(sync);
      resolve();
    };
    poll();
  });
}
// Everything magic draws is drawn in these frames too, small, a few metres ahead and gone again at once: a card
// builds a thing the first time it is really drawn, and that must not be the first time a spell is cast.
const ahead = new THREE.Vector3();
function warmMagic() {
  camera.getWorldDirection(ahead).multiplyScalar(7).add(camera.position);
  for (let kind = 0; kind <= 7; kind++) fx.spawn({ kind, x: ahead.x + (kind - 3) * 0.2, y: ahead.y, z: ahead.z, vx: 0.1, life: 0.04, size: 0.05, alpha: 0.03 });
  flames.extra = [ahead.x, world.ground(ahead.x, ahead.z), ahead.z];
  beam.warm(ahead.clone().setY(ahead.y - 0.6), ahead);
  blast.warm(ahead.clone().setY(world.ground(ahead.x, ahead.z)));
  hole.warm(ahead.clone());
  twister.warm(ahead.clone().setY(world.ground(ahead.x, ahead.z)));
  time.warm();
  world.warm?.(true);
}
timings.warm = [];
for (let i = 0; i < (capture ? 3 : 6); i++) {
  const t = performance.now();
  if (i > 0) warmMagic();
  tick(1 / 60);
  if (!capture) { await gpuDone(); say('Letting the light in'); await turn(); }
  timings.warm.push(Math.round(performance.now() - t));
}
world.warm?.(false);
lap('first frames');

let last = performance.now();
function run() {
  last = performance.now();
  // (every frame also looks at the window's size itself, in case a resize was ever missed)
  const going = shown && (begun || titled) && !paused && !capture;
  // (stopped with a menu over it, sound goes on: the menu has sounds of its own, and the world is turned down under it)
  if (sound && !capture) { if (going || (menuUp && shown)) sound.wake(); else sound.sleep(); }
  renderer.setAnimationLoop(going ? () => {
    if (innerWidth !== fitW || innerHeight !== fitH) fitView();
    const now = performance.now(); if (!cameraBudget.beforeFrame(now)) return;
    tick((now - last) / 1000); performanceMeter.frame(performance.now(), performance.now() - now); last = now;
  } : null);
}
fitView();
loaded = true;
run();
const hint = document.getElementById('hint');
if (capture) hint?.remove();
if (sound && capture) await sound.ready;
if (!capture) {
  // Stopped: when the window is left, when the mouse is let go (Esc is Patch's, and lets it go), on P, or on a pad's
  // Start. Never while Patch tests it: its window cannot hold the mouse.
  const pauseEl = document.getElementById('pause'), resume = document.getElementById('resume'), begin = document.getElementById('begin');
  const dom = renderer.domElement;
  let byPad = false, locked = false, device = 'keys';
  // what they are told follows what they last used: a pad left plugged in changes nothing for someone on the keys
  // (and a pad is shown as the kind it is: a PlayStation pad's shapes, or another's letters; `SET.pad` can say which)
  let padKind = 'xbox';
  const kind = () => (SET.pad === 'ps' || SET.pad === 'xbox' ? SET.pad : padKind);
  const G = (b) => glyph(kind(), b), dot = ' &middot; ';
  const keysTold = hint.innerHTML;
  const padTold = () => (duel
    ? `${G('ls')} moves${dot}${G('rs')} aims${dot}${G('south')} jumps, again in the air${dot}${G('r2')} dashes, upward with ${G('south')}<br>${G('r1')} tapped is lightning, held is fire${dot}${G('l2')} wards${dot}${G('west')} raises a wall${dot}${G('north')} sets an explosion${dot}hold ${G('l1')} for frost<br>${G('r3')} changes the view${dot}${G('start')} pauses`
    : `${G('ls')} moves${dot}${G('rs')} looks${dot}${G('r2')} casts, hold for more${dot}${G('l1')} ${G('r1')} change spell<br>${G('south')} jumps${dot}${G('east')} dashes${dot}press ${G('l3')} to sprint${dot}${G('r3')} changes the view${dot}${G('start')} pauses`);
  let shownAs = '';
  const showDevice = () => {
    const as = device === 'pad' ? kind() : 'keys';
    if (as === shownAs) return;
    shownAs = as;
    hint.innerHTML = as === 'keys' ? keysTold : padTold();
    if (resetTip) { resetTip.querySelector('.k').innerHTML = as === 'keys' ? '<span class="pb pill">R</span>' : G('north'); resetTip.querySelector('.w').textContent = as === 'keys' ? 'Reset' : 'Hold to reset'; }
    resume.textContent = as === 'keys' ? 'Click to carry on' : 'Press Start to carry on';
    if (cutTip) cutTip.innerHTML = as === 'keys' ? 'Drag to cut' : `Hold ${G('r2')}, sweep ${G('rs')}`;
    if (duel) duel.device = as;
    menu?.foot(as === 'keys' ? `Arrows move${dot}Enter chooses${dot}Esc goes back` : `${G('dpad')} moves${dot}${G('south')} chooses${dot}${G('east')} goes back`);
    if (menu?.shown) menu.draw();
    told();
  };
  const useDevice = (d) => { if (d !== device) device = d; showDevice(); };
  // (never while another player is being fought: their page goes on, and so must this)
  // (stopped, the menu is over it: to carry on, to see the controls, to change a setting, or to leave)
  const setPaused = (v) => {
    if (!begun || testing || v === paused || (v && net?.playing)) return;
    paused = v;
    if (menu) { menuUp = v; sound?.dull(v); if (v) page('pause'); else shut(); } else pauseEl.hidden = !v;
    if (v) { if (hands?.active) { hands.cancel(); spells?.cancel(); } else spells?.release(); padCast = false; }
    run();
  };
  // The title: the meadow alive behind the menu, the two wizards standing in the ring, the eye going slowly by.
  // (Where the game is a duel; the sandbox keeps its plain cover for now.)
  const titleOn = Boolean(duel) && !testing, online = Boolean(net?.available);
  const toTitle = (page = 'main') => {
    titled = true; free = titleEye; titleT = 0;
    document.body.classList.add('titled'); document.body.classList.remove('menued'); document.body.classList.toggle('blurred', page !== 'main');
    duel.held = true; duel.again(rulesKey);
    menuUp = true; deaf = true; duel.deaf = true; if (music) music.on = true; menu.show(page); run();
  };
  const fromTitle = () => {
    if (!titled) return;
    titled = false; free = null;
    document.body.classList.remove('titled', 'blurred');
    duel.held = false; menuUp = false; deaf = false; duel.deaf = false; if (music) music.on = false; menu?.hide();
  };
  leaveTitle = fromTitle;
  const start = (pad) => {
    if (begun) return;
    if (titled) { fromTitle(); duel.again(rulesKey); duel.forget(); }
    input.hush = true;
    begun = true; byPad = pad;
    title.classList.add('gone'); setTimeout(() => { if (begun) title.hidden = true; }, 1400);
    if (!pad && !testing) dom.requestPointerLock?.()?.catch?.(() => {});
    setTimeout(() => hint.classList.add('faded'), 12000);
    run();
  };
  enterHands = ({ resume = true } = {}) => {
    // A webcam is an input device, not a reason to lock the mouse. Keep P/blur pause behavior.
    byPad = true;
    if (!begun) start(true);
    if (paused && resume) setPaused(false);
    input.keys.clear(); input.pressed.clear(); input.mouse.x = input.mouse.y = 0; input.mouse.right = false;
    padCast = false;
    third = false; input.lockable = false;
    document.exitPointerLock?.();
    told();
  };
  exitHands = () => {
    input.lockable = true; input.mouse.x = input.mouse.y = 0; byPad = false;
    input.mouse.right = false; padCast = false;
    told();
  };
  // The ways in, and the rest of what the title's menu holds. A duel with a friend (a room of your own, and a link to
  // send them) and a quick match with whoever else is looking are there where another player can be fought (the game
  // is on Patch); practice against the rival the game makes, and the sandbox, are there anywhere.
  const lobby = document.getElementById('lobby'), grab = document.getElementById('grab');
  const WHY = { left: 'Your rival left', lost: 'The connection was lost', room_full: 'That duel is full', room_not_found: 'That duel is over', room_needs_update: 'Reload the page to play' };
  let copied = null;
  // (in a game with the mouse let go and no menu up, they are told how to take it up again)
  const told = () => { if (grab) grab.hidden = !(begun && !paused && !locked && !menu?.shown && !testing && device !== 'pad' && !hands?.active); };
  // (what is kept from one visit to the next)
  const SET = { sound: true, music: true, piece: 'achaidh', menu: 'paper', behind: true, look: 2, pad: 'auto' };
  const MENUS = [['paper', 'paper'], ['clicks', 'soft clicks'], ['balafon', 'a balafon'], ['off', 'none']];
  try { Object.assign(SET, JSON.parse(localStorage.getItem('small-magic.settings') ?? '{}')); } catch { /* nothing kept */ }
  const LOOK = [0.6, 0.8, 1, 1.3, 1.7], LOOKS = ['slow', 'gentle', 'as made', 'quick', 'fast'], look0 = input.sensitivity;
  const settle = () => {
    if (sound) sound.quiet = !SET.sound;
    if (music) { music.quiet = !SET.sound; music.off = !SET.music; music.piece = SET.piece; }
    third = Boolean(SET.behind) && Boolean(me) && !q.has('first');
    input.sensitivity = look0 * (LOOK[SET.look] ?? 1); input.padLook = LOOK[SET.look] ?? 1;
    try { localStorage.setItem('small-magic.settings', JSON.stringify(SET)); } catch { /* nowhere to keep it */ }
  };
  // (what only ?dev can change is as made for everyone else, whatever was kept from a visit with ?dev)
  if (!dev) { SET.menu = 'paper'; SET.look = 2; }
  // The title's music (music.js): on while the title is up, and waiting for the first key or click as all sound must.
  const music = !testing && !q.has('nosound') && !q.has('nomusic') ? createMusic() : null;
  if (music) { for (const what of ['pointerdown', 'keydown']) addEventListener(what, () => music.wake()); onQuiet = (v) => { SET.sound = !v; music.quiet = v; }; }
  lab.music = music;
  if (!testing) settle();
  const BACK = { do: 'back', text: 'Back' };
  const key = (k, what) => `<i>${k}</i><span>${what}</span>`;
  const pages = {
    main: () => ({
      text: net?.state.why ? `<p><b>${WHY[net.state.why] ?? 'Could not connect'}</b></p>` : '',
      lines: [
        { do: 'sandbox', text: 'Sandbox' },
        { do: 'friend', text: 'Play a friend', off: !online },
        { do: 'quick', text: 'Quick match', off: !online },
        { do: 'practise', text: 'Practise' },
        dev && { do: 'rules', text: 'Rules', value: duel.sets[rulesKey].name },
        { do: 'controls', text: 'Controls' },
        { do: 'settings', text: 'Settings' },
        { do: 'credits', text: 'Credits' },
      ],
      after: online ? '' : '<p class="small">Duels against other players are played on Patch</p>',
    }),
    friend: () => ({ title: 'Play a friend', text: `<p>Send your friend the link</p>${copied && !copied.copied ? `<p class="link">${copied.link}</p>` : ''}`, lines: [{ do: 'copy', text: copied?.copied ? 'Link copied' : 'Copy link' }, BACK] }),
    // (nobody may be looking just then: the wait can be spent against the game's own rival, and the match begins
    // over it when someone comes)
    quick: () => ({ title: 'Quick match', text: '<p>Looking for a rival</p>', lines: [{ do: 'warmup', text: 'Practise while you wait' }, BACK] }),
    joining: () => ({ title: 'Play a friend', text: '<p>Joining</p>', lines: [] }),
    rules: () => ({ title: 'Rules', text: '<p class="small">Which rules a duel is fought by, while they are being tried</p>', lines: [...Object.entries(duel.sets).map(([k, v]) => ({ do: 'pick', rules: k, text: v.name, on: k === rulesKey })), BACK] }),
    controls: () => ({
      title: 'Controls',
      text: `<div class="keys">${(device === 'pad' ? (duel
        ? [[G('ls'), 'Move'], [G('rs'), 'Aim'], [G('south'), 'Jump, and again in the air'], [G('r2'), `Dash; upward with ${G('south')} held`], [`${G('r1')} tapped`, 'Lightning'], [`${G('r1')} held`, 'Fire, larger the longer'], [G('l2'), 'Ward'], [G('west'), 'Wall of stone'], [G('north'), 'Explosion'], [`${G('l1')} held`, 'Frost'], [G('r3'), 'Change the view'], [G('start'), 'Pause']]
        : [[G('ls'), 'Move'], [G('rs'), 'Look'], [G('l3'), 'Sprint'], [G('south'), 'Jump'], [G('east'), `Dash; upward with ${G('south')} held`], [G('r2'), 'Cast; hold for more'], ...(COLOSSUS ? [[`${G('r2')}, with the tenth spell`, 'The Colossus: hold, then let go']] : []), [`${G('l1')} ${G('r1')}`, 'Change spell'], [`${G('r2')}, then ${G('r2')} held and ${G('rs')}`, 'Cleave: time stops; draw the line, let go to cut'], [G('l2'), 'Cleave: never mind'], [`${G('north')}, held`, 'Reset the meadow'], [G('r3'), 'Change the view'], [G('start'), 'Pause']])
        : duel ? [['W A S D', 'Move'], ['Space', 'Jump, and again in the air'], ['Shift', 'Dash; upward with Space'], ['Left button, tapped', 'Lightning'], ['Left button, held', 'Fire, larger the longer'], ['Right button', 'Ward'], ['F', 'Wall of stone'], ['Q or the wheel', 'Explosion'], ['E, held', 'Frost'], ['V', 'Change the view'], ['P or Esc', 'Pause'], ['M', 'Sound on or off']]
        : [['W A S D', 'Move'], ['Shift', 'Dash; upward with Space. Held on, sprint'], ['Space', 'Jump'], ['Left button', 'Cast; hold for more'], [COLOSSUS ? '1 to 0, or the wheel' : '1 to 9, or the wheel', 'Change spell'], ...(COLOSSUS ? [['0: hold, then let go', 'The Colossus: a giant strikes where the circle is']] : []), ['9: click, then drag', 'Cleave: time stops; draw the line, let go to cut'], ['Right button', 'Cleave: never mind'], ['R', 'Reset the meadow'], ['V', 'Change the view'], ['P or Esc', 'Pause'], ['M', 'Sound on or off'], ['H', 'Hide the line of controls']]).map(([a, b]) => key(a, b)).join('')}</div>`,
      lines: [BACK],
    }),
    settings: () => ({
      title: 'Settings',
      lines: [
        { do: 'sound', text: 'Sound', value: SET.sound ? 'on' : 'off' },
        dev && { do: 'menus', text: 'Menu sounds', value: MENUS.find(([k]) => k === SET.menu)?.[1] ?? 'paper', off: !SET.sound },
        music && { do: 'music', text: 'Music', value: SET.music ? 'on' : 'off' },
        music && !begun && { do: 'piece', text: 'Piece', value: music.pieces.find((p) => p.id === SET.piece)?.name ?? '', off: !SET.music || !SET.sound },
        { do: 'view', text: 'View', value: SET.behind ? 'from behind him' : 'through his eyes' },
        dev && { do: 'look', text: 'Looking about', value: LOOKS[SET.look] ?? 'as made' },
        { do: 'padkind', text: 'Controller shown as', value: KINDS.find(([k]) => k === SET.pad)?.[1] ?? KINDS[0][1] },
        BACK,
      ],
    }),
    // (in a game: stopped, or, against another player, only the mouse let go, for their page goes on)
    pause: () => ({
      title: net?.playing ? '' : 'Paused', esc: 'resume',
      lines: [{ do: 'resume', text: 'Resume' }, { do: 'controls', text: 'Controls' }, { do: 'settings', text: 'Settings' }, { do: 'leave', text: net?.playing ? 'Leave the duel' : 'Leave to the title' }],
    }),
    credits: () => ({
      title: 'Credits',
      text: '<p><b>Small Magic</b> is made by blendi, with Patch.</p><p>Music: "Achaidh Cheide", "Enchanted Valley" and "Evening Fall (Harp)" by Kevin MacLeod (incompetech.com), licensed Creative Commons: By Attribution 4.0, creativecommons.org/licenses/by/4.0</p><p>The meadow, the staff, the spells and their circles are made in code. The medallions and the frame of a life are painted with image models.</p><p>The wizard and his moves are from Mixamo. The recordings are from the Sonniss GDC Game Audio Bundles.</p><p>Built on three.js, and on three-avbd by Steven Bobyn for what breaks.</p>',
      lines: [BACK],
    }),
  };
  // Looking for a rival while practising: said on the page, and what it says when one comes.
  let warming = false, seekT = 0;
  const seek = document.getElementById('seek');
  const seekSay = (text, ms = 0) => { if (!seek) return; clearTimeout(seekT); seek.hidden = !text; seek.textContent = text ?? ''; seek.classList.toggle('here', ms > 0); if (ms) seekT = setTimeout(() => { seek.hidden = true; }, ms); };
  const page = (to) => { document.body.classList.toggle('blurred', to !== 'main' && !net?.playing); document.body.classList.toggle('menued', begun); if (begun) { deaf = true; if (duel) duel.deaf = true; spells?.release(); } menu.show(to); told(); };
  // (the menu taken off a game that goes on: the keys are the wizard's again, and nothing typed meanwhile is cast)
  const shut = () => { menu.hide(); document.body.classList.remove('blurred', 'menued'); deaf = false; input.hush = true; if (duel) { duel.deaf = false; duel.forget(); } told(); };
  // Out of a game, back to the title. (The sandbox is a different loading of the page: it is left by loading the other.)
  const leave = () => {
    if (!duel) { const u = new URL(location.href); u.searchParams.delete('sandbox'); location.href = u.toString(); return; }
    if (net?.playing || warming) net.leave();
    warming = false; seekSay(null);
    begun = false; paused = false; menuUp = false; sound?.dull(false); document.exitPointerLock?.();
    if (net) net.state.why = null;
    toTitle('main');
  };
  const menu = !testing ? createMenu({
    root: lobby, name: '<span class="logo" role="img" aria-label="Small Magic"></span>', under: duel ? 'a duel of wizards' : 'a meadow, and eight spells', pages,
    hear: (what, l) => { if (l?.do !== 'menus') sound?.cue('menu', { set: SET.menu, what: what === 'choose' && ['practise', 'friend', 'quick', 'sandbox'].includes(l?.do) ? 'start' : what }); },
    act: (l) => {
      const act = l.do;
      if (act === 'resume') { if (!hands?.active) dom.requestPointerLock?.()?.catch?.(() => {}); if (net?.playing) shut(); else setPaused(false); return; }
      if (act === 'leave') return leave();
      if (act === 'practise') start(device === 'pad');
      else if (act === 'friend') { copied = null; net.friend(); }
      else if (act === 'quick') net.quick();
      else if (act === 'warmup') { warming = true; seekSay('Looking for a rival'); start(device === 'pad'); }
      else if (act === 'copy') net.invite().then((r) => { copied = r; menu.draw(); });
      else if (act === 'sandbox') { const u = new URL(location.href); u.searchParams.set('sandbox', ''); location.href = u.toString().replace('sandbox=', 'sandbox'); }
      else if (act === 'pick') pickRules(l.rules);
      else if (act === 'sound') { SET.sound = !SET.sound; settle(); menu.draw(); }
      else if (act === 'music') { SET.music = !SET.music; settle(); menu.draw(); }
      else if (act === 'menus') { const i = MENUS.findIndex(([k]) => k === SET.menu); SET.menu = MENUS[(i + 1) % MENUS.length][0]; settle(); menu.draw(); setTimeout(() => sound?.cue('menu', { what: 'choose', set: SET.menu }), 260); }
      else if (act === 'piece') { const all = music.pieces, i = all.findIndex((p) => p.id === SET.piece); SET.piece = all[(i + 1) % all.length].id; settle(); menu.draw(); }
      else if (act === 'view') { SET.behind = !SET.behind; settle(); menu.draw(); }
      else if (act === 'look') { SET.look = (SET.look + 1) % LOOK.length; settle(); menu.draw(); }
      else if (act === 'padkind') { const i = KINDS.findIndex(([k]) => k === SET.pad); SET.pad = KINDS[(i + 1) % KINDS.length][0]; settle(); showDevice(); menu.draw(); }
      else if (act === 'back') { if (!begun && (net?.state.phase === 'waiting' || net?.state.phase === 'joining')) net.leave(); else page(begun ? 'pause' : 'main'); }
      else if (pages[act]) page(act);
    },
  }) : null;
  showDevice();
  // (what the menu shows follows what is going on with the other player)
  const draw = () => {
    if (!menu || !titled) return;
    const s = net.state, on = menu.page;
    const want = s.phase === 'joining' ? 'joining' : s.phase === 'waiting' ? (s.mode === 'quick' ? 'quick' : 'friend') : ['friend', 'quick', 'joining'].includes(on) ? 'main' : on;
    if (want !== on) page(want); else menu.draw();
  };
  // Which rules: kept from one visit to the next; in a duel, the keys 5 6 7 8 9 0 change them (the room's maker's do, for both).
  const KEYS = { Digit5: 'duel', Digit6: 'blast', Digit7: 'now', Digit8: 'ring', Digit9: 'fade', Digit0: 'spark' };
  let rulesKey = q.get('rules') ?? 'duel';
  try { if (dev && !q.has('rules')) rulesKey = localStorage.getItem('duel-rules-3') ?? 'duel'; } catch { /* nowhere to keep it */ }
  if (!duel?.sets[rulesKey]) rulesKey = 'duel';
  const pickRules = (key) => {
    rulesKey = key;
    try { localStorage.setItem('duel-rules-3', key); } catch { /* nowhere to keep it */ }
    if (net.playing) net.setRules(key); else { net.setRules(key); duel.again(key); }
    draw();
  };
  if (duel) { net.setRules(rulesKey); duel.use(rulesKey); }
  onNet = (s) => {
    if (warming && s.phase === 'playing') {
      // a rival has come while the wait was being spent practising: the match begins over the practice, from its
      // first round, whatever was going on (a menu up, the game stopped)
      warming = false;
      seekSay('Your rival is here', 3200);
      if (paused) setPaused(false);
      if (menu?.shown) shut();
      input.hush = true; duel.forget();
    } else if (warming && s.phase !== 'waiting' && s.phase !== 'joining') {
      // (the looking came to nothing: the practice goes on as plain practice)
      warming = false; seekSay(null);
    } else if (s.phase === 'playing' && !begun) {
      // the other player is here: the title goes, and the page runs whatever the mouse is doing
      fromTitle(); input.hush = true;
      begun = true; paused = false; pauseEl.hidden = true;
      title.classList.add('gone'); setTimeout(() => { if (begun) title.hidden = true; }, 1400);
      dom.requestPointerLock?.()?.catch?.(() => {});
      run();
    } else if (begun && s.phase === 'idle' && s.why) {
      // the duel ended under them: back to the title, which says why
      begun = false; document.exitPointerLock?.();
      paused = false; menuUp = false; sound?.dull(false);
      if (titleOn) toTitle('main'); else { title.hidden = false; title.classList.remove('gone'); run(); }
    }
    draw(); told();
  };
  addEventListener('blur', () => setPaused(true));
  document.addEventListener('visibilitychange', () => { shown = !document.hidden; if (music) music.hidden = document.hidden; if (document.hidden) setPaused(true); else run(); });
  document.addEventListener('pointerlockchange', () => {
    const now = document.pointerLockElement === dom;
    if (locked && !now && !byPad && !hands?.active) setPaused(true);
    // (against another player nothing stops: the menu is only laid over the fight, and goes when the mouse is taken up)
    if (menu && begun && net?.playing) { if (locked && !now) page('pause'); else if (now && menu.shown) shut(); }
    locked = now; if (now) byPad = false; told();
  });
  addEventListener('keydown', (e) => {
    useDevice('keys');
    if (e.code === 'KeyH') hint.classList.toggle('off');
    if (!begun) { if (titleOn) { if (menu.key(e)) e.preventDefault(); } else if (!['F11', 'F12'].includes(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) start(false); return; }
    // (a menu over the game takes the keys; P carries on as it stopped)
    if (menu?.shown) { if (e.code === 'KeyP' && !e.repeat) { if (paused) setPaused(false); else if (net?.playing) shut(); } else if (menu.key(e)) e.preventDefault(); return; }
    // (P stops the game; against another player nothing can stop, and it only lets the mouse go and lays the menu over the fight)
    if (e.code === 'KeyP' && !e.repeat) { if (net?.playing) { document.exitPointerLock?.(); if (menu) page('pause'); } else setPaused(!paused); }
    if (e.code === 'KeyV' && me) third = !third;
    if (e.code === 'KeyR' && !e.repeat && spells && begun && !paused) resetMeadow();
    // (which rules: against the game's own rival, anyone's keys; against a player, the room's maker's)
    if (dev && duel && KEYS[e.code] && !e.repeat && (!net.playing || net.state.maker)) pickRules(KEYS[e.code]);
  });
  addEventListener('mousedown', () => { if (hands?.active) return; useDevice('keys'); if (!begun) { if (!titleOn) start(false); } else if (paused) { if (!menu) { dom.requestPointerLock?.()?.catch?.(() => {}); setPaused(false); } } else if (!locked && !menu?.shown && !testing) dom.requestPointerLock?.()?.catch?.(() => {}); });
  // A pad, looked at every frame, even while the game is stopped: any of its buttons says it is what is in hand; in a
  // menu its d-pad or left stick moves, its bottom button chooses and its right one goes back; and Start stops the
  // game and starts it again (against another player, lays the menu over the fight and takes it off).
  const was = { start: false, south: false, east: false, way: 0, since: 0, last: performance.now() };
  const padWatch = () => {
    const pad = testing || q.has('nopad') ? null : padNow();
    const now = performance.now(), dt = (now - was.last) / 1000; was.last = now;
    const down = (i) => Boolean(pad?.buttons[i]?.pressed);
    const any = Boolean(pad?.buttons.some((b, i) => i !== 16 && (b.pressed || b.value > 0.4))), tilt = pad ? Math.max(...pad.axes.slice(0, 4).map(Math.abs)) : 0;
    if (pad && (any || tilt > 0.5)) { padKind = kindOf(pad.id); useDevice('pad'); if (begun) byPad = true; }
    if (any && !begun && !titleOn) start(true);
    const startDown = down(9), south = down(0), east = down(1);
    if (menu?.shown) {
      // (held, a way goes on being stepped: after a moment, and then quickly)
      const ay = pad?.axes[1] ?? 0, way = down(12) || ay < -0.6 ? -1 : down(13) || ay > 0.6 ? 1 : 0;
      if (way !== was.way) { was.since = 0; if (way) menu.key({ code: way < 0 ? 'ArrowUp' : 'ArrowDown' }); }
      else if (way) { was.since += dt; if (was.since > 0.42) { was.since -= 0.13; menu.key({ code: way < 0 ? 'ArrowUp' : 'ArrowDown' }); } }
      was.way = way;
      if (south && !was.south) menu.key({ code: 'Enter' });
      else if (east && !was.east) menu.key({ code: 'Escape' });
      else if (startDown && !was.start && begun) { if (paused) setPaused(false); else if (net?.playing) shut(); }
    } else if (begun && startDown && !was.start) { byPad = true; if (net?.playing) page('pause'); else setPaused(true); }
    was.start = startDown; was.south = south; was.east = east;
    requestAnimationFrame(padWatch);
  };
  requestAnimationFrame(padWatch);
  // (with a pad plugged in, they are told it can begin the game too)
  addEventListener('gamepadconnected', () => { if (!testing) begin.textContent = 'Click, or press any button, to begin'; });
  // Patch may ask for less to be drawn on a PC that struggles: it lowers the pixel ratio the page sees, so the view is fitted again
  window.patch?.addEventListener?.('qualitychange', () => { renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); fitView(); });
  // ready: the bar is full, and they are asked to begin
  ready = true;
  bar?.style.setProperty('--p', 1);
  loading?.remove();
  if (begin) begin.hidden = titleOn;
  // (a duel: the cover goes, and there is the meadow with the menu over it)
  if (titleOn) { title.classList.add('gone'); setTimeout(() => { title.hidden = true; }, 1400); toTitle('main'); }
  if (testing) start(false);
  // (Patch's test holds the walking keys for a few seconds, several times over, and looks for the picture moving each
  // time: so once they have been let go a while, the duel is begun again, and he walks from his own end each time and
  // not into the ring's edge.)
  if (testing && duel) {
    const walk = new Set(); let idle = 0, from = null;
    addEventListener('keydown', (e) => { if (['KeyW', 'ArrowUp'].includes(e.code)) walk.add(e.code); });
    addEventListener('keyup', (e) => walk.delete(e.code));
    setInterval(() => {
      if (!begun || duel.game.phase !== 'fight') { from = null; idle = 0; return; }
      from ??= { x: walker.feet.x, z: walker.feet.z };
      idle = walk.size ? 0 : idle + 0.25;
      if (idle >= 2 && Math.hypot(walker.feet.x - from.x, walker.feet.z - from.z) > 3) { from = null; idle = 0; duel.again(rulesKey); }
    }, 250);
  }
  // (opened from a friend's link: straight into their room)
  net?.launched().then((code) => { if (code) net.join(code); });
}
lab.reset = resetMeadow;
if (spells && !capture && !testing) {
  hands = createHandControls({ spells, cleave, rig: gestureHand, canvas: renderer.domElement,
    onEnter: options => enterHands(options), canAct: () => begun && shown && !paused && !deaf,
    budget: cameraBudget, isPaused: () => paused,
    onMouse: () => exitHands(), viewSettings });
  lab.hands = hands;
}
lab.ready = true;
// for the measuring tools
window.__block = { ready: true, timings, set() {} };
// (the measuring tools go straight in)
lab.begin = () => { if (!begun) { leaveTitle?.(); begun = true; title?.remove(); run(); } };
