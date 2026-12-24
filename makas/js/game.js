import * as THREE from 'three';
import { clamp, lerp, damp, smooth, rng, noise1, Geo, canvasTex } from './util.js';
import { World, THEMES, LANE, HALF, MEDIAN, wet } from './road.js';
import { PLAYER_CARS, TRAFFIC, model, wheelGeometry, wheelGeometryLow, lampMaterial } from './cars.js';
import { Cockpit } from './cockpit.js';
import { Sky, Pipeline, Precip, Glows, Particles, atmosphere, TIMES, WEATHER } from './fx.js';
import { Sound } from './audio.js';

const $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)];
const tr = (n) => Math.round(n).toLocaleString('tr-TR');
const TOUCH = matchMedia('(pointer: coarse)').matches;

/* ================= Kayıt ================= */
const DEF = { cash: 1500, owned: ['serce'], car: 'serce', renk: {}, up: {}, done: {}, best: {}, sel: { mod: 'sonsuz', map: 'otoyol', time: 'gunduz', wx: 'acik' }, set: { tier: 'oto', vol: .8, assist: 0, yon: '', cev: 1, sag: false, manual: false, dens: 1, cam: 0, gaz: false, sinirsiz: false } };
let save = structuredClone(DEF);
try { const s = JSON.parse(localStorage.getItem('makas1') || 'null'); if (s) save = { ...save, ...s, set: { ...save.set, ...s.set }, sel: { ...save.sel, ...s.sel } }; if (s && !s.v5) save.set.assist = 0; save.v5 = 1; } catch { save = structuredClone(DEF); }
if (save.set.tilt) { save.set.yon = 'egim'; } delete save.set.tilt;
const param = () => save.set.sinirsiz ? Infinity : save.cash, ode = (n) => { if (!save.set.sinirsiz) save.cash -= n; };
const store = () => { try { localStorage.setItem('makas1', JSON.stringify(save)); } catch (e) { console.warn('Kayıt yazılamadı', e); } };

const TIERS = {
  dusuk: { ad: 'Düşük', post: false, msaa: 0, shadow: 1024, view: 6, dens: .4, dpr: 1.25, mir: 3 },
  orta: { ad: 'Orta', post: true, msaa: 2, shadow: 1024, view: 8, dens: .7, dpr: 1.5, mir: 2 },
  yuksek: { ad: 'Yüksek', post: true, msaa: 4, shadow: 2048, view: 10, dens: 1, dpr: 1.75, mir: 2 },
  ultra: { ad: 'Ultra', post: true, msaa: 4, shadow: 4096, view: 12, dens: 1.5, dpr: 2, mir: 1 }
};
function autoTier() {
  if (save.autoTier && TIERS[save.autoTier]) return save.autoTier;
  let gpu = '';
  const c = document.createElement('canvas').getContext('webgl2');
  if (c) { const e = c.getExtension('WEBGL_debug_renderer_info'); gpu = e ? String(c.getParameter(e.UNMASKED_RENDERER_WEBGL)) : ''; const l = c.getExtension('WEBGL_lose_context'); if (l) l.loseContext(); }
  if (/swiftshader|llvmpipe|basic render/i.test(gpu)) return 'dusuk';
  if (TOUCH) return /Apple|Adreno \(TM\) [78]|Mali-G7[1-9]|Mali-G[6-9]1[05]|Immortalis|Xclipse/i.test(gpu) ? 'orta' : 'dusuk';
  return /RTX|RX [67]\d{3}|RX 9|Apple M|Arc/i.test(gpu) ? 'yuksek' : 'orta';
}
const tierId = save.set.tier === 'oto' ? autoTier() : save.set.tier, Q = { ...(TIERS[tierId] || TIERS.orta) };

/* ================= Çizici ================= */
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: !Q.post, powerPreference: 'high-performance' }); } catch (e) {
  $('#load').innerHTML = '<p>Bu tarayıcı 3D grafik (WebGL 2) açamadı. Chrome, Edge, Safari veya Firefox\'un güncel sürümüyle dene.</p>'; throw e;
}
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(62, 1.7, .25, 2600), cock = new Cockpit();
const rearCam = new THREE.PerspectiveCamera(20, 4, .4, 2600);
const mirRT = new THREE.WebGLRenderTarget(TOUCH ? 768 : 1280, TOUCH ? 192 : 320, { type: THREE.HalfFloatType, samples: Q.msaa ? 2 : 0 });
const sky = new Sky(); scene.add(sky.mesh);
const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true; sun.shadow.mapSize.set(Q.shadow, Q.shadow);
const SR = 62; Object.assign(sun.shadow.camera, { left: -SR, right: SR, top: SR, bottom: -SR, near: 1, far: 420 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .06; sun.shadow.radius = 2;
const spot = new THREE.SpotLight(0xfff0d8, 0, 170, .42, .85, 1.35), pl = [new THREE.PointLight(0xffb566, 0, 42, 1.5), new THREE.PointLight(0xffb566, 0, 42, 1.5)];
scene.add(sun, sun.target, spot, spot.target, ...pl); scene.fog = new THREE.FogExp2(0xffffff, .001);
const precip = new Precip(scene), glows = new Glows(scene), parts = new Particles(scene), snd = new Sound(); snd.vol = save.set.vol;
const pipe = new Pipeline(renderer, scene, cam, cock.scene, cock.cam, Q);
let dscale = 1, W = 1, H = 1;
function resize() {
  W = innerWidth; H = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, Q.dpr) * dscale); renderer.setSize(W, H, false);
  for (const c of [cam, cock.cam, gcam]) { c.aspect = W / H; c.updateProjectionMatrix(); } pipe.size();
}

/* ================= Trafik filosu ================= */
const CAP = 12, CAPL = 26, WCAP = 130, WCAPL = 420, AOC = 90, POOLC = 260, NEAR_LOD = TOUCH ? 26 : 48;
class Fleet {
  constructor() {
    this.g = new THREE.Group(); scene.add(this.g); this.t = {};
    const pm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .30, metalness: .25 }), tm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .25 }), gm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .06, metalness: .2, envMapIntensity: 1.2 }), lm = lampMaterial(true);
    for (const { shape } of TRAFFIC) for (const lo of [false, true]) {
      const cap = lo ? CAPL : CAP, m = model(shape, lo), mk = (geo, mat, sh) => { const I = new THREE.InstancedMesh(geo, mat, cap); I.frustumCulled = false; I.castShadow = sh; I.receiveShadow = sh; I.count = 0; this.g.add(I); return I; };
      const lamp = m.lamp.clone(), il = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); lamp.setAttribute('iLamp', il);
      const e = this.t[shape + (lo ? '~' : '')] = { m, il, cap, a: [mk(m.paint, pm, true), mk(m.trim, tm, true), mk(m.glass, gm, false), mk(lamp, lm, false)], n: 0 };
      for (let i = 0; i < cap; i++) e.a[0].setColorAt(i, new THREE.Color(1, 1, 1));
    }
    this.wm = new THREE.InstancedMesh(wheelGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .45 }), WCAP); this.wm.frustumCulled = false; this.wm.castShadow = true; this.g.add(this.wm);
    this.wl = new THREE.InstancedMesh(wheelGeometryLow(), this.wm.material, WCAPL); this.wl.frustumCulled = false; this.g.add(this.wl);
    const ao = canvasTex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 18, 64, 64, 64); r.addColorStop(0, 'rgba(0,0,0,.85)'); r.addColorStop(.6, 'rgba(0,0,0,.45)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.ao = new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial({ map: ao, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), AOC);
    const pool = canvasTex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, '#fff'); r.addColorStop(.35, '#777'); r.addColorStop(1, '#000'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
    this.pool = new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial({ map: pool, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), POOLC);
    for (let i = 0; i < POOLC; i++) this.pool.setColorAt(i, new THREE.Color(0, 0, 0));
    for (const o of [this.ao, this.pool]) { o.frustumCulled = false; o.renderOrder = 2; this.g.add(o); }
    this.M = new THREE.Matrix4(); this.M2 = new THREE.Matrix4(); this.W = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.v = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1); this.c = new THREE.Color();
  }
  begin() { for (const k in this.t) this.t[k].n = 0; this.nw = this.nl = this.na = this.np = 0; }
  add(v, M, day, r) {
    let lo = r > NEAR_LOD || r < -NEAR_LOD * .5, e = this.t[v.shape + (lo ? '~' : '')]; if (!lo && e.n >= e.cap) { lo = true; e = this.t[v.shape + '~']; } const i = e.n; if (i >= e.cap) return; e.n++;
    for (const a of e.a) a.setMatrixAt(i, M); e.a[0].setColorAt(i, v.color);
    const bl = v.blink; e.il.setXYZW(i, day ? .25 : 3.2, v.brk ? (day ? 2.6 : 3.4) : day ? .12 : .75, v.sig < 0 || v.haz ? bl * 2.6 : 0, v.sig > 0 || v.haz ? bl * 2.6 : 0);
    if (r < 260) for (const w of e.m.wheels) { if (lo ? this.nl >= WCAPL : this.nw >= WCAP) break; this.M2.makeTranslation(w.x, w.r, w.z); if (w.x < 0) this.M2.multiply(FLIP); this.M2.multiply(this.W.makeRotationX((w.x < 0 ? 1 : -1) * v.roll / w.r)); this.M2.scale(this.v.set(w.w, w.r, w.r)); this.M2.premultiply(M); if (lo) this.wl.setMatrixAt(this.nl++, this.M2); else this.wm.setMatrixAt(this.nw++, this.M2); }
    this.shade(M, e.m.W * 1.25, e.m.L * 1.12);
  }
  shade(M, w, l) { if (this.na < AOC) this.ao.setMatrixAt(this.na++, this.M2.makeScale(w, 1, l).setPosition(0, .025, 0).premultiply(M)); }
  light(M, x, z, w, l, r, g, b) { if (this.np >= POOLC) return; this.pool.setMatrixAt(this.np, this.M2.makeScale(w, 1, l).setPosition(x, .04, z).premultiply(M)); this.pool.setColorAt(this.np++, this.c.setRGB(r, g, b)); }
  end() {
    for (const k in this.t) { const e = this.t[k]; for (const a of e.a) { a.count = e.n; a.visible = e.n > 0; a.instanceMatrix.needsUpdate = true; } e.a[0].instanceColor.needsUpdate = true; e.il.needsUpdate = true; }
    this.wm.count = this.nw; this.wm.instanceMatrix.needsUpdate = true; this.wl.count = this.nl; this.wl.instanceMatrix.needsUpdate = true; this.ao.count = this.na; this.ao.instanceMatrix.needsUpdate = true; this.pool.count = this.np; this.pool.visible = this.np > 0; this.pool.instanceMatrix.needsUpdate = true; this.pool.instanceColor.needsUpdate = true;
  }
}
const FLIP = new THREE.Matrix4().makeRotationY(Math.PI);

const fleet = new Fleet();

/* ================= Oyuncu aracı ================= */
const paintMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .34, metalness: .45, clearcoat: 1, clearcoatRoughness: .04 });
const extTrim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .3 }), extGlass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .04, metalness: .3, envMapIntensity: 1.3 }), extLamp = lampMaterial(false), wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .38, metalness: .6 });
class Exterior {
  constructor() { this.g = new THREE.Group(); }
  set(spec) {
    const m = this.m = model(spec.shape); this.g.clear(); this.w = [];
    for (const [k, mt] of [['paint', paintMat], ['trim', extTrim], ['glass', extGlass], ['lamp', extLamp]]) { const o = new THREE.Mesh(m[k], mt); o.castShadow = k !== 'lamp'; o.receiveShadow = true; this.g.add(o); }
    for (const w of m.wheels) { const p = new THREE.Group(), r = new THREE.Mesh(wheelGeometry(), wheelMat); r.scale.set(w.w, w.r, w.r); r.castShadow = true; const f = new THREE.Group(); if (w.x < 0) f.rotation.y = Math.PI; f.add(r); p.add(f); p.position.set(w.x, w.r, w.z); this.g.add(p); this.w.push({ p, r, front: w.front, rad: w.r, s: w.x < 0 ? 1 : -1 }); }
    return m;
  }
  pose(roll, steer) { for (const w of this.w) { w.r.rotation.x = w.s * roll / w.rad; if (w.front) w.p.rotation.y = -steer * .42; } }
}
const ext = new Exterior();

/* ================= Garaj sahnesi ================= */
const gar = new THREE.Scene(), gcam = new THREE.PerspectiveCamera(34, 1.7, .1, 100);
{
  gar.background = new THREE.Color(0x17191b); gar.fog = new THREE.Fog(0x17191b, 14, 34);
  const es = new THREE.Scene(); es.background = new THREE.Color(.10, .105, .115);
  const em = (x, y, z, w, h, k, c = [1, 1, 1]) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c.map((q) => q * k)), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); es.add(m); };
  em(0, 9, 0, 3, 16, 9); em(-5, 8, 0, 1.2, 16, 6); em(5, 8, 0, 1.2, 16, 6); em(-12, 3, 4, 7, 5, 1.6, [1, .86, .7]); em(12, 3, -4, 7, 5, 1.4, [.75, .87, 1]); em(0, 2.5, 14, 14, 3, .8);
  const p = new THREE.PMREMGenerator(renderer), tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; gar.environment = p.fromScene(es, .01).texture; renderer.toneMapping = tm; p.dispose();
  const fl = canvasTex(1024, 1024, (g) => { g.fillStyle = '#34373a'; g.fillRect(0, 0, 1024, 1024); const R = rng(3); for (let i = 0; i < 26000; i++) { const v = R() * 255 | 0; g.fillStyle = `rgba(${v},${v},${v},.045)`; g.fillRect(R() * 1024, R() * 1024, 1 + R() * 3, 1 + R() * 3); } g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 3; for (const k of [256, 512, 768]) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 1024); g.moveTo(0, k); g.lineTo(1024, k); g.stroke(); } });
  const f = new THREE.Mesh(new THREE.CircleGeometry(24, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: fl, roughness: .34, metalness: .1, envMapIntensity: .55 })); f.receiveShadow = true; gar.add(f);
  const wl = canvasTex(2048, 512, (g) => { g.fillStyle = '#4b4d4e'; g.fillRect(0, 0, 2048, 512); const R = rng(9); for (let i = 0; i < 9000; i++) { const v = R() * 255 | 0; g.fillStyle = `rgba(${v},${v},${v},.04)`; g.fillRect(R() * 2048, R() * 512, 2 + R() * 9, 2 + R() * 5); } g.fillStyle = '#f5c518'; g.fillRect(0, 322, 2048, 26); g.fillStyle = '#2b2d2f'; g.fillRect(0, 348, 2048, 164); for (let i = 0; i < 16; i++) { g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(i * 128, 0, 4, 512); } });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 6, 16, 1, true), new THREE.MeshStandardMaterial({ map: wl, roughness: .85, side: THREE.BackSide, envMapIntensity: .75 })); wall.position.y = 3; gar.add(wall);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 5.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: fleet.ao.material.map, transparent: true, depthWrite: false })); sh.position.y = .012; gar.add(sh);
  // Park yeri çizgileri
  for (const x of [-1.75, 1.75]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(.1, 6.4).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf5c518, roughness: .6 })); l.position.set(x, .006, 0); l.receiveShadow = true; gar.add(l); }
  for (const x of [-5, 0, 5]) { const t = new THREE.Mesh(new THREE.BoxGeometry(x ? .16 : .3, .05, 13), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 4.8) })); t.position.set(x, 5.2, 0); gar.add(t); }
  const k = new THREE.DirectionalLight(0xffffff, 1.7); k.position.set(2.2, 8, 2.4); k.castShadow = true; k.shadow.mapSize.set(1024, 1024); Object.assign(k.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, far: 14 }); k.shadow.radius = 5; k.shadow.normalBias = .03; gar.add(k);
}
const gRot = { y: .75, v: 0, drag: false };

/* ================= Oyun durumu ================= */
const MODES = {
  sonsuz: { ad: 'Sonsuz', notr: 'Tek yön, dört şerit. Araç dağılana kadar git.' }, cift: { ad: 'Çift yön', notr: 'Karşı şeritte puan iki katı, hata payı yok.', two: true },
  zaman: { ad: 'Zamana karşı', notr: 'Her kilometrede kontrol noktası. Süre biterse yarış biter.' }, serbest: { ad: 'Serbest sürüş', notr: 'Hasar yok, süre yok. Sadece yol.' }
};
const MIS = [
  ['İlk vardiya', 'otoyol', 'gunduz', 'acik', 0, { km: 2.5 }, '2,5 km sür', 600], ['Makas ustası', 'otoyol', 'gunbatimi', 'acik', 0, { near: 10 }, '10 aracı yakından sıyır', 900],
  ['Gece mesaisi', 'sehir', 'gece', 'acik', 0, { km: 3, sure: 105 }, '3 km\'yi 105 saniyede geç', 1300], ['Islak zemin', 'otoyol', 'gunduz', 'yagmur', 0, { km: 3, hasar: .35 }, 'Yağmurda 3 km, hasar %35\'i geçmesin', 1700],
  ['Uzun nefes', 'col', 'gunduz', 'acik', 0, { hiz: 160, sn: 25 }, 'Toplam 25 saniye 160 km/sa üstünde kal', 2200], ['Karşı şerit', 'sahil', 'gunbatimi', 'acik', 1, { ters: 1200 }, 'Karşı şeritte 1.200 m git', 2800],
  ['Beyaz cehennem', 'kar', 'gunduz', 'yagmur', 0, { km: 4, sure: 175 }, 'Kar altında 4 km, 175 saniye', 3400], ['Zincir', 'sehir', 'gunduz', 'acik', 0, { combo: 8 }, 'Tek seferde 8\'li makas zinciri kur', 4200],
  ['Sis perdesi', 'otoyol', 'gunduz', 'sis', 1, { km: 4, hasar: .4 }, 'Siste çift yön 4 km, hasar en çok %40', 5200], ['Roket', 'col', 'gunbatimi', 'acik', 0, { hiz: 220, sn: 20 }, 'Toplam 20 saniye 220 km/sa üstünde kal', 6500],
  ['Fırtına kuryesi', 'sehir', 'gece', 'yagmur', 0, { km: 6, sure: 200 }, 'Yağmurlu gecede 6 km, 200 saniye', 8500], ['Efsane', 'kar', 'gece', 'acik', 1, { near: 25, sure: 240 }, '240 saniyede 25 makas, çift yön', 14000]
].map(([ad, map, time, wx, two, goal, metin, odul], i) => ({ i, ad, map, time, wx, two: !!two, goal, metin, odul }));

let world = null, atm = null, run = null, state = 'menu', spec = PLAYER_CARS[0], mdl = null, last = 0, T = 0, frame = 0;
const P = {}, inp = { steer: 0, thr: 0, brk: 0, hb: 0, nit: 0, horn: 0 }, keys = {}, touch = { l: 0, r: 0, g: 0, b: 0, n: 0, h: 0 }, look = { x: 0, y: 0, tx: 0, ty: 0, drag: null };
let tiltV = 0, slideV = 0, yon = 'ok', camMode = save.set.cam || 0;
const NEAR_D = 1.2, tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), carQ = new THREE.Quaternion(), carP = new THREE.Vector3(), carM = new THREE.Matrix4(), eul = new THREE.Euler(0, 0, 0, 'YXZ'), fr = {}, tq = new THREE.Quaternion();
const upg = (k) => (save.up[spec.id] || {})[k] || 0;

function pickCar(id) {
  spec = PLAYER_CARS.find((c) => c.id === id) || PLAYER_CARS[0]; mdl = ext.set(spec); paintMat.color.set(save.renk[spec.id] || spec.renk);
  gar.add(ext.g); ext.g.position.set(0, 0, 0); ext.g.rotation.set(0, 0, 0); ext.g.visible = true; ext.pose(0, .5); extLamp.userData.lamp.value.set(1.6, .5, 0, 0);
}

function start(cfg) {
  snd.init(); snd.engine(spec.ses); if (run && run.cm !== undefined) camMode = run.cm;
  const m = cfg.mis, two = m ? m.two : !!MODES[cfg.mod].two, th = THEMES[cfg.map];
  if (world) world.dispose(); parts.clear();
  world = new World(scene, cfg.map, two, (Math.random() * 1e6) | 0, Q); atm = atmosphere(cfg.time, cfg.wx, th);
  const env = sky.set(renderer, atm, th.g[1]); scene.environment = env; cock.scene.environment = env; scene.fog.color.copy(atm.fogColor); scene.fog.density = atm.fog;
  sun.color.copy(atm.sunC); cock.sun.color.copy(atm.sunC); wet.uWet.value = atm.wet; wet.uSnow.value = th.snow ? (atm.snowfall ? 1 : .8) : 0; world.atmos(atm); precip.set(atm);
  Object.assign(P, { s: 260, d: LANE * .5, v: 22, psi: 0, steer: 0, thr: 0, brk: 0, gear: 2, rpm: 2500, shift: 0, nitro: .5, hp: 1, roll: 0, rx: 0, rz: 0, vrx: 0, vrz: 0, ax: 0, slip: 0, slide: 0, scrape: 0, shake: 0, sig: 0, sigT: 0, lights: atm.lightsOn, flash: 0, hurt: 0, wreck: 0, nit: 0, spinV: 0, aLat: 0 });
  P.gear = spec.gears === 1 ? 1 : 3;
  run = { cfg, mis: m, two, th, score: 0, dist: 0, s0: P.s, t: 0, near: 0, combo: 0, comboT: 0, maxCombo: 0, top: 0, hiz: 0, ters: 0, time: cfg.mod === 'zaman' ? 42 : 0, cpN: 1, cpS: P.s + 1000, cars: [], end: 0, tick: 0 };
  scene.add(ext.g); cock.build(spec, mdl, paintMat, mirRT.texture);
  world.update(P.s, 99); traffic.fill();
  cp.visible = cfg.mod === 'zaman'; state = 'run'; pipe.setScenes(scene, cam); document.body.dataset.s = 'run'; snd.play(true); camInit = false;
  $('#goal').textContent = m ? m.metin : ''; $('#hud').classList.toggle('timed', cfg.mod === 'zaman' || !!(m && m.goal.sure)); toast(m ? m.ad : th.ad, m ? m.metin : MODES[cfg.mod].ad, 2.6);
}
let camInit = false;

/* ---------- Trafik mantığı ---------- */
const PAL = [0xe9ebec, 0xe9ebec, 0xd5d8da, 0x16181b, 0x16181b, 0x63686e, 0x8d9399, 0x8d9399, 0x9c1a18, 0x1c3f73, 0x274b3a, 0xa38f6c, 0x5b1f24, 0x2c6fa8];
const lanes = (two, dir) => dir > 0 ? (two ? [LANE * .5, LANE * 1.5] : [-LANE * 1.5, -LANE * .5, LANE * .5, LANE * 1.5]) : two ? [-LANE * 1.5, -LANE * .5] : [-1.5, -.5, .5, 1.5].map((k) => MEDIAN + k * LANE);
const traffic = {
  make(s, dir) {
    const L = lanes(run.two, dir), city = run.th.city; let r = Math.random() * 100, tp = TRAFFIC[0]; for (const t of TRAFFIC) { if ((r -= t.w) < 0) { tp = t; break; } }
    const m = model(tp.shape), fastFirst = dir > 0 || !run.two; let li = Math.random() * L.length | 0; if (m.big) li = dir > 0 ? L.length - 1 - (Math.random() < .3 ? 1 : 0) : (Math.random() < .3 ? 1 : 0);
    const d = L[li]; for (const o of run.cars) if (Math.abs(o.s - s) < (o.L + m.L) / 2 + 11 && Math.abs(o.d - d) < 2.4) return null;
    const left = dir > 0 ? 1 - li / Math.max(1, L.length - 1) : li / Math.max(1, L.length - 1), v0 = lerp(tp.v[0], tp.v[1], Math.random() * .5 + left * .5) * (run.th.snow ? .78 : .93) * (atm.wet > .5 ? .9 : 1);
    const c = new THREE.Color(m.big ? [0xf0f0ee, 0xc8321f, 0x2a5ea8, 0xe0a51a, 0xf0f0ee][Math.random() * 5 | 0] : city && tp.shape === 'serce' && Math.random() < .35 ? 0xf2b705 : PAL[Math.random() * PAL.length | 0]);
    return { shape: tp.shape, L: m.L, W: m.W, H: m.H, big: m.big, m, s, d, d0: d, d1: d, lt: 1, dir, v: v0, v0, a: 0, color: c, sig: 0, sigT: 0, blink: 0, bt: Math.random(), brk: false, haz: 0, roll: 0, yaw: 0, spin: 0, wait: 2 + Math.random() * 8, passed: s < P.s, hit: 0, rel: 0, care: Math.random() };
  },
  target() { return Math.round((run.two ? 20 : 34) * save.set.dens * (run.mis ? 1 : 1 + Math.min(.35, run.dist / 9000))); },
  fill() { for (let i = 0; i < 200 && run.cars.filter((c) => c.dir > 0).length < this.target(); i++) { const c = this.make(P.s + 40 + Math.random() * 690, 1); if (c) run.cars.push(c); } for (let i = 0; i < 100 && run.cars.filter((c) => c.dir < 0).length < this.opp(); i++) { const c = this.make(P.s + 140 + Math.random() * 760, -1); if (c) run.cars.push(c); } },
  opp() { return Math.round((run.two ? 17 : 15) * save.set.dens); },
  free(c, d) { // hedef şerit boş mu
    for (const o of run.cars) if (o !== c && Math.abs(o.d1 - d) < 2 && o.dir === c.dir) { const g = Math.abs(o.s - c.s) - (o.L + c.L) / 2; if (g < 9 + Math.max(0, (o.s < c.s ? o.v - c.v : c.v - o.v)) * 2.2) return false; }
    const g = Math.abs(P.s - c.s) - (mdl.L + c.L) / 2; if (Math.abs(P.d - d) < 2.6 && g < 7 + (P.s < c.s ? Math.max(0, P.v - c.v) * 1.9 : 4)) return false; return true;
  },
  change(c, sg, L) { const i = L.findIndex((x) => Math.abs(x - c.d1) < .5), n = L[i + sg]; if (n === undefined || !this.free(c, n)) return false; c.sig = sg; c.sigT = .9; c.next = n; return true; },
  update(dt) {
    const A = run.cars; let nf = 0, nb = 0;
    for (let i = A.length - 1; i >= 0; i--) { const c = A[i], r = c.s - P.s; if (r < -130 || r > 960) A.splice(i, 1); else c.dir > 0 ? nf++ : nb++; }
    for (let k = 0; k < 2 && nf < this.target(); k++) { const c = this.make(P.v < 20 && Math.random() < .5 ? P.s - 110 : P.s + 500 + Math.random() * 300, 1); if (c) { nf++; if (c.s < P.s) { c.v0 = Math.max(c.v0, 26); } A.push(c); } }
    if (nb < this.opp()) { const c = this.make(P.s + 620 + Math.random() * 400, -1); if (c) A.push(c); }
    for (const c of A) {
      let gap = 400, lv = c.v;
      for (const o of A) if (o !== c && o.dir === c.dir && Math.abs(o.d - c.d) < (o.W + c.W) / 2 + .25) { const g = (o.s - c.s) * c.dir - (o.L + c.L) / 2; if (g > -2 && g < gap) { gap = g; lv = o.v; } }
      if (c.dir > 0 && Math.abs(P.d - c.d) < (mdl.W + c.W) / 2 + .1) { const g = P.s - c.s - (mdl.L + c.L) / 2; if (g > -1 && g < gap) { gap = g; lv = P.v; } }
      if (c.hit) { c.a = -5.5; c.haz = 1; c.yaw += c.spin * dt; c.spin *= Math.exp(-2.2 * dt); c.d += c.vd * dt; c.vd *= Math.exp(-2.5 * dt); c.d1 = c.d; } else {
        const s0 = 3.5, ss = s0 + Math.max(0, c.v * 1.25 + c.v * (c.v - lv) / (2 * Math.sqrt(1.6 * 3.2))); c.a = 1.6 * (1 - (c.v / c.v0) ** 4 - (ss / Math.max(gap, .5)) ** 2); c.a = Math.max(-8.5, c.a);
        // Şerit değiştirme
        c.wait -= dt;
        if (c.sigT > 0) { if ((c.sigT -= dt) <= 0) { if (this.free(c, c.next)) { c.d0 = c.d; c.d1 = c.next; c.lt = 0; } else c.sig = 0; } } else if (c.lt < 1) { const o = c.d; c.lt = Math.min(1, c.lt + dt / (c.big ? 4 : 2.7)); c.d = lerp(c.d0, c.d1, c.lt * c.lt * (3 - 2 * c.lt)); c.yaw = Math.atan2(c.d - o, Math.max(4, c.v) * dt) * c.dir; if (c.lt >= 1) { c.sig = 0; c.yaw = 0; } } else if (c.dir > 0) {
          const L = lanes(run.two, 1);
          if (P.flash > 0 && Math.abs(P.d - c.d) < 1.9 && c.s > P.s && c.s - P.s < 85 && c.wait < 6) { c.wait = 7; if (!this.change(c, 1, L)) this.change(c, -1, L); } else if (c.wait < 0) {
            c.wait = 3 + Math.random() * 7; if (gap < 45 && lv < c.v0 - 2.5) { if (!this.change(c, -1, L)) this.change(c, 1, L); } else if (Math.random() < .18) this.change(c, Math.random() < .75 ? 1 : -1, L);
          }
        }
      }
      c.v = Math.max(0, c.v + c.a * dt); c.s += c.v * c.dir * dt; c.roll += c.v * dt; c.brk = c.a < -.9; c.bt = (c.bt + dt * 1.5) % 1; c.blink = c.bt < .5 ? 1 : 0;
      // Oyuncuyla ilişki
      const ds = c.s - P.s, lat = Math.abs(c.d - P.d) - (c.W + mdl.W) / 2, rel = P.v - c.v * c.dir;
      if (!c.passed && ds < 0) {
        c.passed = true; const opp = c.dir < 0;
        if (!P.wreck && lat < (opp ? 1.5 : NEAR_D) + .001 && rel > 5 && P.v > 16 && !c.hit) nearMiss(c, opp, lat);
        if (lat < 6) snd.pass((c.d - P.d) / 4, Math.abs(rel), c.big);
      } else if (c.passed && ds > 6) c.passed = false;
      const over = (c.L + mdl.L) / 2 - Math.abs(ds); if (over > 0 && lat < 0 && !c.cd) collide(c, ds, over, -lat); if (c.cd) c.cd = Math.max(0, c.cd - dt);
    }
  }
};

function nearMiss(c, opp, lat) {
  run.near++; run.combo = run.comboT > 0 ? run.combo + 1 : 1; run.comboT = 4.2; run.maxCombo = Math.max(run.maxCombo, run.combo); P.nitro = Math.min(1, P.nitro + (opp ? .16 : .1) + upg('nitro') * .01);
  const pts = Math.round((opp ? 220 : 100) * Math.min(run.combo, 10) * (lat < .45 ? 1.5 : 1)); run.score += pts; if (run.cfg.mod === 'zaman') run.time += .6; snd.combo(run.combo);
  toast(run.combo > 1 ? `Makas x${run.combo}` : lat < .45 ? 'Kıl payı' : 'Makas', `+${tr(pts)}`, 1.1, true);
}
function damage(k) { if (run.cfg.mod === 'serbest' && !run.mis) return; P.hp = Math.max(0, P.hp - k); P.hurt = Math.min(1, P.hurt + k * 2.2); run.combo = 0; run.comboT = 0; if (P.hp <= 0 && !P.wreck) { P.wreck = 1; run.end = 1.7; snd.crash(1); if (camMode !== 2) { run.cm = camMode; camMode = 2; camInit = false; } } }
function sparks(x, z, n) { for (let i = 0; i < n; i++) { tmp.set(x, .4 + Math.random() * .5, z + (Math.random() - .5) * 2).applyMatrix4(carM); tmp2.set((Math.random() - .5) * 5, 1 + Math.random() * 3, -P.v * .75 + (Math.random() - .5) * 6).applyQuaternion(carQ); parts.emit(true, tmp, tmp2, { life: .25 + Math.random() * .4, s0: .10, s1: .03, g: 9, drag: .6, c: [9, 4.6, 1.3] }); } }
function collide(c, ds, over, pen) {
  const rel = P.v - c.v * c.dir, side = pen < .45 && Math.abs(rel) < 60, sg = Math.sign(P.d - c.d) || 1; c.cd = .35;
  if (side && !(Math.abs(rel) > 34 && pen > .35)) {
    P.d += sg * (pen + .06); P.psi += sg * .035; P.v *= .975; c.d0 = c.d; c.vd = -sg * 1.4; if (c.dir < 0 || Math.abs(rel) > 18) { c.hit = 1; c.spin = -sg * .5 * Math.random(); } else { c.lt = 0; c.d0 = c.d - sg * .3; c.d = c.d0; }
    const k = .035 + Math.abs(rel) * .0028; damage(k); P.shake = .5; snd.crash(.25); sparks(-sg * mdl.W / 2, 0, 16); buzz(40);
  } else {
    const dv = Math.abs(rel), front = ds > 0; const heavy = c.big ? .92 : c.shape === 'van' ? .7 : .58; damage(front && dv > 8 ? 1 : dv < 4 ? dv * .008 : dv * dv * (c.big ? .00115 : .00088)); snd.crash(clamp(dv / 28)); P.shake = clamp(dv / 14, .3, 1.6); buzz(dv > 12 ? [80, 40, 160] : 50);
    if (front) { P.v = Math.max(0, P.v - rel * heavy); c.v = c.dir > 0 ? c.v + rel * (1 - heavy) * .9 : Math.max(0, c.v - dv * .5); P.s = c.s - (c.L + mdl.L) / 2 - .05; if (P.v > c.v * c.dir) P.v = Math.max(0, c.v * c.dir - .5); } else { P.v += Math.min(8, -rel * .4); c.v *= .5; }
    if (dv > 7) { c.hit = 1; c.vd = -sg * Math.min(3, dv * .1); c.spin = -sg * Math.min(1.6, dv * .045); P.psi += sg * Math.min(.12, dv * .003); sparks(0, -mdl.L / 2, 34); for (let i = 0; i < 14; i++) { tmp.set((Math.random() - .5) * mdl.W, .6, -mdl.L / 2).applyMatrix4(carM); parts.emit(false, tmp, tmp2.set((Math.random() - .5) * 3, 1 + Math.random() * 2, (Math.random() - .5) * 3), { life: 1 + Math.random(), s0: .8, s1: 3.2, c: [.35, .35, .36], a: .35 }); } }
  }
}
const buzz = (p) => { if (TOUCH && navigator.vibrate) navigator.vibrate(p); };

/* ---------- Sürüş fiziği ---------- */
const PCURVE = [[0, .03], [.12, .13], [.25, .31], [.4, .54], [.55, .75], [.7, .91], [.85, 1], [1, .96], [1.1, .6]];
const pcurve = (x) => { for (let i = 1; i < PCURVE.length; i++) if (x <= PCURVE[i][0]) { const [a, b] = PCURVE[i - 1], [c, d] = PCURVE[i]; return lerp(b, d, (x - a) / (c - a)); } return .4; };
const gearTop = (i) => spec.vmax / 3.6 * 1.07 * (i / spec.gears) ** (1.25 - .05 * spec.gears);
function shiftTo(g) { if (g === P.gear || g < 1 || g > spec.gears || P.shift > 0) return; if (g < P.gear && P.v / gearTop(g) > 1.04) return; P.gear = g; P.shift = .16; snd.shift(); }
const AGIL = [.8, 1, 1.3];
function phys(dt) {
  const th = run.th, G = 9.81, tun = world.inTunnel(P.s), wetK = atm.wet * (1 - tun), snowK = th.snow ? (atm.snowfall ? 1 : .7) * (1 - tun) : 0, awd = spec.awd;
  const mu = spec.mu * (1 + upg('lastik') * .035) * (1 - wetK * (.27 - awd * .06)) * (1 - snowK * (.36 - awd * .12)), Pw = spec.hp * 735.5 * (1 + upg('motor') * .07);
  const dead = P.wreck, ti = dead ? 0 : inp.steer, A = run.analog;
  const ag = AGIL[save.set.cev] || AGIL[1], sr = dt * (ti === 0 || ti * P.steer < 0 ? 10 : 6);
  P.steer = A ? damp(P.steer, ti, 16, dt) : P.steer + clamp(ti - P.steer, -sr, sr);
  P.thr = damp(P.thr, dead ? 0 : inp.thr, 11, dt); P.brk = damp(P.brk, dead ? .5 : inp.brk, 13, dt);
  world.path.at(P.s, fr);
  // Güç aktarma
  const av = Math.abs(P.v), top = gearTop(P.gear); let rx = av / top;
  if (P.shift > 0) P.shift -= dt;
  const nitOn = inp.nit && P.nitro > .01 && P.thr > .3 && !dead; P.nit = damp(P.nit, nitOn ? 1 : 0, 7, dt); P.nitro = clamp(P.nitro + dt * (nitOn ? -.24 + upg('nitro') * .02 : .014), 0, 1);
  let F;
  if (spec.gears === 1) { P.rpm = rx * spec.red; F = Math.min(mu * spec.kg * G * .92, Pw / Math.max(av, 1)) * P.thr * (rx > 1 ? 0 : 1); } else {
    if (!save.set.manual && P.shift <= 0 && P.v >= 0) { const up = .60 + .35 * P.thr, dn = .30 + .42 * P.thr; if (rx > up && P.gear < spec.gears) shiftTo(P.gear + 1); else if (P.gear > 1 && av / gearTop(P.gear - 1) < dn) shiftTo(P.gear - 1); }
    rx = Math.max(rx, P.gear === 1 ? .22 + .22 * P.thr : .1); const tr2 = rx * spec.red; P.rpm = damp(P.rpm, Math.min(tr2, spec.red * 1.01) + (P.shift > 0 ? -300 : 0), 16, dt);
    F = P.shift > 0 ? 0 : rx > 1.005 ? 0 : Pw * .9 * pcurve(rx) / Math.max(av, top * .16) * P.thr; F = Math.min(F, mu * spec.kg * G * (.45 + awd * .5)); if (rx > 1) P.rpm = spec.red * (.97 + Math.random() * .03);
  }
  // Boyuna: kalkış gücü beygir/ağırlıktan, hız arttıkça yumuşakça azalır; gaz bırakılınca araç belirgin yavaşlar, fren çok serttir
  const vm = spec.vmax / 3.6, A0 = clamp(12.5 * (Pw / 735.5 / spec.kg * 1000 / 330) ** .35, 7.5, 18) * (1 - wetK * .12 - snowK * .25), bmax = 40 * spec.brake / 12 * (1 + upg('fren') * .05) * (1 - wetK * .22) * (1 - snowK * .4);
  let ax = save.set.manual && rx > 1.005 ? 0 : A0 * P.thr * Math.max(0, 1 - av / vm) ** .78;
  ax += P.nit * 5 * clamp((vm * 1.06 - av) / 6) - ((1 - P.thr) * 4.2 + (av > vm && P.nit < .3 ? 2 : 0)) * Math.sign(P.v) * clamp(av) - G * Math.sin(Math.atan(fr.g)) * .25;
  if (P.v > .4 || P.brk < .1) ax -= (P.brk * bmax + inp.hb * 4.5) * Math.sign(P.v || 1) * (av > .1 ? 1 : 0); else if (P.brk > .3 && P.thr < .2 && !dead) ax = P.v > -6 ? -2.5 : 0;
  const pv = P.v; P.v += ax * dt; if (pv > 0 && P.v < 0 && P.brk < .3) P.v = 0; P.ax = damp(P.ax, (P.v - pv) / dt, 9, dt);
  // Yanal
  // Yanal: direksiyon açısı yana gidiş hızını belirler; tepki her hızda aynıdır, pahalı araç daha çeviktir. Takip kapalıyken viraj aracı dışa taşır
  const as = save.set.assist, kc = as > .9 ? 1 : as > .4 ? .6 : 0, U = (5.2 + 2.3 * Math.sqrt(spec.fiyat / 260000)) * ag * (1 + upg('lastik') * .03) * (1 - wetK * .1) * (1 - snowK * .2);
  const hbk = inp.hb && av > 8, rt = Math.abs(ti) > .04 ? 7 : 5.5, hedef = P.steer * Math.min(U, av * .32) * (hbk ? 1.35 : 1) / Math.max(av, 3) * Math.sign(P.v || 1), dm = .4 * U * rt / Math.max(av, 3), dps = (hedef - P.psi) * rt;
  P.psi = clamp(P.psi + (dps + clamp(fr.k * P.v * (1 - kc), -dm, dm)) * dt, -.75, .75); P.aLat = damp(P.aLat, clamp(dps * P.v, -12, 12), 8, dt);
  P.slip = damp(P.slip, clamp((hbk ? .8 : 0) + (P.brk > .9 && av > 12 ? .4 : 0) + (Math.abs(P.steer) > .95 && av > 30 ? .15 : 0)), 9, dt);
  P.slide = damp(P.slide, hbk ? P.steer * .30 : 0, 4, dt);
  P.d += P.v * Math.sin(P.psi) * dt + P.slide * av * -.05 * dt; P.s += P.v * Math.cos(P.psi) / (1 + fr.k * P.d) * dt; P.roll += P.v * dt;
  // Bariyer
  const lm = HALF - .32 - mdl.W / 2; P.scrape = damp(P.scrape, 0, 8, dt);
  if (Math.abs(P.d) > lm) { const sg = Math.sign(P.d), vn = Math.max(0, P.v * Math.sin(P.psi) * sg); P.d = sg * lm; if (vn > .5) { damage(vn * vn * .003 + .003); if (vn > 2.4) { snd.crash(clamp(vn / 9, .15, 1)); P.shake = clamp(vn / 6, .2, 1.2); buzz(50); } P.v *= 1 - clamp(vn * .035, 0, .45); } P.psi = -sg * Math.min(.06, Math.abs(P.psi) * .3 + .008); P.v -= P.v * .10 * dt; P.scrape = av > 6 ? 1 : 0; if (Math.random() < dt * 60 && av > 8) sparks(sg * mdl.W / 2, (Math.random() - .5) * mdl.L, 3); }
  // Süspansiyon yayları
  const tx = clamp(P.ax, -12, 9) * .0042, tz = clamp(P.aLat, -11, 11) * .0052; P.vrx += ((tx - P.rx) * 95 - P.vrx * 11) * dt; P.vrz += ((tz - P.rz) * 80 - P.vrz * 10) * dt; P.rx += P.vrx * dt; P.rz += P.vrz * dt;
  if (Math.abs(P.steer) > .55 && av > 14 && Math.abs(P.psi) > .02) { P.sig = Math.sign(P.steer); P.sigT = 1; } else if ((P.sigT -= dt) < 0) P.sig = 0;
}

/* ---------- Kurallar ---------- */
function rules(dt) {
  const kmh = P.v * 3.6; run.t += dt; run.dist = P.s - run.s0; run.top = Math.max(run.top, kmh); run.comboT -= dt; if (run.comboT <= 0) run.combo = 0;
  const opp = run.two && P.d < -.4 && P.v > 12; if (!P.wreck) { run.score += P.v * dt * (kmh > 100 ? 1.6 : .8) * (opp ? 2 : 1) * (kmh > 200 ? 1.5 : 1); if (opp) run.ters += P.v * dt; }
  if (run.cfg.mod === 'zaman') { run.time -= dt; if (P.s > run.cpS) { run.cpN++; run.cpS += 1000; const add = Math.max(15.5, 27 - run.cpN * .9); run.time += add; run.score += 500; snd.win(); toast('Kontrol noktası', `+${add.toFixed(0)} sn`, 1.6, true); } if (run.time <= 0) finish(false, 'Süre bitti'); else if (run.time < 6 && Math.floor(run.time) !== run.tick) { run.tick = Math.floor(run.time); snd.tick(1); } }
  const m = run.mis; if (m && state === 'run') {
    const g = m.goal; if (g.hiz && kmh > g.hiz) run.hiz += dt; let ok = true, pr = 0; const need = (v, n) => { pr = Math.max(pr, clamp(v / n)); if (v < n) ok = false; };
    if (g.km) need(run.dist / 1000, g.km); if (g.near) need(run.near, g.near); if (g.hiz) need(run.hiz, g.sn); if (g.ters) need(run.ters, g.ters); if (g.combo) need(run.maxCombo, g.combo); run.pr = pr;
    if (ok) finish(true, 'Görev tamam'); else if (g.sure && run.t > g.sure) finish(false, 'Süre yetmedi'); else if (g.hasar && 1 - P.hp > g.hasar) finish(false, 'Hasar sınırı aşıldı');
  }
  if (run.cfg.dene && run.t > 60) finish(false, 'Deneme bitti'); if (P.wreck && (run.end -= dt) <= 0) finish(false, 'Araç dağıldı');
}
function finish(win, title) {
  if (state !== 'run') return; state = 'end'; snd.play(false); const m = run.mis; let cash = run.cfg.dene ? 0 : Math.round(run.score / 4), first = false;
  if (m) { cash = Math.round(cash * .4); if (win) { first = !save.done[m.i]; cash += first ? m.odul : Math.round(m.odul * .25); save.done[m.i] = 1; } }
  const key = m ? 'g' + m.i : run.cfg.mod, rec = !m && !run.cfg.dene && run.score > (save.best[key] || 0) && run.cfg.mod !== 'serbest'; if (rec) save.best[key] = Math.round(run.score); save.cash += cash; store(); win ? snd.win() : snd.bad();
  $('#endT').textContent = title; $('#endS').textContent = rec ? `Yeni rekor: ${tr(run.score)} puan` : `${tr(run.score)} puan`;
  $('#endL').replaceChildren(...[['Mesafe', (run.dist / 1000).toFixed(2).replace('.', ',') + ' km'], ['Makas', tr(run.near)], ['En uzun zincir', 'x' + run.maxCombo], ['En yüksek hız', tr(run.top) + ' km/sa'], ['Süre', Math.floor(run.t / 60) + ':' + String(Math.floor(run.t % 60)).padStart(2, '0')], ['Kazanç', tr(cash) + ' ₺']].map(([a, b]) => { const d = document.createElement('div'); const x = document.createElement('span'), y = document.createElement('b'); x.textContent = a; y.textContent = b; d.append(x, y); return d; }));
  const nx = m && win && MIS[m.i + 1]; $('#endNext').hidden = !nx; document.body.dataset.s = 'end';
}

/* ---------- Kontrol noktası kapısı ---------- */
const cp = new THREE.Group(); { const g = new Geo(); for (const s of [-1, 1]) g.box(s * (HALF + .3), 3.4, 0, .5, 6.8, .5, 0xffffff); g.box(0, 6.6, 0, HALF * 2 + 1.1, .9, .4, 0xffffff); cp.add(new THREE.Mesh(g.build(), new THREE.MeshStandardMaterial({ color: 0xf5c518, emissive: 0xf5a800, emissiveIntensity: .8 }))); const t = new THREE.Mesh(new THREE.PlaneGeometry(9, .8), new THREE.MeshBasicMaterial({ map: canvasTex(1024, 92, (c) => { c.fillStyle = '#14171a'; c.fillRect(0, 0, 1024, 92); c.fillStyle = '#f5c518'; c.font = '800 70px Saira, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('KONTROL NOKTASI', 512, 50); }) })); t.position.set(0, 6.6, .22); cp.add(t); cp.visible = false; scene.add(cp); }

/* ---------- Kamera ve görsel güncelleme ---------- */
const chase = { y: 0 };
function visuals(dt) {
  const kmh = P.v * 3.6, path = world.path, day = !atm.lightsOn, tun = world.inTunnel(P.s), px = H * renderer.getPixelRatio() * .9;
  path.at(P.s, fr); path.pos(P.s, P.d, carP); const vib = clamp(P.v / 70), rum = Math.abs(P.d) > 6.6 ? 1 : 0; P.shake = damp(P.shake, 0, 3.2, dt); P.hurt = damp(P.hurt, P.hp < .3 ? .22 : 0, 1.6, dt);
  const b1 = noise1(T * 19, 4) * .0022 * vib + noise1(T * 31, 7) * .0016 * rum, b2 = noise1(T * 13, 9) * .0016 * vib; const yawW = fr.h - P.psi - P.slide;
  eul.set(Math.atan(fr.g) + P.rx + b1, yawW, P.rz + b2); carQ.setFromEuler(eul); carM.compose(carP, carQ, tmp.set(1, 1, 1));
  // Trafik çizimi
  fleet.begin(); glows.begin(); const wetN = atm.wet > .5 && !day;
  for (const c of run.cars) {
    path.at(c.s, fr2); path.pos(c.s, c.d, tmp); eul.set(Math.atan(fr2.g) * c.dir, fr2.h + (c.dir < 0 ? Math.PI : 0) - c.yaw, 0); fleet.M.compose(tmp, tq.setFromEuler(eul), fleet.one); const r = c.s - P.s; fleet.add(c, fleet.M, day, r);
    if (!day && r > -60 && r < 650) {
      const m = c.m, k = 1 + clamp(Math.abs(r) / 160) * 1.6;
      if (r < 260) { fleet.light(fleet.M, 0, m.noseZ - 7, 5.5, 15, .30, .27, .21); fleet.light(fleet.M, 0, m.tailZ + 1.7, 3.2, 4, c.brk ? .55 : .14, .01, .008); if (wetN) for (const x of [-1, 1]) { fleet.light(fleet.M, x * m.lightX, m.tailZ + 4.5, .7, 10, c.brk ? 1.6 : .5, .02, .015); if (c.dir < 0) fleet.light(fleet.M, x * m.lightX, m.noseZ - 6, .8, 13, 1.3, 1.2, .95); } }
      for (const x of [-1, 1]) { const f = c.dir < 0; glows.add(tmp2.set(x * m.lightX, f ? m.headY : m.tailY, (f ? m.noseZ - .1 : m.tailZ + .12)).applyMatrix4(fleet.M), ...(f ? [2.6, 2.4, 2.0] : c.brk ? [2.6, .12, .06] : [.9, .04, .02]), (f ? 1.2 : .8) * k); }
    }
  }
  const inC = camMode === 0;
  ext.g.visible = camMode === 2; ext.g.position.copy(carP); ext.g.quaternion.copy(carQ); if (camMode === 2) ext.pose(P.roll, P.steer); fleet.shade(carM, mdl.W * 1.25, mdl.L * 1.1);
  const bl = (T * 1.5 % 1) < .5 ? 2.6 : 0, hl = P.lights || tun > .3 || P.flash > 0; extLamp.userData.lamp.value.set(hl ? 3.4 : .3, P.brk > .1 ? 3.4 : hl ? .8 : .12, P.sig < 0 ? bl : 0, P.sig > 0 ? bl : 0);
  if (P.sig && bl !== run.lb) snd.tick(bl > 0); run.lb = bl;
  if (camMode === 2 && !day) { fleet.light(carM, 0, mdl.tailZ + 1.7, 3.2, 4, P.brk > .1 ? .6 : .16, .01, .01); for (const x of [-1, 1]) glows.add(tmp2.set(x * mdl.lightX, mdl.tailY, mdl.tailZ + .1).applyMatrix4(carM), ...(P.brk > .1 ? [2, .1, .05] : [.6, .03, .02]), .7); }
  // Sokak lambaları
  if (atm.night && run.th.lamps) { const k0 = Math.floor((P.s - 25) / 50); for (let k = k0 - 2; k < k0 + 13; k++) { const s = 25 + k * 50; if (s < 0 || world.isTunnel(Math.floor(s / 100))) continue; for (const d of run.two ? [6.8, -6.8] : [6.8, -7.4]) { path.pos(s, d, tmp, 8.85); glows.add(tmp, 2.6, 1.7, .85, 2.6 + Math.abs(s - P.s) / 130); } } pl.forEach((l, i) => { path.pos(P.s + 14 - i * 6, i ? -5 : 6, l.position, 7); l.intensity = 34 * (1 - tun); }); } else pl.forEach((l, i) => { l.intensity = tun * 26; if (tun) path.pos(P.s + 18 - i * 16, i ? -3 : 3, l.position, 3.1); });
  glows.u.uPx.value = px; glows.end(); fleet.end();
  // Yol farı ve lamba havuzları (yol gölgelendiricisinde)
  const hi = (hl ? 1 : 0) * (atm.night ? 1 : atm.dusk ? .35 : .12) + (P.flash > 0 ? .9 : 0) + tun * .3; wet.uHL.value.set(P.s % 1000, P.d, Math.tan(P.psi + P.slide), hi); wet.uLP.value = atm.night && run.th.lamps ? 1 : 0;
  // Far, yakındaki aracı patlatmasın: şiddet, ışık konisindeki en yakın yüzeye göre kısılır (yol farı ayrı hesaplandığı için yol aydınlık kalır)
  let yk = 60; for (const c of run.cars) { const g = c.s - P.s - (c.L + mdl.L) / 2; if (g > -c.L && g < yk && Math.abs(c.d - P.d) < 1.8 + c.W / 2 + Math.max(g, 0) * .45) yk = Math.max(g, 1); }
  spot.intensity = damp(spot.intensity, Math.min(hi * 150, 1.05 * (yk + .4) ** 1.35), 14, dt); tmp.set(0, 1.5, -mdl.L / 2 + .4).applyMatrix4(carM); spot.position.copy(tmp); spot.target.position.copy(tmp2.set(0, .6, -40).applyMatrix4(carM));
  // Kameralar
  const lk = look; if (!lk.drag) { lk.tx = damp(lk.tx, 0, 2.2, dt); lk.ty = damp(lk.ty, 0, 2.2, dt); } lk.x = damp(lk.x, lk.tx, 12, dt); lk.y = damp(lk.y, lk.ty, 12, dt);
  const fov = (camMode === 2 ? 56 : W / H > 1.9 ? 56 : 61) + clamp(P.v / 85) * 7 + P.nit * 6; cam.fov = damp(cam.fov, fov, 5, dt); cam.updateProjectionMatrix(); cock.cam.fov = cam.fov; cock.cam.updateProjectionMatrix();
  const sh = P.shake * .035, hx = clamp(-P.aLat * .0038, -.04, .04) + noise1(T * 24, 21) * sh, hy = -Math.abs(P.vrx) * .01 + noise1(T * 27, 23) * sh + b1 * 1.6, hz = clamp(-P.ax * .006, -.05, .06);
  const pit = -.075 + lk.y + noise1(T * 22, 25) * sh * .6, yw = -P.steer * .012 - lk.x + noise1(T * 20, 26) * sh * .6;
  const eyeP = cock.eye; sky.mesh.position.copy(carP); sky.u.uTime.value = T;
  if (camMode < 2) {
    if (inC) tmp.set(eyeP.x + hx, eyeP.y + hy, eyeP.z + hz); else tmp.set(0, mdl.wsY + .22 + hy * .5, mdl.wsZ - .25); cam.position.copy(tmp).applyMatrix4(carM); tq.setFromEuler(eul.set(inC ? pit : -.03 + lk.y, yw, 0)); cam.quaternion.copy(carQ).multiply(tq);
    cock.cam.position.set(-.37 + hx, 1.14 + hy, hz); cock.cam.quaternion.copy(tq);
  } else {
    const dist = 5.4 + mdl.L * .22 + clamp(P.ax * -.05, -.5, .5) + P.nit * .5; if (!camInit) chase.y = yawW; chase.y += (yawW - chase.y) * (1 - Math.exp(-5 * dt)); const a = chase.y - lk.x * 1.6; tmp.set(carP.x + Math.sin(a) * dist, carP.y + mdl.H + .72 + lk.y * -4 - fr.g * dist, carP.z + Math.cos(a) * dist); cam.position.copy(tmp); cam.position.y += noise1(T * 25, 3) * sh * 2; tmp2.set(0, mdl.H * .72, -5).applyMatrix4(carM); cam.lookAt(tmp2); cam.rotateZ(P.rz * -.4);
  }
  camInit = true;
  // Güneş ve gölge
  const tl = SR * 2 / Q.shadow; tmp.set(0, 0, camMode === 2 ? -30 : -44).applyQuaternion(tq.setFromEuler(eul.set(0, fr.h, 0))).add(carP); tmp.set(Math.round(tmp.x / tl / 4) * tl * 4, Math.round(tmp.y / tl / 4) * tl * 4, Math.round(tmp.z / tl / 4) * tl * 4); sun.target.position.copy(tmp); sun.position.copy(tmp).addScaledVector(atm.dir, 190); sun.intensity = atm.sun;
  scene.environmentIntensity = atm.env * (1 - tun * .5); pipe.exposure = atm.exp * (1 + tun * .38); precip.rain.visible = atm.rain > 0 && tun < .6; precip.snow.visible = atm.snowfall > 0 && tun < .6;
  // Kokpit ışığı
  pipe.showCockpit = inC;
  if (inC) {
    tq.copy(carQ).invert(); tmp.copy(atm.dir).applyQuaternion(tq); cock.sun.position.copy(tmp).multiplyScalar(4.5).add(tmp2.set(-.1, .8, -.3)); cock.sun.target.position.set(-.1, .8, -.3); cock.sun.intensity = atm.sun * (1 - tun); cock.scene.environmentRotation.set(0, -yawW, 0); cock.scene.environmentIntensity = atm.env * (1 - tun * .65) * (atm.night ? 4 : .9);
    let lp = 0; if (atm.night && run.th.lamps && tun < .5) { const ph = ((P.s - 25) % 50 + 50) % 50, q = ph > 25 ? ph - 50 : ph; lp = Math.exp(-q * q / 60) * 5; cock.lamp.position.set(.6, 2.3, -q * .12 - .5); cock.lamp.color.set(0xffb566); } if (tun > .2) { const q = ((P.s - 5) % 10 + 10) % 10 - 5; lp = 2.6 * tun * (.35 + Math.exp(-q * q / 5)); cock.lamp.position.set(-.3, 2, -1.2 + q * .2); cock.lamp.color.set(0xffe3b8); } cock.lamp.intensity = lp; cock.amb.intensity = atm.night ? .32 : .02; const gk = atm.night ? .7 : atm.dusk ? 1.1 : 1.6; cock.gm.color.setScalar(gk); cock.sm.color.setScalar(gk * .8);
    cock.wheel.rotation.z = -P.steer * 1.75 - P.psi * .6; cock.crack.material.opacity = smooth(.72, .12, P.hp) * 1 + 0; cock.crack.material.color.setScalar(atm.night ? .12 : .8);
    cock.scene.updateMatrixWorld(); cock.cam.updateMatrixWorld(); cock.wipe(dt, (atm.rain || atm.snowfall * .6) * (1 - tun), pipe.glass && pipe.glass.uniforms, W / H);
    if (frame % (Q.post ? 2 : 3) === 0) cock.drawGauge({ kmh: Math.abs(kmh), rpm: P.rpm, power: clamp(P.thr * .85 + P.nit * .15), gear: P.v < -.3 ? 'R' : spec.gears === 1 ? 'D' : P.gear, nitro: P.nitro, health: P.hp, indL: P.sig < 0 && bl > 0, indR: P.sig > 0 && bl > 0, lights: hl });
    if (frame % 10 === 5) { const map = [], ch = Math.cos(yawW), shh = Math.sin(yawW); const rel = (v) => { const x = v.x - carP.x, z = v.z - carP.z; return [x * ch - z * shh, -(x * shh + z * ch)]; }; for (let s = -80; s <= 480; s += 20) { path.pos(P.s + s, 0, tmp2); map.push(rel(tmp2)); } const d = new Date(); cock.drawScreen({ map, cars: run.cars.filter((c) => c.s - P.s < 480 && c.s - P.s > -80 && c.d > -10).map((c) => { path.pos(c.s, c.d, tmp2); return [...rel(tmp2), c.dir]; }), km: run.dist / 1000, near: run.near, clock: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), night: atm.night }); }
  }
  // Son işlem
  if (pipe.glass) { const u = pipe.glass.uniforms; u.uTime.value = T % 1000; u.uBlur.value = clamp((P.v - 22) / 60) * .085 + P.nit * .05; u.uRain.value = damp(u.uRain.value, inC ? Math.max(atm.rain * .8, atm.snowfall * .45) * (1 - tun) : 0, 3, dt); u.uSnowy.value = atm.snowfall; u.uSpeed.value = clamp(P.v / 32); tmp.set(0, 0, -200).applyMatrix4(carM).project(cam); if (tmp.z < 1) u.uC.value.set(clamp(tmp.x * .5 + .5, -.5, 1.5), clamp(tmp.y * .5 + .5, 0, 1)); const f = pipe.final.uniforms; f.uTime.value = T % 100; f.uHurt.value = clamp(P.hurt); f.uNitro.value = P.nit; pipe.bloom.strength = atm.night ? .55 : atm.dusk ? .4 : .22; pipe.bloom.threshold = atm.night ? .9 : 1.35; }
  tmp.set(-Math.sin(yawW) * P.v, 0, -Math.cos(yawW) * P.v); precip.update(dt, cam.position, tmp, px);
  world.follow(carP, dt); effects(dt, day, tun); parts.update(dt, px);
  if (cp.visible) { path.pos(run.cpS, 0, cp.position); cp.rotation.y = path.at(run.cpS, fr2).h; }
}
const fr2 = {};
function effects(dt, day, tun) {
  const lum = atm.night ? .05 : .42, L = atm.hor;
  if (atm.wet > .5 && tun < .3) for (const c of run.cars) { const r = c.s - P.s; if (r > -20 && r < 130 && c.v > 8 && Math.random() < dt * 22) { world.path.pos(c.s - c.dir * c.L / 2, c.d + (Math.random() - .5) * c.W * .8, tmp, .3); world.path.at(c.s, fr2); tmp2.set(-Math.sin(fr2.h), 0, -Math.cos(fr2.h)).multiplyScalar(c.v * c.dir * .55); tmp2.y = 1.1; parts.emit(false, tmp, tmp2, { life: .75, s0: .5, s1: c.big ? 3.8 : 2.4, drag: 2, c: [L.r * 1.1 + .015, L.g * 1.1 + .015, L.b * 1.1 + .018], a: c.big ? .26 : .17 }); } }
  if (camMode === 2) {
    if ((P.slip > .35 || atm.wet > .5) && P.v > 6 && Math.random() < dt * 70) { const x = (Math.random() < .5 ? -1 : 1) * mdl.W * .4; tmp.set(x, .2, mdl.L / 2 - .9).applyMatrix4(carM); tmp2.set(0, .8, -P.v * .35).applyQuaternion(carQ); parts.emit(false, tmp, tmp2, { life: .9, s0: .5, s1: 2.8, drag: 1.6, c: [lum, lum, lum * 1.03], a: P.slip > .35 ? .32 * P.slip : .14 }); }
    if (P.nit > .3) for (const x of [-.33, .33]) { tmp.set(x * mdl.W, .32, mdl.L / 2 + .1).applyMatrix4(carM); tmp2.set(0, 0, -P.v + 7).applyQuaternion(carQ); parts.emit(true, tmp, tmp2, { life: .11, s0: .42, s1: .1, drag: 0, c: [1.2, 3.4, 9] }); }
  }
  if (P.hp < .35 && Math.random() < dt * 24) { tmp.set((Math.random() - .5), .85, -mdl.L / 2 + .7).applyMatrix4(carM); tmp2.set(0, 1.4, -P.v * .8).applyQuaternion(carQ); parts.emit(false, tmp, tmp2, { life: .9, s0: .5, s1: 2.6, c: [lum * .5, lum * .5, lum * .5], a: .22 }); }
}

function mirrors() {
  if (camMode !== 0 || frame % Q.mir) return;
  tmp.set(0, 1.25, mdl.L / 2 - .3).applyMatrix4(carM); rearCam.position.copy(tmp); rearCam.quaternion.copy(carQ).multiply(BACK); const a = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; const rv = precip.rain.visible; precip.rain.visible = false;
  renderer.setRenderTarget(mirRT); renderer.clear(); renderer.render(scene, rearCam); renderer.setRenderTarget(null); renderer.shadowMap.autoUpdate = a; precip.rain.visible = rv;
}
const BACK = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.03, Math.PI, 0, 'YXZ'));

/* ================= Girdi ================= */
const KEY = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'g', KeyW: 'g', ArrowDown: 'b', KeyS: 'b', Space: 'hb', ShiftLeft: 'n', ShiftRight: 'n', KeyH: 'h' };
addEventListener('keydown', (e) => {
  if (KEY[e.code] && state === 'run') { keys[KEY[e.code]] = 1; e.preventDefault(); } if (e.repeat) return;
  if (state === 'run') { if (e.code === 'KeyC') setCam(); else if (e.code === 'KeyF') flash(); else if (e.code === 'KeyL') P.lights = !P.lights; else if (e.code === 'KeyE') shiftTo(P.gear + 1); else if (e.code === 'KeyQ') shiftTo(P.gear - 1); }
  if ((e.code === 'Escape' || e.code === 'KeyP') && (state === 'run' || state === 'pause')) pause();
});
addEventListener('keyup', (e) => { if (KEY[e.code]) keys[KEY[e.code]] = 0; });
addEventListener('blur', () => { for (const k in keys) keys[k] = 0; });
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'run' && !TEST) pause(); });
const flash = () => { P.flash = .5; };
const setCam = () => { camMode = (camMode + 1) % 3; save.set.cam = camMode; camInit = false; store(); };
for (const b of $$('[data-t]')) { const k = b.dataset.t, on = (v) => (e) => { e.preventDefault(); touch[k] = v; b.classList.toggle('on', !!v); }; b.addEventListener('pointerdown', (e) => { on(1)(e); b.setPointerCapture(e.pointerId); }); for (const q of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(q, on(0)); b.addEventListener('contextmenu', (e) => e.preventDefault()); }
addEventListener('deviceorientation', (e) => { if (e.gamma === null) return; const a = (screen.orientation && screen.orientation.angle) ?? 90; const v = a === 90 ? e.beta : a === 270 || a === -90 ? -e.beta : e.gamma; tiltV = clamp(v / 24, -1, 1); });
const cv = $('#c');
cv.addEventListener('pointerdown', (e) => { look.drag = { x: e.clientX, y: e.clientY, tx: look.tx, ty: look.ty, gy: gRot.y }; cv.setPointerCapture(e.pointerId); });
cv.addEventListener('pointermove', (e) => { const d = look.drag; if (!d) return; if (state === 'menu') { gRot.y = d.gy - (e.clientX - d.x) * .008; return; } look.tx = clamp(d.tx + (e.clientX - d.x) * .004, -1.5, 1.5); look.ty = clamp(d.ty - (e.clientY - d.y) * .003, -.5, .35); });
for (const q of ['pointerup', 'pointercancel']) cv.addEventListener(q, () => { look.drag = null; });
let padB = {};
function input(dt) {
  let st = (keys.r || 0) - (keys.l || 0) + touch.r - touch.l, g = Math.max(keys.g || 0, touch.g), b = Math.max(keys.b || 0, touch.b), n = keys.n || touch.n, hb = keys.hb || 0, h = keys.h || touch.h, an = false;
  if (TOUCH && yon === 'egim') { st = Math.abs(tiltV) < .05 ? 0 : tiltV; an = true; } else if (TOUCH && yon !== 'ok') { st = slideV; an = true; }
  const p = navigator.getGamepads ? [...navigator.getGamepads()].find((x) => x && x.connected && x.mapping === 'standard') : null;
  if (p) { const ax = p.axes[0]; if (Math.abs(ax) > .09) { st = Math.sign(ax) * ((Math.abs(ax) - .09) / .91) ** 1.4; an = true; } const B = (i) => p.buttons[i] ? p.buttons[i].value : 0, hit = (i, f) => { const v = B(i) > .5; if (v && !padB[i]) f(); padB[i] = v; }; g = Math.max(g, B(7)); b = Math.max(b, B(6)); n = n || B(0) > .5; hb = hb || B(1) > .5; h = h || B(10) > .5; hit(3, setCam); hit(2, flash); hit(5, () => shiftTo(P.gear + 1)); hit(4, () => shiftTo(P.gear - 1)); hit(9, pause); }
  if (save.set.gaz && !b) g = 1; inp.steer = clamp(st, -1, 1); inp.thr = b > .1 && save.set.gaz ? 0 : g; inp.brk = b; inp.nit = n; inp.hb = hb ? 1 : 0; inp.horn = h; run.analog = an; P.flash = Math.max(0, P.flash - dt);
}

/* ================= Arayüz ================= */
let tT = 0; const toast = (a, b, s = 1.4, small = false) => { const t = $('#toast'); t.firstElementChild.textContent = a; t.lastElementChild.textContent = b; t.className = 'on' + (small ? ' sm' : ''); t.style.animation = 'none'; void t.offsetWidth; t.style.animation = ''; tT = s; };
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
function hud(dt) {
  if ((tT -= dt) < 0) $('#toast').className = ''; if (frame % 4) return; const kmh = Math.abs(P.v * 3.6);
  $('#score').textContent = tr(run.score); $('#dist').textContent = (run.dist / 1000).toFixed(2).replace('.', ',') + ' km'; $('#combo').textContent = run.combo > 1 ? 'x' + run.combo : ''; $('#comboB').style.transform = `scaleX(${run.combo ? clamp(run.comboT / 4.2) : 0})`;
  $('#spd').textContent = Math.round(kmh); $('#gear').textContent = P.v < -.3 ? 'R' : spec.gears === 1 ? 'D' : P.gear; $('#nit').style.transform = `scaleX(${P.nitro})`; $('#hp').style.transform = `scaleX(${P.hp})`; $('#hp').classList.toggle('low', P.hp < .35);
  const g = run.mis && run.mis.goal, t = run.cfg.mod === 'zaman' ? run.time : g && g.sure ? g.sure - run.t : null; if (t !== null) { $('#timer').textContent = Math.max(0, t).toFixed(1).replace('.', ','); $('#timer').classList.toggle('low', t < 8); } $('#prog').style.transform = `scaleX(${run.mis ? run.pr || 0 : 0})`; $('#progW').hidden = !run.mis; $('#hud').classList.toggle('cock', camMode === 0);
}
function pause() { if (state === 'run') { state = 'pause'; snd.play(false); document.body.dataset.s = 'pause'; } else if (state === 'pause') { state = 'run'; snd.play(true); document.body.dataset.s = 'run'; last = 0; } }
function menu(tab) { state = 'menu'; snd.play(false); document.body.dataset.s = 'menu'; pickCar(viewCar); pipe.setScenes(gar, gcam); pipe.showCockpit = false; tabs(tab || curTab); }
let viewCar = save.car, curTab = 'garaj';
function tabs(t) { curTab = t; for (const b of $$('nav button')) b.setAttribute('aria-selected', b.dataset.tab === t); for (const s of $$('#menu section')) s.hidden = s.id !== 't-' + t; $('#cash').textContent = save.set.sinirsiz ? 'Sınırsız ₺' : tr(save.cash) + ' ₺'; ({ garaj: uiGarage, yol: uiRoad, gorev: uiMis, ayar: uiSet })[t](); }
const UP = { motor: 'Motor', fren: 'Fren', lastik: 'Lastik', nitro: 'Nitro' }, COL = ['#c8231f', '#e2480f', '#e0a100', '#2f6b3f', '#1d4f91', '#0f8a8a', '#5a2a6e', '#dfe5e8', '#7b8187', '#15171a'];
function uiGarage() {
  if (spec.id !== viewCar) pickCar(viewCar); const own = save.owned.includes(spec.id), i = PLAYER_CARS.indexOf(spec); $('#cName').textContent = spec.ad; $('#cCls').textContent = `${spec.sinif}, ${i + 1}/${PLAYER_CARS.length}`; $('#cNote').textContent = spec.notr;
  const u = (k) => upg(k), st = [['Güç', `${tr(spec.hp * (1 + u('motor') * .07))} bg`, (spec.hp * (1 + u('motor') * .07) / 3300) ** .5], ['Son hız', `${spec.vmax} km/sa`, spec.vmax / 510], ['Fren', '', spec.brake * (1 + u('fren') * .06) / 15.5], ['Tutunma', '', spec.mu * (1 + u('lastik') * .035) / 1.4]];
  $('#cStat').replaceChildren(...st.map(([a, b, k]) => { const d = el('div', 'st'); const t = el('i'); const f = el('u'); f.style.transform = `scaleX(${clamp(k)})`; t.append(f); d.append(el('span', '', a), t, el('b', '', b)); return d; }));
  $('#cCol').replaceChildren(...COL.map((c) => { const b = el('button'); b.style.setProperty('--c', c); b.ariaLabel = 'Renk ' + c; b.setAttribute('aria-pressed', (save.renk[spec.id] || spec.renk) === c); b.onclick = () => { save.renk[spec.id] = c; paintMat.color.set(c); store(); uiGarage(); }; return b; }));
  $('#cUp').hidden = !own; $('#cUp').replaceChildren(...Object.entries(UP).map(([k, n]) => { const l = upg(k), cost = Math.round((350 + spec.fiyat * .045) * (l + 1) / 50) * 50, b = el('button', 'up'); b.append(el('span', '', n), el('em', '', '●'.repeat(l) + '○'.repeat(4 - l)), el('b', '', l > 3 ? 'tam' : tr(cost) + ' ₺')); b.disabled = l > 3 || param() < cost; b.onclick = () => { ode(cost); (save.up[spec.id] ||= {})[k] = l + 1; store(); snd.win(); tabs('garaj'); }; return b; }));
  $('#cDene').hidden = own; $('#cDene').onclick = () => go({ ...save.sel, mod: 'serbest', dene: true });
  const go = $('#cGo'); go.textContent = own ? 'Yola çık' : `Satın al, ${tr(spec.fiyat)} ₺`; go.disabled = !own && param() < spec.fiyat; go.onclick = () => { if (own) { save.car = spec.id; store(); tabs('yol'); } else { ode(spec.fiyat); save.owned.push(spec.id); save.car = spec.id; store(); snd.win(); tabs('garaj'); } };
}
const step = (d) => { const i = PLAYER_CARS.findIndex((c) => c.id === viewCar); viewCar = PLAYER_CARS[(i + d + PLAYER_CARS.length) % PLAYER_CARS.length].id; if (save.owned.includes(viewCar)) { save.car = viewCar; store(); } uiGarage(); };
const opt = (box, items, cur, cb) => $(box).replaceChildren(...items.map(([k, a, b]) => { const x = el('button', 'op'); x.setAttribute('aria-pressed', k === cur); x.append(el('b', '', a)); if (b) x.append(el('span', '', b)); x.onclick = () => { snd.ui(); cb(k); }; return x; }));
function uiRoad() {
  const s = save.sel, set = (k) => (v) => { s[k] = v; store(); uiRoad(); }; opt('#oMod', Object.entries(MODES).map(([k, m]) => [k, m.ad, m.notr + (save.best[k] ? ` Rekor ${tr(save.best[k])}.` : '')]), s.mod, set('mod')); opt('#oMap', Object.entries(THEMES).map(([k, m]) => [k, m.ad, m.notr]), s.map, set('map'));
  opt('#oTime', Object.entries(TIMES).map(([k, m]) => [k, m.ad]), s.time, set('time')); opt('#oWx', Object.entries(WEATHER).map(([k, m]) => [k, k === 'yagmur' && s.map === 'kar' ? 'Kar yağışı' : m.ad]), s.wx, set('wx'));
}
function uiMis() { $('#mList').replaceChildren(...MIS.map((m) => { const open = m.i === 0 || save.done[m.i - 1] || save.done[m.i], b = el('button', 'mi' + (save.done[m.i] ? ' ok' : '')); b.disabled = !open; b.append(el('i', '', m.i + 1), el('b', '', m.ad), el('span', '', open ? m.metin : 'Önce bir önceki görevi bitir'), el('em', '', save.done[m.i] ? 'bitti' : tr(m.odul) + ' ₺')); b.onclick = () => go({ mis: m, map: m.map, time: m.time, wx: m.wx, mod: 'gorev' }); return b; })); }
function uiSet() {
  const s = save.set, w = (k, r) => (v) => { s[k] = v; store(); if (r) location.reload(); else uiSet(); }; $('#yNot').textContent = '';
  opt('#sTier', [['oto', `Otomatik (${TIERS[tierId].ad})`], ...Object.entries(TIERS).map(([k, t]) => [k, t.ad])], s.tier, (v) => { delete save.autoTier; w('tier', true)(v); }); opt('#sAs', [[1, 'Yüksek'], [.5, 'Az'], [0, 'Kapalı']], s.assist, w('assist')); opt('#sGear', [[false, 'Otomatik'], [true, 'Manuel']], s.manual, w('manual')); opt('#sDens', [[.5, 'Seyrek'], [1, 'Yoğun'], [1.4, 'Çok yoğun']], s.dens, w('dens')); opt('#sGaz', [[false, 'Elle'], [true, 'Kendiliğinden']], s.gaz, w('gaz'));
  opt('#sCev', [[0, 'Sakin'], [1, 'Çevik'], [2, 'Çok çevik']], s.cev, w('cev')); opt('#sSag', [[false, 'Solda'], [true, 'Sağda']], s.sag, (v) => { w('sag')(v); setYon(yon); });
  opt('#sPara', [[false, 'Normal'], [true, 'Sınırsız']], s.sinirsiz, (v) => { s.sinirsiz = v; store(); tabs('ayar'); });
  uiYon('#sYon'); $('#sVol').value = s.vol; $('#sYonW').hidden = !TOUCH; $('#sKur').hidden = !!window.MakasApp || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
}
/* Telefonda yönlendirme: direksiyon, yön tuşları, kaydırma, eğme */
const YON = [['teker', 'Direksiyon', 'Ekrandaki direksiyonu çevir'], ['ok', 'Yön tuşları', 'Sol ve sağ düğmeye bas'], ['kaydir', 'Kaydır', 'Parmağını ekranda sağa sola sürükle'], ['egim', 'Telefonu eğ', 'Telefonu direksiyon gibi çevir']];
function setYon(k) { yon = k; slideV = 0; const b = document.body; b.dataset.yon = k; b.classList.toggle('solak', !!save.set.sag); $('#dir').style.setProperty('--a', '0deg'); }
function uiYon(box) {
  opt(box, YON, save.set.yon, async (v) => {
    if (v === 'egim' && typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) { let ok = false; try { ok = await DeviceOrientationEvent.requestPermission() === 'granted'; } catch (e) { console.info('Eğim izni alınamadı:', e.message); } if (!ok) { $('#yNot').textContent = 'Telefon eğim sensörüne izin vermedi. Başka bir seçenek seç.'; return; } }
    save.set.yon = v; store(); setYon(v); if (state === 'run') { slideV = 0; } if (document.body.dataset.s === 'yon') go(cur); else uiYon(box);
  });
}
{ // Direksiyon ve kaydırma alanı
  const d = $('#dir'); let p = null; const ang = (e) => { const r = d.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2); };
  d.addEventListener('pointerdown', (e) => { e.preventDefault(); p = { a: ang(e), t: 0 }; d.setPointerCapture(e.pointerId); });
  d.addEventListener('pointermove', (e) => { if (!p) return; const a = ang(e); let q = a - p.a; if (q > Math.PI) q -= Math.PI * 2; if (q < -Math.PI) q += Math.PI * 2; p.a = a; p.t = clamp(p.t + q, -1.75, 1.75); slideV = clamp(p.t / 1.15, -1, 1); d.style.setProperty('--a', p.t + 'rad'); });
  const end = () => { p = null; slideV = 0; d.style.setProperty('--a', '0rad'); }; for (const q of ['pointerup', 'pointercancel', 'lostpointercapture']) d.addEventListener(q, end);
  const s = $('#kay'), n = s.firstElementChild; let x0 = null; s.addEventListener('pointerdown', (e) => { e.preventDefault(); x0 = e.clientX; s.setPointerCapture(e.pointerId); const r = s.getBoundingClientRect(); n.style.left = e.clientX - r.left + 'px'; n.style.top = e.clientY - r.top + 'px'; s.classList.add('on'); });
  s.addEventListener('pointermove', (e) => { if (x0 === null) return; const R = 58, q = e.clientX - x0; if (Math.abs(q) > R) x0 = e.clientX - Math.sign(q) * R; slideV = clamp(q / R, -1, 1); n.style.setProperty('--x', slideV * 34 + 'px'); });
  const e2 = () => { x0 = null; slideV = 0; s.classList.remove('on'); n.style.setProperty('--x', '0px'); }; for (const q of ['pointerup', 'pointercancel', 'lostpointercapture']) s.addEventListener(q, e2);
}
let cur = null;
function go(cfg) {
  if (TOUCH && !save.set.yon) { cur = cfg; document.body.dataset.s = 'yon'; uiYon('#yOps'); return; }
  if (!cfg.dene && !save.owned.includes(spec.id)) { viewCar = save.car; pickCar(viewCar); } cur = cfg; snd.init(); document.body.dataset.s = 'load'; setYon(save.set.yon || 'ok'); document.body.classList.toggle('gaz', !!save.set.gaz);
  if (TOUCH && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch((e) => console.info('Tam ekran açılamadı:', e.message));
  setTimeout(() => { start(cfg); last = 0; }, 60);
}
for (const b of $$('nav button')) b.onclick = () => { snd.init(); snd.ui(); tabs(b.dataset.tab); };
$('#cPrev').onclick = () => step(-1); $('#cNext').onclick = () => step(1); $('#go').onclick = () => go({ ...save.sel }); $('#sVol').oninput = (e) => { save.set.vol = +e.target.value; snd.setVol(save.set.vol); store(); };
$('#sReset').onclick = () => { if ($('#sReset').dataset.a) { localStorage.removeItem('makas1'); location.reload(); } else { $('#sReset').dataset.a = 1; $('#sReset').textContent = 'Emin misin? Tüm araçlar ve para silinir'; } };
$('#bPause').onclick = () => { pause(); if (TOUCH) uiYon('#pYon'); }; $('#pYonW').hidden = !TOUCH; $('#bCam').onclick = setCam; $('#bFlash').onclick = flash; $('#pGo').onclick = pause; $('#pRe').onclick = $('#endRe').onclick = () => go(cur); $('#pMenu').onclick = $('#endMenu').onclick = () => menu(cur && cur.mis ? 'gorev' : 'garaj'); $('#endNext').onclick = () => { const m = MIS[cur.mis.i + 1]; go({ mis: m, map: m.map, time: m.time, wx: m.wx, mod: 'gorev' }); };

/* ================= Telefona kurma ================= */
let kur = null; addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); kur = e; });
$('#bKur').onclick = async () => { if (kur) { kur.prompt(); await kur.userChoice; kur = null; } else $('#kurNot').hidden = false; };
if ('serviceWorker' in navigator && !window.MakasApp && !new URLSearchParams(location.search).has('test')) addEventListener('load', async () => {
  try { await navigator.serviceWorker.register('sw.js'); const r = await navigator.serviceWorker.ready; setTimeout(() => r.active.postMessage({ sakla: performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /^https?:/.test(u)) }), 1500); } catch (e) { console.info('Çevrimdışı kopya hazırlanamadı:', e.message); }
});

/* ================= Ana döngü ================= */
let fA = 16, fA0 = 99, slow = 0, scaleT = 0, lockT = 0;
function adapt(ms, dt) { // çözünürlüğü kare süresine göre ayarla
  fA = lerp(fA, ms, .04); if ((scaleT += dt) < 1.2) return; scaleT = 0; if (lockT > 0) { lockT--; return slowCheck(); } const o = dscale;
  // Çözünürlük iki adım düştüğü hâlde kare hızı artmadıysa sınır ekran kartı değildir: netliği geri ver.
  if (fA > 21 && dscale < .85 && fA > fA0 * .9) { dscale = 1; lockT = 25; resize(); return; }
  if (fA > 21) { if (dscale > .99) fA0 = fA; dscale = Math.max(.55, dscale - .1); } else if (fA < 17.4 && dscale < 1 && !run.capped) dscale = Math.min(1, dscale + .05); if (o !== dscale) { if (dscale > o) run.ups = (run.ups || 0) + 1; else if (run.ups > 2) run.capped = 1; resize(); }
  slowCheck();
}
function slowCheck() {
  slow = (dscale <= .56 || lockT > 0) && fA > 36 ? slow + 1 : 0; if (slow > 4 && save.set.tier === 'oto') { const k = Object.keys(TIERS), i = k.indexOf(tierId); if (i > 0 && save.autoTier !== k[i - 1]) { save.autoTier = k[i - 1]; store(); } }
}
function tick(dt) {
  T += dt; frame++;
  if (state === 'run' || state === 'end') {
    if (state === 'run') input(dt); else Object.assign(inp, { steer: 0, thr: 0, brk: .6, nit: 0, hb: 0, horn: 0 });
    const sd = P.wreck ? dt * .45 : dt, n = Math.max(1, Math.ceil(sd / .0085)); for (let i = 0; i < n; i++) phys(sd / n); traffic.update(sd); if (state === 'run') rules(dt); world.update(P.s, 1); visuals(sd); hud(dt);
    snd.update({ v: Math.abs(P.v), thr: P.thr, rpm: P.rpm, inside: camMode === 0, wet: atm.wet > .5, rain: atm.rain, tunnel: world.inTunnel(P.s), slip: P.slip, scrape: P.scrape, horn: inp.horn }); mirrors(); pipe.render();
  } else if (state === 'pause') pipe.render(); else if (state === 'menu') {
    if (!look.drag) gRot.y += dt * .11; const wide = W / H > 1.2, R = wide ? 7.7 : 10.5; gcam.position.set(Math.sin(gRot.y) * R, 1.75, -Math.cos(gRot.y) * R); gcam.lookAt(0, .62, 0); gcam.setViewOffset(W, H, wide ? -W * .13 : 0, wide ? H * .03 : H * .16, W, H);
    pipe.exposure = .95; pipe.showCockpit = false; if (pipe.glass) { pipe.glass.uniforms.uBlur.value = 0; pipe.glass.uniforms.uRain.value = 0; const f = pipe.final.uniforms; f.uHurt.value = f.uNitro.value = 0; f.uTime.value = T % 100; pipe.bloom.strength = .25; pipe.bloom.threshold = 1.3; } pipe.render();
  }
}
const TEST = new URLSearchParams(location.search).has('test');
function loop(t) { requestAnimationFrame(loop); if (TEST && window.__t && window.__t.hold) return; const ms = last ? t - last : 16; last = t; const dt = clamp(ms / 1000, .001, .05); tick(dt); if (state === 'run' && ms < 200) adapt(ms, dt); }
addEventListener('resize', resize);
if (TEST) window.__t = { THREE, renderer, P, inp, keys, save, start, go, tick, menu, pause, MIS, traffic, cock, scene, gar, sky, pipe, adapt, setCam: (m) => { camMode = m; camInit = false; }, get run() { return run; }, get world() { return world; }, get state() { return state; }, get atm() { return atm; }, get stat() { return { tier: tierId, dscale, fA, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; }, set auto(v) { this.hold = v; }, hold: false };
Promise.race([document.fonts.load('700 40px Saira'), new Promise((r) => setTimeout(r, 2500))]).then(() => { pickCar(viewCar); resize(); menu('garaj'); requestAnimationFrame(loop); });
