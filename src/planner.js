// Finds a way for the hand to a point on the desk. Pure module, no graphics.
//
// The same idea as the planned path in arm-core.js: pull the hand in, turn the base, then go straight to the target.
// If something stands in the way, the hand travels higher. Every way is tested before the arm moves.
import { ARM, forward, inverse } from './arm-core.js';
import { GRIP_HEIGHT, LIMITS, armDiscs, levelPose, overlap, poseProblem, settle } from './world.js';

const TURN_REACH = ARM.startReach;    // the wrist stays this close while the base turns
const TRAVEL_HEIGHTS = [0, 7.5, 12, 16, 20]; // hand height above the shoulder line, tried in this order
const LINE_SPEED = 24, TURN_SPEED = (100 * Math.PI) / 180, REST = 0.3;
const MAX_REACH = 39.8;               // a fully straight arm cannot move straight ahead any more
export const REACH = { min: 10.45 + ARM.hand, max: MAX_REACH + ARM.hand };

const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { x = clamp(x); return x * x * x * (x * (6 * x - 15) + 10); };
const mix = (a, b, k) => a + (b - a) * k;

/** Wrist position of a pose in the arm's own plane: base angle, reach and height from the shoulder. */
export function planar(pose) {
  const { wrist } = forward({ ...pose, base: 0 });
  return { base: pose.base, reach: wrist[0], height: wrist[1] - ARM.shoulderHeight };
}
export function poseAt({ base, reach, height }, fingers) {
  const a = inverse(reach, height); return a && levelPose(base, a.shoulder, a.elbow, fingers);
}

/** Where the hand has to go for a point on the desk, or why it cannot. missing: cm it falls short of. */
export function aim(x, z, height = 0) {
  const r = Math.hypot(x, z), base = Math.atan2(-z, x) + 0, reach = r - ARM.hand, far = Math.sqrt(Math.max(0, MAX_REACH ** 2 - height ** 2));
  if (reach > far + 1e-9) return { problem: 'far', missing: reach - far };
  if (base < LIMITS.base[0] || base > LIMITS.base[1]) return { problem: 'behind' };
  const near = Math.sqrt(Math.max(0, (REACH.min - ARM.hand) ** 2 - height ** 2));
  if (reach < near) return { problem: 'near', missing: near - reach };
  return { base, reach, height };
}

/** One stretch of a path. at(k) gives the pose for k = 0..1. */
function line(a, b, fingers) {
  const length = Math.hypot(b.reach - a.reach, b.height - a.height);
  return { duration: REST + length / LINE_SPEED, steps: Math.ceil(length / 0.5) + 1, at: (k) => poseAt({ base: a.base, reach: mix(a.reach, b.reach, k), height: mix(a.height, b.height, k) }, fingers) };
}
function joints(from, to) {
  const size = Math.max(Math.abs(to.base - from.base), Math.abs(to.shoulder - from.shoulder), Math.abs(to.elbow - from.elbow));
  return { duration: REST + size / TURN_SPEED, steps: Math.ceil(size / 0.012) + 1, at: (k) => levelPose(mix(from.base, to.base, k), mix(from.shoulder, to.shoulder, k), mix(from.elbow, to.elbow, k), to.fingers) };
}
const possible = (s, held) => { for (let i = 0; i <= s.steps; i++) { const p = s.at(i / s.steps); if (!p || poseProblem(p, held)) return false; } return true; };
const clear = (s, held, objects, slack) => { for (let i = 0; i <= s.steps; i++) if (overlap(armDiscs(s.at(i / s.steps), held), objects) > slack) return false; return true; };

/** Straight stretch in one plane; when the straight line is impossible the joints simply turn there. */
function move(from, target, held) {
  const a = planar(from), size = Math.hypot(a.reach - target.reach, a.height - target.height); if (size < 0.02) return [];
  const straight = line(a, { ...target, base: a.base }, from.fingers); if (possible(straight, held)) return [straight];
  const end = poseAt({ ...target, base: a.base }, from.fingers), bent = end && joints(from, end); return bent && possible(bent, held) ? [bent] : null;
}

function route(from, stops, held) {
  const out = []; let pose = from;
  for (const stop of stops) {
    let part;
    if (stop.turn !== undefined) part = Math.abs(stop.turn - pose.base) < 1e-4 ? [] : [joints(pose, { ...pose, base: stop.turn })];
    else part = move(pose, stop, held);
    if (!part) return null; out.push(...part); if (part.length) pose = part.at(-1).at(1);
  }
  return out;
}

/** Path from a pose to a goal { base, reach, height }. free: nothing is touched on the way. */
export function plan(from, goal, { held = false, objects = [] } = {}) {
  const list = [], { base, reach, height } = goal, add = (...stops) => { const r = route(from, stops, held); if (r) list.push(r); };
  const here = planar(from), highest = (up) => Math.sqrt(MAX_REACH ** 2 - up ** 2);
  if (!held && Math.abs(base - here.base) < 0.02) add({ turn: base }, { reach, height });
  for (const extra of TRAVEL_HEIGHTS) {
    const up = Math.max(height, held ? extra + 4 : extra), start = { reach: Math.min(here.reach, highest(up)), height: up }, pull = { reach: TURN_REACH, height: up };
    const above = { reach: Math.min(reach, highest(up)), height: up }, low = { reach: TURN_REACH, height }, end = { reach, height };
    if (held) { if (Math.abs(base - here.base) < 0.02) add(start, { turn: base }, above, end); add(start, pull, { turn: base }, above, end); add(pull, { turn: base }, above, end); continue; }
    add(pull, { turn: base }, low, end); if (!extra) continue;
    add(pull, { turn: base }, above, end); add(start, pull, { turn: base }, low, end); add(start, pull, { turn: base }, above, end);
  }
  const slack = 0.01 + overlap(armDiscs(from, held), objects); // the hand may already lean on something
  const free = list.find((r) => r.every((s) => clear(s, held, objects, slack)));
  if (free) return { segments: free, free: true };
  // No clear way: see whether something can be nudged aside, without disturbing the glass.
  const nudged = list.find((r) => {
    const copies = objects.map((o) => ({ ...o }));
    for (const s of r) for (let i = 0; i <= s.steps; i++) if (settle(copies, armDiscs(s.at(i / s.steps), held)) > 0.1) return false;
    return copies.every((o, i) => o.id !== 'glass' || Math.hypot(o.x - objects[i].x, o.z - objects[i].z) < 0.4);
  });
  return { segments: nudged?.map((s) => ({ ...s, duration: s.duration * 1.8 })) ?? null, free: false };
}

/** Hand height above the shoulder line needed to hover over whatever the open hand would touch at a goal. */
export function hoverHeight(goal, objects) {
  const pose = poseAt(goal, ARM.fingerOpen); if (!pose) return null;
  const hit = objects.filter((o) => overlap(armDiscs(pose), [o]) > 0.005); if (!hit.length) return goal.height;
  return Math.max(...hit.map((o) => o.y + o.h)) + 1.7 - GRIP_HEIGHT;
}
export { smooth };
