import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ARM, DURATION, PHASES, forward, inverse, firstTry, plannedPath, simulateGrip } from '../src/arm-core.js';

// Results worked out separately from the module, rounded: the numbers quoted in the video.
const SHEET = JSON.parse(readFileSync(new URL('./reference.json', import.meta.url)));
const DEG = 180 / Math.PI;
const near = (a, b, tol = 1e-9, label = '') => assert.ok(Math.abs(a - b) <= tol, `${label} ${a} != ${b}`);
const distance = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
const R = ARM.glassRadius;

// Smallest gap between the finger segments and the glass cylinder (negative = inside).
function gap(d) {
  const p = forward(d), { position, tilt, direction } = d.glass;
  const c = Math.cos(d.base), s = Math.sin(d.base);
  const axis = [Math.sin(tilt) * Math.cos(direction), Math.cos(tilt), -Math.sin(tilt) * Math.sin(direction)];
  let best = Infinity;
  for (let u = ARM.hand - R; u <= ARM.fingertip + 1e-9; u += 0.05) for (const side of [-1, 1]) {
    const q = [p.wrist[0] + u * c + side * d.fingers * s, p.wrist[1], p.wrist[2] - u * s + side * d.fingers * c];
    const v = q.map((x, i) => x - position[i]);
    const along = v.reduce((sum, x, i) => sum + x * axis[i], 0);
    if (along < 0 || along > ARM.glassHeight) continue;
    best = Math.min(best, Math.hypot(...v.map((x, i) => x - along * axis[i])) - R);
  }
  return best;
}

test('forward and inverse kinematics agree, both elbow poses, with base yaw', () => {
  let n = 0;
  for (let reach = -38; reach <= 38; reach += 3.7) for (let height = -38; height <= 38; height += 3.3) {
    for (const elbowUp of [true, false]) {
      const a = inverse(reach, height, { elbowUp });
      if (!a) continue;
      n++;
      const p = forward({ base: 0.7, ...a });
      near(p.wrist[0], reach * Math.cos(0.7), 1e-7);
      near(p.wrist[2], -reach * Math.sin(0.7), 1e-7);
      near(p.wrist[1], ARM.shoulderHeight + height, 1e-7);
      near(distance(p.shoulder, p.elbow), 20);
      near(distance(p.elbow, p.wrist), 20);
      near(p.tip[1], p.wrist[1]); // hand level by default
      near(distance(p.wrist, p.tip), 10);
    }
  }
  assert.ok(n > 500);
  assert.equal(inverse(40.01, 0), null);
  assert.equal(inverse(SHEET.nearestWrist - 0.02, 0), null);
});

test('numbers quoted in the video', () => {
  const target = inverse(24, 0), folded = inverse(12, 0);
  near(target.shoulder * DEG, 53.13, 0.005);
  near(target.elbow * DEG, 106.26, 0.005);
  near((folded.shoulder - target.shoulder) * DEG, SHEET.shoulderTurn, 0.005);
  near(ARM.shoulderHeight - forward({ shoulder: target.shoulder, elbow: folded.elbow }).wrist[1], 3.99, 0.005);
  near(forward({ shoulder: Math.PI / 4, elbow: Math.PI / 2 }).wrist[0] - 24, 4.28, 0.005);
});

test('grip model matches the calculation sheet', () => {
  const cases = [
    [simulateGrip(3, false), SHEET.grip.fixed],
    [simulateGrip(4.5, true), SHEET.grip.feeling],
  ];
  for (const [trace, ref] of cases) {
    assert.equal(trace.length, ref.trace.length);
    ref.trace.forEach((row, i) => row.forEach((x, j) => near(trace[i][j], x, 0.0011, `trace row ${i}`)));
  }
});

test('first try: the arm finishes early and the finger really hits the glass', () => {
  const hit = firstTry(0).hitTime, at = firstTry(hit);
  near(at.base * DEG, SHEET.firstTry.baseAtHit, 0.06);
  near(at.shoulder * DEG, SHEET.firstTry.shoulder, 1e-6);
  near(at.elbow * DEG, SHEET.firstTry.elbow, 1e-6);
  near(gap(at), 0, 0.01, 'contact');
  assert.ok(gap(firstTry(hit - 0.02)) > 0.05);
  assert.deepEqual(at.glass.position, [34, 0, 0]);
  const end = firstTry(DURATION.firstTry);
  near(end.base, 0);
  near(end.glass.tilt, Math.PI / 2);
  near(end.glass.position[1], R);
  // The finger never ends up inside the falling glass.
  for (let t = 0; t <= DURATION.firstTry; t += 0.002) {
    assert.ok(gap(firstTry(t)) > -0.05, `finger inside glass at t=${t}: ${gap(firstTry(t))}`);
  }
});

test('planned path: no contact before the grip, straight approach, glass is held', () => {
  for (let t = 0; t < PHASES.close.start; t += 0.005) {
    const d = plannedPath(t);
    assert.ok(gap(d) > 0.9, `contact at t=${t}`);
    const p = forward(d);
    near(p.tip[1], ARM.shoulderHeight, 1e-9, 'height');
    if (t >= PHASES.approach.start) near(p.tip[2], 0, 1e-9, 'straight line');
  }
  const end = plannedPath(DURATION.plannedPath), p = forward(end);
  near(end.base, ARM.handoverBase);
  near(end.fingers, R);
  near(end.slip, SHEET.grip.feeling.slip, 0.005);
  near(end.grip, SHEET.grip.feeling.force, 0.005);
  near(end.glass.position[0], p.tip[0]);
  near(end.glass.position[2], p.tip[2]);
  assert.ok(end.glass.position[1] > 5);
});

test('no jumps, and motors start and stop gently', () => {
  for (const [f, duration] of [[firstTry, DURATION.firstTry], [plannedPath, DURATION.plannedPath]]) {
    const dt = 0.001;
    let a = f(-0.1);
    for (let t = -0.1; t <= duration + 0.1; t += dt) {
      const b = f(t);
      for (const name of ['base', 'shoulder', 'elbow', 'wrist']) {
        assert.ok(Math.abs(b[name] - a[name]) < 2.5 * dt, `${name} jumps at t=${t}`);
      }
      assert.ok(Math.abs(b.fingers - a.fingers) < 5 * dt);
      assert.ok(distance(a.glass.position, b.glass.position) < 60 * dt, `glass jumps at t=${t}`);
      assert.ok(Math.abs(b.glass.tilt - a.glass.tilt) < 8 * dt);
      if (a.grip !== undefined) {
        assert.ok(Math.abs(b.grip - a.grip) < 25 * dt && Math.abs(b.slip - a.slip) < 40 * dt);
      }
      a = b;
    }
    for (const name of ['base', 'shoulder', 'elbow']) {
      near(f(0.001)[name], f(0)[name], 1e-6, `start ${name}`);
      near(f(duration - 0.001)[name], f(duration)[name], 1e-6, `end ${name}`);
    }
  }
});

test('pure: same input, same output, no shared state', () => {
  for (const f of [firstTry, plannedPath]) {
    const first = f(2.1);
    const copy = structuredClone(first);
    f(0.3); f(9);
    first.glass.position[0] = 999;
    assert.deepEqual(f(2.1), copy);
  }
});
