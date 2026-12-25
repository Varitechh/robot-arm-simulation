// Puts the pieces together: simulation, picture, pointer, sliders.
import * as THREE from 'three';
import { ARM, forward } from './arm-core.js';
import { createArm } from './arm-model.js';
import { createCamera } from './camera.js';
import { deskObjects } from './desk-objects.js';
import { createGlass } from './glass-model.js';
import { createOverlay } from './overlay.js';
import { LEVELS, createRenderer } from './renderer.js';
import { NEEDED_GRIP, createSimulation } from './simulation.js';
import { DESK, outlineDistance } from './world.js';
import { createWorkshop } from './workshop.js';

const $ = (s) => document.querySelector(s), canvas = $('#view'), panel = $('#panel'), caption = $('#caption'), grabButton = $('#grab');
const DEG = Math.PI / 180, touch = matchMedia('(pointer: coarse)').matches, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cm = (x) => (x < 1 ? 'less than 1 cm' : `${Math.round(x)} cm`), degrees = (x) => `${Math.round(x / DEG)}°`;

const TEXT = {
  start: () => `${touch ? 'Tap' : 'Click'} the desk, or drag the glass. The arm works out its own angles.`,
  going: () => '',
  there: (d, sim) => `Shoulder ${degrees(sim.pose.shoulder)}, elbow ${degrees(sim.pose.elbow)}. That puts the hand right there.`,
  ready: () => 'The hand is around the glass. Now grab it.',
  lifting: () => 'Lifting a little first.',
  slipped: ({ grip }) => (grip < NEEDED_GRIP ? `It slipped. ${grip.toFixed(1)} N per finger, but the glass needs ${NEEDED_GRIP.toFixed(1)} N.` : 'It slipped out before the fingers caught it.'),
  held: ({ force, slip }) => (slip > 0.05 ? `It slipped ${slip.toFixed(1)} mm, then held at ${force.toFixed(1)} N.` : `Got it. ${touch ? 'Tap' : 'Click'} the desk to put it somewhere else.`),
  placed: () => "There's your water.",
  spilled: () => 'The desk got the water.',
  gone: () => "That one is on the floor. Here's another.",
  fresh: () => 'A fresh glass.',
  missed: () => 'The glass moved. Try again.',
  desk: () => 'The desk is in the way there.',
  blocked: () => "Something's in the way.",
  occupied: () => "There's no room for the glass there.",
  noDesk: () => "There's no desk under the glass.",
  far: ({ missing }) => `${cm(missing)} too far. The arm can't reach that.`,
  near: () => "Too close. The arm can't fold that tightly.",
  behind: () => "The base can't turn that far.",
};
const BAD = new Set(['slipped', 'spilled', 'gone', 'missed', 'desk', 'blocked', 'occupied', 'noDesk', 'far', 'near', 'behind']);
let sim = null;
function say(name, data = {}) { caption.textContent = TEXT[name](data, sim); caption.classList.toggle('bad', BAD.has(name)); }

async function start() {
  let view; try { view = createRenderer(canvas); } catch { return problem('This simulation needs WebGL 2, which this browser does not offer.'); }
  const objects = deskObjects(), workshop = createWorkshop(objects), arm = createArm(), overlay = createOverlay(arm), eye = createCamera(objects, calm);
  let glass = null, simple = null;
  let open = false; sim = createSimulation({ objects, say: (...a) => open && say(...a) });
  view.scene.add(workshop.object, arm.object, overlay.object);

  // -------------------------------------------------------------- quality
  const asked = new URLSearchParams(location.search).get('quality');
  function quality(level) {
    view.setLevel(level); const plain = !LEVELS[view.level].water; if (plain === simple) return; simple = plain;
    if (glass) view.scene.remove(glass.object); glass = createGlass({ simpleWater: plain }); view.scene.add(glass.object); redraw = true;
  }
  let redraw = true, slow = 0, seen = 0, grace = 12;
  document.addEventListener('visibilitychange', () => (grace = 12)); // the first frame after a pause is always long
  /** Lower the quality when moving pictures take too long. */
  function watch(ms) {
    if (asked !== null) return; if (grace > 0) { grace--; return; } seen++; slow += ms > 120 ? 8 : ms > 40 ? 3 : ms > 21 ? 1 : 0;
    if (slow > 16 && view.level > 0) { quality(ms > 250 ? 0 : view.level - 1); view.prepare(eye.camera); grace = 8; seen = slow = 0; } else if (seen >= 40) seen = slow = 0;
  }
  function resize() {
    const w = innerWidth, h = innerHeight, p = panel.getBoundingClientRect(), below = p.width > w * 0.8;
    view.resize(w, h); eye.frame(w, h, below ? { left: 0, top: 40, width: w, height: p.top - 40 } : { left: p.right * 0.75, top: 0, width: w - p.right * 0.75, height: h }); redraw = true;
  }

  // -------------------------------------------------------------- sliders and buttons
  const field = Object.fromEntries([...panel.querySelectorAll('input')].map((i) => [i.name, i])), JOINTS = ['base', 'shoulder', 'elbow'];
  const show = (input, value, text) => { if (+input.value !== +value) input.value = value; input.style.setProperty('--at', `${(100 * (value - input.min)) / (input.max - input.min)}%`); const o = input.parentElement.querySelector('output'); if (o.textContent !== text) { o.textContent = text; input.setAttribute('aria-valuetext', text); } };
  for (const name of JOINTS) {
    const input = field[name]; input.addEventListener('input', () => { sim.setJoint(name, input.value * DEG); overlay.joint(name); redraw = true; });
    input.addEventListener('focus', () => { overlay.joint(name); redraw = true; }); input.addEventListener('blur', () => { overlay.joint(null); redraw = true; });
    input.addEventListener('pointerup', () => { overlay.joint(null); redraw = true; });
  }
  field.grip.addEventListener('input', () => sim.setGrip(+field.grip.value)); field.feeling.addEventListener('change', () => sim.setGrip(sim.grip, field.feeling.checked));
  field.grip.parentElement.style.setProperty('--needed', NEEDED_GRIP / field.grip.max);
  grabButton.addEventListener('click', () => sim.grab()); panel.addEventListener('submit', (e) => e.preventDefault());
  function reset() { // a short cut to black, as nothing should fly back through the room
    canvas.classList.add('cut'); setTimeout(() => { sim.setGrip(ARM.weakGrip, false); field.feeling.checked = false; sim.reset(); eye.home(); overlay.clear(); canvas.classList.remove('cut'); }, calm ? 0 : 230);
  }
  $('#reset').addEventListener('click', reset);
  function refreshPanel() {
    for (const name of JOINTS) { const v = (sim.target ?? sim.pose)[name] / DEG; show(field[name], Math.round(v), degrees(sim.pose[name])); }
    const live = sim.state === 'held' ? sim.force : sim.grip; show(field.grip, sim.grip, `${live.toFixed(1)} N`);
    const label = sim.state === 'held' ? 'put down' : sim.state === 'standing' || sim.state === 'falling' ? 'grab' : 'new glass'; if (grabButton.textContent !== label) grabButton.textContent = label;
  }

  // -------------------------------------------------------------- pointer: turn, zoom, point, drag the glass
  const ray = new THREE.Raycaster(), v2 = new THREE.Vector2(), pointers = new Map(); let mode = null, moved = 0, pinch = 0, offset = [0, 0], plane = 0;
  function aimRay(e) { const b = canvas.getBoundingClientRect(); v2.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2); ray.setFromCamera(v2, eye.camera); return ray.ray; }
  const onPlane = (r, y) => { if (r.direction.y > -0.02) return null; const t = (y - r.origin.y) / r.direction.y; return [r.origin.x + r.direction.x * t, r.origin.z + r.direction.z * t]; };
  /** First thing on the desk under the pointer: { x, z, glass }. Walks along the ray in small steps. */
  function pick(e) {
    const r = aimRay(e), { origin: o, direction: d } = r; if (d.y > -0.02) return null; const from = Math.max(0, (22 - o.y) / d.y), to = -o.y / d.y;
    const solid = [...sim.objects, ...(sim.state === 'standing' ? [{ ...sim.glass, r: sim.glass.r + (touch ? 1.5 : 0.4) }] : [])];
    for (let t = from; t <= to; t += 0.35) { const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t; for (const q of solid) if (y < q.y + q.h && y > q.y && outlineDistance(x, z, q).distance < 0) return q.id === 'glass' ? { x: q.x, z: q.z, glass: true } : { x, z }; }
    const [x, z] = onPlane(r, 0); return x > DESK.x0 && x < DESK.x1 && z > DESK.z0 && z < DESK.z1 ? { x, z } : null;
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return; canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) { if (mode === 'glass') sim.dropGlass(); mode = 'pinch'; const [a, b] = [...pointers.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); return; }
    const hit = pick(e); moved = 0; mode = hit?.glass ? 'glass' : 'turn'; canvas.classList.toggle('turning', mode === 'turn');
    if (mode === 'glass') { plane = sim.glass.y + 4; const p = onPlane(ray.ray, plane); if (p) offset = [sim.glass.x - p[0], sim.glass.z - p[1]]; }
  });
  canvas.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId); if (!last) { if (!touch) canvas.classList.toggle('glass', !!pick(e)?.glass); return; }
    const dx = e.clientX - last[0], dy = e.clientY - last[1]; pointers.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.hypot(dx, dy);
    if (mode === 'pinch' && pointers.size === 2) { const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); eye.zoom(pinch / Math.max(d, 1)); pinch = d; return; }
    if (moved < (touch ? 9 : 5)) return;
    if (mode === 'turn') eye.turn(dx * 0.0052, dy * 0.0045);
    else if (mode === 'glass') { aimRay(e); const p = onPlane(ray.ray, plane); if (p) sim.dragGlass(Math.min(DESK.x1, Math.max(DESK.x0, p[0] + offset[0])), Math.min(DESK.z1, Math.max(DESK.z0, p[1] + offset[1]))); }
  });
  const lift = (e) => {
    if (!pointers.delete(e.pointerId)) return; canvas.classList.remove('turning'); if (mode === 'pinch') { if (!pointers.size) mode = null; return; }
    const tap = moved < (touch ? 9 : 5), was = mode; mode = null; if (was === 'glass' && !tap) return sim.dropGlass(); if (!tap || e.type === 'pointercancel') return;
    const hit = pick(e); if (hit) sim.reachTo(hit.x, hit.z, { onGlass: !!hit.glass });
  };
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); eye.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0022)); }, { passive: false });
  canvas.addEventListener('keydown', (e) => { const k = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key]; if (k) eye.turn(...k); else if (e.key === '+' || e.key === '=') eye.zoom(0.9); else if (e.key === '-') eye.zoom(1.1); else return; e.preventDefault(); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); problem('The graphics stopped. Reload the page to go on.'); });

  // -------------------------------------------------------------- every frame
  let before = performance.now(), wasStill = false;
  function frame(now) {
    requestAnimationFrame(frame); const ms = now - before, dt = Math.min(0.05, Math.max(0, ms / 1000)); before = now; if (view.busy) return;
    const acted = sim.update(dt); arm.update(sim.pose);
    if (acted || redraw) {
      const [x, y, z] = sim.glassPlace(), tilted = sim.state === 'tipping' || sim.state === 'lying'; glass.update({ position: [x, y, z], tilt: sim.tilt, direction: tilted ? sim.glass.yaw : 0, level: sim.level, slosh: sim.slosh });
      for (const o of objects) { const g = workshop.movable.get(o.id); g.position.set(o.x, o.y, o.z); g.rotation.y = o.yaw; }
      const p = sim.puddle; workshop.spill(p.x, p.z, p.amount * 0.92 * (2 - p.amount));
    }
    const looked = eye.update(dt), tip = forward(sim.pose).tip, lines = overlay.update(dt, { aimed: sim.aimed, tip, moving: acted && (sim.busy || !!sim.target), eye: eye.camera.position });
    refreshPanel(); const still = !acted && !looked && !lines && !redraw; if (!still && !wasStill) watch(ms); wasStill = still;
    view.draw(eye.camera, { still, shadows: acted || redraw }); redraw = false;
  }
  quality(asked !== null ? +asked : touch ? 1 : 3); resize(); addEventListener('resize', resize); refreshPanel();
  await view.prepare(eye.camera); open = true; say('start'); document.body.classList.remove('loading'); before = performance.now(); requestAnimationFrame(frame);
  window.robotArm = { sim, view, eye }; // for the curious, in the browser console
}
function problem(text) { document.body.classList.remove('loading'); caption.className = 'problem'; caption.textContent = text; }

caption.textContent = 'Setting up the workshop.';
requestAnimationFrame(() => setTimeout(() => start().catch((error) => { console.error(error); problem('Something went wrong while loading. Try reloading the page.'); }))); // let the page paint first
