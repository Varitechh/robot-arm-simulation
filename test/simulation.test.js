import test from 'node:test';
import assert from 'node:assert/strict';
import { ARM, forward } from '../src/arm-core.js';
import { deskObjects } from '../src/desk-objects.js';
import { NEEDED_GRIP, createSimulation } from '../src/simulation.js';
import { armDiscs, overlap, poseProblem } from '../src/world.js';

const DT = 1 / 60;
/** Runs for some seconds and checks at every frame that nothing is inside anything else. */
function run(sim, seconds, each = () => {}) {
  for (let t = 0; t < seconds; t += DT) {
    sim.update(DT); each(t);
    const held = sim.state === 'held', solid = held ? sim.objects : [...sim.objects, sim.glass];
    const deep = overlap(armDiscs(sim.pose, held), solid); assert.ok(deep < 0.2, `arm is ${deep.toFixed(2)} cm inside something (${sim.state})`);
    assert.equal(poseProblem(sim.pose), null);
  }
}
const make = () => { const log = [], sim = createSimulation({ objects: deskObjects(), say: (name, data) => log.push([name, data]) }); return { sim, log, said: (name) => log.some((l) => l[0] === name) }; };
const place = (sim) => sim.objects.map((o) => [o.x, o.z, o.yaw]);

test('nothing moves on its own', () => {
  const { sim } = make(), before = place(sim); run(sim, 2); assert.deepEqual(place(sim), before); assert.equal(sim.update(DT), false);
});

test('weak grip: the glass stays behind; strong grip: it comes up and can be carried', () => {
  assert.ok(Math.abs(NEEDED_GRIP - 4.905) < 1e-9);
  const { sim, said } = make(); assert.equal(sim.grip, 3);
  sim.grab(); run(sim, 8); assert.ok(said('slipped')); assert.equal(sim.state, 'standing'); assert.ok(sim.glass.y < 0.01);
  sim.setGrip(6); sim.grab(); run(sim, 8); assert.ok(said('held')); assert.equal(sim.state, 'held'); assert.ok(sim.glass.y > 5.5);
  assert.equal(sim.reachTo(10, 36), null); run(sim, 8); assert.ok(said('placed')); assert.equal(sim.state, 'standing');
  assert.ok(Math.hypot(sim.glass.x - 10, sim.glass.z - 36) < 0.3);
});

test('a feeling hand squeezes until the glass stops, with the numbers of the video', () => {
  const { sim, said } = make(); sim.setGrip(ARM.softGrip, true); sim.grab(); run(sim, 8);
  assert.ok(said('held')); assert.ok(Math.abs(sim.force - 5.7) < 0.05, sim.force); assert.ok(Math.abs(sim.slip - 1.9) < 0.1, sim.slip);
});

test('letting go in the air drops the glass and spills the water', () => {
  const { sim, said } = make(); sim.setGrip(6); sim.grab(); run(sim, 8); sim.setGrip(2); run(sim, 3);
  assert.ok(said('spilled')); assert.equal(sim.state, 'lying'); assert.equal(sim.level, 0); assert.ok(sim.puddle.amount === 1);
  sim.grab(); run(sim, 1); assert.equal(sim.state, 'standing'); assert.ok(sim.level > 8);
});

test('points that are too far, too close or behind the arm are refused', () => {
  const { sim } = make(), pose = sim.pose;
  assert.equal(sim.reachTo(70, 10), 'far'); assert.ok(Math.abs(sim.aimed.missing - (Math.hypot(70, 10) - 49.8)) < 1e-6);
  assert.equal(sim.reachTo(10, 3), 'near'); assert.equal(sim.reachTo(-30, 0.5), 'behind');
  run(sim, 1); assert.deepEqual(sim.pose, pose);
});

test('reaching all over the desk never touches anything', () => {
  let reached = 0;
  for (let i = 0; i < 90; i++) {
    const { sim, said } = make(), a = i * 2.4, r = 21 + ((i * 7.3) % 28), x = r * Math.cos(a), z = r * Math.sin(a), before = place(sim), glass = [sim.glass.x, sim.glass.z];
    if (sim.reachTo(x, z)) continue; run(sim, 7);
    if (!said('there')) continue; reached++;
    const { tip } = forward(sim.pose); assert.ok(Math.hypot(tip[0] - x, tip[2] - z) < 0.05);
    assert.deepEqual(place(sim), before, `pushed something on the way to ${x.toFixed(1)}, ${z.toFixed(1)}`); assert.deepEqual([sim.glass.x, sim.glass.z], glass);
  }
  assert.ok(reached > 65, `only ${reached} points reached`);
});

test('swinging the stretched arm with the sliders pushes the box instead of going through it', () => {
  const { sim } = make(), box = sim.objects[0], x = box.x, z = box.z;
  sim.setJoint('base', 0.2); run(sim, 1); sim.setJoint('shoulder', 0.75); sim.setJoint('elbow', 1.5); run(sim, 2); assert.notEqual(sim.state, 'held');
  sim.setJoint('base', 2.8); run(sim, 5); assert.ok(Math.hypot(box.x - x, box.z - z) > 3, 'the box did not move');
});

test('random slider abuse never puts the arm inside an object or the desk', () => {
  let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const { sim } = make(); sim.setGrip(6);
  for (let i = 0; i < 160; i++) {
    const k = random(); if (k < 0.8) { sim.setJoint(['base', 'shoulder', 'elbow'][Math.floor(random() * 3)], random() * 6 - 3); } else if (k < 0.9) sim.grab(); else sim.reachTo(random() * 90 - 45, random() * 90 - 45);
    run(sim, 0.2 + random() * 2);
  }
});

test('dragging the glass pushes other things and the arm follows', () => {
  const { sim, said } = make(), box = sim.objects[0], z = box.z;
  for (let i = 0; i <= 60; i++) { sim.dragGlass(34 - i * 0.2, -i * 0.6); run(sim, DT); }
  assert.ok(box.z < z || box.x < 20, 'the box did not give way'); assert.ok(overlap([{ x: sim.glass.x, z: sim.glass.z, r: 3.5, y0: 0, y1: 12 }], sim.objects) < 0.15);
  sim.dropGlass(); run(sim, 7); assert.ok(!said('spilled')); assert.ok(said('ready') || said('blocked'));
});

test('reset puts everything back', () => {
  const { sim } = make(), before = place(sim), pose = sim.pose; sim.setJoint('elbow', 1); sim.setJoint('base', 2.5); run(sim, 4); sim.update(DT); sim.reset(); assert.equal(sim.update(DT), true, 'a reset has to be drawn'); assert.deepEqual(place(sim), before); assert.deepEqual(sim.pose, pose); assert.equal(sim.state, 'standing');
});
