// Everything on the desk that can touch the arm. Pure module, no graphics.
//
// The arm is a set of discs with a height range, each object is a circle or a convex outline with a height.
// Objects are pushed out of the arm's way; if they have nowhere to go, the arm has to stop.
// Units and frame are those of arm-core.js: cm, y up, the base axis at the origin.
import { ARM, forward } from './arm-core.js';

export const DESK = { x0: -74.5, x1: 94.5, z0: -45.5, z1: 45.5 };
export const BASE_RADIUS = 7.8;
export const GRIP_HEIGHT = ARM.shoulderHeight; // the fingers hold the glass this far above its bottom
const DEG = Math.PI / 180;

export const LIMITS = Object.freeze({
  base: [-170 * DEG, 170 * DEG],
  shoulder: [0, 120 * DEG],
  elbow: [0, ARM.elbowLimit],
  wristHeight: 3.6, // lowest wrist height above the desk
});

/** Full pose from three angles; the wrist motor keeps the hand level. */
export const levelPose = (base, shoulder, elbow, fingers = ARM.fingerOpen) => ({ base, shoulder, elbow, wrist: elbow - shoulder, fingers });

/** Why a pose is impossible on its own: 'joint', 'desk' or null when it is fine. `floor` is what a held glass would hit. */
export function poseProblem(pose, held = false, floor = 0) {
  const e = 1e-6, out = (v, [a, b]) => v < a - e || v > b + e;
  if (out(pose.base, LIMITS.base) || out(pose.shoulder, LIMITS.shoulder) || out(pose.elbow, LIMITS.elbow)) return 'joint';
  const wrist = forward(pose).wrist[1];
  return wrist < LIMITS.wristHeight - e || (held && wrist - GRIP_HEIGHT < floor - 0.02) ? 'desk' : null;
}

/** The arm as discs { x, z, r, y0, y1 }. A held glass moves with the hand and counts as part of it. */
export function armDiscs(pose, held = false) {
  const p = forward(pose), c = Math.cos(pose.base), s = Math.sin(pose.base), out = [];
  const put = (point, along, side, r, half) => out.push({ x: point[0] + along * c + side * s, z: point[2] - along * s + side * c, r, y0: point[1] - half, y1: point[1] + half });
  const between = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  for (let i = 1; i <= 7; i++) put(between(p.shoulder, p.elbow, i / 7), 0, 0, 2.3, 2.2);
  for (let i = 1; i <= 7; i++) put(between(p.elbow, p.wrist, i / 7), 0, 0, 1.6, 1.6);
  put(p.wrist, 1.2, 0, 1.8, 1.25); put(p.wrist, 3.6, 0, 1.8, 1.25);
  for (const side of [-1, 1]) {
    for (const z of [2.4, 4.0, 5.6]) put(p.wrist, 5.05, side * z, 0.85, 1.05);
    for (let along = 5.6; along < 12.6; along += 1.35) put(p.wrist, along, side * (pose.fingers + 0.85), 0.85, 1.05);
  }
  if (held) out.push({ x: p.tip[0], z: p.tip[2], r: ARM.glassRadius, y0: p.tip[1] - GRIP_HEIGHT, y1: p.tip[1] - GRIP_HEIGHT + ARM.glassHeight });
  return out;
}

// ---------------------------------------------------------------- shapes
/** Corners of an object's outline on the desk. Circles have none. */
export function corners(o) {
  if (o.r) return null;
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw), a = o.w / 2, b = o.d / 2;
  return [[a, b], [a, -b], [-a, -b], [-a, b]].map(([u, v]) => [o.x + u * c + v * s, o.z - u * s + v * c]);
}
const reachOf = (o) => o.r ?? Math.hypot(o.w, o.d) / 2;

/** Signed distance from a point to an object's outline (negative inside) and the direction out of it. */
export function outlineDistance(x, z, o) {
  if (o.r) { const dx = x - o.x, dz = z - o.z, l = Math.hypot(dx, dz) || 1e-9; return { distance: l - o.r, nx: dx / l, nz: dz / l }; }
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw), dx = x - o.x, dz = z - o.z;
  const u = dx * c - dz * s, v = dx * s + dz * c, qu = Math.abs(u) - o.w / 2, qv = Math.abs(v) - o.d / 2;
  let nu, nv, distance;
  if (qu > 0 && qv > 0) { distance = Math.hypot(qu, qv); nu = (qu / distance) * Math.sign(u); nv = (qv / distance) * Math.sign(v); }
  else if (qu > qv) { distance = qu; nu = Math.sign(u) || 1; nv = 0; }
  else { distance = qv; nu = 0; nv = Math.sign(v) || 1; }
  return { distance, nx: nu * c + nv * s, nz: -nu * s + nv * c };
}
const sameHeight = (y0, y1, o) => y0 < o.y + o.h - 0.02 && y1 > o.y + 0.02;

/** How deep the deepest disc sits inside the objects (0 when nothing touches). */
export function overlap(discs, objects) {
  let worst = 0;
  for (const o of objects) for (const d of discs) {
    if (!sameHeight(d.y0, d.y1, o) || Math.hypot(d.x - o.x, d.z - o.z) > d.r + reachOf(o)) continue;
    worst = Math.max(worst, d.r - outlineDistance(d.x, d.z, o).distance);
  }
  return worst;
}

/** Height of whatever is under a point: the desk or the top of an object. */
export function supportHeight(x, z, objects, below = Infinity) {
  let top = 0; for (const o of objects) if (o.y + o.h > top && o.y + o.h <= below + 0.05 && outlineDistance(x, z, o).distance < 0) top = o.y + o.h;
  return top;
}

// ---------------------------------------------------------------- pushing
/** Move an object by d along n at a contact point; off-centre contacts also turn it. */
function shove(o, nx, nz, d, px, pz) {
  if (o.r) { o.x += nx * d; o.z += nz * d; return; }
  const rx = px - o.x, rz = pz - o.z, lever = rz * nx - rx * nz, spread = (o.w * o.w + o.d * o.d) / 12, k = d / (1 + (lever * lever) / spread);
  o.x += nx * k; o.z += nz * k; o.yaw += (lever / spread) * k;
}

/** Contact between two objects: depth, direction from a to b and a contact point; null when apart. */
function contact(a, b) {
  if (!sameHeight(a.y, a.y + a.h, b) || Math.hypot(a.x - b.x, a.z - b.z) > reachOf(a) + reachOf(b)) return null;
  if (b.r) { const q = outlineDistance(b.x, b.z, a); return q.distance < b.r ? { depth: b.r - q.distance, nx: q.nx, nz: q.nz, x: b.x - q.nx * b.r, z: b.z - q.nz * b.r } : null; }
  if (a.r) { const q = contact(b, a); return q && { ...q, nx: -q.nx, nz: -q.nz }; }
  let best = null; const A = corners(a), B = corners(b); // separating axes of two rectangles
  for (const [o, sign] of [[a, 1], [b, -1]]) for (const turn of [0, 90, 180, 270]) {
    const w = o.yaw + turn * DEG, nx = Math.cos(w) * sign, nz = -Math.sin(w) * sign, dot = (p) => p[0] * nx + p[1] * nz;
    const depth = Math.max(...A.map(dot)) - Math.min(...B.map(dot)); if (depth <= 0) return null;
    if (!best || depth < best.depth - 1e-6) {
      const own = sign > 0 ? B : A, order = [...own].sort((p, q) => (dot(p) - dot(q)) * sign); // deepest corner of the other one
      best = { depth, nx, nz, x: order[0][0], z: order[0][1] };
    }
  }
  return best;
}

/**
 * Push every object out of the discs, out of each other, off the arm's base and back onto the desk.
 * `anchored` is an object that shoves the others but is not shoved by them. Returns the overlap that could not be resolved.
 */
export function settle(objects, discs = [], anchored = null) {
  let left = 0;
  for (let round = 0; round < 24; round++) {
    left = 0;
    for (const o of objects) {
      for (const d of discs) {
        if (!sameHeight(d.y0, d.y1, o) || Math.hypot(d.x - o.x, d.z - o.z) > d.r + reachOf(o)) continue;
        const q = outlineDistance(d.x, d.z, o), depth = d.r - q.distance; if (depth <= 0) continue;
        left = Math.max(left, depth); shove(o, -q.nx, -q.nz, depth, d.x - q.nx * Math.min(d.r, q.distance), d.z - q.nz * Math.min(d.r, q.distance));
      }
    }
    for (let i = 0; i < objects.length; i++) for (let j = i + 1; j < objects.length; j++) {
      const a = objects[i], b = objects[j], q = contact(a, b); if (!q) continue;
      left = Math.max(left, q.depth);
      const share = a === anchored ? 0 : b === anchored ? 1 : 0.5;
      if (share > 0) shove(a, -q.nx, -q.nz, q.depth * share, q.x, q.z);
      if (share < 1) shove(b, q.nx, q.nz, q.depth * (1 - share), q.x, q.z);
    }
    for (const o of objects) {
      if (o.y > 0.5) continue;
      const q = outlineDistance(0, 0, o), depth = BASE_RADIUS - q.distance;
      if (depth > 0) { left = Math.max(left, depth); shove(o, -q.nx, -q.nz, depth, -q.nx * q.distance, -q.nz * q.distance); }
      const P = corners(o) ?? [[o.x - o.r, o.z - o.r], [o.x + o.r, o.z + o.r]], xs = P.map((p) => p[0]), zs = P.map((p) => p[1]);
      const dx = Math.max(0, DESK.x0 - Math.min(...xs)) - Math.max(0, Math.max(...xs) - DESK.x1), dz = Math.max(0, DESK.z0 - Math.min(...zs)) - Math.max(0, Math.max(...zs) - DESK.z1);
      if (dx || dz) { left = Math.max(left, Math.hypot(dx, dz)); o.x += dx; o.z += dz; }
    }
    if (left < 0.02) break;
  }
  return left;
}
export const snapshot = (objects) => objects.map((o) => [o.x, o.y, o.z, o.yaw]);
export const restore = (objects, saved) => objects.forEach((o, i) => { [o.x, o.y, o.z, o.yaw] = saved[i]; });
