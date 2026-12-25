// The little two-wheeled robot on the shelf, with its hat. Decoration only. +x is forward, y = 0 is the ground.
import * as THREE from 'three';
import { geometry } from './arm-model.js';

const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function softBox(w, h, d, s, r) {
  const n = s * 2 + 1, g = new THREE.BoxGeometry(1, 1, 1, n, n, n).toNonIndexed(), p = g.attributes.position, normal = g.attributes.normal, v = new THREE.Vector3(), half = 0.5 / n;
  r = Math.min(r, w / 2, h / 2, d / 2);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const sx = Math.sign(v.x), sy = Math.sign(v.y), sz = Math.sign(v.z);
    v.set(v.x - sx * half, v.y - sy * half, v.z - sz * half).normalize();
    p.setXYZ(i, (w / 2 - r) * sx + v.x * r, (h / 2 - r) * sy + v.y * r, (d / 2 - r) * sz + v.z * r); normal.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

export function createShelfRobot() {
  const paint = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, envMapIntensity: 0.55, roughness: 0.5, ...o });
  const object = new THREE.Group(), body = new THREE.Group(); object.add(body);
  const add = (g, m, owner = body) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; owner.add(o); return o; };
  const blue = paint(new THREE.Color().setHSL(0.58, 0.92, 0.2), { roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.24 }), dark = paint(0x10151d, { roughness: 0.62 }), cream = paint(0xe9e2d2, { roughness: 0.45 });
  const metal = paint(0xb9c0c8, { roughness: 0.28, metalness: 1 }), orange = paint(0xe2470f, { roughness: 0.32, clearcoat: 1 });
  add(softBox(2.9, 1.35, 1.9, 9, 0.55).translate(0, 1.15, 0), blue); add(softBox(2.98, 0.52, 1.98, 6, 0.2).translate(0, 0.7, 0), dark);

  // distance sensors around the nose
  const lenses = [], sockets = [];
  for (const degrees of [-80, -45, -20, 0, 20, 45, 80]) {
    const a = (degrees * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); let t = 0;
    for (let i = 0; i < 40; i++) t -= Math.hypot(Math.max(Math.abs(c * t) - 0.94, 0), Math.max(Math.abs(s * t) - 0.44, 0)) - 0.55;
    lenses.push(new THREE.SphereGeometry(0.05, 14, 10).translate(c * t, 1.08, s * t)); sockets.push(new THREE.TorusGeometry(0.066, 0.02, 8, 18).rotateY(-a + Math.PI / 2).translate(c * t, 1.08, s * t));
  }
  add(geometry.merge(lenses), paint(0x140a04, { roughness: 0.1 })); add(geometry.merge(sockets), dark);

  // eyes
  const white = paint(0xf6f3ec, { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.2 }), pupil = paint(0x050608, { roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.9 });
  pupil.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;').replace('#include <color_fragment>', `#include <color_fragment>
      vec3 b=normalize(vB); float ac=acos(clamp(b.x,-1.,1.)), az=atan(b.z,b.y);
      float fibre=.55+.25*sin(az*61.+sin(az*17.)*2.)+.2*sin(az*143.), iris=smoothstep(.80,.84,ac)*(1.-smoothstep(1.28,1.36,ac));
      diffuseColor.rgb=mix(diffuseColor.rgb, mix(vec3(.10,.035,.012),vec3(.55,.24,.07),fibre)*(1.-.5*smoothstep(1.05,1.3,ac)), iris);`);
  };
  for (const side of [-1, 1]) {
    const eye = new THREE.Group(); eye.position.set(0.85, 1.85, side * 0.5); body.add(eye); add(new THREE.SphereGeometry(0.52, 40, 28), white, eye);
    const ball = new THREE.Group(); ball.rotation.set(0, -0.18, 0.05, 'YZX'); eye.add(ball); add(new THREE.SphereGeometry(0.3, 40, 28), pupil, ball).position.x = 0.31;
    const lid = add(new THREE.SphereGeometry(0.555, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), blue, eye); lid.rotation.z = 0.62;
  }
  const antenna = new THREE.Group(); antenna.position.set(-1.05, 1.75, 0.35); body.add(antenna);
  add(new THREE.CylinderGeometry(0.035, 0.05, 1.1, 12).translate(0, 0.55, 0), metal, antenna); add(new THREE.SphereGeometry(0.17, 22, 16).translate(0, 1.15, 0), orange, antenna);

  // knitted hat
  const hat = new THREE.Group(); hat.position.set(-0.28, 1.78, 0); hat.rotation.z = 0.22; body.add(hat);
  const wool = (color, sheen) => paint(color, { roughness: 1, sheen: 1, sheenColor: new THREE.Color(...sheen), sheenRoughness: 0.5, envMapIntensity: 0.2 }), red = wool(0xb01016, [1, 0.35, 0.3]), whiteWool = wool(0xe8e4db, [1, 1, 1]);
  const knit = new THREE.SphereGeometry(0.86, 200, 70, 0, Math.PI * 2, 0, Math.PI / 2), kp = knit.attributes.position, uv = knit.attributes.uv, n = new THREE.Vector3();
  for (let i = 0; i < kp.count; i++) {
    n.fromBufferAttribute(kp, i).normalize(); const a = uv.getX(i) * 40, f = (a % 1) - 0.5, r = (1 - uv.getY(i)) * 34 + Math.abs(f) * 1.5, k = Math.sqrt(Math.max(0, 1 - (Math.abs(Math.abs(f) - 0.25) / 0.26) ** 2)) * (0.62 + 0.38 * Math.sin(r * 6.283));
    const d = 0.86 + (k * 0.045 - 0.02) * Math.min(1, (1 - n.y) * 14); kp.setXYZ(i, n.x * d, n.y * d * 1.06, n.z * d);
  }
  knit.computeVertexNormals(); add(knit, red, hat);
  const brim = new THREE.TorusGeometry(0.83, 0.19, 16, 220).rotateX(Math.PI / 2), bp = brim.attributes.position, m = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < bp.count; i++) { m.fromBufferAttribute(bp, i); const a = Math.atan2(m.z, m.x); c.set(Math.cos(a) * 0.83, 0, Math.sin(a) * 0.83); m.sub(c); m.y *= 1.25; m.multiplyScalar(0.9 + 0.17 * Math.sqrt(Math.abs(Math.sin(a * 22)))).add(c); bp.setXYZ(i, m.x, m.y, m.z); }
  brim.computeVertexNormals(); add(brim, whiteWool, hat);
  const random = seeded(3), count = 1600, tuft = new THREE.InstancedMesh(new THREE.ConeGeometry(0.02, 0.22, 4).translate(0, 0.27, 0), whiteWool, count), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), matrix = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count, a = i * 2.399963, k = Math.sqrt(1 - y * y); v.set(k * Math.cos(a) + (random() - 0.5) * 0.35, y + (random() - 0.5) * 0.35, k * Math.sin(a) + (random() - 0.5) * 0.35).normalize();
    const s = 0.85 + random() * 0.35; tuft.setMatrixAt(i, matrix.compose(new THREE.Vector3(), q.setFromUnitVectors(up, v), new THREE.Vector3(s, s, s)));
  }
  const pompom = new THREE.Group(); pompom.position.y = 1.08; pompom.add(tuft, new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), whiteWool)); hat.add(pompom);

  // wheels: treaded tyre, five-spoke rim
  const profile = [[0.4, -0.2], [0.52, -0.235], [0.66, -0.24], [0.71, -0.2], [0.725, -0.1], [0.728, 0], [0.725, 0.1], [0.71, 0.2], [0.66, 0.24], [0.52, 0.235], [0.4, 0.2]].map(([x, y]) => new THREE.Vector2(x, y));
  const tread = [new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(30), 56).rotateX(Math.PI / 2)];
  for (let i = 0; i < 18; i++) for (const y of [-1, 1]) tread.push(softBox(0.115, 0.1, 0.235, 1, 0.025).rotateY(y * 0.42).translate(0, 0.745, y * 0.122).rotateZ(((i + (y > 0 ? 0.5 : 0)) / 18) * Math.PI * 2));
  const shape = new THREE.Shape(); shape.absarc(0, 0, 0.42, 0, 6.2832);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.2832, h = new THREE.Path(); for (let j = 0; j <= 20; j++) { const t = (j / 20) * 6.2832, x = 0.255 + Math.cos(t) * 0.088, y = Math.sin(t) * (0.082 + 0.03 * Math.cos(t)); h[j ? 'lineTo' : 'moveTo'](x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)); } shape.holes.push(h); }
  const tyre = geometry.merge(tread), rim = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 28 }).translate(0, 0, -0.15), rubber = paint(0x11151b, { roughness: 0.78, envMapIntensity: 0.35 });
  for (const side of [-1, 1]) { const w = new THREE.Group(); w.position.set(-0.25, 0.78, side * 1.15); object.add(w); add(tyre, rubber, w); add(rim, cream, w); add(new THREE.CylinderGeometry(0.12, 0.14, 0.4, 20).rotateX(Math.PI / 2), orange, w); }
  add(new THREE.CylinderGeometry(0.09, 0.09, 2.2, 12).rotateX(Math.PI / 2).translate(-0.25, 0.78, 0), dark, object);
  return object;
}
