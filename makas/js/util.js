import * as THREE from 'three';

export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
/** Yumuşak 1B gürültü, -1..1 */
export function noise1(x, seed = 0) {
  const i = Math.floor(x), f = x - i, u = f * f * f * (f * (f * 6 - 15) + 10);
  return lerp(hash(i + seed * 57.3), hash(i + 1 + seed * 57.3), u) * 2 - 1;
}
const hash2 = (i, j) => { const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return x - Math.floor(x); };
/** Yumuşak 2B gürültü, -1..1 */
export function noise2(x, y) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return lerp(lerp(hash2(i, j), hash2(i + 1, j), u), lerp(hash2(i, j + 1), hash2(i + 1, j + 1), u), v) * 2 - 1;
}

/** Catmull-Rom ile [x,y] noktalarından geçen eğri */
export function curve(pts) {
  return (x) => {
    const n = pts.length;
    if (x <= pts[0][0]) return pts[0][1];
    if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0;
    while (x > pts[i + 1][0]) i++;
    const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const p0 = pts[Math.max(0, i - 1)], p3 = pts[Math.min(n - 1, i + 2)];
    const h = x2 - x1, t = (x - x1) / h;
    const m1 = i > 0 ? (y2 - p0[1]) / (x2 - p0[0]) * h : (y2 - y1);
    const m2 = i < n - 2 ? (p3[1] - y1) / (p3[0] - x1) * h : (y2 - y1);
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * y2 + (t3 - t2) * m2;
  };
}

/**
 * Parametrik yüzey. us/vs: parametre dizileri, fn(u,v)->[x,y,z], cls(u,v)->sınıf adı ('' = atla).
 * Yönü, merkeze göre dışa bakacak biçimde kendisi seçer.
 */
export function surface(us, vs, fn, { center = [0, 0.6, 0], cls = null } = {}) {
  const nu = us.length, nv = vs.length, N = nu * nv;
  const P = new Float64Array(N * 3), Q = new Float64Array(N * 3);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const p = fn(us[i], vs[j]), k = (i * nv + j) * 3;
    P[k] = p[0]; P[k + 1] = p[1]; P[k + 2] = p[2];
  }
  const tris = [];
  for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) {
    const c = cls ? cls((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2) : 'a';
    const a = i * nv + j, b = a + 1, d = a + nv, e = d + 1;
    tris.push([a, d, b, c], [b, d, e, c]);
  }
  let sum = 0;
  for (const [a, b, c] of tris) {
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az;
    const vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    sum += nx * (ax - center[0]) + ny * (ay - center[1]) + nz * (az - center[2]);
    for (const q of [a, b, c]) { Q[q * 3] += nx; Q[q * 3 + 1] += ny; Q[q * 3 + 2] += nz; }
  }
  const flip = sum < 0, sg = flip ? -1 : 1, out = {};
  for (let i = 0; i < N; i++) {
    const l = Math.hypot(Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2]) || 1;
    Q[i * 3] *= sg / l; Q[i * 3 + 1] *= sg / l; Q[i * 3 + 2] *= sg / l;
  }
  for (const [a, b, c, k] of tris) {
    if (!k) continue;
    const o = out[k] || (out[k] = { p: [], n: [], u: [] });
    for (const q of flip ? [a, c, b] : [a, b, c]) {
      o.p.push(P[q * 3], P[q * 3 + 1], P[q * 3 + 2]);
      o.n.push(Q[q * 3], Q[q * 3 + 1], Q[q * 3 + 2]);
      o.u.push(us[(q / nv) | 0], vs[q % nv]);
    }
  }
  return out;
}

export const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);

const _c = new THREE.Color();
/** Köşe renkli, tek parça geometri biriktirici */
export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.u = []; this.l = []; }
  raw(o, color = 0xffffff, lamp = 0) {
    if (!o) return this;
    _c.set(color);
    for (const v of o.p) this.p.push(v);
    for (const v of o.n) this.n.push(v);
    for (const v of o.u) this.u.push(v);
    for (let i = 0; i < o.p.length / 3; i++) { this.c.push(_c.r, _c.g, _c.b); this.l.push(lamp); }
    return this;
  }
  add(geo, color = 0xffffff, m = null, lamp = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    const a = g.attributes;
    return this.raw({ p: a.position.array, n: a.normal.array, u: a.uv ? a.uv.array : new Float32Array(a.position.count * 2) }, color, lamp);
  }
  box(x, y, z, w, h, l, color, rx = 0, ry = 0, rz = 0, lamp = 0) {
    return this.add(new THREE.BoxGeometry(w, h, l), color, mat(x, y, z, rx, ry, rz), lamp);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    return g;
  }
  buildLamp() {
    const g = this.build();
    g.setAttribute('lampId', new THREE.Float32BufferAttribute(this.l, 1));
    return g;
  }
}
export function mat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
}

export function canvasTex(w, h, draw, { srgb = true, repeat = false, aniso = 8, mip = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  if (!mip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  return t;
}

/** Yükseklik fonksiyonundan döşenebilir normal haritası */
export function normalTex(n, strength, heightFn) {
  const H = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) H[y * n + x] = heightFn(x, y);
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = H[y * n + (x + 1) % n] - H[y * n + (x + n - 1) % n];
    const b = H[((y + 1) % n) * n + x] - H[((y + n - 1) % n) * n + x];
    const nx = -a * strength, ny = -b * strength, l = Math.hypot(nx, ny, 1), k = (y * n + x) * 4;
    d[k] = (nx / l * .5 + .5) * 255; d[k + 1] = (ny / l * .5 + .5) * 255; d[k + 2] = (1 / l * .5 + .5) * 255; d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
