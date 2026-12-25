// A glass of water. Units cm, bottom centre at (0, 0, 0), +y up.
//   glass.update({ position, tilt, direction, level, slosh: [x, z] })
// tilt and direction are those of arm-core.js: angle from upright and the heading of the tilt.
import * as THREE from 'three';
import { ARM } from './arm-core.js';

const R = ARM.glassRadius, INNER = 3.22, H = ARM.glassHeight, FLOOR = 0.75;

export function createGlass({ simpleWater = false } = {}) {
  const object = new THREE.Group(), v = (a) => new THREE.Vector2(...a);
  const wall = [[0, 0.06], [2.9, 0.06], [3.2, 0.1], [3.42, 0.3], [R, 0.65], [R, H - 0.2], [R - 0.05, H - 0.05], [R - 0.14, H], [R - 0.23, H - 0.05], [INNER, H - 0.25], [INNER, 1.3], [INNER - 0.12, 0.98], [INNER - 0.4, 0.8], [0, FLOOR]].map(v);
  const clear = new THREE.MeshPhysicalMaterial({ color: 0x1c2a2a, roughness: 0.02, metalness: 0, ior: 1.5, transparent: true, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 2.4 });
  clear.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'float rim=pow(1.-abs(dot(normalize(vViewPosition),normal)),3.); float glow=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b)); diffuseColor.a=clamp(.04+rim*.5+glow,0.,1.); outgoingLight+=vec3(.10,.13,.14)*rim; outgoingLight/=max(diffuseColor.a,.001);\n#include <opaque_fragment>'); };
  const shell = new THREE.Mesh(new THREE.LatheGeometry(wall, 96), clear); shell.renderOrder = 3; shell.castShadow = true; object.add(shell);
  const shade = new THREE.MeshDepthMaterial(); // clear glass lets more than half of the light through
  shade.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('void main() {', 'void main() { if(fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.5453)>.42) discard;'); }; shell.customDepthMaterial = shade;

  // Water: y runs from 0 (floor) to 1 (surface); the surface leans when it sloshes or the glass tips.
  const r = INNER - 0.03, body = new THREE.LatheGeometry([[0, 0.02], [INNER - 0.45, 0.03], [r - 0.1, 0.05], [r, 0.09], [r, 0.4], [r, 0.8], [r, 1.012], [r - 0.12, 1.004], [r - 0.5, 1], [0, 1]].map(v), 72);
  const slope = { value: new THREE.Vector2() }, level = { value: 8.4 };
  const water = simpleWater
    ? new THREE.MeshPhysicalMaterial({ color: 0x6f9aa8, roughness: 0.03, transparent: true, opacity: 0.42, depthWrite: false, envMapIntensity: 1.3 })
    : new THREE.MeshPhysicalMaterial({ color: 0xf0faff, roughness: 0.02, transmission: 1, ior: 1.33, thickness: 4.5, attenuationColor: new THREE.Color(0.8, 0.93, 1), attenuationDistance: 9, emissive: new THREE.Color(0.018, 0.045, 0.065), envMapIntensity: 0.85 });
  water.onBeforeCompile = (s) => {
    s.uniforms.uSlope = slope; s.uniforms.uLevel = level;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uSlope; uniform float uLevel;').replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed.y=mix(${FLOOR.toFixed(3)},clamp(uLevel+dot(uSlope,position.xz),${(FLOOR + 0.02).toFixed(3)},${(H - 0.1).toFixed(3)}),position.y);`);
  };
  const fill = new THREE.Mesh(body, water); fill.frustumCulled = false; fill.renderOrder = 2; object.add(fill);
  const axis = new THREE.Vector3();
  return { object, update({ position, tilt = 0, direction = 0, level: height, slosh = [0, 0] }) {
    object.position.set(...position); object.quaternion.setFromAxisAngle(axis.set(-Math.sin(direction), 0, -Math.cos(direction)), tilt);
    const lean = Math.tan(Math.min(tilt, 1.45)); level.value = height; slope.value.set(slosh[0] + lean * Math.cos(direction), slosh[1] - lean * Math.sin(direction)); fill.visible = height > FLOOR + 0.05;
  } };
}
