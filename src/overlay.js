// Lines that explain: blue ring = where the hand goes and which joint turns, orange = the hand's path and what is out of reach.
import * as THREE from 'three';
import { REACH } from './planner.js';

const BLUE = [0.12, 0.4, 1.25], ORANGE = [1.7, 0.6, 0.11], TRAIL_TIME = 0.9, POINTS = 72;

function ribbon(color, width) { // band that always faces the camera and fades towards its old end
  const p = new Float32Array(POINTS * 6), side = new Float32Array(POINTS * 4), index = [], g = new THREE.BufferGeometry(); for (let i = 0; i < POINTS - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.BufferAttribute(side, 2)); g.setIndex(index);
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uColor: { value: new THREE.Color(...color) } }, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 v; uniform vec3 uColor; void main(){ float a=smoothstep(0.,.6,1.-abs(v.y))*pow(1.-v.x,1.2); if(a<.01) discard; gl_FragColor=vec4(uColor,a); }' });
  const mesh = new THREE.Mesh(g, m), d = new THREE.Vector3(), e = new THREE.Vector3(); mesh.frustumCulled = false; mesh.renderOrder = 10; mesh.visible = false;
  return { mesh, draw(list, eye) { // list: [{ v: Vector3, age 0..1 }], newest first
    const n = Math.min(list.length, POINTS); mesh.visible = n > 2; if (!mesh.visible) return;
    for (let i = 0; i < n; i++) {
      const q = list[i].v; d.copy(list[Math.min(n - 1, i + 1)].v).sub(list[Math.max(0, i - 1)].v); e.copy(eye).sub(q); d.cross(e).normalize().multiplyScalar(width / 2);
      p.set([q.x + d.x, q.y + d.y, q.z + d.z, q.x - d.x, q.y - d.y, q.z - d.z], i * 6); side.set([list[i].age, 1, list[i].age, -1], i * 4);
    }
    g.setDrawRange(0, (n - 1) * 6); g.attributes.position.needsUpdate = g.attributes.uv.needsUpdate = true;
  } };
}

export function createOverlay(arm) {
  const object = new THREE.Group(), glow = (color, extra) => new THREE.MeshBasicMaterial({ color: new THREE.Color(...color), transparent: true, opacity: 0.95, side: THREE.DoubleSide, ...extra });
  const down = (g) => g.rotateX(-Math.PI / 2), blue = glow(BLUE), orange = glow(ORANGE), add = (g, m, owner = object) => { const q = new THREE.Mesh(g, m); q.visible = false; q.renderOrder = 4; owner.add(q); return q; };
  const marker = add(down(new THREE.RingGeometry(3.95, 4.3, 72)), blue), dot = add(down(new THREE.CircleGeometry(0.45, 24)), blue);
  // Edge of the area the hand can reach, as a dashed circle on the desk.
  const dashes = []; for (let i = 0; i < 72; i++) for (const r of [REACH.max, REACH.min]) if (r > 30 || i % 2) dashes.push(...down(new THREE.RingGeometry(r, r + 0.32, 6, 1, (i / 72) * 2 * Math.PI, 0.052)).toNonIndexed().attributes.position.array);
  const limit = add(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(dashes, 3)), orange); limit.position.y = 0.1;
  const trail = ribbon([2.6, 0.95, 0.16], 0.6); object.add(trail.mesh);

  // Open ring with an arrow head around a joint, visible while its slider is used.
  const onTop = glow(BLUE, { depthTest: false }), ring = (owner, r) => { const g = new THREE.Group(), arc = 5.1, head = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.3, 20), onTop); head.position.set(r * Math.cos(arc), r * Math.sin(arc), 0); head.rotation.z = arc; g.add(new THREE.Mesh(new THREE.TorusGeometry(r, 0.15, 10, 80, arc), onTop), head); g.traverse((o) => (o.renderOrder = 12)); g.visible = false; owner.add(g); return g; };
  const rings = { base: ring(arm.turret, 8.6), shoulder: ring(arm.upper, 4), elbow: ring(arm.fore, 3.2) }; rings.base.rotation.x = -Math.PI / 2; rings.base.position.y = 0.6;
  const path = []; let clock = 0, shown = '';
  return { object,
    joint(name) { for (const k in rings) rings[k].visible = k === name; },
    /** tip: hand position, moving: the hand is on its way. Returns true while lines still change. */
    update(dt, { aimed, tip, moving, eye, height = 0 }) {
      const key = aimed ? `${aimed.x}|${aimed.z}|${aimed.problem}|${height}` : ''; const changed = key !== shown; shown = key;
      const bad = !!aimed?.problem; for (const q of [marker, dot]) { q.visible = !!aimed; q.material = bad ? orange : blue; if (aimed) q.position.set(aimed.x, height + 0.12, aimed.z); } limit.visible = aimed?.problem === 'far' || aimed?.problem === 'near';
      clock += dt; const last = path[0]; if (moving && (!last || Math.hypot(last.v.x - tip[0], last.v.y - tip[1], last.v.z - tip[2]) > 0.25)) path.unshift({ v: new THREE.Vector3(...tip), t: clock });
      while (path.length && clock - path.at(-1).t > TRAIL_TIME) path.pop(); if (path.length > POINTS) path.length = POINTS;
      const had = trail.mesh.visible; for (const q of path) q.age = Math.min(1, (clock - q.t) / TRAIL_TIME); trail.draw(path, eye); return changed || had || trail.mesh.visible;
    },
    clear() { path.length = 0; },
  };
}
