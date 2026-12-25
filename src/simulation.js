// The simulation itself: joints, the glass, the grip and the things on the desk. Pure module, no graphics.
//
//   const sim = createSimulation({ objects, say });   sim.update(dt) every frame, then read sim.pose, sim.glass, sim.objects.
//
// Geometry and the grip model come from arm-core.js, the way to a target from planner.js, pushing from world.js.
import { ARM, forward, simulateGrip } from './arm-core.js';
import { GRIP_HEIGHT, LIMITS, armDiscs, levelPose, outlineDistance, overlap, poseProblem, restore, settle, snapshot, supportHeight } from './world.js';
import { REACH, aim, hoverHeight, planar, plan, poseAt, smooth } from './planner.js';

export const NEEDED_GRIP = (ARM.glassMass * ARM.g) / (2 * ARM.friction); // N per finger that just holds the glass
export const FULL_LEVEL = 8.4;            // water height in the glass, cm
const START = { base: 0.62, reach: 14, height: 2 }, GLASS_START = [ARM.glassDistance, 0];
const JOINT_SPEED = (240 * Math.PI) / 180, STEP = 0.012, TEST_LIFT = 1, LIFT = 6;
const KNOCK_SPEED = 22;                   // cm/s; a slower touch only slides the glass along
const FALL_TIME = 0.45, SLIDE_TIME = 0.2, SLIDE_LENGTH = 3; // the same stylised fall as in arm-core.js
const G = ARM.g * 100, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k;

export function createSimulation({ objects = [], say = () => {} } = {}) {
  const startObjects = snapshot(objects), R = ARM.glassRadius;
  const glass = { id: 'glass', r: R, h: ARM.glassHeight, x: 0, y: 0, z: 0, yaw: 0 }; // as an object on the desk (its bottom centre while it stands)
  const sim = {
    objects, glass, pose: null, target: null, grip: ARM.weakGrip, feeling: false,
    state: 'standing',                    // standing | held | falling | tipping | lying
    force: 0, slip: 0, level: FULL_LEVEL, slosh: [0, 0], tilt: 0, direction: 0, puddle: { x: 0, z: 0, amount: 0 },
    aimed: null,                          // last point the user asked for: { x, z, problem, missing }
    moved: true, busy: false,
  };
  let queue = [], clock = 0, trace = null, traceTime = 0, slipBase = 0, fallSpeed = 0, tip = null, blockedBy = null, dragging = false;
  let lastGlass = [0, 0], lastSpeed = [0, 0], sloshSpeed = [0, 0];

  const everything = () => (sim.state === 'held' ? objects : [...objects, glass]);
  const fingersAt = (fingers) => ({ ...sim.pose, fingers });
  const support = (below) => supportHeight(glass.x, glass.z, objects, below);

  // -------------------------------------------------------------- moving the joints
  /** Try one small step. Objects in the way are pushed; returns null or what stops the arm. */
  function step(next, dt) {
    const held = sim.state === 'held', floor = held ? support(glass.y + 0.3) : 0, problem = poseProblem(next, held, floor - sim.slip / 10);
    if (problem) return problem;
    const discs = armDiscs(next, held), list = everything();
    if (overlap(discs, list) > 0.005) {
      const saved = snapshot(list), left = settle(list, discs); if (left > 0.12) { restore(list, saved); return 'object'; }
      if (sim.state === 'standing' && dt > 0) {
        const i = list.indexOf(glass), dx = glass.x - saved[i][0], dz = glass.z - saved[i][2], speed = Math.hypot(dx, dz) / dt;
        if (speed > KNOCK_SPEED) knock(Math.atan2(-dz, dx));
      }
    }
    sim.pose = next; sim.moved = true; carry(); return null;
  }
  /** Move towards a pose in steps small enough that nothing is skipped. */
  function moveTo(to, dt) {
    const from = sim.pose, size = Math.max(...['base', 'shoulder', 'elbow'].map((k) => Math.abs(to[k] - from[k])), Math.abs(to.fingers - from.fingers) / 12), n = Math.max(1, Math.ceil(size / STEP));
    for (let i = 1; i <= n; i++) {
      const at = (k) => mix(from[k], to[k], i / n), problem = step(levelPose(at('base'), at('shoulder'), at('elbow'), at('fingers')), dt / n); if (problem) return problem;
    }
    return null;
  }
  function carry() { // the held glass follows the hand
    if (sim.state !== 'held') return; const { tip: p } = forward(sim.pose);
    glass.x = p[0]; glass.z = p[2]; const y = p[1] - GRIP_HEIGHT - sim.slip / 10; glass.y = Math.max(support(y + 1.5), y);
  }
  /** Follow the sliders: every joint heads for its target, and stops alone when it cannot go on. */
  function follow(dt) {
    if (!sim.target) return; const t = sim.target; let left = 0;
    const next = { ...sim.pose };
    for (const k of ['base', 'shoulder', 'elbow']) { const d = t[k] - next[k], s = clamp(d * Math.min(1, dt * 22), -JOINT_SPEED * dt, JOINT_SPEED * dt); next[k] = Math.abs(d) < 0.0008 ? t[k] : next[k] + s; left = Math.max(left, Math.abs(d)); }
    if (left === 0) { sim.target = null; return; }
    if (!moveTo(next, dt)) { blockedBy = null; return; }
    let reason = null;
    for (const k of ['base', 'shoulder', 'elbow']) { if (next[k] === sim.pose[k]) continue; const p = moveTo({ ...sim.pose, [k]: next[k] }, dt); if (p) { t[k] = sim.pose[k]; reason = p; } }
    if (reason && reason !== blockedBy) { blockedBy = reason; say(reason === 'desk' ? 'desk' : 'blocked'); }
  }

  // -------------------------------------------------------------- the glass
  function weightOn(force) { trace = simulateGrip(force, sim.feeling); traceTime = 0; }
  function hold() {
    if (sim.state !== 'held') return; const last = trace.at(-1); let i = 1; while (i < trace.length && trace[i][0] < traceTime) i++;
    const b = trace[Math.min(i, trace.length - 1)], a = trace[i - 1] ?? b, k = i < trace.length && b[0] > a[0] ? clamp((traceTime - a[0]) / (b[0] - a[0])) : 1;
    const before = sim.slip; sim.force = mix(a[1], b[1], k); sim.slip = slipBase + mix(a[2], b[2], k); if (sim.slip !== before || traceTime < 1) sim.moved = true;
    if (last[2] >= ARM.maxSlip && traceTime >= last[0]) return lose();
    if (sim.slip >= ARM.maxSlip) lose(); else carry();
  }
  function lose() {
    const grip = sim.force; release(); queue = []; sim.busy = false; say('slipped', { grip });
    const from = planar(sim.pose).height, low = glass.y - support(glass.y) < 1; // the empty hand comes up, the glass stays
    run([...(low ? [vertical(() => Math.max(from, glass.y + LIFT), 0.8)] : []), { duration: 0.25, at: fingers(ARM.fingerOpen) }]);
  }
  function release() { sim.state = 'falling'; fallSpeed = 0; sim.slip = 0; sim.force = 0; slipBase = 0; trace = null; tip = { from: glass.y }; }
  function fall(dt) {
    fallSpeed += G * dt; glass.y -= fallSpeed * dt; sim.moved = true; const ground = support(tip.from + 0.01), offDesk = glass.x < -75 || glass.x > 95 || Math.abs(glass.z) > 46;
    if (offDesk && ground === 0) { if (glass.y < -70) { say('gone'); newGlass(); } return; }
    if (glass.y > ground) return;
    const height = tip.from - ground; glass.y = ground; sim.state = 'standing'; sloshSpeed[0] += Math.min(4, height * 0.6); settle([...objects, glass], [], null);
    if (height > 1 && ground === 0) knock(sim.pose.base + 0.5);
  }
  function knock(direction) {
    if (sim.state !== 'standing' || dragging) return; sim.state = 'tipping'; sim.direction = direction; tip = { time: 0, x: glass.x, z: glass.z, y: glass.y };
    const reach = ARM.glassHeight + 4; sim.puddle = { x: glass.x + reach * Math.cos(direction), z: glass.z - reach * Math.sin(direction), amount: 0 };
    queue = queue.filter((t) => t.keep); sim.busy = false; say('spilled');
  }
  function lying() { // outline of the leaning glass, seen from above
    const s = Math.sin(sim.tilt), c = Math.cos(sim.tilt); delete glass.r; glass.w = 2 * R * c + ARM.glassHeight * s; glass.d = 2 * R; glass.h = ARM.glassHeight * c + 2 * R * s; glass.yaw = sim.direction;
  }
  function tipOver(dt) {
    const list = [...objects, glass], discs = armDiscs(sim.pose), saved = snapshot(list), last = { tilt: sim.tilt, tip: { ...tip } };
    tip.time += dt; sim.moved = true; const s = tip.time, x = s / FALL_TIME, bounce = (s - FALL_TIME) / 0.18;
    sim.tilt = (Math.PI / 2) * (x < 1 ? 0.35 * x + 0.65 * x * x : 1); if (bounce > 0 && bounce < 1) sim.tilt -= 0.07 * Math.sin(Math.PI * bounce);
    const slid = SLIDE_LENGTH * (1 - (1 - clamp(s / SLIDE_TIME)) ** 2), away = slid + R - R * Math.cos(sim.tilt) + (ARM.glassHeight / 2) * Math.sin(sim.tilt); // to the middle of the outline
    const goal = [tip.x + away * Math.cos(sim.direction), tip.z - away * Math.sin(sim.direction)], before = tip.done ?? [tip.x, tip.z];
    lying(); glass.x += goal[0] - before[0]; glass.z += goal[1] - before[1]; tip.done = goal;
    if (settle(list, discs) > 0.1) { restore(list, saved); tip = last.tip; sim.tilt = last.tilt; lying(); glass.yaw = saved.at(-1)[3]; sim.moved = false; return; } // it leans on something
    sim.level = Math.min(sim.level, Math.max(0, ARM.glassHeight - Math.tan(Math.min(sim.tilt, 1.5)) * R)); if (sim.tilt > 1.2) sim.level = 0;
    if (s > FALL_TIME + 0.18) sim.state = 'lying';
  }
  /** Bottom centre of the glass, for drawing. */
  function glassPlace() {
    if (sim.state !== 'tipping' && sim.state !== 'lying') return [glass.x, glass.y, glass.z];
    const back = (ARM.glassHeight / 2) * Math.sin(sim.tilt); return [glass.x - back * Math.cos(glass.yaw), R * Math.sin(sim.tilt), glass.z + back * Math.sin(glass.yaw)];
  }
  function newGlass() {
    delete glass.w; delete glass.d; Object.assign(glass, { r: R, h: ARM.glassHeight, yaw: 0, x: GLASS_START[0], y: 0, z: GLASS_START[1] });
    Object.assign(sim, { state: 'standing', level: FULL_LEVEL, slosh: [0, 0], tilt: 0, slip: 0, force: 0, puddle: { x: 0, z: 0, amount: 0 }, moved: true }); trace = null; slipBase = 0; sloshSpeed = [0, 0]; lastSpeed = [0, 0]; lastGlass = [glass.x, glass.z];
    glass.y = support(); // whatever is on that spot now
    settle([...objects, glass], armDiscs(sim.pose));
  }

  // -------------------------------------------------------------- tasks: one after another
  const fingers = (to) => { let from = null; return (k) => { from ??= sim.pose.fingers; return fingersAt(mix(from, to, smooth(k))); }; };
  function run(tasks) { queue.push(...tasks); sim.busy = queue.length > 0; }
  function work(dt) {
    let left = dt;
    while (queue.length && left > 0) {
      const t = queue[0]; if (!t.started) { t.started = true; clock = 0; if (t.start?.() === false) { queue = []; break; } if (queue[0] !== t) continue; }
      const used = Math.min(left, t.duration - clock); clock += used; left -= used;
      if (t.at) { const p = t.at(clock / t.duration), problem = p && moveTo(p, Math.max(used, 1e-4)); if (queue[0] !== t) break; if (!p || problem) { queue = []; say('blocked'); break; } }
      if (clock >= t.duration - 1e-9) { queue.shift(); t.end?.(); }
    }
    sim.busy = queue.length > 0;
  }
  const drive = (segments) => segments.map((s) => ({ duration: s.duration, at: (k) => ({ ...s.at(smooth(k)), fingers: sim.pose.fingers }) }));
  function stop() { queue = []; sim.busy = false; sim.target = null; blockedBy = null; }

  /** Send the hand to a point on the desk. Returns null or the reason it cannot. */
  function reachTo(x, z, { onGlass = false } = {}) {
    stop(); const height = onGlass ? glass.y : 0; let goal = aim(x, z, height); sim.aimed = { x, z, problem: goal.problem ?? null, missing: goal.missing ?? 0 }; sim.moved = true;
    if (goal.problem) { say(goal.problem, goal); return goal.problem; }
    const list = everything(), refuse = (why) => { sim.aimed.problem = why; say(why); return why; };
    if (sim.state === 'held') {
      const place = { ...glass, x, z, y: supportHeight(x, z, objects) }; goal = aim(x, z, place.y);
      if (goal.problem) return refuse(goal.problem);
      if (outlineDistance(0, 0, place).distance < 8 || objects.some((o) => o.y + o.h > place.y + 0.05 && outlineDistance(x, z, o).distance < R)) return refuse('occupied');
      const way = plan(sim.pose, goal, { held: true, objects: list }); if (!way.segments) return refuse('blocked');
      run([...drive(way.segments), ...letGo('placed')]); return null;
    }
    if (!onGlass) { const h = hoverHeight(goal, list); if (h === null) return refuse('blocked'); if (h > height) { goal = aim(x, z, h); if (goal.problem) return refuse('blocked'); } }
    const way = plan({ ...sim.pose, fingers: ARM.fingerOpen }, goal, { objects: list }); if (!way.segments) return refuse('blocked');
    if (sim.pose.fingers < ARM.fingerOpen - 0.01) run([{ duration: 0.25, at: fingers(ARM.fingerOpen) }]);
    run([...drive(way.segments), { duration: 0.001, end: () => { if (!onGlass) say('there'); else if (sim.state === 'standing') say('ready'); } }]);
    say('going'); return null;
  }
  const letGo = (message) => [{ duration: 0.4, start: () => { if (sim.state !== 'held') return false; sim.state = 'standing'; sim.slip = 0; sim.force = 0; slipBase = 0; trace = null; glass.y = support(glass.y + 0.5); }, at: fingers(ARM.fingerOpen), end: () => say(message) }];

  /** Raise or lower the hand straight up or down by cm, as far as the arm allows. */
  function vertical(to, duration) {
    let a = null, b = null; return { duration, at: (k) => {
      if (!a) { a = planar(sim.pose); b = { ...a, height: to(a) }; const far = Math.sqrt(REACH.max ** 2 - 2 * REACH.max * ARM.hand + ARM.hand ** 2 - b.height ** 2); b.reach = Math.min(b.reach, far); }
      const s = smooth(k); return poseAt({ base: a.base, reach: mix(a.reach, b.reach, s), height: mix(a.height, b.height, s) }, sim.pose.fingers);
    } };
  }
  /** The whole job: go to the glass, close the fingers, lift a little, then lift it properly. */
  function grab() {
    if (sim.state === 'held') return putDown();
    if (sim.state !== 'standing') { if (sim.state !== 'falling') { newGlass(); say('fresh'); } return; }
    if (reachTo(glass.x, glass.z, { onGlass: true })) return;
    queue.pop(); let base = 0;
    run([
      { duration: 0.5, start: () => { // the glass may have been touched on the way
        const { tip: p } = forward(sim.pose); if (sim.state !== 'standing' || Math.hypot(p[0] - glass.x, p[2] - glass.z) > 0.8) { say('missed'); return false; }
        const at = planar(sim.pose); base = at.height;
      }, at: fingers(R), end: () => { const { tip: p } = forward(sim.pose); glass.x = p[0]; glass.z = p[2]; sim.state = 'held'; sim.aimed = null; sim.slip = slipBase = 0; weightOn(sim.grip); say('lifting'); } },
      vertical(() => base + TEST_LIFT, 0.4), { duration: 0.6 }, vertical(() => base + LIFT, 1.0),
      { duration: 0.001, end: () => sim.state === 'held' && say('held', { force: sim.force, slip: sim.slip }) },
    ]);
  }
  function putDown() {
    stop(); const place = { ...glass, y: supportHeight(glass.x, glass.z, objects, glass.y) };
    if (objects.some((o) => o.y + o.h > place.y + 0.05 && outlineDistance(glass.x, glass.z, o).distance < R)) return say('occupied');
    if (Math.abs(glass.z) > 45 || glass.x > 94) return say('noDesk');
    const goal = place.y; run([vertical(() => goal, 0.3 + Math.abs(glass.y - goal) / 14), ...letGo('placed')]);
  }

  function setJoint(name, value) {
    if (queue.length) stop(); if (sim.aimed) say('going'); sim.aimed = null; sim.target ??= { base: sim.pose.base, shoulder: sim.pose.shoulder, elbow: sim.pose.elbow }; sim.target[name] = clamp(value, ...LIMITS[name]); blockedBy = null; sim.moved = true;
  }
  function setGrip(force, feeling = sim.feeling) {
    sim.grip = force; sim.feeling = feeling; if (sim.state !== 'held') return;
    slipBase = sim.slip; weightOn(force); hold();
  }
  /** Slide the glass over the desk by hand. Other things give way. */
  function dragGlass(x, z) {
    if (sim.state !== 'standing') return; if (!dragging) { stop(); dragging = true; sim.aimed = null; }
    const dx = x - glass.x, dz = z - glass.z, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.5)), list = [...objects, glass], discs = armDiscs(sim.pose);
    for (let i = 0; i < n; i++) {
      const saved = snapshot(list); glass.x += dx / n; glass.z += dz / n; const ground = support(glass.y); if (glass.y > ground) glass.y = Math.max(ground, glass.y - 0.8);
      if (settle(list, discs, glass) > 0.12) { restore(list, saved); break; }
    }
    sim.moved = true;
  }
  function dropGlass() { if (!dragging) return; dragging = false; glass.y = support(glass.y + 0.05); reachTo(glass.x, glass.z, { onGlass: true }); }

  function slosh(dt) {
    if (dt <= 0) return; const v = [(glass.x - lastGlass[0]) / dt, (glass.z - lastGlass[1]) / dt], standing = sim.state === 'standing' || sim.state === 'held';
    for (let i = 0; i < 2; i++) {
      const a = standing ? clamp((v[i] - lastSpeed[i]) / dt, -1500, 1500) : 0, h = dt / 4;
      for (let j = 0; j < 4; j++) { sloshSpeed[i] += (-560 * (sim.slosh[i] + a / G) - 5 * sloshSpeed[i]) * h; sim.slosh[i] = clamp(sim.slosh[i] + sloshSpeed[i] * h, -0.32, 0.32); }
    }
    if (Math.abs(sim.slosh[0]) + Math.abs(sim.slosh[1]) > 0.002 || Math.abs(sloshSpeed[0]) + Math.abs(sloshSpeed[1]) > 0.05) sim.moved = true; else { sim.slosh = [0, 0]; sloshSpeed = [0, 0]; }
    lastSpeed = v; lastGlass = [glass.x, glass.z];
  }

  function reset() {
    stop(); restore(objects, startObjects); dragging = false; Object.assign(sim, { state: 'standing', aimed: null }); sim.pose = poseAt(START, ARM.fingerOpen); newGlass(); say('start');
  }
  reset();
  return Object.assign(sim, {
    reset, reachTo, grab, setJoint, setGrip, dragGlass, dropGlass, glassPlace, stop,
    update(dt) {
      dt = Math.min(dt, 0.05); const changed = sim.moved; sim.moved = false; // changed: by a click or a reset since the last frame
      if (queue.length) work(dt); else follow(dt);
      if (sim.state === 'held') { traceTime += dt; hold(); }
      else if (sim.state === 'falling') { for (let i = 0; i < 4 && sim.state === 'falling'; i++) fall(dt / 4); }
      else if (sim.state === 'tipping') tipOver(dt);
      else if (sim.state === 'standing' && !dragging && glass.y > support(glass.y) + 0.05) { sim.state = 'falling'; fallSpeed = 0; tip = { from: glass.y }; }
      if (sim.state === 'tipping' || sim.state === 'lying') { const p = sim.puddle; if (p.amount < 1 && sim.tilt > 0.7) { p.amount = Math.min(1, p.amount + dt / 1.5); sim.moved = true; } }
      slosh(dt); const result = sim.moved || changed; sim.moved = false; return result;
    },
  });
}

