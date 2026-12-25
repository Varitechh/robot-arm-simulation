// Robot arm math core: pure ES module, no dependencies. The video and the public simulation share this file.
//
// Units: length cm, angle radians, time s, force N, slip mm.
// Frame: y is up, the table is y = 0, the base axis goes through the origin.
// base (yaw): 0 points to +x, same sign as three.js rotation.y, so the arm heads to (cos, 0, -sin).
// shoulder: angle above horizontal.
// elbow: deviation from a straight arm, positive bends the forearm down.
// wrist: relative to the forearm, positive tilts the hand up.
// fingers: distance from the hand axis to each finger's gripping face.
// glass: position = bottom centre, tilt = angle from upright, direction = heading of the tilt
// (same convention as base).

const DEG = Math.PI / 180;

// Assumed measurements of our simulated arm (not a real product).
export const ARM = Object.freeze({
  upperArm: 20,
  forearm: 20,
  hand: 10,                  // wrist to the axis of a held glass
  shoulderHeight: 8,         // above the table; the glass is also held at this height
  elbowLimit: 150 * DEG,
  startReach: 12,            // shoulder-to-wrist distance when folded
  targetReach: 24,           // shoulder-to-wrist distance when holding the glass
  glassDistance: 34,         // base axis to glass axis (targetReach + hand)
  baseTurn: 90 * DEG,        // the arm starts turned this far from the glass
  handoverBase: -90 * DEG,   // base angle where the glass is handed over
  glassRadius: 3.5,
  glassHeight: 12,
  fingerOpen: 4.5,           // the fingers value when open
  fingertip: 13,             // wrist to fingertip
  glassMass: 0.5,            // kg
  friction: 0.5,             // coefficient
  g: 9.81,
  weakGrip: 3,               // N, the too-weak grip
  softGrip: 4.5,             // N, starting grip of the feeling hand
  squeezeRate: 20,           // N/s added while the glass slips
  senseDelay: 0.03,          // s before slip is noticed
  maxSlip: 40,          // mm of slip after which the glass is gone
});

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
// Smooth 0..1 step with zero speed and acceleration at both ends.
const smooth = (x) => { x = clamp(x); return x * x * x * (x * (6 * x - 15) + 10); };

// Forward kinematics: joint angles to joint positions. Without `wrist` the hand stays level.
export function forward({ base = 0, shoulder, elbow, wrist = elbow - shoulder }) {
  const foreAngle = shoulder - elbow, handAngle = foreAngle + wrist;
  const point = (r, y) => [r * Math.cos(base), y, -r * Math.sin(base)];
  const r1 = ARM.upperArm * Math.cos(shoulder), y1 = ARM.shoulderHeight + ARM.upperArm * Math.sin(shoulder);
  const r2 = r1 + ARM.forearm * Math.cos(foreAngle), y2 = y1 + ARM.forearm * Math.sin(foreAngle);
  return {
    shoulder: [0, ARM.shoulderHeight, 0],
    elbow: point(r1, y1),
    wrist: point(r2, y2),
    tip: point(r2 + ARM.hand * Math.cos(handAngle), y2 + ARM.hand * Math.sin(handAngle)),
  };
}

// Inverse kinematics for the wrist: reach = horizontal distance, height = above the shoulder.
// One triangle, solved with the law of cosines. Returns null when out of reach.
export function inverse(reach, height, { elbowUp = true } = {}) {
  const a = ARM.upperArm, b = ARM.forearm, r = Math.hypot(reach, height);
  if (r > a + b + 1e-9 || r < Math.abs(a - b) + 1e-9) return null;
  const bend = Math.acos(clamp((r * r - a * a - b * b) / (2 * a * b), -1, 1));
  if (bend > ARM.elbowLimit + 1e-9) return null;
  const inner = Math.acos(clamp((a * a + r * r - b * b) / (2 * a * r), -1, 1));
  const side = elbowUp ? 1 : -1;
  return { shoulder: Math.atan2(height, reach) + side * inner, elbow: side * bend };
}

// ---- Grip model ---------------------------------------------------------------------------
// t = 0: the whole weight of the glass is on the fingers. They hold up to 2 * friction * force;
// beyond that it slides. A feeling hand notices the slip after a delay and squeezes harder until
// it stops. Static and sliding friction are taken as equal (a simplification).
export function simulateGrip(startForce, feels) {
  const dt = 0.0005, weight = ARM.glassMass * ARM.g, trace = [];
  let force = startForce, speed = 0, slip = 0, t = 0;
  for (let i = 0; i <= 2000; i++, t = i * dt) {
    if (i % 20 === 0) trace.push([t, force, slip]);
    const net = weight - 2 * ARM.friction * force;
    if (speed > 0 || net > 0) speed = Math.max(0, speed + (net / ARM.glassMass) * 1000 * dt); // mm/s
    slip += speed * dt;
    if ((speed > 0 || net > 0) && feels && t >= ARM.senseDelay) force += ARM.squeezeRate * dt;
    if (slip >= ARM.maxSlip) { trace.push([t, force, ARM.maxSlip]); break; }
  }
  return trace; // [time s, force per finger N, slip mm]
}

const FEELING = simulateGrip(ARM.softGrip, true);
function sample(trace, t) {
  if (t <= 0) return trace[0];
  let i = 1;
  while (i < trace.length && trace[i][0] < t) i++;
  if (i === trace.length) return trace[i - 1];
  const a = trace[i - 1], b = trace[i], k = (t - a[0]) / (b[0] - a[0]);
  return [t, lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

// ---- First try: every motor gets its final angle and they all start together ----------------
const FOLDED = inverse(ARM.startReach, 0);
const STRETCHED = inverse(ARM.targetReach, 0);
const TOP_SPEED = 45 * DEG, RAMP = 0.5; // the same for every motor

// Travel of one motor covering `total` radians: cosine ramp up, cruise, cosine ramp down.
function motor(t, total) {
  const end = total / TOP_SPEED + RAMP;
  const ramp = (x) => (TOP_SPEED / 2) * (x - (RAMP / Math.PI) * Math.sin((Math.PI * x) / RAMP));
  if (t <= 0) return 0;
  if (t >= end) return total;
  if (t < RAMP) return ramp(t);
  if (t > end - RAMP) return total - ramp(end - t);
  return TOP_SPEED * (t - RAMP / 2);
}

// The leading finger touches the glass side when its sideways distance equals finger gap + radius.
const HIT_BASE = Math.asin((ARM.fingerOpen + ARM.glassRadius) / ARM.glassDistance);
// The hit happens while the base is cruising and the arm has already finished stretching.
const HIT_TIME = (ARM.baseTurn - HIT_BASE) / TOP_SPEED + RAMP / 2;
const FALL_TIME = 0.45, SLIDE_TIME = 0.2, SLIDE_LENGTH = 3; // s, s, cm

// Stylised (not simulated) fall: the glass tips over its far bottom edge and slides a little.
function fallingGlass(t) {
  const direction = HIT_BASE - Math.PI / 2; // away from the finger, along its motion
  const R = ARM.glassRadius;
  const s = Math.max(0, t - HIT_TIME), x = s / FALL_TIME;
  let tilt = (Math.PI / 2) * (x < 1 ? 0.35 * x + 0.65 * x * x : 1);
  const bounce = (s - FALL_TIME) / 0.18; // one small bounce
  if (bounce > 0 && bounce < 1) tilt -= 0.07 * Math.sin(Math.PI * bounce);
  const slid = SLIDE_LENGTH * (1 - (1 - clamp(s / SLIDE_TIME)) ** 2);
  const away = slid + R - R * Math.cos(tilt); // bottom centre, measured from where it stood
  return {
    position: [ARM.glassDistance + away * Math.cos(direction), R * Math.sin(tilt), -away * Math.sin(direction)],
    tilt,
    direction,
  };
}

export function firstTry(t) {
  const move = (from, to) => from + Math.sign(to - from) * motor(t, Math.abs(to - from));
  const shoulder = move(FOLDED.shoulder, STRETCHED.shoulder), elbow = move(FOLDED.elbow, STRETCHED.elbow);
  return {
    base: move(ARM.baseTurn, 0),
    shoulder,
    elbow,
    wrist: elbow - shoulder,
    fingers: ARM.fingerOpen,
    hitTime: HIT_TIME,
    glass: fallingGlass(t),
  };
}

// ---- Planned path: turn, go straight in, grip, lift a little, feel, lift, turn, reach out ----
const PLAN = [
  ['turn', 1.6], ['approach', 1.6], ['close', 0.5], ['testLift', 0.4], ['settle', 0.6],
  ['lift', 1.0], ['swing', 2.5], ['extend', 1.2], ['hold', 0.6],
];
let total = 0;
// Start and length of each phase (e.g. to play the grip in slow motion).
export const PHASES = Object.freeze(Object.fromEntries(PLAN.map(([name, duration]) => {
  const phase = Object.freeze({ start: total, duration });
  total += duration;
  return [name, phase];
})));
const TEST_LIFT = 1, LIFT = 6, HANDOVER_REACH = 32;

export function plannedPath(t) {
  const k = (name) => smooth((t - PHASES[name].start) / PHASES[name].duration);
  const base = t < PHASES.swing.start
    ? lerp(ARM.baseTurn, 0, k('turn'))
    : lerp(0, ARM.handoverBase, k('swing'));
  // The wrist target moves on a straight line; inverse kinematics is solved at every instant.
  const reach = lerp(lerp(ARM.startReach, ARM.targetReach, k('approach')), HANDOVER_REACH, k('extend'));
  const height = lerp(TEST_LIFT * k('testLift'), LIFT, k('lift'));
  const { shoulder, elbow } = inverse(reach, height);
  const wrist = elbow - shoulder;
  const fingers = lerp(ARM.fingerOpen, ARM.glassRadius, k('close'));

  const held = t - PHASES.testLift.start; // time since the weight moved to the fingers
  const [, force, slipped] = sample(FEELING, held);
  const grip = held > 0 ? force : ARM.softGrip * k('close');
  const slip = held > 0 ? slipped : 0;

  let position = [ARM.glassDistance, 0, 0];
  if (held > 0) {
    const { tip } = forward({ base, shoulder, elbow, wrist });
    position = [tip[0], Math.max(0, tip[1] - ARM.shoulderHeight - slip / 10), tip[2]];
  }
  return {
    base, shoulder, elbow, wrist, fingers,
    hitTime: null,
    glass: { position, tilt: 0, direction: 0 },
    grip,
    slip,
  };
}

export const DURATION = Object.freeze({ firstTry: 3.2, plannedPath: total });
