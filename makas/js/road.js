import * as THREE from 'three';
import { clamp, lerp, smooth, rng, noise1, noise2, Geo, mat, canvasTex, normalTex, range } from './util.js';

export const LANE = 3.6, HALF = 8.7, MEDIAN = -22, CHUNK = 100, ROWS = 20;
const STEP = 5;

export const THEMES = {
  otoyol: { ad: 'Yayla Otoyolu', notr: 'Yeşil tepeler, köprüler ve tüneller', hill: 26, slope: .034, curve: 1, tunnel: true, lamps: false, mount: [150, 0x5b6b62], g: [0x4d6b2c, 0x7d8a3e, 0x6b5a3b], trees: [['leaf', 15, 5, 120, .8, 1.5], ['pine', 12, 8, 150, .8, 1.5], ['bush', 12, 2.5, 40, .7, 1.5]], solids: [['rock', 5, 5, 80, .4, 1.6]] },
  sahil: { ad: 'Sahil Yolu', notr: 'Bir yanın deniz, bir yanın palmiye', hill: 34, slope: 0, curve: .85, tunnel: false, lamps: true, sea: true, mount: [130, 0x6a7670], g: [0x7c8648, 0x9b9558, 0x8a7650], trees: [['palm', 9, 3, 14, .85, 1.25], ['leaf', 7, 16, 100, .7, 1.2], ['bush', 12, 2.5, 40, .7, 1.4]], solids: [['rock', 8, 9, 60, .5, 1.8]] },
  sehir: { ad: 'Şehir Çevre Yolu', notr: 'Gökdelenler, neonlar, yoğun trafik', hill: 0, slope: .012, curve: .7, tunnel: true, lamps: true, city: true, mount: [60, 0x505866], g: [0x4a4d4c, 0x585b58, 0x3e4240], trees: [['leaf', 8, 3, 11, .55, .85]], solids: [] },
  col: { ad: 'Kızıl Çöl', notr: 'Uçsuz bucaksız düzlük, sıcak ufuk', hill: 20, slope: .022, curve: .55, tunnel: false, lamps: false, mount: [210, 0x9a5b3c], mesa: true, g: [0xb98052, 0xcb9a68, 0x9a6240], trees: [['bush', 9, 3, 60, .5, 1.1]], solids: [['cactus', 7, 5, 90, .7, 1.4], ['rock', 14, 4, 110, .5, 3.2]] },
  kar: { ad: 'Karlı Geçit', notr: 'Kaygan zemin, çam ormanı, sis', hill: 46, slope: .045, curve: 1.15, tunnel: true, lamps: false, snow: true, mount: [340, 0xb4c2d0], g: [0xe6edf3, 0xd3dee8, 0x8d949b], trees: [['snowpine', 26, 5, 150, .8, 1.7]], solids: [['rock', 5, 5, 80, .5, 2]] }
};

/** Yolun orta çizgisi: s boyunca konum, yön, eğim, eğrilik */
export class Path {
  constructor(theme, seed) {
    this.t = theme; this.seed = seed;
    this.x = [0]; this.y = [0]; this.z = [0]; this.h = [0]; this.k = [0]; this.g = [0]; this.n = 1;
  }
  extend(s) {
    while ((this.n - 2) * STEP < s) {
      const i = this.n, q = i * STEP, e = smooth(150, 600, q);
      const h0 = this.h[i - 1];
      let k = e * this.t.curve / 520 * clamp(noise1(q / 310, this.seed) * 1.25 + noise1(q / 130, this.seed + 3) * .35, -1, 1);
      k -= h0 * .00045;
      k = lerp(this.k[i - 1], k, .35);
      const g = e * this.t.slope * noise1(q / 420, this.seed + 9);
      const h = h0 + k * STEP, hm = (h + h0) / 2;
      this.x.push(this.x[i - 1] - Math.sin(hm) * STEP); this.z.push(this.z[i - 1] - Math.cos(hm) * STEP);
      this.y.push(this.y[i - 1] + g * STEP); this.h.push(h); this.k.push(k); this.g.push(g); this.n++;
    }
  }
  at(s, o = {}) {
    s = Math.max(0, s); this.extend(s + STEP * 2);
    const q = s / STEP, i = Math.floor(q), f = q - i, L = (a) => a[i] + (a[i + 1] - a[i]) * f;
    o.x = L(this.x); o.y = L(this.y); o.z = L(this.z); o.h = L(this.h); o.k = L(this.k); o.g = L(this.g);
    return o;
  }
  /** (s,d) -> dünya; d sağa doğru artı */
  pos(s, d, out, y = 0) {
    const o = this.at(s, this._o || (this._o = {}));
    return out.set(o.x + Math.cos(o.h) * d, o.y + y, o.z - Math.sin(o.h) * d);
  }
}

/** Kesit profillerini yol boyunca uzatan, yeniden kullanılabilir şerit geometrisi */
class Strip {
  constructor(profiles, material) {
    this.seg = [];
    for (const { pts, cols } of profiles) for (let i = 0; i < pts.length - 1; i++) {
      const [a, b] = pts[i], [c, d] = pts[i + 1], l = Math.hypot(c - a, d - b);
      this.seg.push({ a, b, c, d, nx: -(d - b) / l, ny: (c - a) / l, col: new THREE.Color(Array.isArray(cols) ? cols[i] : cols) });
    }
    const S = this.seg.length, V = S * 2 * (ROWS + 1), g = this.geo = new THREE.BufferGeometry();
    this.P = new Float32Array(V * 3); this.N = new Float32Array(V * 3); this.U = new Float32Array(V * 2);
    const C = new Float32Array(V * 3), I = [];
    let v = 0;
    for (const q of this.seg) for (let r = 0; r <= ROWS; r++) {
      for (let j = 0; j < 2; j++) { C[(v + j) * 3] = q.col.r; C[(v + j) * 3 + 1] = q.col.g; C[(v + j) * 3 + 2] = q.col.b; }
      if (r < ROWS) I.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      v += 2;
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('uv', new THREE.BufferAttribute(this.U, 2)); g.setIndex(I);
    this.mesh = new THREE.Mesh(g, material);
  }
  fill(fr, s0) {
    let v = 0;
    for (const q of this.seg) for (let r = 0; r <= ROWS; r++) {
      const f = fr[r];
      for (let j = 0; j < 2; j++, v++) {
        const d = j ? q.c : q.a, y = j ? q.d : q.b, k = v * 3;
        this.P[k] = f.x + f.c * d; this.P[k + 1] = f.y + y; this.P[k + 2] = f.z - f.s * d;
        this.N[k] = f.c * q.nx; this.N[k + 1] = q.ny; this.N[k + 2] = -f.s * q.nx;
        this.U[v * 2] = d; this.U[v * 2 + 1] = (s0 % 1000) + r * STEP;
      }
    }
    const a = this.geo.attributes;
    a.position.needsUpdate = a.normal.needsUpdate = a.uv.needsUpdate = true;
    this.geo.computeBoundingSphere();
  }
}

/* ---------- Dokular ve malzemeler ---------- */
let T = null;
function textures() {
  if (T) return T;
  const R = rng(7), n = 256, base = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) base[i] = R();
  const at = (x, y) => base[((y % n + n) % n) * n + ((x % n + n) % n)];
  const grain = (x, y) => at(x, y) * .6 + (at(x + 1, y) + at(x, y + 1) + at(x - 1, y) + at(x, y - 1)) * .1;
  const per = (x, y, p) => { // döşenebilir değer gürültüsü
    const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
    const h = (a, b) => at(((a % p) + p) % p * 7 + p, ((b % p) + p) % p * 11 + p);
    return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
  };
  const fbm = (x, y) => { let s = 0, a = .5, p = 4; for (let o = 0; o < 5; o++) { s += a * per(x / n * p, y / n * p, p); a *= .5; p *= 2; } return s; };
  const nd = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = (y * n + x) * 4; nd[k] = grain(x, y) * 255; nd[k + 1] = fbm(x, y) * 255; nd[k + 2] = fbm(x + 91, y + 37) * 255; nd[k + 3] = 255; }
  const noise = new THREE.DataTexture(nd, n, n); noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.generateMipmaps = true;
  noise.minFilter = THREE.LinearMipmapLinearFilter; noise.magFilter = THREE.LinearFilter; noise.anisotropy = 8; noise.needsUpdate = true;
  const asphaltN = normalTex(256, 1.1, grain); asphaltN.repeat.set(.45, .45);
  const waterN = normalTex(256, 7, (x, y) => fbm(x, y)); waterN.repeat.set(60, 60);

  // Yaprak atlası 3x2: yaprak, çam dalı, karlı çam / palmiye, gövde, çalı
  const leaf = canvasTex(1536, 1024, (g) => {
    const cell = (i, j, f) => { g.save(); g.beginPath(); g.rect(i * 512, j * 512, 512, 512); g.clip(); g.translate(i * 512, j * 512); f(); g.restore(); };
    const leaves = (hue, cnt, rad, sz) => {
      for (let i = 0; i < cnt; i++) {
        const a = R() * 6.283, r = Math.sqrt(R()) * rad * (.82 + .18 * Math.sin(a * 5)), x = 256 + Math.cos(a) * r, y = 256 + Math.sin(a) * r;
        g.fillStyle = `hsl(${hue + R() * 26 - 13} ${34 + R() * 24}% ${17 + (i / cnt) * 20 + R() * 9}%)`;
        g.save(); g.translate(x, y); g.rotate(R() * 6.283); g.beginPath(); g.ellipse(0, 0, sz * (.7 + R() * .6), sz * .45, 0, 0, 6.283); g.fill(); g.restore();
      }
    };
    const pine = (snow) => {
      g.lineCap = 'round';
      const twig = (x0, y0, a, l, w) => {
        g.strokeStyle = '#3a2c1f'; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(a) * l, y0 + Math.sin(a) * l); g.stroke();
        for (let i = 0; i < l / 2.2; i++) {
          const t = i / (l / 2.2), x = x0 + Math.cos(a) * l * t, y = y0 + Math.sin(a) * l * t;
          for (const sd of [-1, 1]) {
            const b = a + sd * (.55 + R() * .5), q = (15 + R() * 13) * (1.15 - t * .5);
            const wh = snow && R() < .62;
            g.strokeStyle = wh ? `hsl(208 35% ${84 + R() * 12}%)` : `hsl(${118 + R() * 30} ${26 + R() * 16}% ${13 + R() * 14}%)`; g.lineWidth = wh ? 4.5 : 3;
            g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(b) * q, y + Math.sin(b) * q); g.stroke();
          }
        }
      };
      twig(4, 256, 0, 480, 9);
      for (let i = 0; i < 13; i++) { const t = i / 13; for (const sd of [-1, 1]) twig(30 + t * 420, 256, sd * (.95 - t * .3), 210 * (1 - t * .75), 5); }
    };
    cell(0, 0, () => leaves(92, 760, 240, 19));
    cell(1, 0, () => pine(false));
    cell(2, 0, () => pine(true));
    cell(0, 1, () => {
      g.lineCap = 'round'; g.strokeStyle = '#6b6a35'; g.lineWidth = 9; g.beginPath(); g.moveTo(2, 256); g.lineTo(500, 256); g.stroke();
      for (let i = 0; i < 74; i++) {
        const t = i / 74, l = 205 * Math.sin(Math.PI * (.12 + t * .84)) + 20;
        for (const sd of [-1, 1]) {
          g.strokeStyle = `hsl(${80 + R() * 24} ${36 + R() * 14}% ${23 + R() * 16}%)`; g.lineWidth = 6.5; g.beginPath(); g.moveTo(8 + t * 480, 256);
          g.quadraticCurveTo(34 + t * 480, 256 + sd * l * .5, 58 + t * 455, 256 + sd * l); g.stroke();
        }
      }
    });
    cell(1, 1, () => { g.fillStyle = '#6a5646'; g.fillRect(0, 0, 512, 512); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${R() < .5 ? '30,22,16' : '150,130,108'},${R() * .35})`; g.fillRect(R() * 512, R() * 512, 4 + R() * 7, 20 + R() * 70); } });
    cell(2, 1, () => leaves(74, 520, 228, 18));
  }, { aniso: 4 });
  return T = { noise, asphaltN, waterN, leaf };
}

const signTex = {};
function gantryTex(i) {
  const L = [[['İstanbul', '418', '↑'], ['Bolu', '162', '↑'], ['Düzce', '207', '↗']], [['Ankara', '236', '↑'], ['Eskişehir', '94', '↑'], ['Polatlı', '18', '↗']], [['İzmir', '327', '↑'], ['Manisa', '291', '↑'], ['Dinlenme Tesisi', '4', '↗']]][i];
  return signTex['g' + i] || (signTex['g' + i] = canvasTex(1024, 384, (g, w, h) => {
    g.fillStyle = '#0b5a35'; g.fillRect(0, 0, w, h); g.strokeStyle = '#eef3ee'; g.lineWidth = 9; g.strokeRect(14, 14, w - 28, h - 28);
    g.fillStyle = '#f3f6f2'; g.textBaseline = 'middle';
    L.forEach(([a, b, c], k) => { const y = 80 + k * 112; g.font = '700 74px Saira, Arial'; g.textAlign = 'left'; g.fillText(c, 50, y); g.fillText(a, 150, y); g.textAlign = 'right'; g.fillText(b, w - 50, y); });
  }));
}
function speedTex(n) {
  return signTex['s' + n] || (signTex['s' + n] = canvasTex(256, 256, (g) => {
    g.fillStyle = '#c4161c'; g.beginPath(); g.arc(128, 128, 126, 0, 7); g.fill(); g.fillStyle = '#f7f7f4'; g.beginPath(); g.arc(128, 128, 98, 0, 7); g.fill();
    g.fillStyle = '#111'; g.font = `800 ${n > 99 ? 104 : 124}px Saira, Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, 128, 136);
  }));
}

/** Paylaşılan yol değişkenleri. uHL: oyuncu farı (s, d, tan(sapma), güç), uLP: sokak lambası gücü */
export const wet = { uWet: { value: 0 }, uSnow: { value: 0 }, uTwo: { value: 0 }, uNight: { value: 0 }, uLP: { value: 0 }, uHL: { value: new THREE.Vector4() } };

function roadMaterial() {
  const t = textures();
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .92, metalness: 0, normalMap: t.asphaltN, normalScale: new THREE.Vector2(.38, .38) });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, wet, { uNoise: { value: t.noise } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vR; varying float vRd;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvRd = uv.x; vR = vec2(uv.x + (uv.x < -8.75 ? 22. : 0.), uv.y);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { // far ve sokak lambası aydınlatması yol düzleminde hesaplanır
          float ds = mod(vR.y - uHL.x + 500., 1000.) - 500., dd = vRd - uHL.y - uHL.z * ds;
          float w = 1.9 + max(ds, 0.) * .115; float beam = exp(-dd * dd / (w * w)) * smoothstep(1.5, 9., ds) * exp(-max(ds, 0.) / 34.) * 2.6;
          beam += exp(-pow(dd - ds * .05, 2.) / (w * w * 3.)) * smoothstep(2., 12., ds) * exp(-max(ds, 0.) / 20.) * .5;
          float ls = mod(vR.y, 50.) - 25., ld = abs(vR.x) - 6.4; float pool = exp(-(ls * ls / 120. + ld * ld / 34.)) * 1.5 + .10;
          totalEmissiveRadiance += diffuseColor.rgb * (vec3(1., .93, .80) * beam * uHL.w + vec3(1., .66, .33) * pool * uLP) * (1. - gPud * .55);
        }`)
      .replace('#include <common>', `#include <common>
        varying vec2 vR; varying float vRd; uniform vec4 uHL; uniform sampler2D uNoise; uniform float uWet, uSnow, uTwo, uLP; float gPud = 0., gPaint = 0., gSnow = 0.;
        float band(float x, float c, float hw){ float w = fwidth(x) * .75 + 1e-4; return smoothstep(hw + w, hw - w, abs(x - c)) * min(1., hw * 2. / (w * 1.3)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 g1 = texture2D(uNoise, vR * .45).rgb, g2 = texture2D(uNoise, vR * vec2(.021, .013)).rgb, g3 = texture2D(uNoise, vR * vec2(.11, .017)).rgb;
          float lane = abs(fract(vR.x / 3.6 + .0) - .5) * 3.6;
          float track = smoothstep(.55, .0, abs(lane - .85));
          vec3 col = vec3(.062, .063, .067) * (.62 + g1.r * .62) * (.78 + g2.g * .55);
          col *= 1. - track * .20; col += vec3(.012) * smoothstep(.52, .75, g3.b);
          float seam = band(vR.x, 0.05, .015) + band(vR.x, -3.52, .012) + band(vR.x, 3.67, .012); col *= 1. - seam * .4;
          float wear = smoothstep(.22, .46, g1.g * .5 + g2.b * .6);
          float dash = smoothstep(4. + fwidth(vR.y), 4. - fwidth(vR.y), mod(vR.y, 10.)) * smoothstep(-fwidth(vR.y), fwidth(vR.y), mod(vR.y, 10.));
          float far = clamp(fwidth(vR.y) * .3, 0., 1.); dash = mix(dash, .4, far);
          float ln = band(vR.x, 7.2, .10) + band(vR.x, -7.2, .10) + (band(vR.x, 3.6, .075) + band(vR.x, -3.6, .075)) * dash;
          ln += mix(band(vR.x, 0., .075) * dash, band(vR.x, .14, .07) + band(vR.x, -.14, .07), uTwo);
          gPaint = clamp(ln, 0., 1.) * mix(.55, 1., wear);
          col = mix(col, vec3(.66, .66, .63), gPaint);
          float stud = step(mod(vR.y, 20.), .14) * (band(vR.x, 7.45, .06) + band(vR.x, -7.45, .06)); col = mix(col, vec3(.9, .55, .1), clamp(stud, 0., 1.));
          gSnow = uSnow * smoothstep(.40, .66, g3.g * .55 + g2.b * .35 + smoothstep(6.4, 8.8, abs(vR.x)) * .62 - track * .16);
          col = mix(col, vec3(.74, .79, .85) * (.85 + g1.r * .2), gSnow);
          gPud = uWet * smoothstep(.40, .60, g2.g * .6 + g3.b * .45 + track * .06);
          col *= mix(1., .50, uWet * (1. - gSnow));
          diffuseColor.rgb = col;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor - gPaint * .25, mix(.36, .045, gPud), uWet * (1. - gSnow));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, clamp(gPud * 1.0 + gSnow * .6 + uWet * .55, 0., 1.)));`);
  };
  return m;
}

function groundMaterial(theme) {
  const t = textures();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: theme.snow ? .75 : 1 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = { value: t.noise }; sh.uniforms.uWet = wet.uWet;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vR;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvR = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vR; uniform sampler2D uNoise; uniform float uWet;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float a = texture2D(uNoise, vR * .31).r, b = texture2D(uNoise, vR * .043).g, c = texture2D(uNoise, vR * .009).b;
          ${theme.snow ? 'diffuseColor.rgb *= .84 + a * .10 + b * .16;' : 'diffuseColor.rgb *= (.52 + a * .5) * (.62 + b * .76) * (.72 + c * .56);'}
          diffuseColor.rgb *= 1. - uWet * .3; }`);
  };
  return m;
}

function buildingMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = wet.uNight;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; varying vec3 vBn; flat varying float vId;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vB = position * sc; vBn = normal; vId = fract(instanceMatrix[3].x * .137 + instanceMatrix[3].z * .071);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vB; varying vec3 vBn; flat varying float vId; uniform float uNight; vec3 gEm = vec3(0.); float gW = 0.;
        float h21(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (abs(vBn.y) < .5) {
          vec2 q = vec2(abs(vBn.x) > .5 ? vB.z : vB.x, vB.y);
          vec2 cs = vId < .35 ? vec2(1.5, 3.3) : vId < .7 ? vec2(3.0, 3.1) : vec2(2.3, 3.6);
          vec2 c = q / cs, i = floor(c), f = fract(c); vec2 w = fwidth(c);
          float fr = vId < .35 ? .05 : .2;
          vec2 e = smoothstep(vec2(fr) - w, vec2(fr) + w, f) * smoothstep(vec2(1. - fr) + w, vec2(1. - fr) - w, f);
          float fade = clamp(max(w.x, w.y) * 1.4, 0., 1.); gW = mix(e.x * e.y, .6, fade);
          float r = h21(i + vId * 91.), lit = mix(step(.68, r), .26, fade);
          if (q.y < 4.2) { lit = step(.25, h21(vec2(floor(q.x / 6.), vId))); gW = mix(gW, 1., .5); }
          vec3 warm = mix(vec3(1., .66, .34), vec3(.72, .86, 1.), step(.72, fract(r * 17.3)));
          diffuseColor.rgb = mix(diffuseColor.rgb * (.85 + .15 * h21(vec2(i.y, vId))), vec3(.05, .07, .09) + diffuseColor.rgb * .08, gW);
          gEm = warm * gW * lit * uNight * (.25 + .5 * fract(r * 7.7)) * (q.y < 4.2 ? .8 : .55);
        } else diffuseColor.rgb *= .45;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.85, .12, gW);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gEm;');
  };
  return m;
}

/* ---------- Bitki ve kaya geometrileri ---------- */
function card(o, m, ci, cj, nrm) {
  const u0 = ci / 3 + .003, u1 = (ci + 1) / 3 - .003, v0 = 1 - (cj + 1) / 2 + .003, v1 = 1 - cj / 2 - .003;
  const q = [[0, -.5], [1, -.5], [1, .5], [0, .5]].map(([x, y]) => new THREE.Vector3(x, 0, y).applyMatrix4(m));
  const uv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  for (const i of [0, 1, 2, 0, 2, 3]) { const p = q[i], n = nrm(p); o.p.push(p.x, p.y, p.z); o.n.push(n.x, n.y, n.z); o.u.push(...uv[i]); }
}
function trunk(o, r0, r1, h, bend = 0) {
  const g = new THREE.CylinderGeometry(r1, r0, h, 7, bend ? 6 : 1, true).toNonIndexed(), a = g.attributes;
  for (let i = 0; i < a.position.count; i++) {
    const y = a.position.getY(i) + h / 2;
    o.p.push(a.position.getX(i) + bend * (y / h) ** 2, y, a.position.getZ(i)); o.n.push(a.normal.getX(i), a.normal.getY(i), a.normal.getZ(i));
    o.u.push(1 / 3 + .02 + a.uv.getX(i) * .29, .02 + a.uv.getY(i) * .45);
  }
}
const props = {};
function prop(name) {
  if (props[name]) return props[name];
  const o = { p: [], n: [], u: [] }, R = rng(name.length * 991 + name.charCodeAt(0)), v = new THREE.Vector3();
  if (name === 'leaf' || name === 'bush') {
    const b = name === 'bush', c = b ? .55 : 4.4, rad = b ? .75 : 2.1;
    if (!b) trunk(o, .24, .12, 3.6);
    const N = b ? 9 : 38;
    for (let i = 0; i < N; i++) {
      const a = i * 2.4, k = 1 - 2 * (i + .5) / N, r = Math.sqrt(1 - k * k), sz = (b ? 1.25 : 2.7) * (.8 + R() * .45);
      const m = mat(Math.cos(a) * r * rad * .72, c + k * rad * .85, Math.sin(a) * r * rad * .72, R() * 3, R() * 6.28, R() * 3, sz).multiply(mat(-.5, 0, 0));
      card(o, m, b ? 2 : 0, b ? 1 : 0, (p) => v.set(p.x, (p.y - c) * 1.1 + .7, p.z).normalize().clone());
    }
  } else if (name === 'pine' || name === 'snowpine') {
    trunk(o, .19, .03, 8.7);
    const cj = name === 'pine' ? 1 : 2;
    for (let l = 0; l < 15; l++) {
      const y = 1.25 + l * .52, r = 2.7 * (1 - l / 15.6) + .12, n = l > 10 ? 4 : 6;
      for (let i = 0; i < n; i++) {
        const a = (i + l * .5) / n * 6.283 + R() * .3;
        const m = mat(0, y, 0, 0, a, -.55 - R() * .28, 1).multiply(mat(0, 0, 0, (R() - .5) * 1.5, 0, 0, r, 1, r * 1.25));
        card(o, m, cj, 0, (p) => v.set(p.x, .9, p.z).normalize().clone());
      }
    }
    for (let i = 0; i < 3; i++) card(o, mat(0, 7.9, 0, 0, i * 2.1, 1.5, 1.2, 1.2, .55), cj, 0, (p) => v.set(p.x, 1, p.z).normalize().clone());
  } else if (name === 'palm') {
    trunk(o, .22, .13, 7, .8);
    for (let i = 0; i < 13; i++) {
      const a = i / 13 * 6.283 + R() * .2, up = .55 + R() * .35; let x = 0, y = 0, e = up;
      const u0 = .003, vv0 = .003, vv1 = .497, cs = Math.cos(a), sn = Math.sin(a), S = 5, len = 3.4 + R() * .6;
      const pt = [];
      for (let k = 0; k <= S; k++) { pt.push([x, y]); x += Math.cos(e) * len / S; y += Math.sin(e) * len / S; e -= .42; }
      for (let k = 0; k < S; k++) {
        const P = (q, sd) => { const [px, py] = pt[q]; return [.8 + px * cs - sd * sn * .75, 7 + py - Math.abs(sd) * .22, px * sn + sd * cs * .75]; };
        for (const s of [-1, 1]) {
          const A = P(k, 0), B = P(k + 1, 0), C = P(k + 1, s), D = P(k, s), ua = u0 + k / S * .327, ub = u0 + (k + 1) / S * .327, vm = .25, ve = s < 0 ? vv0 : vv1;
          for (const [p, uu, w] of [[A, ua, vm], [B, ub, vm], [C, ub, ve], [A, ua, vm], [C, ub, ve], [D, ua, ve]]) { o.p.push(...p); o.n.push(.25 * cs, .95, .25 * sn); o.u.push(uu, w); }
        }
      }
    }
  } else if (name === 'rock') {
    const g = new THREE.IcosahedronGeometry(1, 2), a = g.attributes.position;
    for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); const k = 1 + noise2(v.x * 1.7 + 3, v.y * 1.7 + v.z * 1.3) * .38; a.setXYZ(i, v.x * k * 1.2, Math.max(-.3, v.y * k * .8), v.z * k); }
    g.computeVertexNormals();
    return props[name] = new Geo().add(g, 0xb7afa6).build();
  } else if (name === 'cactus') {
    const g = new Geo(), c = 0x5d7a45, cap = (x, y, z, r, h, rz = 0) => g.add(new THREE.CapsuleGeometry(r, h, 5, 10), c, mat(x, y, z, 0, 0, rz));
    cap(0, 1.7, 0, .26, 3); cap(.55, 1.7, 0, .16, .6, Math.PI / 2); cap(.9, 2.35, 0, .16, 1.1); cap(-.5, 1.25, 0, .15, .5, Math.PI / 2); cap(-.8, 1.75, 0, .15, .8);
    return props[name] = g.build();
  }
  return props[name] = new Geo().raw(o).build();
}

/* ---------- Dünya ---------- */
const SKIRT = [0, .6, 1.8, 4, 8, 14, 23, 38, 65, 110, 190, 330];
export class World {
  constructor(scene, themeId, twoWay, seed, q) {
    this.theme = THEMES[themeId]; this.id = themeId; this.two = twoWay; this.seed = seed; this.q = q;
    this.path = new Path(this.theme, seed % 997 + 1); this.scene = scene;
    this.root = new THREE.Group(); scene.add(this.root);
    this.eL = twoWay ? HALF : HALF - MEDIAN;
    this.nAhead = q.view; this.nBack = 2;
    wet.uTwo.value = twoWay ? 1 : 0;
    const t = this.theme, tx = textures();
    this.mats = {
      road: roadMaterial(), ground: groundMaterial(t), build: t.city ? buildingMaterial() : null,
      solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, side: THREE.DoubleSide }),
      metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .42, metalness: .55, side: THREE.DoubleSide }),
      leaf: new THREE.MeshStandardMaterial({ map: tx.leaf, vertexColors: true, roughness: .85, alphaTest: .42, side: THREE.DoubleSide, alphaToCoverage: q.msaa > 0 }),
      lamp: new THREE.MeshBasicMaterial({ color: 0x222222 }), tlamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5, 3.8) }),
      wall: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, envMapIntensity: .3 })
    };
    this.chunks = []; this.base = -1;
    this._f = Array.from({ length: ROWS + 1 }, () => ({}));
    for (let i = 0; i < this.nAhead + this.nBack; i++) this.chunks.push(this.makeChunk());
    if (t.sea) {
      this.sea = new THREE.Mesh(new THREE.PlaneGeometry(4200, 4200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0d3a4a, roughness: .10, metalness: .0, normalMap: tx.waterN, normalScale: new THREE.Vector2(.45, .45) }));
      this.sea.position.y = -5.4; this.root.add(this.sea);
    }
    this.makeMountains();
  }

  isTunnel(i) { return this.theme.tunnel && i > 6 && i % 26 >= 12 && i % 26 < 15; }
  tunnelBoost(s) {
    if (!this.theme.tunnel) return 0;
    const c = s / CHUNK, m = c - Math.floor(c / 26) * 26;
    if (c < 7) return 0;
    return smooth(11, 12, m) * (1 - smooth(15, 16, m));
  }
  /** 0..1: oyuncu tünelin ne kadar içinde */
  inTunnel(s) {
    const i = Math.floor(s / CHUNK);
    if (!this.isTunnel(i)) return 0;
    let a = i, b = i + 1; while (this.isTunnel(a - 1)) a--; while (this.isTunnel(b)) b++;
    return smooth(a * CHUNK - 2, a * CHUNK + 22, s) * (1 - smooth(b * CHUNK - 22, b * CHUNK + 2, s));
  }

  /** Yol kenarından off metre uzakta zeminin yola göre yüksekliği */
  ground(s, off, sg) {
    const t = this.theme;
    if (off <= 0) return -.03;
    const x = sg * off;
    let h = -.03 - .55 * smooth(.6, 4, off) * (1 - smooth(5, 12, off)) * (t.city ? 0 : 1);
    if (t.sea && sg > 0) return h - 11 * smooth(9, 30, off) + noise2(s * .05, off * .09) * .8 * smooth(6, 14, off) * (1 - smooth(20, 40, off));
    if (t.hill) {
      const n = noise2(s * .0052 + sg * 31, x * .0085 + 11) * .75 + noise2(s * .019, x * .023) * .25;
      h += t.hill * smooth(7, 130, off) * (t.sea ? .25 + Math.abs(n) * 1.3 : n * .8 + .32);
      h += noise2(s * .09, x * .11) * .5 * smooth(3, 12, off);
    }
    const b = this.tunnelBoost(s);
    if (b > 0) {
      const ch = Math.floor(s / CHUNK - 1e-6), inside = this.isTunnel(ch) || this.isTunnel(Math.floor(s / CHUNK + 1e-6));
      h += b * 9.6 * (inside && this._tin ? 1 : smooth(3.5, 17, off)) + (inside && this._tin ? Math.max(0, -h) : 0);
    }
    return h;
  }

  makeChunk() {
    const t = this.theme, M = this.mats, g = new THREE.Group(), c = { g, inst: [] };
    const roadProf = [{ pts: [[-HALF, 0], [HALF, 0]], cols: 0xffffff }];
    if (!this.two) roadProf.push({ pts: [[MEDIAN - HALF, 0], [MEDIAN + HALF, 0]], cols: 0xffffff });
    c.road = new Strip(roadProf, M.road); c.road.mesh.receiveShadow = true; g.add(c.road.mesh);

    // Bariyerler
    const rail = [], wall = [], W = 0x9ea4aa, W2 = 0x7f858b, CO = t.snow ? 0xa9b0b7 : 0x8b8881;
    const wbeam = (d, sg) => {
      const p = [[0, .48], [.055, .54], [.055, .58], [.0, .64], [.055, .70], [.055, .74], [0, .80]].map(([a, b]) => [d + sg * -a, b]);
      rail.push({ pts: sg > 0 ? p : p.slice().reverse(), cols: [W2, W, W2, W2, W, W2] });
    };
    const jersey = (d) => wall.push({ pts: [[d + .32, 0], [d + .30, .1], [d + .14, .34], [d + .09, .86], [d - .09, .86], [d - .14, .34], [d - .30, .1], [d - .32, 0]], cols: CO });
    const parapet = t.city;
    if (parapet) { jersey(HALF - .32); jersey(this.two ? -HALF + .32 : -HALF + .32); } else { wbeam(HALF - .05, 1); this.two ? wbeam(-HALF + .05, -1) : jersey(-HALF + .32); }
    if (!this.two) { jersey(MEDIAN + HALF - .32); parapet ? jersey(MEDIAN - HALF + .32) : wbeam(MEDIAN - HALF + .05, -1); }
    if (!this.two) wall.push({ pts: [[MEDIAN + HALF, -.02], [-HALF, -.02]], cols: t.city ? 0x5d5d5a : t.g[1] });
    if (wall.length) { c.wall = new Strip(wall, M.solid); c.wall.mesh.castShadow = c.wall.mesh.receiveShadow = true; g.add(c.wall.mesh); }
    if (rail.length) { c.rail = new Strip(rail, M.metal); c.rail.mesh.castShadow = c.rail.mesh.receiveShadow = true; g.add(c.rail.mesh); }

    // Zemin
    c.ground = this.makeGround(); c.ground.receiveShadow = true; g.add(c.ground);

    const inst = (geo, m, cap, shadow = true) => {
      const I = new THREE.InstancedMesh(geo, m, cap); I.count = 0; I.castShadow = shadow; I.receiveShadow = shadow; g.add(I); return I;
    };
    const D = this.q.dens;
    c.trees = t.trees.map((a) => ({ a, m: inst(prop(a[0]), M.leaf, Math.ceil(a[1] * 2 * D)) }));
    c.solids = t.solids.map((a) => ({ a, m: inst(prop(a[0]), M.solid, Math.ceil(a[1] * 2 * D)) }));
    if (t.city) c.build = inst(new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), M.build, 26);
    if (!parapet) c.posts = inst(new THREE.BoxGeometry(.1, .8, .12).translate(0, .4, 0), new THREE.MeshStandardMaterial({ color: 0x777c82, roughness: .5, metalness: .5 }), 56);
    if (t.lamps) {
      const pole = new Geo();
      pole.add(new THREE.CylinderGeometry(.07, .12, 9, 8), 0x6f757b, mat(0, 4.5, 0)); pole.box(-1.3, 8.95, 0, 2.7, .09, .09, 0x6f757b, 0, 0, -.06); pole.box(-2.7, 9.0, 0, .9, .1, .3, 0x4a4f55);
      c.pole = inst(pole.build(), M.metal, 12); c.head = inst(new THREE.BoxGeometry(.8, .03, .24).translate(-2.7, 8.93, 0), M.lamp, 12, false);
    }
    // Levhalar
    c.gantry = new THREE.Group();
    const gg = new Geo(); for (const x of [-HALF - .9, HALF + .9]) gg.box(x, 3.6, 0, .28, 7.2, .28, 0x8b9197);
    gg.box(0, 7.0, 0, 2 * HALF + 1.8, .22, .22, 0x8b9197); gg.box(0, 6.0, 0, 2 * HALF + 1.8, .22, .22, 0x8b9197);
    for (let i = -8; i <= 8; i++) gg.box(i * 1.05, 6.5, 0, .07, 1.35, .07, 0x7b8187, 0, 0, i % 2 ? .75 : -.75);
    const gm = new THREE.Mesh(gg.build(), M.metal); gm.castShadow = true; c.gantry.add(gm);
    c.board = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.7), new THREE.MeshStandardMaterial({ map: gantryTex(0), roughness: .5, emissive: 0xffffff, emissiveMap: gantryTex(0), emissiveIntensity: .12 }));
    c.board.position.set(3.4, 6.9, .2); c.gantry.add(c.board); g.add(c.gantry);
    c.speed = new THREE.Group();
    const pp = new THREE.Mesh(new THREE.CylinderGeometry(.045, .045, 3, 8).translate(0, 1.5, 0), M.metal.clone()); pp.material.vertexColors = false; pp.material.color.set(0x8b9197);
    c.sp = new THREE.Mesh(new THREE.CircleGeometry(.5, 28), new THREE.MeshStandardMaterial({ map: speedTex(120), emissive: 0xffffff, emissiveMap: speedTex(120), emissiveIntensity: .1 }));
    c.sp.position.set(0, 2.7, .06); c.speed.add(pp, c.sp); g.add(c.speed);
    // Üst geçit
    const bg = new Geo(), cc = 0x9c9890;
    const xL = -this.eL - 26, xR = HALF + 26;
    bg.box((xL + xR) / 2, 6.6, 0, xR - xL, 1.0, 9.5, cc); for (const z of [-4.6, 4.6]) bg.box((xL + xR) / 2, 7.5, z, xR - xL, .9, .25, 0xb0aca4);
    for (const x of this.two ? [-HALF - 2.5, HALF + 2.5] : [-this.eL - 2.5, -HALF - 2.3, HALF + 2.5]) for (const z of [-2.8, 0, 2.8]) bg.add(new THREE.CylinderGeometry(.5, .5, 9, 14), cc, mat(x, 1.9, z));
    for (const [x, r] of [[xL + 7, 1], [xR - 7, -1]]) { bg.box(x - r * 9, 2.5, 0, 14, 9, 11, 0x8f8a7f); }
    c.bridge = new THREE.Mesh(bg.build(), M.solid); c.bridge.castShadow = c.bridge.receiveShadow = true; g.add(c.bridge);
    // Tünel
    if (t.tunnel) {
      const tube = (o) => ({ pts: [[o + 9.15, 0], [o + 9.15, 1.1], [o + 9.15, 3.4], [o + 9.15, 4.6], [o + 7.1, 6.2], [o - 7.1, 6.2], [o - 9.15, 4.6], [o - 9.15, 3.4], [o - 9.15, 1.1], [o - 9.15, 0]], cols: [0x55585a, 0xc9ccc8, 0x8d8f8c, 0x5a5c5b, 0x4b4d4d, 0x5a5c5b, 0x8d8f8c, 0xc9ccc8, 0x55585a] });
      const cs = this.two ? [0] : [0, MEDIAN];
      const ws = cs.map(tube); ws.push({ pts: [[-this.eL - 1, 9.55], [HALF + 1, 9.55]], cols: t.g[0] });
      c.tube = new Strip(ws, M.wall); c.tube.mesh.castShadow = c.tube.mesh.receiveShadow = true; g.add(c.tube.mesh);
      c.tl = inst(new THREE.BoxGeometry(.35, .06, 4), M.tlamp, 44, false);
      const pg = new Geo(), tw = this.two ? [[-HALF - 17, -9.15], [9.15, HALF + 17]] : [[MEDIAN - HALF - 17, MEDIAN - 9.15], [MEDIAN + 9.15, -9.15], [9.15, HALF + 17]];
      for (const [a, b] of tw) pg.box((a + b) / 2, 5.2, 0, b - a, 10.8, 1, 0xa39f97);
      for (const o of cs) { pg.box(o, 8.4, 0, 18.3, 4.4, 1, 0xa39f97); for (const s of [-1, 1]) pg.box(o + s * 8.5, 5.7, 0, 1.6, 1.2, 1, 0x97938b, 0, 0, s * -.66); pg.box(o, 6.35, .1, 18.6, .3, 1.3, 0xd9b13a); }
      c.p0 = new THREE.Mesh(pg.build(), M.solid); c.p1 = new THREE.Mesh(c.p0.geometry, M.solid); c.p0.castShadow = c.p1.castShadow = true; g.add(c.p0, c.p1);
    }
    this.root.add(g);
    return c;
  }

  makeGround() {
    const n = SKIRT.length, V = n * 2 * (ROWS + 1), g = new THREE.BufferGeometry(), I = [];
    for (let sd = 0; sd < 2; sd++) for (let r = 0; r < ROWS; r++) for (let i = 0; i < n - 1; i++) {
      const o = sd * n * (ROWS + 1), a = o + r * n + i, b = a + 1, c = a + n, d = c + 1;
      sd ? I.push(a, b, c, b, d, c) : I.push(a, c, b, b, c, d);
    }
    for (const k of ['position', 'normal', 'color']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(V * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(V * 2), 2)); g.setIndex(I);
    return new THREE.Mesh(g, this.mats.ground);
  }

  fillGround(mesh, fr, s0) {
    const a = mesh.geometry.attributes, P = a.position.array, N = a.normal.array, C = a.color.array, U = a.uv.array, t = this.theme, n = SKIRT.length;
    const [c0, c1, c2] = this._gc || (this._gc = t.g.map((x) => new THREE.Color(x))), gr = this._gr || (this._gr = new THREE.Color(t.snow ? 0xaab2b9 : t.city ? 0x6d6c68 : 0x857b6c)), sand = this._sd || (this._sd = new THREE.Color(0xcbb687));
    let v = 0;
    for (let sd = 0; sd < 2; sd++) {
      const sg = sd ? 1 : -1, e = sd ? HALF : this.eL;
      for (let r = 0; r <= ROWS; r++) {
        const f = fr[r], s = s0 + r * STEP;
        for (let i = 0; i < n; i++, v++) {
          const off = SKIRT[i], d = sg * (e + off), h = this.ground(s, off, sg), k = v * 3;
          P[k] = f.x + f.c * d; P[k + 1] = f.y + h; P[k + 2] = f.z - f.s * d;
          const ed = Math.max(.4, off * .08), hs = (this.ground(s + 2, off, sg) - this.ground(s - 2, off, sg)) / 4 + f.g, hd = sg * (this.ground(s, off + ed, sg) - this.ground(s, Math.max(.01, off - ed), sg)) / (2 * ed);
          // sağ vektör (c,0,-s), ileri vektör (-s,0,-c)
          let nx = -hd * f.c + hs * f.s, nz = hd * f.s + hs * f.c; const l = Math.hypot(nx, 1, nz);
          N[k] = nx / l; N[k + 1] = 1 / l; N[k + 2] = nz / l;
          const m = clamp(noise2(s * .021 + 5, d * .03) * .8 + .5), steep = clamp((Math.hypot(hs - f.g, hd) - .28) * 2.4), e2 = 1 - smooth(1.2, 4.5, off);
          for (let q = 0; q < 3; q++) {
            const ch = 'rgb'[q]; let x = lerp(lerp(c0[ch], c1[ch], m), c2[ch], steep);
            if (t.sea && sg > 0) x = lerp(x, sand[ch], smooth(8, 16, off));
            C[k + q] = lerp(x, gr[ch], e2);
          }
          U[v * 2] = d; U[v * 2 + 1] = (s0 % 1000) + r * STEP;
        }
      }
    }
    for (const q of ['position', 'normal', 'color', 'uv']) a[q].needsUpdate = true;
    mesh.geometry.computeBoundingSphere();
  }

  fillChunk(c, i) {
    const p = this.path, s0 = i * CHUNK, t = this.theme, fr = this._f, o = p.at(s0), tun = this.isTunnel(i);
    const ox = o.x, oy = o.y, oz = o.z, h0 = o.h; c.i = i;
    c.g.position.set(ox, oy, oz);
    for (let r = 0; r <= ROWS; r++) { const f = fr[r]; p.at(s0 + r * STEP, f); f.x -= ox; f.y -= oy; f.z -= oz; f.c = Math.cos(f.h); f.s = Math.sin(f.h); }
    this._tin = tun;
    c.road.fill(fr, s0); if (c.rail) c.rail.fill(fr, s0); if (c.wall) c.wall.fill(fr, s0); this.fillGround(c.ground, fr, s0);
    const R = rng(this.seed * 131 + i * 7919), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(), col = new THREE.Color();
    const place = (m, s, d, y, ry, sx, sy = sx, sz = sx) => {
      if (m.count >= m.instanceMatrix.count) return -1;
      p.pos(s, d, V, y); V.x -= ox; V.y -= oy; V.z -= oz;
      Q.setFromEuler(E.set(0, ry, 0)); m.setMatrixAt(m.count, M.compose(V, Q, S.set(sx, sy, sz))); return m.count++;
    };
    const bridge = !tun && !this.isTunnel(i - 1) && !this.isTunnel(i + 1) && i > 3 && i % 13 === 8;
    const done = (m) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.visible = m.count > 0; if (m.count) m.computeBoundingSphere(); };
    for (const { a, m } of c.trees.concat(c.solids)) {
      m.count = 0; const [name, n, near, far, sm, sM] = a, N = n * 2 * this.q.dens;
      const rowPalm = name === 'palm';
      for (let k = 0; k < N; k++) {
        const s = rowPalm ? s0 + (Math.floor(k / 2) + .5) * CHUNK / (N / 2) : s0 + R() * CHUNK, sg = rowPalm ? (k % 2 ? 1 : -1) : R() < .5 ? -1 : 1;
        const off = rowPalm ? near + R() * 1.5 : near + (far - near) * R() ** 1.7;
        if (noise2(s * .017, sg * off * .03 + 40) < -.25 && !rowPalm) continue;
        if (tun && off < 25) continue;
        if (t.sea && sg > 0 && off > (name === 'rock' ? 22 : 9)) continue;
        if (bridge && Math.abs(s - s0 - 50) < 14) continue;
        const sc = lerp(sm, sM, R()), y = this.ground(s, off, sg) - .1, id = place(m, s, sg * ((sg > 0 ? HALF : this.eL) + off), y, R() * 6.28, sc, sc * (.85 + R() * .35), sc);
        if (id >= 0) { const b = .78 + R() * .4; m.setColorAt(id, name === 'rock' ? col.set(t.g[2]).multiplyScalar(1.5 * b) : col.setRGB(b * (.92 + R() * .2), b, b * .92)); }
      }
      done(m);
    }
    if (c.build) {
      c.build.count = 0;
      const pal = [0xb9b2a6, 0x8f9aa5, 0xa58d7a, 0x6f7a86, 0xc7c2b8, 0x55606c, 0x9c7f6d];
      if (!tun) for (const sg of [-1, 1]) for (let row = 0; row < 3; row++) {
        let s = s0 + R() * 8;
        while (s < s0 + CHUNK - 6) {
          const l = 14 + R() * 18, w = 14 + R() * 12, tall = R() < .16 + row * .12;
          const h = (tall ? 45 + R() * 90 : 12 + R() * 24) * (row === 0 ? .72 : 1), off = 15 + row * 34 + R() * 6;
          const f = p.at(s + l / 2), id = place(c.build, s + l / 2, sg * ((sg > 0 ? HALF : this.eL) + off + w / 2), -1, f.h, w, h, l);
          if (id >= 0) c.build.setColorAt(id, col.set(pal[R() * pal.length | 0]).multiplyScalar(.6 + R() * .4));
          s += l + 4 + R() * (row ? 26 : 12);
        }
      }
      done(c.build);
    }
    if (c.posts) {
      c.posts.count = 0;
      for (let k = 0; k < 25; k++) { const s = s0 + k * 4 + 2, h = p.at(s).h; place(c.posts, s, HALF + .07, 0, h, 1); place(c.posts, s, -this.eL - .07, 0, h, 1); }
      done(c.posts);
    }
    if (c.pole) {
      c.pole.count = c.head.count = 0;
      if (!tun) for (let k = 0; k < 2; k++) {
        const s = s0 + 25 + k * 50, h = p.at(s).h;
        for (const [d, r] of this.two ? [[HALF + .8, 0], [-HALF - .8, Math.PI]] : [[HALF + .8, 0], [-HALF - 1.4, Math.PI], [MEDIAN - HALF - .8, Math.PI]]) { place(c.pole, s, d, 0, h + r, 1); place(c.head, s, d, 0, h + r, 1); }
      }
      done(c.pole); done(c.head);
    }
    const at = (obj, s, d = 0, y = 0) => { p.pos(s, d, obj.position, y); obj.position.x -= ox; obj.position.y -= oy; obj.position.z -= oz; obj.rotation.y = p.at(s).h; };
    c.gantry.visible = !tun && !bridge && i > 1 && i % 9 === 4;
    if (c.gantry.visible) { at(c.gantry, s0 + 50); const x = gantryTex(((i / 9) | 0) % 3); c.board.material.map = c.board.material.emissiveMap = x; }
    c.speed.visible = !tun && i % 5 === 2;
    if (c.speed.visible) { at(c.speed, s0 + 30, HALF + 1.1); const x = speedTex(t.city ? 90 : t.snow ? 80 : 120); c.sp.material.map = c.sp.material.emissiveMap = x; }
    c.bridge.visible = bridge; if (bridge) at(c.bridge, s0 + 50);
    if (c.tube) {
      c.tube.mesh.visible = c.tl.visible = tun; c.p0.visible = tun && !this.isTunnel(i - 1); c.p1.visible = tun && !this.isTunnel(i + 1);
      if (tun) {
        c.tube.fill(fr, s0); c.tl.count = 0;
        for (let k = 0; k < 10; k++) { const s = s0 + 5 + k * 10, h = p.at(s).h; for (const o2 of this.two ? [0] : [0, MEDIAN]) for (const x of [-3.6, 3.6]) place(c.tl, s, o2 + x, 6.12, h, 1); }
        done(c.tl); at(c.p0, s0); at(c.p1, s0 + CHUNK);
      }
    }
  }

  /** max: bu çağrıda en çok kaç parça doldurulsun (takılmayı önler) */
  update(s, max = 1) {
    const b = Math.floor(s / CHUNK) - this.nBack, n = this.chunks.length;
    for (let i = Math.max(0, b); i < b + n && max > 0; i++) {
      const c = this.chunks[i % n];
      if (c.i !== i) { this.fillChunk(c, i); max--; }
    }
  }

  makeMountains() {
    const [H, colr] = this.theme.mount; this.mcol = new THREE.Color(colr); this.mount = new THREE.Group(); this.mm = [];
    for (let l = 0; l < 2; l++) {
      const N = 220, rad = l ? 1500 : 2000, P = [], C = [], I = [];
      for (let i = 0; i <= N; i++) {
        const a = i / N * Math.PI * 2, q = i === N ? 0 : i / N * 40;
        let h = .45 + .55 * Math.abs(noise1(q, 3 + l * 7)) + .25 * noise1(q * 3.7, 5 + l) + .10 * noise1(q * 11, 8);
        if (i > N - 12) h = lerp(h, .45 + .55 * Math.abs(noise1(0, 3 + l * 7)) + .25 * noise1(0, 5 + l) + .1 * noise1(0, 8), (i - N + 12) / 12);
        if (this.theme.mesa) h = Math.min(.62, smooth(.5, .72, h) * .62 + h * .12);
        h *= H * (l ? .55 : 1.25);
        for (const [y, sh] of [[-90, .75], [h * .55, .88], [h, 1]]) { P.push(Math.cos(a) * (rad - y * .4), y, Math.sin(a) * (rad - y * .4)); C.push(sh, sh, sh); }
        if (i < N) for (let k = 0; k < 2; k++) { const v = i * 3 + k; I.push(v, v + 3, v + 1, v + 1, v + 3, v + 4); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })); m.renderOrder = -5 + l; m.frustumCulled = false; this.mm.push(m.material); this.mount.add(m);
    }
    this.root.add(this.mount);
  }

  atmos(a) {
    this.mm.forEach((m, i) => m.color.copy(this.mcol).multiplyScalar(a.mount).lerp(a.fogColor, clamp((i ? .52 : .72) + a.haze)));
    this.mats.lamp.color.setRGB(...(a.night ? [9, 6.2, 3.4] : [.35, .35, .33]));
    wet.uNight.value = a.night ? 1.25 : a.dusk ? .5 : 0;
    for (const c of this.chunks) { c.board.material.emissiveIntensity = a.night ? .3 : .05; c.sp.material.emissiveIntensity = a.night ? .3 : .05; }
  }
  follow(p, dt) {
    this.mount.position.set(p.x, p.y - 8, p.z);
    if (this.sea) {
      this.sea.position.x = p.x; this.sea.position.z = p.z; const r = 4200 / 60, o = this.sea.material.normalMap.offset;
      this._t = (this._t || 0) + dt * .02; o.set(p.x / r + this._t, -p.z / r + this._t * .6);
    }
  }
  dispose() {
    this.root.traverse((o) => { if (o.geometry && !Object.values(props).includes(o.geometry)) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
    for (const m of Object.values(this.mats)) m && m.dispose();
    this.scene.remove(this.root);
  }
}
