// The workshop: wooden desk that can get wet, cutting mat, tool board, shelf, window at night, hanging lamp.
// Units cm; the desk top is y = 0 and its front edge z = 46. The camera usually looks from +x +z.
import * as THREE from 'three';
import { geometry } from './arm-model.js';
import { createShelfRobot } from './shelf-robot.js';

const { hull, circle, plate, box, lathe, rod, merge, at } = geometry;
const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const NOISE = `float hh(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
 float gn(vec2 x){ vec2 i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y); }
 float f4(vec2 p){ float a=0.,k=.5; for(int i=0;i<4;i++){ a+=k*gn(p); p=p*2.03+7.1; k*=.5; } return a; }`;
const MAT = { x: 33, z: -3, w: 34, h: 22 };
export const LAMP = new THREE.Vector3(6, 58, -20);
const PUDDLE = 38; // side of the area a spill can cover

const texture = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
/** The plan, drawn in pencil: arm, glass, arrow. */
function planTexture() {
  const c = canvas(1024, 720), g = c.getContext('2d'), r = seeded(9); g.fillStyle = '#f3efe4'; g.fillRect(0, 0, 1024, 720);
  g.strokeStyle = 'rgba(90,130,170,.28)'; g.lineWidth = 2; for (let i = 1; i < 25; i++) { g.beginPath(); g.moveTo(i * 41, 0); g.lineTo(i * 41, 720); g.stroke(); if (i < 18) { g.beginPath(); g.moveTo(0, i * 41); g.lineTo(1024, i * 41); g.stroke(); } }
  const draw = (P, w = 7) => { for (let k = 0; k < 2; k++) { g.strokeStyle = `rgba(38,40,48,${0.85 - k * 0.3})`; g.lineWidth = w - k * 3; g.lineCap = g.lineJoin = 'round'; g.beginPath(); P.forEach(([x, y], i) => { const a = x + (r() - 0.5) * 5, b = y + (r() - 0.5) * 5; if (i) g.lineTo(a, b); else g.moveTo(a, b); }); g.stroke(); } };
  const ring = (x, y, R) => draw(Array.from({ length: 26 }, (_, i) => [x + R * Math.cos(i * 0.26), y + R * Math.sin(i * 0.26)]), 6);
  draw([[120, 600], [300, 600]]); draw([[210, 600], [210, 500]]); ring(210, 480, 24); draw([[222, 458], [350, 250]], 9); ring(362, 232, 22); draw([[380, 246], [560, 400]], 9); ring(574, 414, 18); draw([[592, 414], [660, 414]], 8); draw([[660, 380], [660, 448]]); draw([[660, 380], [735, 380]]); draw([[660, 448], [735, 448]]);
  draw([[790, 350], [800, 600], [890, 600], [900, 350]]); draw([[794, 410], [820, 402], [846, 414], [872, 402], [897, 410]], 5); draw([[640, 600], [960, 600]], 5);
  draw([[640, 300], [700, 250], [770, 262]], 6); draw([[748, 240], [772, 262], [742, 282]], 6);
  g.fillStyle = 'rgba(38,40,48,.9)'; g.font = '600 74px "Segoe Print","Ink Free",cursive'; g.translate(70, 120); g.rotate(-0.03); g.fillText('plan: get water', 0, 0);
  // dried water: faded ink and brown-edged rings
  g.resetTransform();
  for (const [x, y, R, k, strength] of [[600, 400, 300, 1.3, 0.38], [400, 520, 190, 4.1, 0.28], [860, 180, 70, 2.2, 0.25]]) {
    const outline = new Path2D(); for (let i = 0; i <= 90; i++) { const w = (i / 90) * 2 * Math.PI, q = R * (1 + 0.1 * Math.sin(w * 3 + k) + 0.06 * Math.sin(w * 7 + k * 2) + 0.025 * Math.sin(w * 17 + k)); outline[i ? 'lineTo' : 'moveTo'](x + q * Math.cos(w), y + q * 0.86 * Math.sin(w)); }
    g.fillStyle = `rgba(214,190,146,${strength})`; g.fill(outline); g.save(); g.clip(outline); for (const [w, o] of [[46, 0.08], [24, 0.14], [9, 0.34]]) { g.lineWidth = w; g.strokeStyle = `rgba(128,88,42,${o})`; g.stroke(outline); } g.restore();
  }
  return texture(c);
}
/** Name in marker pen on paper tape. */
function tapeTexture() {
  const c = canvas(1024, 192), g = c.getContext('2d'), r = seeded(4); g.fillStyle = '#e4d6ae'; g.fillRect(0, 0, 1024, 192); for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${r() > 0.5 ? '255,250,225' : '150,125,80'},.07)`; g.fillRect(0, r() * 192, 1024, 1 + r() * 2); }
  g.fillStyle = '#23262c'; g.font = '600 92px "Segoe Print","Ink Free",cursive'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Emir Var | Varitech', 512, 98, 940); return texture(c);
}
/** The V logo sticker (64 units drawn on 512 pixels). */
function logoTexture() {
  const c = canvas(512, 512), g = c.getContext('2d'); g.scale(8, 8); g.fillStyle = '#0B0C0B'; g.beginPath(); g.roundRect(0, 0, 64, 64, 14); g.fill();
  g.translate(32, 33.5); g.scale(0.0382, 0.0382); g.translate(-1000, -562.5);
  const P = '#EFEDE7', G = '#A9AAA8', K = '#7F817E';
  for (const [pts, color] of [
    [[[411, 108], [705, 108], [760, 330], [746, 418]], P], [[[705, 108], [980, 634], [746, 418]], G],
    [[[420, 175], [760, 489], [790, 690], [818, 934]], P], [[[760, 489], [972, 685], [818, 934]], G],
    [[[1295, 108], [1589, 108], [1240, 430], [1240, 330]], P], [[[1295, 108], [1018, 634], [1240, 430]], G],
    [[[1580, 175], [1222, 505], [1160, 730], [1136, 1017]], P], [[[1008, 703], [1090, 800], [1136, 1017], [863, 1017], [840, 974]], P],
    [[[1008, 703], [1222, 505], [1136, 1017]], K],
  ]) { g.fillStyle = color; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); }
  return texture(c);
}
/** Black line on light card, for the line-following robot. */
function trackTexture() {
  const c = canvas(1024, 566), g = c.getContext('2d'); g.fillStyle = '#ded8c8'; g.fillRect(0, 0, 1024, 566); g.strokeStyle = '#15161a'; g.lineWidth = 50; g.beginPath(); g.moveTo(-20, 300); g.bezierCurveTo(420, 330, 560, 330, 700, 210); g.bezierCurveTo(800, 120, 900, 150, 1060, 190); g.stroke(); return texture(c);
}
/** Shape of a spill: 1 in the middle, 0 at the edge, wavy outline. */
function puddleTexture() {
  const n = 192, data = new Uint16Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1, y = (j / (n - 1)) * 2 - 1, a = Math.atan2(y, x), wave = 1 + 0.13 * Math.sin(a * 2 + 0.7) + 0.09 * Math.sin(a * 3 + 2.1) + 0.05 * Math.sin(a * 5 + 4) + 0.025 * Math.sin(a * 9 + 1);
    data[j * n + i] = THREE.DataUtils.toHalfFloat(Math.max(0, 1 - Math.hypot(x, y) * 1.28 * wave));
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

const cloth = (o) => new THREE.MeshPhysicalMaterial({ roughness: 0.6, ...o });
/** Gives a material's fragment shader the noise functions and a position vP (world, or local to the mesh). */
function withPosition(s, extra = '', local = false) {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvP=${local ? 'position' : '(modelMatrix*vec4(position,1.)).xyz'};`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vP; ${NOISE} ${extra}`);
}
/** Collects parts and turns them into one mesh per material: few draw calls, also in the shadow passes. */
function collector(owner) {
  const parts = new Map();
  return {
    add(g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shadow = true) { const k = shadow ? 'on' : 'off'; if (!parts.has(m)) parts.set(m, { on: [], off: [] }); parts.get(m)[k].push(g.clone().applyMatrix4(at(x, y, z, rx, ry, rz))); },
    build() { for (const [m, lists] of parts) for (const k of ['on', 'off']) if (lists[k].length) { const q = new THREE.Mesh(merge(lists[k]), m); q.castShadow = k === 'on'; q.receiveShadow = true; owner.add(q); } },
  };
}

function deskMaterial(wet) {
  const m = cloth({ roughness: 0.5, clearcoat: 0.12, clearcoatRoughness: 0.45 }), s1 = (x) => x.toFixed(3);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, wet);
    withPosition(s, `uniform sampler2D uPuddle; uniform vec3 uSpill;
      float waterAt(vec2 p){ vec2 u=(p-uSpill.xy)/${s1(PUDDLE)}+.5; if(uSpill.z<=0.||min(u.x,u.y)<0.||max(u.x,u.y)>1.) return 0.; return smoothstep(0.,.07,texture2D(uPuddle,u).r-(1.-uSpill.z)); }
      float fine(vec2 q, float w){ return mix(gn(q),.5,smoothstep(.35,1.1,w)); } // grain finer than a pixel fades out
      vec4 wood(vec2 p){ float w=11.3, id=floor(p.y/w), v=fract(p.y/w), px=length(fwidth(p)); vec2 q=vec2(p.x+hh(vec2(id,3.))*300., p.y+id*17.);
        float wave=f4(vec2(q.x*.018,q.y*.16)), ring=fract(q.y*.42+wave*7.+f4(q*vec2(.03,.3))*2.6), grain=smoothstep(.0,.55,ring)*smoothstep(1.,.75,ring), fibre=fine(q*vec2(.9,26.),px*26.)*.6+fine(q*vec2(2.6,60.),px*60.)*.4;
        vec3 c=mix(vec3(.42,.285,.16),vec3(.19,.115,.062),grain*.62+fibre*.22); c*=.80+.36*hh(vec2(id,8.)); c*=.86+.28*f4(p*.045);
        float thin=fwidth(p.y)/w, side=.012+thin, gap=1.-(1.-smoothstep(.0,side,v)*smoothstep(1.,1.-side,v))*(.012+thin*.25)/side; // thin lines get wider and paler with distance, so they never break up into dots
        c*=mix(.22,1.,gap); return vec4(c, grain*.03+fibre*.05+(1.-gap)*.5); }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float top=step(-.02,vP.y); vec2 e=vec2(.13,0.); float water=waterAt(vP.xz)*top; vec2 sg=top*vec2(waterAt(vP.xz+e)-waterAt(vP.xz-e),waterAt(vP.xz+e.yx)-waterAt(vP.xz-e.yx))/(2.*e.x);
        vec2 pw=vP.xz-sg*.16; vec4 plank=wood(vP.y<-.3?vec2(pw.x,pw.y+vP.y*1.3):pw); vec3 col=plank.rgb;
        vec2 aq=pw-vec2(${s1(MAT.x)},${s1(MAT.z)}), ad=vec2(${s1(MAT.w / 2)},${s1(MAT.h / 2)})-abs(aq); float edge=min(ad.x,ad.y), mat=smoothstep(0.,.05,edge)*top;
        col*=1.-.5*top*(1.-smoothstep(0.,.5,-edge))*(1.-mat);
        { vec2 g=abs(fract(aq/2.-.5)-.5)*2.; vec2 px=fwidth(aq), one=(1.-smoothstep(vec2(.02),.075+px*.7,g))*.075/(.075+px*.4); float ep=max(px.x,px.y), line=max(one.x,one.y), inside=smoothstep(.95,1.,edge); vec3 mc=vec3(.022,.046,.052)*(.85+.3*gn(pw*3.)); mc=mix(mc,vec3(.17,.24,.24),line*inside*.42); mc=mix(mc,vec3(.22,.30,.30),(1.-smoothstep(.0,.06+ep,abs(edge-1.)))*.7*.06/(.06+ep*.4)); col=mix(col,mc,mat); }
        col*=mix(1.,.42,water); diffuseColor.rgb=col;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor=mix(mix(.42+.2*gn(vP.xz*.35)+plank.a*.6,.62,mat),.035,smoothstep(.05,.4,water));')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n { vec2 g=-sg*.30; g+=(1.-water)*(1.-mat)*top*vec2(0.,gn(vP.xz*vec2(1.,22.))-.5)*.05; normal=normalize(normal+(viewMatrix*vec4(g.x,0.,g.y,0.)).xyz); }');
  };
  return m;
}

/** Returns { object, movable: Map id -> Group, spill(x, z, amount) }. Movable ids and places: desk-objects.js. */
export function createWorkshop(deskObjects) {
  const object = new THREE.Group(), r = seeded(21), room = collector(object), add = room.add, wet = { uPuddle: { value: puddleTexture() }, uSpill: { value: new THREE.Vector3() } };
  add(box(170, 4, 92, 0.6, 0.35), deskMaterial(wet), 10, -2, 0);
  const dark = cloth({ color: 0x2a2d32, roughness: 0.45, metalness: 0.3 }), steel = cloth({ color: 0xb9bdc2, roughness: 0.32, metalness: 1 }), red = cloth({ color: 0xa8372a, roughness: 0.45, clearcoat: 0.3 }), blue = cloth({ color: 0x2c5f8a, roughness: 0.45, clearcoat: 0.3 }), yellow = cloth({ color: 0xd99a25, roughness: 0.5 }), wood = cloth({ color: 0x9c6b3c, roughness: 0.65 }), brass = cloth({ color: 0xcf9a45, roughness: 0.3, metalness: 1 });
  for (const x of [-60, 80]) add(box(6, 70, 6, 0.5), dark, x, -39, -30);

  // --- walls and floor
  const wall = cloth({ color: 0x56636e, roughness: 0.95 }); wall.onBeforeCompile = (s) => { withPosition(s); s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb*=.8+.4*f4(vec2(vP.x+vP.z,vP.y)*.05);'); };
  add(new THREE.PlaneGeometry(1100, 320), wall, 350, 70, -74, 0, 0, 0, false); add(new THREE.PlaneGeometry(1100, 320), wall, -92, 70, 400, 0, Math.PI / 2, 0, false); add(new THREE.PlaneGeometry(1800, 1800), cloth({ color: 0x2a211b, roughness: 0.8 }), 0, -75, 0, -Math.PI / 2, 0, 0, false);

  // --- tool board on the left wall
  const board = cloth({ color: 0xa08c74, roughness: 0.75 }); board.onBeforeCompile = (s) => { withPosition(s, '', true); s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n vec2 q=(fract(vP.xy/3.2)-.5)*3.2; diffuseColor.rgb*=mix(.12,1.,smoothstep(.34,.46,length(q)));'); };
  const tools = new THREE.Group(), T = collector(tools), hang = (g, m, x, y, z = 1.4) => T.add(g, m, x, y, z); tools.position.set(-90.5, 40, -16); tools.rotation.y = Math.PI / 2; object.add(tools);
  hang(box(104, 52, 1.4, 0.8), board, 0, 0, 0);
  hang(plate(hull([[0, 0, 0.9], [0, 17, 0.75]]), -0.8, 0.8), wood, -38, -14); hang(plate(hull([[-4, 0, 1.2], [3, 0, 1.6]]), -1.4, 1.4), steel, -38, 5); // hammer
  for (const [x, l] of [[-24, 20], [-16, 17], [-8.5, 14]]) { hang(plate(hull([[0, 0, 0.9], [0, l, 0.9]]), -0.35, 0.35, { bevel: 0.15 }), steel, x, -l / 2); hang(plate(circle(0, 0, 2.1), -0.5, 0.5, { bevel: 0.2, holes: [circle(0, 0, 1.15)] }), steel, x, l / 2 + 1); hang(plate(hull([[-1.1, 0, 1], [1.1, 0, 1]]), -0.5, 0.5, { bevel: 0.2 }), steel, x, -l / 2 - 0.6); } // spanners
  for (const [x, m] of [[2, red], [9, blue], [16, red], [23, yellow]]) { hang(plate(hull([[0, 0, 1.15], [0, 7, 0.85]]), -0.9, 0.9, { bevel: 0.4 }), m, x, 4); hang(rod(0.35, 13), steel, x, -4); } // screwdrivers
  for (const s of [1, -1]) { hang(plate(hull([[0, 0, 1], [s * 3.2, -13, 0.8]]), -0.6, 0.6, { bevel: 0.3 }), red, 28, 2); hang(plate(hull([[s * 0.3, 1, 1], [s * 0.6, 7, 0.5]]), -0.6, 0.6), steel, 28, 2); } // pliers
  T.build();
  const sheet = (w, h, map, curl, x, y, z, turn, color) => { // slightly curled paper or tape
    const g = new THREE.PlaneGeometry(w, h, 24, 12), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = (p.getX(i) / w) * 2, v = (p.getY(i) / h) * 2; p.setZ(i, curl * (0.5 * (1 - v) * u * u + 0.25 * Math.max(0, -v - 0.4) + 0.12 * Math.sin(u * 5 + v * 3))); } g.computeVertexNormals();
    const q = new THREE.Mesh(g, cloth({ map, roughness: 0.85, side: THREE.DoubleSide })); if (color) q.material.color.set(color); q.castShadow = q.receiveShadow = true; q.position.set(x, y, z); q.rotation.z = turn; tools.add(q);
  };
  sheet(17.6, 12.4, planTexture(), 0.8, 42.2, -5.5, 0.85, 0.035); sheet(4.2, 1.7, null, 0.05, 34.6, 0.4, 1.05, 0.7, 0x9fb7c4); sheet(4.2, 1.7, null, 0.05, 49.6, 1, 1.05, -0.75, 0x9fb7c4); sheet(15.5, 2.9, tapeTexture(), 0.12, 42.4, -16.6, 0.84, -0.03);

  // --- shelves on the back wall
  const shelf = cloth({ color: 0x7a5231, roughness: 0.6 }); add(box(120, 2.2, 17, 0.3), shelf, 40, 31, -65); add(box(120, 2.2, 17, 0.3), shelf, 40, 62, -65);
  for (const [x, w, h, m] of [[-12, 13, 15, yellow], [4, 16, 10, blue], [68, 20, 13, red], [88, 12, 17, yellow]]) add(box(w, h, 12, 0.5), m, x, 32.2 + h / 2, -65, 0, (r() - 0.5) * 0.2);
  const robot = createShelfRobot(); robot.scale.setScalar(4.2); robot.position.set(20, 32.2, -62.5); robot.rotation.y = -0.75; object.add(robot);
  const jarGlass = cloth({ color: 0xbfd6d8, roughness: 0.08, transparent: true, opacity: 0.28, depthWrite: false }), lid = cloth({ color: 0x8b8f94, roughness: 0.35, metalness: 1 });
  const jar = (to, x, y, z, m, b = 1) => {
    to(lathe([[0, 0.1], [3.3 * b, 0.1], [3.6 * b, 0.5], [3.6 * b, 7.4 * b], [3.2 * b, 8.1 * b]], 48), jarGlass, x, y, z, 0, 0, 0, false); to(rod(3.35 * b, 1.3, 40), lid, x, y + 8.6 * b, z); const screws = [];
    for (let i = 0; i < 90; i++) { const a = r() * 6.283, q = Math.sqrt(r()) * 2.8 * b, e = at(q * Math.cos(a), 0.9 + r() * 4.4 * b, q * Math.sin(a), r() * 3, r() * 3, r() * 3); screws.push(rod(0.2, 1.5, 8).applyMatrix4(e), rod(0.4, 0.3, 8).translate(0, 0.75, 0).applyMatrix4(e)); }
    to(merge(screws), m, x, y, z);
  };
  jar(add, 40, 32.2, -65, steel); jar(add, 50, 32.2, -65, brass);

  // --- things on the desk, each in its own group so the arm can push it
  const movable = new Map(), at0 = new Map(deskObjects.map((o) => [o.id, o]));
  const thing = (id, make) => { const g = new THREE.Group(), c = collector(g), o = at0.get(id); make(c.add, g); c.build(); g.position.set(o.x, 0, o.z); g.rotation.y = o.yaw; object.add(g); movable.set(id, g); };
  thing('jarBrass', (put) => jar(put, 0, 0, 0, brass, 0.95)); thing('jarSteel', (put) => jar(put, 0, 0, 0, steel, 0.8));
  thing('spool', (put) => {
    const holes = [circle(0, 0, 2.4), ...Array.from({ length: 6 }, (_, k) => circle(5.6 * Math.cos((k * Math.PI) / 3), 5.6 * Math.sin((k * Math.PI) / 3), 1.7, 28))];
    for (const s of [1, -1]) put(plate(circle(0, 0, 9.6, 80), -0.3, 0.3, { bevel: 0.12, holes }), dark, 0, 9.6, s * 3);
    put(merge(Array.from({ length: 26 }, (_, k) => new THREE.TorusGeometry(7.9, 0.13, 6, 90).translate(0, 0, -2.6 + k * 0.208))), cloth({ color: 0x2f8f83, roughness: 0.35 }), 0, 9.6, 0); put(new THREE.CylinderGeometry(7.85, 7.85, 5.3, 80).rotateX(Math.PI / 2), cloth({ color: 0x26776d, roughness: 0.5 }), 0, 9.6, 0);
  });
  thing('books', (put) => { const yaw = at0.get('books').yaw; for (const [y, m, a, w, k] of [[1.2, blue, 0.42, 25, 2.4], [3.6, red, 0.22, 23, 2.4], [5.65, wood, 0.5, 21, 1.7]]) put(box(w, k, 17, 0.25), m, 0, y, 0, 0, a - yaw); });
  thing('pencils', (put) => {
    put(lathe([[0, 0.1], [3.6, 0.1], [3.8, 0.4], [3.8, 9.6], [3.6, 9.8], [3.4, 9.6], [3.4, 0.8], [0, 0.8]], 64), cloth({ color: 0x33525c, roughness: 0.35, clearcoat: 0.6 }));
    for (const [a, b, m] of [[0.2, 0.1, yellow], [-0.18, 0.16, red], [0.05, -0.22, wood], [0.25, -0.12, dark]]) put(rod(0.42, 17, 6), m, a * 8, 9, b * 8, b, 0, -a);
  });
  thing('screwdriver', (put) => { put(lathe([[0, -5], [0.9, -5], [1.15, -4.6], [1.1, 0], [1.2, 3], [0.8, 4.4], [0, 4.6]], 32).rotateZ(Math.PI / 2), yellow, 5.1, 1.15, 0); put(rod(0.3, 11).rotateZ(Math.PI / 2), steel, -4.5, 1.15, 0); });
  for (let i = 0; i < 4; i++) thing('nut' + i, (put) => put(plate(Array.from({ length: 6 }, (_, k) => [0.95 * Math.cos((k * Math.PI) / 3), 0.95 * Math.sin((k * Math.PI) / 3)]), 0, 0.75, { bevel: 0.1, holes: [circle(0, 0, 0.5, 24)] }), i === 1 || i === 2 ? brass : steel, 0, 0, 0, -Math.PI / 2));
  thing('box', (put, g) => { // cardboard box with the logo sticker
    const card = cloth({ color: 0x9a7650, roughness: 0.85 }); put(box(17, 9, 12, 0.35), card, 0, 4.5, 0); put(box(17.5, 2.6, 12.5, 0.3), card, 0, 8.4, 0); put(new THREE.PlaneGeometry(3.4, 12.6).rotateX(-Math.PI / 2), cloth({ color: 0xb79a6c, roughness: 0.4 }), 0, 9.72, 0);
    const q = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), cloth({ map: logoTexture(), transparent: true })); q.receiveShadow = true; q.position.set(5.9, 2.7, 6.03); q.rotation.z = -0.09; g.add(q);
  });
  const track = new THREE.Mesh(new THREE.PlaneGeometry(38, 21).rotateX(-Math.PI / 2), cloth({ map: trackTexture(), roughness: 0.8 })); track.position.set(57, 0.06, -27); track.rotation.y = 0.35; track.receiveShadow = true; object.add(track);
  thing('lineRobot', (put0) => { // follows the black line; the group's origin is the middle of its outline
    const put = (g, m, x, y, z) => put0(g, m, x - 1, y, z), board_ = cloth({ color: 0x17212b, roughness: 0.4, clearcoat: 0.4 }), rubber = cloth({ color: 0x141518, roughness: 0.85 }), light = cloth({ color: 0x0d3a24, emissive: 0x59ff9a, emissiveIntensity: 1.2 });
    put(box(10.5, 0.35, 6.4, 0.9), board_, 0, 2.1, 0); put(box(1.7, 0.35, 8.2, 0.5), board_, 5.7, 1.35, 0); for (let i = -3; i <= 3; i++) put(box(0.5, 0.3, 0.5, 0.08), rubber, 5.7, 1.05, i * 1.1);
    for (const s of [1, -1]) { put(plate(circle(0, 0, 2.1, 56), -0.55, 0.55, { bevel: 0.25 }), rubber, -2.4, 2.1, s * 4); put(plate(circle(0, 0, 1.35, 40), -0.6, 0.6, { bevel: 0.1, holes: Array.from({ length: 5 }, (_, i) => circle(0.8 * Math.cos(i * 1.2566), 0.8 * Math.sin(i * 1.2566), 0.27, 18)) }), yellow, -2.4, 2.1, s * 4); put(box(2.6, 1.3, 1.5, 0.2), steel, -2.4, 1.9, s * 2.2); }
    put(box(4.8, 1.7, 2.7, 0.25), dark, -1.8, 3.2, 0); put(box(1.3, 1.72, 2.72, 0.2), yellow, -4.1, 3.2, 0); put(box(2.6, 0.5, 3.2, 0.12), blue, 2.7, 2.6, 0); put(rod(0.13, 0.3), light, 4.2, 2.45, 1.6); put(new THREE.SphereGeometry(0.75, 24, 16), steel, 3.4, 0.8, 0);
  });

  // --- window: night sky and far lights
  const night = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 v; ${NOISE} void main(){ vec3 c=mix(vec3(.10,.17,.34),vec3(.03,.06,.16),v.y)*1.5; float s=smoothstep(.36,.30,v.y+.09*gn(vec2(v.x*9.,1.))); c=mix(c,vec3(.012,.02,.045),s); vec2 g=v*vec2(30.,32.), i=floor(g); float on=step(.80,hh(i))*s; c+=on*exp(-dot(fract(g)-.5,fract(g)-.5)*26.)*mix(vec3(2.6,1.5,.6),vec3(1.2,1.6,2.4),step(.7,hh(i+4.)))*1.6; gl_FragColor=vec4(c*.85,1.); }` });
  add(new THREE.PlaneGeometry(56, 60), night, -58, 52, -73.4, 0, 0, 0, false); const frame = cloth({ color: 0xd9d2c4, roughness: 0.5 });
  for (const [w, h, x, y] of [[62, 3.4, 0, 31], [62, 3.4, 0, -31], [3.4, 62, -29.5, 0], [3.4, 62, 29.5, 0], [2, 60, 0, 0], [58, 2, 0, 4]]) add(box(w, h, 3, 0.4), frame, -58 + x, 52 + y, -72.4);

  // --- hanging lamp
  const profile = [[1.4, 9], [2.2, 8.6], [2.6, 7], [4.4, 5.4], [8.4, 3], [11.4, 0.4], [11.6, 0]].reverse(), { x: lx, y: ly, z: lz } = LAMP;
  add(lathe(profile, 96), cloth({ color: 0x24443c, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.15 }), lx, ly, lz, 0, 0, 0, false);
  add(lathe(profile.map(([a, b]) => [a - 0.12, b - 0.05]), 96), new THREE.MeshStandardMaterial({ color: 0xf5ead2, emissive: 0xffc47a, emissiveIntensity: 1.6, side: THREE.BackSide, roughness: 0.7 }), lx, ly, lz, 0, 0, 0, false);
  add(new THREE.SphereGeometry(2.5, 32, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(16, 11, 6) }), lx, ly + 3, lz, 0, 0, 0, false); add(rod(0.22, 120, 10), dark, lx, ly + 68, lz, 0, 0, 0, false);
  room.build();
  return { object, movable, spill(x, z, amount) { wet.uSpill.value.set(x, z, amount); } };
}
