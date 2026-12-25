// Orbit camera that stays inside the room: above the desk, in front of the walls, out of the things on the desk.
import * as THREE from 'three';
import { outlineDistance } from './world.js';

const HOME = { yaw: 0.5, pitch: 0.31, distance: 98 }, TARGET = new THREE.Vector3(14, 10.5, 0);
const YAW = [-0.85, 1.6], PITCH = [0.03, 1.32], DISTANCE = [40, 150], FOV = 34, KEEP = 5; // KEEP: gap to everything, cm
const WALLS = { x: -86, z: -66 }, SHELF = { x0: -22, x1: 102, y0: 26, z: -52 };
const clamp = (x, [a, b]) => Math.min(b, Math.max(a, x));

export function createCamera(objects, still = false) {
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 900), goal = { ...HOME }, now = { ...HOME }, at = new THREE.Vector3(); let changed = true;
  if (!still) Object.assign(now, { yaw: HOME.yaw + 0.22, distance: HOME.distance + 14 }); // short move into place at the start
  const place = (yaw, pitch, d) => at.set(TARGET.x + d * Math.sin(yaw) * Math.cos(pitch), TARGET.y + d * Math.sin(pitch), TARGET.z + d * Math.cos(yaw) * Math.cos(pitch));
  const free = (p) => p.y > 4 && p.x > WALLS.x && p.z > WALLS.z && !(p.z < SHELF.z && p.y > SHELF.y0 && p.x > SHELF.x0 && p.x < SHELF.x1) && Math.hypot(p.x - 6, p.z + 20) + Math.max(0, 55 - p.y) > 15
    && !objects.some((o) => p.y < o.y + o.h + KEEP && outlineDistance(p.x, p.z, o).distance < KEEP);
  return {
    camera, get changed() { return changed; },
    turn(dx, dy) { goal.yaw = clamp(goal.yaw - dx, YAW); goal.pitch = clamp(goal.pitch + dy, PITCH); },
    zoom(k) { goal.distance = clamp(goal.distance * k, DISTANCE); },
    home() { Object.assign(goal, HOME); },
    /** Free part of the window that the interface does not cover, in css pixels. */
    frame(width, height, area) {
      const focal = (area.height / 2 / Math.tan((FOV * Math.PI) / 360)) * Math.min(1, area.width / area.height / 1.08);
      camera.fov = (Math.atan(height / 2 / focal) * 360) / Math.PI; camera.aspect = width / height;
      camera.setViewOffset(width, height, width / 2 - (area.left + area.width / 2), height / 2 - (area.top + area.height / 2), width, height); changed = true;
    },
    update(dt) {
      const k = still ? 1 : 1 - Math.exp(-dt * 11); let left = 0; for (const n of ['yaw', 'pitch', 'distance']) { const d = goal[n] - now[n], small = n === 'distance' ? 0.01 : 0.0002; left = Math.max(left, Math.abs(d) / small); now[n] = Math.abs(d) < small ? goal[n] : now[n] + d * k; }
      let d = now.distance; while (d > DISTANCE[0] * 0.8 && !free(place(now.yaw, now.pitch, d))) d -= 0.5; // come closer instead of entering something
      place(now.yaw, now.pitch, d); const moved = !camera.position.equals(at); camera.position.copy(at); camera.lookAt(TARGET); camera.updateMatrixWorld();
      const result = moved || changed; changed = false; return result;
    },
  };
}
