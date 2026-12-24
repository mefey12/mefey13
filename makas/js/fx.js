import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { clamp } from './util.js';

const C = (r, g, b) => new THREE.Color(r, g, b);

/* ---------- Gökyüzü ---------- */
const SKY_F = `
  varying vec3 vD; uniform vec3 uTop, uHor, uGlow, uSunC, uSun; uniform float uStars, uCloud, uTime, uMoon, uDisc; uniform vec3 uCloudC, uCloudS;
  float h2(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * n2(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
  void main(){
    vec3 d = normalize(vD); float y = max(d.y, 0.), sd = max(dot(d, uSun), 0.);
    vec3 c = mix(uHor, uTop, 1. - exp(-y * 5.5));
    c += uGlow * (pow(sd, 6.) * .35 + pow(sd, 48.) * .7) * exp(-y * 1.5);
    if (uStars > 0. && d.y > 0.) {
      vec2 q = vec2(atan(d.z, d.x) * 70., d.y * 95.), i = floor(q); float r = h2(i);
      float t = smoothstep(.13, .0, length(fract(q) - .5 - (vec2(h2(i + 3.), h2(i + 7.)) - .5) * .6));
      c += step(.972, r) * t * uStars * smoothstep(.02, .3, d.y) * (.5 + 2.5 * fract(r * 91.)) * vec3(.85, .92, 1.);
    }
    if (uCloud > 0. && d.y > .012) {
      vec2 p = d.xz / (d.y + .16) * 1.25 + uTime * vec2(.004, .002);
      float f = fbm(p), g = fbm(p + uSun.xz * .22); float m = smoothstep(1. - uCloud, 1.32 - uCloud, f + .14);
      float lit = clamp((f - g) * 3.2 + .55, 0., 1.);
      vec3 cc = mix(uCloudS, uCloudC, lit) + uGlow * pow(sd, 10.) * .55;
      c = mix(c, cc, m * smoothstep(.012, .16, d.y) * .94);
    }
    c += uSunC * (smoothstep(.99965, .99990, sd) * uDisc + pow(sd, 900.) * .10 * uDisc);
    if (uMoon > 0.) { float m = smoothstep(.99952, .99962, sd); c = mix(c, vec3(1.5, 1.6, 1.75) * (.72 + .28 * n2(d.xy * 190.)), m * uMoon); c += vec3(.05, .07, .11) * pow(sd, 90.); }
    c = mix(uHor, c, smoothstep(-.02, .035, d.y));
    gl_FragColor = vec4(c, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const TIMES = {
  gunduz: { ad: 'Gündüz', el: 47, az: 38, sun: 4.6, sunC: [1, .94, .84], top: [.10, .27, .66], hor: [.55, .70, .88], glow: [.55, .5, .42], cC: [1.15, 1.13, 1.1], cS: [.50, .56, .66], env: .95, exp: .86, fog: .00042, mount: .8 },
  gunbatimi: { ad: 'Gün batımı', el: 7.5, az: -24, sun: 4.0, sunC: [1, .56, .26], top: [.12, .19, .43], hor: [.98, .50, .27], glow: [1.5, .62, .2], cC: [1.45, .66, .38], cS: [.26, .22, .33], env: .85, exp: .92, fog: .00055, mount: .5, dusk: true },
  gece: { ad: 'Gece', el: 34, az: -30, sun: .28, sunC: [.62, .74, 1], top: [.0035, .006, .016], hor: [.014, .020, .038], glow: [.006, .008, .014], cC: [.03, .035, .05], cS: [.006, .008, .014], env: 1.6, exp: 1.12, fog: .0008, mount: .035, night: true }
};
export { TIMES };
export const WEATHER = { acik: { ad: 'Açık' }, yagmur: { ad: 'Yağmur' }, sis: { ad: 'Sis' } };

export function atmosphere(time, weather, theme) {
  const t = TIMES[time], a = { ...t, top: C(...t.top), hor: C(...t.hor), glow: C(...t.glow), sunC: C(...t.sunC), cC: C(...t.cC), cS: C(...t.cS), cloud: .46, haze: 0, wet: 0, rain: 0, snowfall: 0, stars: t.night ? 1 : 0 };
  if (theme.g && theme.mesa && !t.night) { a.hor.lerp(C(1.0, .74, .50), .35); a.fog *= 1.25; a.cloud = .28; }
  if (theme.city && t.night) { a.hor.set(.052, .040, .050); a.fog *= 1.25; }
  if (theme.snow) { a.fog *= 1.7; if (!t.night) a.top.lerp(C(.36, .46, .6), .35); }
  const L = (c) => .3 * c.r + .59 * c.g + .11 * c.b;
  const grey = (k, dark) => { for (const q of [a.top, a.hor, a.cC, a.cS]) { const l = L(q); q.lerp(C(l * .94, l, l * 1.07), k).multiplyScalar(dark); } };
  if (weather === 'yagmur') {
    grey(t.dusk ? .55 : .82, theme.snow ? .8 : .60); a.top.lerp(a.hor, .65); a.sun *= .14; a.glow.multiplyScalar(.2); a.cloud = .88; a.fog = Math.max(a.fog * 2.6, .0016); a.haze = .16; a.stars = 0; a.env *= 1.05; a.disc = 0;
    if (theme.snow) { a.snowfall = 1; a.wet = .1; } else { a.rain = 1; a.wet = 1; }
  } else if (weather === 'sis') {
    grey(.7, .86); a.top.lerp(a.hor, .85); a.sun *= .2; a.glow.multiplyScalar(.3); a.cloud = 0; a.fog = .0062; a.haze = .4; a.wet = .25; a.stars = 0; a.disc = 0;
  }
  a.disc = a.disc ?? 1;
  const el = t.el * Math.PI / 180, az = (theme.city && !t.night && !t.dusk ? 9 : t.az) * Math.PI / 180; if (theme.city && !t.night) a.env *= 1.25;
  a.dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  a.fogColor = a.hor.clone();
  a.lightsOn = !!(t.night || t.dusk || weather !== 'acik');
  return a;
}

export class Sky {
  constructor() {
    this.u = { uTop: { value: C(0, 0, 0) }, uHor: { value: C(0, 0, 0) }, uGlow: { value: C(0, 0, 0) }, uSunC: { value: C(1, 1, 1) }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uStars: { value: 0 }, uCloud: { value: 0 }, uTime: { value: 0 }, uMoon: { value: 0 }, uDisc: { value: 1 }, uCloudC: { value: C(1, 1, 1) }, uCloudS: { value: C(1, 1, 1) } };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: SKY_F });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(2300, 32, 20), m); this.mesh.renderOrder = -10; this.mesh.frustumCulled = false;
    this.envScene = new THREE.Scene(); this.envMesh = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), m); this.envScene.add(this.envMesh);
    this.envGround = new THREE.Mesh(new THREE.CircleGeometry(48, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial()); this.envGround.position.y = -3; this.envScene.add(this.envGround);
  }
  set(renderer, a, groundHex) {
    const u = this.u; u.uTop.value.copy(a.top); u.uHor.value.copy(a.hor); u.uGlow.value.copy(a.glow); u.uSunC.value.copy(a.sunC).multiplyScalar(a.night ? 0 : 26); u.uSun.value.copy(a.dir);
    u.uStars.value = a.stars; u.uCloud.value = a.cloud; u.uMoon.value = a.night && a.disc ? 1 : 0; u.uDisc.value = 0; u.uCloudC.value.copy(a.cC); u.uCloudS.value.copy(a.cS);
    const l = .3 * a.hor.r + .59 * a.hor.g + .11 * a.hor.b;
    this.envGround.material.color.set(groundHex).multiplyScalar(l * .75);
    const p = new THREE.PMREMGenerator(renderer); if (this.rt) this.rt.dispose();
    const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
    this.rt = p.fromScene(this.envScene, 0, .1, 200); renderer.toneMapping = tm; p.dispose();
    u.uDisc.value = a.night ? 0 : a.disc;
    return this.rt.texture;
  }
}

/* ---------- Son işlem zinciri ---------- */
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const GlassShader = {
  uniforms: { tDiffuse: { value: null }, uBlur: { value: 0 }, uC: { value: new THREE.Vector2(.5, .55) }, uRain: { value: 0 }, uSpeed: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1.7 }, uWipe: { value: new THREE.Vector4(0, 0, 0, 0) }, uP1: { value: new THREE.Vector3(.3, .2, .5) }, uP2: { value: new THREE.Vector3(.7, .2, .5) }, uSnowy: { value: 0 } },
  vertexShader: VS,
  fragmentShader: `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uBlur, uRain, uSpeed, uTime, uAspect, uSnowy; uniform vec2 uC; uniform vec4 uWipe; uniform vec3 uP1, uP2;
    float h1(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
    // silecek: açıya göre son geçişten bu yana geçen süre -> 0 (yeni silindi) .. 1
    float wiped(vec2 p, vec3 q){
      vec2 v = p - q.xy; float r = length(v); if (r > q.z || r < q.z * .16) return 1.;
      float a = atan(v.y, -v.x); if (a < uWipe.z || a > uWipe.w) return 1.;
      float t = uWipe.x, per = uWipe.y; float f = clamp((a - uWipe.z) / (uWipe.w - uWipe.z), 0., 1.);
      float up = f * .5, dn = 1. - f * .5; float s = t < up ? t + per - dn : t < dn ? t - up : t - dn;
      return clamp(s / per * 1.15, 0., 1.);
    }
    vec3 drops(vec2 p, float sc, float seed, float amt){
      vec2 g = p * sc; vec2 i = floor(g), f = fract(g) - .5; float r = h1(i + seed);
      vec2 o = (vec2(h1(i + seed + 1.7), h1(i + seed + 4.1)) - .5) * .55; float life = fract(uTime * (.10 + r * .25) + r * 7.);
      vec2 dir = normalize(p - vec2(uC.x * uAspect, uC.y) + 1e-4); o += dir * life * uSpeed * .22; o.y -= life * .14 * (1. - uSpeed);
      float rad = (.10 + .24 * r) * smoothstep(0., .12, life) * smoothstep(1., .55, life) * step(1. - amt, h1(i + seed + 9.));
      vec2 q = f - o; float a = dot(q, dir); q -= dir * a * .45 * uSpeed; float d = length(q);
      float m = smoothstep(rad, rad * .55, d); return vec3(-q / max(rad, .01) * m, m);
    }
    void main(){
      vec2 uv = vUv, ofs = vec2(0.); float spec = 0.;
      if (uRain > 0.) {
        vec2 p = vec2(uv.x * uAspect, uv.y); float w = min(wiped(p, uP1), wiped(p, uP2)); float amt = uRain * w;
        vec3 a = drops(p, 13., 0., amt * .8), b = drops(p + 3.3, 27., 5., amt * .75), c = drops(p + 7.1, 52., 11., amt * .6);
        ofs = a.xy * .038 + b.xy * .022 + c.xy * .012; spec = max(a.z, max(b.z, c.z));
        ofs += (vec2(h1(floor(p * 260.)), h1(floor(p * 260.) + 3.)) - .5) * .0035 * amt;
      }
      vec2 q = uv + ofs; vec3 col = vec3(0.);
      if (uBlur > .001) {
        vec2 v = (q - uC) * vec2(1., .9); float k = uBlur * smoothstep(.10, .85, length(v * vec2(uAspect * .6, 1.))); float j = h1(gl_FragCoord.xy + fract(uTime) * 61.) / 8.; float s = 0.;
        for (int i = 0; i < 8; i++) { float t = float(i) / 8. + j; col += texture2D(tDiffuse, q - v * k * t).rgb; }
        col /= 8.;
      } else col = texture2D(tDiffuse, q).rgb;
      if (uSnowy > .5) col = mix(col, col * .7 + vec3(.35, .38, .42) * (dot(col, vec3(.33)) + .02), spec * .8);
      else col *= 1. - spec * .10;
      gl_FragColor = vec4(col, 1.);
    }`
};
const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uExp: { value: 1 }, uTime: { value: 0 }, uHurt: { value: 0 }, uNitro: { value: 0 }, uSat: { value: 1.06 }, uFade: { value: 0 } },
  vertexShader: VS,
  fragmentShader: `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uExp, uTime, uHurt, uNitro, uSat, uFade;
    vec3 aces(vec3 c){ // Stephen Hill ACES yaklaşımı
      c = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * c;
      c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081);
      c = mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c; return clamp(c, 0., 1.); }
    void main(){
      vec2 d = vUv - .5; float r2 = dot(d, d); vec2 ca = d * r2 * (.004 + uNitro * .03 + uHurt * .02);
      vec3 c = vec3(texture2D(tDiffuse, vUv + ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - ca).b);
      c *= uExp / .6; c = aces(c); float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, uSat);
      c = mix(c, smoothstep(0., 1., c), .22);
      c *= 1. - r2 * .62; c = mix(c, vec3(.62, .02, .01) * (l + .25), uHurt * smoothstep(.12, .55, r2));
      c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
      c += (fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 100., vec2(12.9898, 78.233))) * 43758.5453) - .5) * .018;
      gl_FragColor = vec4(c * (1. - uFade), 1.);
    }`
};
class OverPass extends Pass {
  constructor(scene, cam) { super(); this.scene = scene; this.camera = cam; this.needsSwap = false; }
  render(r, w, read) { const a = r.autoClear; r.autoClear = false; r.setRenderTarget(this.renderToScreen ? null : read); r.clearDepth(); r.render(this.scene, this.camera); r.autoClear = a; }
}

export class Pipeline {
  constructor(renderer, world, wcam, cockpit, ccam, q) {
    this.r = renderer; this.world = world; this.wcam = wcam; this.cockpit = cockpit; this.ccam = ccam; this.q = q; this.showCockpit = true;
    this.glassU = { uBlur: { value: 0 } }; this.exposure = 1;
    if (q.post) {
      const s = renderer.getDrawingBufferSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(s.x, s.y, { type: THREE.HalfFloatType, samples: q.msaa });
      this.comp = new EffectComposer(renderer, rt); this.comp.setPixelRatio(1);
      this.comp.addPass(new RenderPass(world, wcam));
      this.glass = new ShaderPass(GlassShader); this.comp.addPass(this.glass);
      this.over = new OverPass(cockpit, ccam); this.comp.addPass(this.over);
      this.bloom = new UnrealBloomPass(new THREE.Vector2(s.x, s.y), .32, .62, 1.15); this.comp.addPass(this.bloom);
      this.final = new ShaderPass(FinalShader); this.comp.addPass(this.final);
      renderer.toneMapping = THREE.NoToneMapping;
    } else renderer.toneMapping = THREE.ACESFilmicToneMapping;
  }
  size() { if (this.comp) { const s = this.r.getDrawingBufferSize(new THREE.Vector2()); this.comp.setSize(s.x, s.y); this.glass.uniforms.uAspect.value = s.x / s.y; } }
  setScenes(world, wcam) { this.world = world; this.wcam = wcam; if (this.comp) { this.comp.passes[0].scene = world; this.comp.passes[0].camera = wcam; } }
  render() {
    const r = this.r;
    if (this.comp) { this.over.enabled = this.showCockpit; this.final.uniforms.uExp.value = this.exposure; this.comp.render(.016); return; }
    r.toneMappingExposure = this.exposure; r.setRenderTarget(null); r.autoClear = true; r.render(this.world, this.wcam);
    if (this.showCockpit) { r.autoClear = false; r.clearDepth(); r.render(this.cockpit, this.ccam); r.autoClear = true; }
  }
  dispose() { if (this.comp) { this.comp.passes.forEach((p) => p.dispose && p.dispose()); this.comp.dispose(); } }
}

/* ---------- Yağmur / kar ---------- */
export class Precip {
  constructor(scene) {
    this.u = { uO: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector3() }, uC: { value: C(1, 1, 1) }, uA: { value: .3 }, uPx: { value: 600 } };
    const box = 'vec3 B = vec3(34., 18., 60.); vec3 wrap(vec3 p){ return mod(p, B) - B * .5; }';
    const n = 5200, P = new Float32Array(n * 6), E = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const x = Math.random() * 34, y = Math.random() * 18, z = Math.random() * 60; P.set([x, y, z, x, y, z], i * 6); E[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('e', new THREE.BufferAttribute(E, 1));
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `attribute float e; uniform vec3 uO, uV; varying float vA; ${box} void main(){ vec3 p = wrap(position - uO); p += uV * e * .022; vA = (1. - e) * smoothstep(30., 6., length(p)) * smoothstep(.8, 2.5, length(p)); gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + p, 1.); }`,
      fragmentShader: 'uniform vec3 uC; uniform float uA; varying float vA; void main(){ gl_FragColor = vec4(uC, vA * uA); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }'
    }));
    const g2 = new THREE.BufferGeometry(), P2 = new Float32Array(4200 * 3); for (let i = 0; i < P2.length; i += 3) { P2[i] = Math.random() * 34; P2[i + 1] = Math.random() * 18; P2[i + 2] = Math.random() * 60; }
    g2.setAttribute('position', new THREE.BufferAttribute(P2, 3));
    this.snow = new THREE.Points(g2, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `uniform vec3 uO; uniform float uPx; varying float vA; ${box} void main(){ vec3 q = position; q.x += sin(uO.y * .8 + position.z) * .5; vec3 p = wrap(q - uO); vec4 m = viewMatrix * vec4(cameraPosition + p, 1.); vA = smoothstep(30., 8., length(p)) * smoothstep(.8, 2.5, length(p)); gl_PointSize = clamp(uPx * .045 / -m.z, 1., 22.); gl_Position = projectionMatrix * m; }`,
      fragmentShader: 'uniform vec3 uC; uniform float uA; varying float vA; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(uC, vA * uA * smoothstep(.5, .15, d)); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }'
    }));
    this.rain.frustumCulled = this.snow.frustumCulled = false; this.rain.visible = this.snow.visible = false; scene.add(this.rain, this.snow); this.fall = new THREE.Vector3();
  }
  set(a) {
    this.rain.visible = a.rain > 0; this.snow.visible = a.snowfall > 0; const l = a.hor;
    this.u.uC.value.copy(l).multiplyScalar(a.night ? 6 : 1.25).addScalar(a.night ? .05 : .12); this.u.uA.value = a.snowfall ? .9 : a.night ? .22 : .34;
  }
  update(dt, cam, vel, px) {
    if (!this.rain.visible && !this.snow.visible) return;
    const f = this.snow.visible ? 1.9 : 10.5; this.fall.y -= f * dt; this.fall.x += (this.snow.visible ? .8 : .5) * dt;
    this.u.uO.value.set(cam.x - this.fall.x, cam.y - this.fall.y, cam.z);
    for (const [k, b] of [['x', 34], ['y', 18], ['z', 60]]) this.u.uO.value[k] = ((this.u.uO.value[k] % b) + b) % b;
    this.u.uV.value.set(vel.x - .5, vel.y + f, vel.z).multiplyScalar(1); this.u.uPx.value = px;
  }
}

/* ---------- Parçacık ve ışık parlamaları ---------- */
const PV = 'attribute float size; attribute vec4 col; varying vec4 vC; uniform float uPx; void main(){ vC = col; vec4 m = modelViewMatrix * vec4(position, 1.); gl_PointSize = min(size * uPx / max(.2, -m.z), 700.); gl_Position = projectionMatrix * m; }';
class Pts {
  constructor(scene, n, additive, frag) {
    this.n = n; this.P = new Float32Array(n * 3); this.S = new Float32Array(n); this.C = new Float32Array(n * 4); this.u = { uPx: { value: 600 } };
    const g = this.g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.P, 3)); g.setAttribute('size', new THREE.BufferAttribute(this.S, 1)); g.setAttribute('col', new THREE.BufferAttribute(this.C, 4));
    this.o = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, vertexShader: PV, fragmentShader: `varying vec4 vC; void main(){ float d = length(gl_PointCoord - .5) * 2.; ${frag} \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }` }));
    this.o.frustumCulled = false; this.o.renderOrder = additive ? 6 : 5; scene.add(this.o);
  }
  flush(cnt) { this.g.setDrawRange(0, cnt); const a = this.g.attributes; a.position.needsUpdate = a.size.needsUpdate = a.col.needsUpdate = true; }
}
export class Glows extends Pts {
  constructor(scene) { super(scene, 700, true, 'float a = max(0., 1. - d); gl_FragColor = vec4(vC.rgb * (pow(a, 5.) * 1.6 + pow(a, 1.8) * .16), vC.a);'); this.k = 0; }
  begin() { this.k = 0; }
  add(p, r, g, b, size) { const k = this.k; if (k >= this.n) return; this.P[k * 3] = p.x; this.P[k * 3 + 1] = p.y; this.P[k * 3 + 2] = p.z; this.S[k] = size; this.C[k * 4] = r; this.C[k * 4 + 1] = g; this.C[k * 4 + 2] = b; this.C[k * 4 + 3] = 1; this.k++; }
  end() { this.flush(this.k); }
}
export class Particles {
  constructor(scene) {
    this.soft = new Pts(scene, 420, false, 'float a = smoothstep(1., .0, d); gl_FragColor = vec4(vC.rgb, vC.a * a * a);');
    this.hot = new Pts(scene, 260, true, 'gl_FragColor = vec4(vC.rgb * pow(max(0., 1. - d), 2.), vC.a);');
    this.a = []; this.b = [];
  }
  emit(hot, p, v, o) { const L = hot ? this.b : this.a, m = hot ? 260 : 420; if (L.length >= m) L.shift(); L.push({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, t: 0, life: 1, s0: .3, s1: 1, g: 0, drag: 1, c: [1, 1, 1], a: 1, ...o }); }
  update(dt, px) {
    for (const [L, P] of [[this.a, this.soft], [this.b, this.hot]]) {
      let k = 0;
      for (let i = L.length - 1; i >= 0; i--) if ((L[i].t += dt) > L[i].life) L.splice(i, 1);
      for (const q of L) {
        const f = q.t / q.life, d = Math.exp(-q.drag * dt); q.vx *= d; q.vy = q.vy * d - q.g * dt; q.vz *= d; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
        P.P[k * 3] = q.x; P.P[k * 3 + 1] = q.y; P.P[k * 3 + 2] = q.z; P.S[k] = q.s0 + (q.s1 - q.s0) * f; P.C[k * 4] = q.c[0]; P.C[k * 4 + 1] = q.c[1]; P.C[k * 4 + 2] = q.c[2]; P.C[k * 4 + 3] = q.a * clamp((1 - f) * 1.4) * clamp(f * 8); k++;
      }
      P.u.uPx.value = px; P.flush(k);
    }
  }
  clear() { this.a.length = this.b.length = 0; }
}
