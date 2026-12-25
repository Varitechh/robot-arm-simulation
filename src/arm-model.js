// A small home-built robot arm: five motors, two equal links, two sliding fingers.
// Units: cm, radians. y is up, the table is y = 0, the base axis goes through the origin.
// The lengths match arm-core.js; pass a pose from there straight to update().
// Everything is generated in code, there are no model files.
import * as THREE from 'three';

export const SIZE = { upperArm: 20, forearm: 20, shoulderHeight: 8 };

// Shafts of the shoulder gearbox (output, second, first, motor), measured from the shoulder axis.
const GEARBOX = (() => {
  const distance = (0.056 * (12 + 60)) / 2, turn = 42 * Math.PI / 180, out = [[0, 0]];
  for (const s of [-1, 1, -1]) { const p = out.at(-1); out.push([p[0] + s * distance * Math.sin(turn), p[1] - distance * Math.cos(turn)]); }
  return out;
})();

// ---------------------------------------------------------------- geometry helpers
export const geometry = (() => {
  const V2 = THREE.Vector2;
  /** Convex outline around a list of circles [x, y, r]. */
  function hull(circles, n = 72) {
    const p = circles.flatMap(([x, y, r]) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * 2 * Math.PI), y + r * Math.sin((i / n) * 2 * Math.PI)]));
    p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const chain = (list) => { const h = []; for (const q of list) { while (h.length > 1 && cross(h.at(-2), h.at(-1), q) <= 1e-9) h.pop(); h.push(q); } h.pop(); return h; };
    return [...chain(p), ...chain([...p].reverse())];
  }
  const shapeOf = (points, holes = []) => { const s = new THREE.Shape(points.map((q) => new V2(...q))); for (const h of holes) s.holes.push(new THREE.Path(h.map((q) => new V2(...q)))); return s; };
  const circle = (x, y, r, n = 40) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * 2 * Math.PI), y + r * Math.sin((i / n) * 2 * Math.PI)]);
  /** Average normals of faces that meet at less than `angle` degrees: round parts stay round, corners stay crisp. */
  function crease(geometry, angle = 38) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry, p = g.attributes.position, n = p.count, limit = Math.cos((angle * Math.PI) / 180);
    const face = new Float32Array(n * 3), area = new Float32Array(n * 3), map = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < n; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c); const l = b.length() || 1;
      for (let k = 0; k < 3; k++) { area.set([b.x, b.y, b.z], (i + k) * 3); face.set([b.x / l, b.y / l, b.z / l], (i + k) * 3); }
    }
    const keys = [];
    for (let i = 0; i < n; i++) { const k = `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`; keys.push(k); if (map.has(k)) map.get(k).push(i); else map.set(k, [i]); }
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      let x = 0, y = 0, z = 0; const u = face[i * 3], v = face[i * 3 + 1], w = face[i * 3 + 2];
      for (const j of map.get(keys[i])) if (u * face[j * 3] + v * face[j * 3 + 1] + w * face[j * 3 + 2] > limit) { x += area[j * 3]; y += area[j * 3 + 1]; z += area[j * 3 + 2]; }
      const l = Math.hypot(x, y, z) || 1; out.set([x / l, y / l, z / l], i * 3);
    }
    g.setAttribute('normal', new THREE.BufferAttribute(out, 3)); return g;
  }
  /** Flat part from z0 to z1 with rounded edges. */
  function plate(points, z0, z1, { bevel = 0.12, holes = [], segments = 3, angle = 38 } = {}) {
    const b = Math.min(bevel, (z1 - z0) / 2 - 1e-3);
    const g = new THREE.ExtrudeGeometry(shapeOf(points, holes), { depth: z1 - z0 - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: segments, steps: 1 });
    return crease(g.translate(0, 0, z0 + b), angle);
  }
  const roundRect = (w, h, r) => hull([[-w / 2 + r, -h / 2 + r, r], [w / 2 - r, -h / 2 + r, r], [w / 2 - r, h / 2 - r, r], [-w / 2 + r, h / 2 - r, r]], 32);
  const box = (w, h, d, r = 0.2, bevel = Math.min(r, 0.15)) => plate(roundRect(w, h, r), -d / 2, d / 2, { bevel });
  const lathe = (profile, n = 72) => crease(new THREE.LatheGeometry(profile.map((q) => new V2(...q)), n), 32);
  const rod = (r, h, n = 28) => crease(new THREE.CylinderGeometry(r, r, h, n), 38);
  /** Merge geometries into one: position, normal and, when every part has it, uv. */
  function merge(list) {
    list = list.map((g) => (g.index ? g.toNonIndexed() : g)); let n = 0; for (const g of list) n += g.attributes.position.count;
    const out = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
      if (!list.every((g) => g.attributes[name])) continue;
      const a = new Float32Array(n * size); let o = 0; for (const g of list) { a.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
      out.setAttribute(name, new THREE.BufferAttribute(a, size));
    }
    return out;
  }
  const at = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
  return { hull, circle, plate, roundRect, box, lathe, rod, crease, merge, at };
})();

// ---------------------------------------------------------------- materials
const NOISE = `float hsh(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float ns(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(hsh(i),hsh(i+vec3(1,0,0)),f.x),mix(hsh(i+vec3(0,1,0)),hsh(i+vec3(1,1,0)),f.x),f.y),mix(mix(hsh(i+vec3(0,0,1)),hsh(i+vec3(1,0,1)),f.x),mix(hsh(i+vec3(0,1,1)),hsh(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
function materials(colors) {
  const patch = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vLocal;\n${NOISE}`);
  };
  const make = (props, detail = '', tint = '') => {
    const m = new THREE.MeshPhysicalMaterial(props);
    m.onBeforeCompile = (s) => {
      patch(s);
      s.fragmentShader = s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>\n${tint}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n float wear = ns(vLocal*1.7)*.6+ns(vLocal*7.)*.4; roughnessFactor = clamp(roughnessFactor*(.82+.36*wear),.03,1.);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n ${detail}`);
    };
    m.customProgramCacheKey = () => 'arm|' + detail + tint; return m;
  };
  // Fine surface detail: the gradient of a small height function tilts the normal; it fades out with distance.
  const bump = (h, k) => `{ float w=length(fwidth(vLocal)); vec2 e=vec2(.012+w,0.); float a=${h('vLocal')}; vec3 d=vec3(${h('(vLocal+e.xyy)')}-a,${h('(vLocal+e.yxy)')}-a,${h('(vLocal+e.yyx)')}-a)/e.x*${k}/(1.+w*22.); normal=normalize(normal-normalMatrix*d); }`;
  const grain = bump((q) => `ns(${q}*34.)`, '.0032'), turned = bump((q) => `ns(${q}*vec3(5.,5.,80.))`, '.0016');
  const withNormalMatrix = (m) => { const old = m.onBeforeCompile; m.onBeforeCompile = (s) => { old(s); s.fragmentShader = s.fragmentShader.replace('varying vec3 vLocal;', 'uniform mat3 normalMatrix; varying vec3 vLocal;'); }; return m; };
  return {
    shell: withNormalMatrix(make({ color: colors.shell, roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.35 }, grain)),
    accent: withNormalMatrix(make({ color: colors.accent, roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.25 }, grain)),
    dark: withNormalMatrix(make({ color: colors.dark, roughness: 0.5, metalness: 0.35 }, grain)),
    steel: withNormalMatrix(make({ color: 0xc9ccd0, roughness: 0.27, metalness: 1 }, turned)),
    brass: withNormalMatrix(make({ color: 0xf0d290, roughness: 0.24, metalness: 1 }, turned)),
    rubber: withNormalMatrix(make({ color: 0x17181a, roughness: 0.85 }, grain)),
    wood: make({ color: 0xc79a63, roughness: 0.6 }, '', 'diffuseColor.rgb *= mix(vec3(1.), vec3(.62,.52,.44), step(.5, fract(vLocal.y*3.6))*step(vLocal.y,1.1))*(.8+.36*ns(vLocal*vec3(1.2,1.,9.)));'),
    cable: make({ color: 0x202226, roughness: 0.6 }),
    signal: make({ color: 0xb5402f, roughness: 0.5 }),
    lamp: make({ color: 0x103018, emissive: 0x59ff9a, emissiveIntensity: 2.2, roughness: 0.3 }),
  };
}

// ---------------------------------------------------------------- the arm
export function createArm() {
  const { hull, circle, plate, box, lathe, rod, merge, at } = geometry, M = materials({ shell: 0xe9dfca, accent: 0xe0a021, dark: 0x2b2e33 });
  const group = () => new THREE.Group(), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const object = group(), turret = group(), upper = group(), fore = group(), hand = group(), fingers = [group(), group()];
  object.add(turret); turret.add(upper); upper.position.y = SIZE.shoulderHeight; upper.add(fore); fore.position.x = SIZE.upperArm; fore.add(hand); hand.position.x = SIZE.forearm; hand.add(...fingers);
  const parts = new Map();
  const add = (owner, material, geometry, matrix) => {
    if (!parts.has(owner)) parts.set(owner, new Map());
    const by = parts.get(owner); if (!by.has(material)) by.set(material, []);
    by.get(material).push(matrix ? geometry.clone().applyMatrix4(matrix) : geometry);
  };
  const flip = (s) => (s > 0 ? 0 : Math.PI); // turn a +z facing part to -z
  const disc = (r, z0, z1, bevel = 0.1, n = 72) => plate(circle(0, 0, r, n), z0, z1, { bevel });
  const ring = (r0, r1, z0, z1, bevel = 0.06) => plate(circle(0, 0, r1, 64), z0, z1, { bevel, holes: [circle(0, 0, r0, 48)] });
  // Socket-head screw standing on z = 0.
  const hex = Array.from({ length: 6 }, (_, i) => [0.5 * Math.cos((i * Math.PI) / 3), 0.5 * Math.sin((i * Math.PI) / 3)]);
  const screwHead = plate(circle(0, 0, 1, 28), 0, 0.75, { bevel: 0.14, holes: [hex] }), screwFloor = plate(circle(0, 0, 0.7, 20), 0, 0.3, { bevel: 0 });
  const screwAt = (owner, m, r) => { m = m.clone().scale(V(r, r, r)); add(owner, M.steel, screwHead, m); add(owner, M.dark, screwFloor, m); };
  const screw = (owner, x, y, z, r = 0.3, dir = 1) => screwAt(owner, at(x, y, z, flip(dir), 0, x * 7 + y * 3), r);

  // --- fixed base: plywood disc, rubber feet, steel ring with tick marks
  add(object, M.wood, lathe([[0, 0.25], [7.45, 0.25], [7.65, 0.35], [7.7, 0.5], [7.7, 0.95], [7.62, 1.12], [7.45, 1.2], [0, 1.2]], 96));
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; add(object, M.rubber, rod(0.8, 0.3), at(6 * Math.cos(a), 0.15, 6 * Math.sin(a))); }
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3 + 0.3; screwAt(object, at(6.45 * Math.cos(a), 1.2, 6.45 * Math.sin(a), -Math.PI / 2), 0.36); }
  add(object, M.steel, lathe([[4.2, 1.2], [5.45, 1.2], [5.5, 1.25], [5.5, 1.42], [5.42, 1.5], [4.2, 1.5]], 96));
  for (let i = 0; i < 48; i++) { const a = (i * Math.PI) / 24; add(object, M.dark, new THREE.BoxGeometry(i % 4 ? 0.22 : 0.42, 0.02, 0.05), at(5.18 * Math.cos(a), 1.505, 5.18 * Math.sin(a), 0, -a)); }

  // --- turret: dark turntable, two cheeks; the front cheek is the shoulder gearbox
  const C = GEARBOX, sh = SIZE.shoulderHeight, boxOutline = (d) => hull([[C[0][0], C[0][1] + sh, 2.35 + d], [C[1][0], C[1][1] + sh, 2.1 + d], [C[2][0], C[2][1] + sh, 2.1 + d], [C[3][0], C[3][1] + sh, 1.0 + d]]);
  const Z = { back: 1.95, floor: 2.25, rim: 4.45, top: 4.95 };
  add(turret, M.dark, lathe([[0, 1.55], [4.75, 1.55], [4.9, 1.65], [4.9, 2.1], [4.7, 2.35], [2.6, 2.6], [0, 2.6]], 96));
  add(turret, M.accent, lathe([[4.86, 1.72], [4.98, 1.74], [4.98, 1.98], [4.86, 2.0]], 96));
  add(turret, M.dark, box(3.6, 2.2, 3.7, 0.4), at(-0.2, 3.3, 0));
  add(turret, M.shell, plate(boxOutline(0.12), Z.back, Z.floor, { bevel: 0.08, holes: [circle(0, sh, 0.62)] }));
  add(turret, M.shell, plate(boxOutline(0.12), Z.floor - 0.02, Z.rim, { bevel: 0.05, holes: [boxOutline(-0.16)] }));
  add(turret, M.shell, plate(hull([[0, sh, 2.3], [-1.6, 3, 1.1], [1.6, 3, 1.1]]), -2.7, -1.95, { bevel: 0.2 }));
  add(turret, M.accent, disc(1.55, 2.65, 3.05, 0.14), at(0, sh, 0, Math.PI)); screw(turret, 0, sh, -3.02, 0.42, -1);
  for (const [x, y] of [[-1.5, 3], [1.5, 3], [0, 4.4]]) screw(turret, x, y, -2.66, 0.26, -1);
  add(turret, M.dark, box(1.5, 1.5, 1.2, 0.3), at(-3.3, 3.1, 0)); add(turret, M.lamp, rod(0.13, 0.08), at(-3.0, 3.88, 0.32));

  // --- gearbox cover, and the output shaft that carries the upper arm
  add(upper, M.steel, disc(0.52, 1.4, Z.floor + 0.3, 0.06, 40));
  const hole = [[-0.5, sh + 2.0], [2.02, sh + 0.2], [C[1][0] - 1.78, C[1][1] + sh], [C[2][0] + 1.78, C[2][1] + sh - 0.2], [C[3][0] - 0.72, C[3][1] + sh - 0.3]];
  add(turret, M.shell, plate(boxOutline(0.12), Z.rim + 0.01, Z.top, { bevel: 0.2, segments: 4 }));
  add(turret, M.accent, disc(1.5, Z.top - 0.05, Z.top + 0.3, 0.13), at(0, sh, 0)); add(turret, M.dark, ring(1.52, 1.66, Z.top - 0.05, Z.top + 0.05, 0.03), at(0, sh, 0)); screw(turret, 0, sh, Z.top + 0.28, 0.42);
  for (const [w, y] of [[0.75, 3.6], [0.55, 4.15]]) add(turret, M.dark, plate(hull([[-w, 0, 0.13], [w, 0, 0.13]], 20), Z.top - 0.04, Z.top + 0.02, { bevel: 0.01 }), at(0, sh - y, 0));
  for (const [x, y] of hole) screw(turret, x, y, Z.top - 0.03, 0.21);

  // --- upper arm: two plates with slots, brass standoffs between them
  {
    const outline = hull([[0, 0, 2.05], [20, 0, 1.7]]), slot = (a, b, r1, r2) => hull([[a, 0, r1], [b, 0, r2]], 40), spots = [[2.6, 1.15], [2.6, -1.15], [9.8, 0.98], [9.8, -0.98]];
    for (const s of [1, -1]) {
      add(upper, M.shell, plate(outline, s > 0 ? 1.2 : -1.7, s > 0 ? 1.7 : -1.2, { bevel: 0.14, holes: [slot(4.1, 8.2, 0.85, 0.82), slot(11.4, 15.6, 0.78, 0.74)] }));
      add(upper, M.accent, disc(1.28, 0, 0.42, 0.13), at(20, 0, s * 1.66, flip(s))); add(upper, M.dark, ring(1.3, 1.42, -0.02, 0.1, 0.03), at(20, 0, s * 1.68, flip(s))); screw(upper, 20, 0, s * 2.05, 0.38, s);
      for (const [x, y] of spots) screw(upper, x, y, s * 1.68, 0.24, s);
    }
    for (const [x, y] of spots) add(upper, M.brass, rod(0.24, 2.5, 6), at(x, y, 0, Math.PI / 2));
    add(upper, M.steel, rod(0.6, 3.4, 40), at(20, 0, 0, Math.PI / 2));
  }
  // --- forearm: one tapered shell with a dark inlay
  {
    add(fore, M.shell, plate(hull([[0, 0, 1.5], [4.6, 0, 1.62], [20, 0, 0.95]]), -1.0, 1.0, { bevel: 0.42, segments: 6 }));
    for (const s of [1, -1]) {
      add(fore, M.dark, plate(hull([[5.6, 0, 0.72], [15.4, 0, 0.42]]), 0, 0.06, { bevel: 0.025 }), at(0, 0, s * 0.985, flip(s)));
      for (const x of [5.6, 15.4]) screw(fore, x, 0, s * 1.03, 0.2, s);
      for (let i = 0; i < 4; i++) add(fore, M.accent, plate(hull([[8 + i * 0.75, -0.25, 0.1], [8.25 + i * 0.75, 0.25, 0.1]], 16), 0, 0.03, { bevel: 0.01 }), at(0, 0, s * 1.045, flip(s)));
    }
    add(fore, M.steel, rod(0.42, 2.9, 32), at(20, 0, 0, Math.PI / 2));
  }
  // --- hand: wrist fork, palm, a rail, two sliding fingers with ribbed rubber pads
  for (const s of [1, -1]) {
    add(hand, M.shell, plate(hull([[0, 0, 1.2], [3.2, 0.35, 1.05], [3.2, -0.35, 1.05]]), s > 0 ? 1.06 : -1.5, s > 0 ? 1.5 : -1.06, { bevel: 0.13 }));
    add(hand, M.accent, disc(0.86, 0, 0.32, 0.1), at(0, 0, s * 1.47, flip(s))); screw(hand, 0, 0, s * 1.77, 0.28, s);
    add(hand, M.steel, rod(0.2, 12.6), at(5.05, 0.62 * s, 0, Math.PI / 2)); add(hand, M.dark, box(0.9, 2.0, 0.4, 0.22), at(5.05, 0, 6.2 * s));
  }
  add(hand, M.dark, box(3.0, 2.3, 3.4, 0.45), at(3.7, 0, 0)); add(hand, M.accent, box(0.12, 1.1, 2.2, 0.05, 0.03), at(5.25, 0, 0));
  fingers.forEach((g, i) => { // drawn for the +z finger and turned over for the other one; the gripping face is z = 0
    const f = (m) => at(0, 0, 0, i ? Math.PI : 0).multiply(m), flat = f(at(0, 0, 0, Math.PI / 2)); // outline y becomes z
    add(g, M.dark, box(1.5, 2.1, 1.0, 0.3), f(at(5.05, 0, 0.95)));
    add(g, M.shell, plate(hull([[5.2, 0.98, 0.42], [9.2, 0.98, 0.5]], 32), -0.85, 0.85, { bevel: 0.16 }), flat);
    add(g, M.shell, plate(hull([[7.4, 0.86, 0.42], [12.55, 0.62, 0.24]], 32), -0.95, 0.95, { bevel: 0.14 }), flat);
    add(g, M.rubber, box(5.0, 1.75, 0.34, 0.3, 0.1), f(at(10.4, 0, 0.23)));
    for (let k = 0; k < 9; k++) add(g, M.rubber, box(0.2, 1.6, 0.14, 0.07, 0.05), f(at(8.3 + k * 0.52, 0, 0.07)));
    screw(g, 5.05, 0, i ? -1.44 : 1.44, 0.3, i ? -1 : 1);
  });

  // --- merge everything by group and material
  for (const [owner, by] of parts) for (const [material, list] of by) {
    const m = new THREE.Mesh(merge(list), material); m.castShadow = m.receiveShadow = true; owner.add(m);
  }
  // --- cables: tubes that follow the joints
  const cable = (radius, material) => {
    const N = 64, R = 8, g = new THREE.BufferGeometry(), p = new Float32Array((N + 1) * (R + 1) * 3), n = new Float32Array(p.length), ix = [];
    for (let i = 0; i <= N; i++) for (let j = 0; j <= R; j++) if (i < N && j < R) { const a = i * (R + 1) + j, b = a + R + 1; ix.push(a, a + 1, b, a + 1, b + 1, b); }
    g.setIndex(ix); for (const [k, v, q] of [['position', p, 3], ['normal', n, 3]]) g.setAttribute(k, new THREE.BufferAttribute(v, q));
    const mesh = new THREE.Mesh(g, material); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; turret.add(mesh);
    const d = V(), a = V(), b = V(), c = V(), z = V(0, 0, 1);
    return (points) => {
      const e = new THREE.CatmullRomCurve3(points, false, 'centripetal');
      for (let i = 0; i <= N; i++) {
        e.getPoint(i / N, c); e.getTangent(i / N, d); a.crossVectors(z, d).normalize(); b.crossVectors(d, a);
        for (let j = 0; j <= R; j++) { const w = (j / R) * 2 * Math.PI, u = Math.cos(w), v = Math.sin(w), k = (i * (R + 1) + j) * 3; for (let q = 0; q < 3; q++) { const t = a.getComponent(q) * u + b.getComponent(q) * v; n[k + q] = t; p[k + q] = c.getComponent(q) + t * radius; } }
      }
      g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
    };
  };
  const cables = [[cable(0.2, M.cable), -0.2, 0], [cable(0.12, M.signal), 0.2, 0.1]];

  // ---------------------------------------------------------------- update
  let last = null;
  /** pose: { base, shoulder, elbow, wrist, fingers } from arm-core.js. */
  function update(pose) {
    const { base = 0, shoulder, elbow, wrist = elbow - shoulder, fingers: gap = 4.5 } = pose;
    turret.rotation.y = base; upper.rotation.z = shoulder; fore.rotation.z = -elbow; hand.rotation.z = wrist; fingers[0].position.z = gap; fingers[1].position.z = -gap;
    const key = `${shoulder}|${elbow}|${wrist}`; if (key === last) return; last = key;
    const on = (o, a, x, y, z) => V(o[0] + x * Math.cos(a) - y * Math.sin(a), o[1] + x * Math.sin(a) + y * Math.cos(a), z);
    const f = shoulder - elbow, S = [0, sh], E = [20 * Math.cos(shoulder), sh + 20 * Math.sin(shoulder)], W = [E[0] + 20 * Math.cos(f), E[1] + 20 * Math.sin(f)], mid = (shoulder + f) / 2 + Math.PI / 2;
    for (const [draw, z, lift] of cables) draw([V(-3.5, 3.2, z), V(-4.6, 4.0, z), V(-4.1, 7.2, z), on(S, shoulder, 3.2, 1.9 + lift, z), on(S, shoulder, 9.8, 1.5 + lift, z), on(S, shoulder, 15.5, 1.85 + lift, z), V(E[0] + (3.0 + lift) * Math.cos(mid), E[1] + (3.0 + lift) * Math.sin(mid), z), on(E, f, 4.6, 1.95 + lift, z), on(E, f, 11, 1.55 + lift, z), on(E, f, 16.5, 1.6 + lift, z), on(W, f + wrist / 2, 0.6, 2.1 + lift, z), on(W, f + wrist, 3.4, 1.1, z)]);
  }
  update({ base: 0, shoulder: 0.93, elbow: 1.85 });
  return { object, update, turret, upper, fore, hand };
}
