// Picture making: warm lamp, soft room light, glow, film-like tone curve.
//
// While something moves, every frame is drawn once with a few fixed room lights. When everything stands still,
// frames with slightly different light directions and pixel offsets are averaged, so shadows turn soft and edges clean.
// Then drawing stops until something changes.
import * as THREE from 'three';
import { LAMP } from './workshop.js';

// Quality levels, picked by device and lowered when frames take too long. pixels: most pixels drawn, in millions.
export const LEVELS = [
  { lights: 1, pixels: 0.7, ratio: 1, shadow: 768, lamp: 1024, water: false, samples: 4, still: 72 },
  { lights: 2, pixels: 1.3, ratio: 1.75, shadow: 1024, lamp: 1024, water: false, samples: 4, still: 56 },
  { lights: 4, pixels: 2.2, ratio: 1.5, shadow: 1024, lamp: 2048, water: true, samples: 4, still: 48 },
  { lights: 6, pixels: 3.8, ratio: 2, shadow: 1024, lamp: 2048, water: true, samples: 4, still: 40 },
];
const HEAD_START = 3; // weight of the first, unaveraged frame, so the change to the soft picture is gradual

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const fract = (x) => x - Math.floor(x);
const VERTEX = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/** What shiny things reflect: dim room, warm lamp, cold window, soft light from the front. */
function reflections(renderer) {
  const scene = new THREE.Scene(), slab = (w, h, d, c, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide })); m.position.set(x, y, z); scene.add(m); };
  slab(300, 200, 300, [0.055, 0.05, 0.052], 0, 60, 0); slab(280, 1, 280, [0.17, 0.095, 0.05], 0, -14, 0); for (const x of [-60, -36]) slab(22, 46, 1, [1.1, 1.9, 3.6], x, 52, -140);
  slab(26, 1, 26, [34, 21, 10], 0, 78, -24); slab(1, 26, 70, [2.0, 1.5, 1.05], 140, 74, 60); slab(80, 16, 1, [1.3, 1.0, 0.8], 40, 88, 145); slab(150, 60, 1, [0.75, 0.62, 0.5], -10, 45, 146); slab(100, 3, 6, [0.3, 0.2, 0.12], 30, 34, -135);
  const maker = new THREE.PMREMGenerator(renderer), t = maker.fromScene(scene, 0.012, 0.1, 600, { position: new THREE.Vector3(10, 10, 0) }).texture; maker.dispose(); return t;
}

function lighting() {
  const object = new THREE.Group(), lamp = new THREE.SpotLight(0xffcf9a, 7.2, 0, 0.92, 0.55, 0); lamp.castShadow = true; Object.assign(lamp.shadow, { bias: -0.0006, normalBias: 0.05, radius: 3.5 }); lamp.shadow.camera.near = 12; lamp.shadow.camera.far = 170; lamp.target.position.set(16, 0, 2);
  const fill = new THREE.DirectionalLight(0xb9ccff, 0.4); fill.position.set(70, 45, 90); object.add(lamp, lamp.target, fill);
  const target = new THREE.Object3D(); target.position.set(14, 4, 0); object.add(target);
  const room = Array.from({ length: 6 }, () => { const l = new THREE.DirectionalLight(0xffffff, 0); l.castShadow = true; l.target = target; Object.assign(l.shadow, { bias: -0.0008, normalBias: 0.06, radius: 4 }); Object.assign(l.shadow.camera, { left: -62, right: 62, top: 62, bottom: -62, near: 1, far: 260 }); object.add(l); return l; });
  const WARM = new THREE.Color(1, 0.82, 0.66), COLD = new THREE.Color(0.38, 0.6, 1.15);
  /** Point the lights for sample i; sample 0 is the fixed set used while things move. */
  const aim = (i, count) => {
    const a = halton(i, 3) * 6.283, q = i ? Math.sqrt(halton(i, 2)) * 3.6 : 0; lamp.position.set(LAMP.x + q * Math.cos(a), LAMP.y + 2, LAMP.z + q * Math.sin(a));
    room.forEach((l, k) => {
      l.visible = k < count; if (!l.visible) return;
      const v = (k + (i ? halton(i, 2) : 0.5)) / count, turn = fract(k * 0.618034 + 0.13 + (i ? halton(i, 5) : 0)) * 6.283, y = Math.sqrt(v * 0.9 + 0.02), s = Math.sqrt(1 - y * y), x = s * Math.cos(turn), z = s * Math.sin(turn);
      l.position.set(14 + x * 130, 4 + y * 130, z * 130); const p = Math.max(0, -0.55 * x - 0.83 * z); // light from the window side is cold and stronger
      l.color.copy(WARM).lerp(COLD, Math.min(1, p * 1.5)); l.intensity = (0.85 + 2.2 * p) / count; l.shadow.radius = i ? 1 : 5;
    });
  };
  return { object, aim, setSizes(room_, lamp_) { for (const [l, n] of [...room.map((l) => [l, room_]), [lamp, lamp_]]) if (l.shadow.mapSize.x !== n) { l.shadow.mapSize.set(n, n); l.shadow.map?.dispose(); l.shadow.map = null; } } };
}

export function createRenderer(canvas) {
  const gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  gl.toneMapping = THREE.NoToneMapping; gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap; gl.shadowMap.autoUpdate = false; gl.autoClear = false; gl.setClearColor(0, 1);
  const scene = new THREE.Scene(), light = lighting(); scene.background = new THREE.Color(0, 0, 0); scene.environment = reflections(gl); scene.environmentIntensity = 0.62; scene.add(light.object);
  const fine = gl.extensions.has('OES_texture_float_linear') && gl.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType;
  const target = (type, extra = {}) => new THREE.WebGLRenderTarget(2, 2, { type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, ...extra });
  let busy = false, picture = null, level = -1, width = 1, height = 1, ratio = 1, count = 0, frames = 0, shadowsAt = -1;
  const average = [target(fine), target(fine)], glow = Array.from({ length: 6 }, () => target(THREE.HalfFloatType));

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), flat = new THREE.Scene().add(quad), eye = new THREE.Camera(); quad.frustumCulled = false;
  const pass = (uniforms, fragmentShader, extra = {}) => new THREE.ShaderMaterial({ uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])), vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, ...extra });
  const blend = pass({ uNew: null, uOld: null, uWeight: 1 }, 'varying vec2 vUv; uniform sampler2D uNew, uOld; uniform float uWeight; void main(){ vec3 c=min(max(texture2D(uNew,vUv).rgb,0.),vec3(24.)); gl_FragColor=vec4(uWeight<1.?mix(texture2D(uOld,vUv).rgb,c,uWeight):c,1.); }');
  const down = pass({ t: null, p: new THREE.Vector2(), first: 0 }, `varying vec2 vUv; uniform sampler2D t; uniform vec2 p; uniform float first;
    vec3 o(float x, float y){ return min(texture2D(t, vUv+p*vec2(x,y)).rgb, vec3(24.)); } float w(vec3 c){ return first>.5 ? 1./(1.+max(c.r,max(c.g,c.b))*.25) : 1.; }
    void main(){ vec3 a=o(-1.,-1.),b=o(1.,-1.),c=o(-1.,1.),d=o(1.,1.),e=o(0.,0.),f=o(-2.,0.),g=o(2.,0.),i=o(0.,-2.),j=o(0.,2.); float wa=w(a),wb=w(b),wc=w(c),wd=w(d); gl_FragColor=vec4((a*wa+b*wb+c*wc+d*wd)/(wa+wb+wc+wd)*.6+e*.16+(f+g+i+j)*.06,1.); }`);
  const up = pass({ t: null, p: new THREE.Vector2() }, 'varying vec2 vUv; uniform sampler2D t; uniform vec2 p; void main(){ vec3 s=vec3(0.); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ float w=(x==0?2.:1.)*(y==0?2.:1.); s+=texture2D(t,vUv+p*vec2(x,y)).rgb*w; } gl_FragColor=vec4(s/16.*.95,1.); }',
    { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation });
  const finish = pass({ t: null, b: null }, `varying vec2 vUv; uniform sampler2D t, b;
    vec3 curve(vec3 x){ vec3 x2=x*x, x4=x2*x2; return 15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232; }
    vec3 agx(vec3 c){ // AgX tone curve with a little extra contrast and colour
      const mat3 A=mat3(.856627153315983,.137318972929847,.11189821299995,.0951212405381588,.761241990602591,.0767994186031903,.0482516061458583,.101439036467562,.811302368396859);
      const mat3 B=mat3(1.1271005818144368,-.1413297634984383,-.14132976349843826,-.11060664309660323,1.157823702216272,-.11060664309660294,-.016493938717834573,-.016493938717834257,1.2519364065950405);
      const mat3 S=mat3(.6274,.0691,.0164,.3293,.9195,.0880,.0433,.0113,.8956), T=mat3(1.6605,-.1246,-.0182,-.5876,1.1329,-.1006,-.0728,-.0083,1.1187);
      c=A*(S*c); c=clamp((log2(max(c,1e-10))+12.47393)/(4.026069+12.47393),0.,1.); c=curve(c);
      c=pow(max(c,0.),vec3(1.34)); float l=dot(c,vec3(.2126,.7152,.0722)); c=l+1.28*(c-l);
      c=B*c; c=pow(max(vec3(0.),c),vec3(2.2)); return clamp(T*c,0.,1.); }
    float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    void main(){ vec3 c=mix(texture2D(t,vUv).rgb, texture2D(b,vUv).rgb*.17, .06)*1.3; vec2 q=vUv-.5; c*=1.-.34*smoothstep(.12,.62,dot(q,q)*1.6);
      c=agx(c); c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c)); float l=dot(c,vec3(.2126,.7152,.0722)); c+=mix(vec3(-.006,.0,.014),vec3(.012,.003,-.012),smoothstep(.1,.8,l));
      float n=h(gl_FragCoord.xy)+h(gl_FragCoord.xy+41.7)-1.; c+=n*.018*(.3+1.8*l*(1.-l)); gl_FragColor=vec4(c,1.); }`);
  const run = (material, to, clear = true) => { quad.material = material; gl.setRenderTarget(to); if (clear) gl.clear(); gl.render(flat, eye); };

  function sizes() {
    const L = LEVELS[level]; ratio = Math.min(window.devicePixelRatio || 1, L.ratio, Math.sqrt((L.pixels * 1e6) / (width * height)));
    gl.setPixelRatio(ratio); gl.setSize(width, height, false); const w = gl.domElement.width, h = gl.domElement.height;
    picture?.dispose(); picture = target(THREE.HalfFloatType, { depthBuffer: true, samples: L.samples }); picture.setSize(w, h); for (const a of average) a.setSize(w, h);
    const s = Math.sqrt((1280 * 720) / (width * height)); glow.forEach((g, i) => g.setSize(Math.max(2, Math.round((width * s) / 2 ** (i + 1))), Math.max(2, Math.round((height * s) / 2 ** (i + 1))))); count = 0;
  }
  const base = new THREE.Vector2();
  return {
    scene, info: gl.info, get level() { return level; }, get settled() { return count > (LEVELS[level]?.still ?? 0); }, get ratio() { return ratio; }, frames: () => frames,
    setLevel(n) { level = Math.max(0, Math.min(LEVELS.length - 1, n)); light.setSizes(LEVELS[level].shadow, LEVELS[level].lamp); shadowsAt = -1; sizes(); },
    resize(w, h) { width = w; height = h; sizes(); },
    get busy() { return busy; },
    /** Compile all shaders for the current level side by side, without freezing the page. Nothing is drawn meanwhile. */
    async prepare(camera) { busy = true; light.aim(0, LEVELS[level].lights); shadowsAt = -1; gl.setRenderTarget(picture); const ready = gl.compileAsync(scene, camera); gl.setRenderTarget(null); await ready; busy = false; count = 0; },
    /** still: nothing changed since the last frame. shadows: something that casts a shadow moved. */
    draw(camera, { still, shadows }) {
      const L = LEVELS[level]; if (!still) count = 0; if (count > L.still) return; const sample = still ? count : 0; frames++;
      if (shadows || shadowsAt !== sample) { light.aim(sample, L.lights); gl.shadowMap.needsUpdate = true; shadowsAt = sample; }
      const v = camera.view; base.set(v.offsetX, v.offsetY); if (sample) { v.offsetX += (halton(sample, 2) - 0.5) / ratio; v.offsetY += (halton(sample, 3) - 0.5) / ratio; } camera.updateProjectionMatrix();
      gl.setRenderTarget(picture); gl.clear(); gl.render(scene, camera); v.offsetX = base.x; v.offsetY = base.y;
      let source = picture;
      if (still) { blend.uniforms.uNew.value = picture.texture; blend.uniforms.uOld.value = average[1].texture; blend.uniforms.uWeight.value = sample ? 1 / (sample + HEAD_START) : 1; run(blend, average[0], false); source = average[0]; average.reverse(); count++; }
      let from = source; glow.forEach((g, i) => { down.uniforms.t.value = from.texture; down.uniforms.p.value.set(1 / from.width, 1 / from.height); down.uniforms.first.value = i ? 0 : 1; run(down, g); from = g; });
      for (let i = glow.length - 1; i > 0; i--) { up.uniforms.t.value = glow[i].texture; up.uniforms.p.value.set(1 / glow[i].width, 1 / glow[i].height); run(up, glow[i - 1], false); }
      finish.uniforms.t.value = source.texture; finish.uniforms.b.value = glow[0].texture; run(finish, null);
    },
  };
}
