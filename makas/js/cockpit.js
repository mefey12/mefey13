import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, lerp, surface, range, Geo, mat, canvasTex, normalTex, rng } from './util.js';

export const EYE = new THREE.Vector3(-.37, 1.14, 0), WS = { y: .875, z: -1.12 };
const FONT = 'Saira, Arial, sans-serif';

const beam = (g, a, b, w, h, col) => {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length();
  const m = new THREE.Matrix4().lookAt(A, B, new THREE.Vector3(0, 1, 0)); m.setPosition(A.clone().lerp(B, .5));
  g.add(new RoundedBoxGeometry(w, h, L, 2, Math.min(w, h) * .3), col, m);
};

let shared = null;
function sharedTex() {
  if (shared) return shared;
  const R = rng(5), n = 128, cells = Array.from({ length: 170 }, () => [R() * n, R() * n]);
  const leather = normalTex(n, 1.5, (x, y) => { let a = 9e9, b = 9e9; for (const [p, q] of cells) { const dx = Math.min(Math.abs(p - x), n - Math.abs(p - x)), dy = Math.min(Math.abs(q - y), n - Math.abs(q - y)), d = dx * dx + dy * dy; if (d < a) { b = a; a = d; } else if (d < b) b = d; } return Math.min(1, (Math.sqrt(b) - Math.sqrt(a)) * .55); });
  leather.repeat.set(9, 5);
  const crack = canvasTex(1024, 512, (g) => {
    const Q = rng(77); g.lineCap = 'round';
    for (const [cx, cy, n0, k] of [[330, 210, 17, 1], [760, 300, 13, .7]]) {
      const rays = [];
      for (let i = 0; i < n0; i++) {
        let a = i / n0 * 6.283 + (Q() - .5) * .3, x = cx, y = cy; const pts = [[x, y]], len = (150 + Q() * 330) * k;
        for (let s = 0; s < 14; s++) { a += (Q() - .5) * .34; x += Math.cos(a) * len / 14; y += Math.sin(a) * len / 14; pts.push([x, y]); }
        rays.push(pts); g.strokeStyle = 'rgba(235,245,250,.85)'; g.lineWidth = 1.7; g.beginPath(); pts.forEach((p, j) => j ? g.lineTo(...p) : g.moveTo(...p)); g.stroke();
      }
      for (let r = 1; r < 9; r++) for (let i = 0; i < n0; i++) if (Q() < .72 - r * .06) { const a = rays[i][r], b = rays[(i + 1) % n0][r]; g.strokeStyle = `rgba(230,240,245,${.75 - r * .06})`; g.lineWidth = 1.2; g.beginPath(); g.moveTo(...a); g.quadraticCurveTo((a[0] + b[0]) / 2 + (cx - a[0]) * .1, (a[1] + b[1]) / 2 + (cy - a[1]) * .1, ...b); g.stroke(); }
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 60 * k); gr.addColorStop(0, 'rgba(240,248,250,.8)'); gr.addColorStop(1, 'rgba(240,248,250,0)'); g.fillStyle = gr; g.fillRect(cx - 70, cy - 70, 140, 140);
    }
  });
  return shared = { leather, crack };
}

export class Cockpit {
  constructor() {
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(62, 1.7, .03, 30);
    this.sun = new THREE.DirectionalLight(0xffffff, 1); this.sun.castShadow = true; this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: .1, far: 9 }); this.sun.shadow.bias = -.0012; this.sun.shadow.normalBias = .012; this.sun.shadow.radius = 2.5;
    this.lamp = new THREE.PointLight(0xffb566, 0, 9, 1.4); this.lamp.position.set(-.4, 2.6, -1);
    this.amb = new THREE.PointLight(0x7fc4ff, 0, 2.2, 1.6); this.amb.position.set(0, .72, -.35);
    this.scene.add(this.sun, this.sun.target, this.lamp, this.amb);
    this.body = new THREE.Group(); this.scene.add(this.body); this.wip = 0;
    this.scr = document.createElement('canvas'); this.scr.width = 512; this.scr.height = 296;
    this.gau = document.createElement('canvas'); this.gau.width = 1024; this.gau.height = 400;
    const tx = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; };
    this.scrT = tx(this.scr); this.gauT = tx(this.gau);
  }

  build(spec, model, paintMat, mirrorTex) {
    this.spec = spec; this.accent = '#' + new THREE.Color(spec.ic).getHexString();
    this.body.traverse((o) => { if (o.geometry && !o.userData.keep) o.geometry.dispose(); }); this.body.clear();
    const { leather, crack } = sharedTex(), sport = !!spec.sport, G = this.body;
    const soft = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .78, normalMap: leather, normalScale: new THREE.Vector2(.28, .28), envMapIntensity: .32 });
    const hard = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .38, metalness: .1, envMapIntensity: .5, side: THREE.DoubleSide });
    const chrome = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .24, metalness: .95, envMapIntensity: .9 });
    const S = new Geo(), H = new Geo(), K = new Geo(), acc = spec.ic, lx = spec.lux, dk = 0x1b1c1f, md = lx || 0x26282c, st = lx || dk;
    // Ön göğüs
    const prof = [[-1.24, .84], [-1.12, .868], [-.96, .888], [-.80, .905], [-.71, .905], [-.668, .892], [-.655, .865], [-.665, .835], [-.685, .78], [-.70, .70], [-.715, .67], [-.74, .60], [-.80, .46]];
    const xs = range(-.80, .80, 48), vs = prof.map((_, i) => i);
    const dash = (x, v) => { const [z, y] = prof[v], hump = v > 2 && v < 8 ? .022 * Math.exp(-(((x + .37) / .215) ** 6)) : 0, side = Math.max(0, Math.abs(x) - .6); return [x, y + hump - side * .06, z - side * side * 1.6 + (x > -.1 && v > 6 ? -.012 : 0)]; };
    const o = surface(xs, vs, dash, { center: [0, .55, -1.05], cls: (x, v) => (x > -.575 && x < -.165 && v > 7 && v < 9.6) ? '' : v > 9 && v < 10 ? 'acc' : v > 10 ? 'lo' : 'top' });
    S.raw(o.top, dk); S.raw(o.lo, lx ? new THREE.Color(lx).multiplyScalar(.7).getHex() : 0x141517); H.raw(o.acc, lx ? 0x5a3018 : acc);
    // Gösterge yuvası
    H.box(-.37, .765, -.80, .42, .20, .01, 0x050506); for (const s of [-1, 1]) H.box(-.37 + s * .206, .765, -.735, .008, .19, .14, 0x0c0c0e);
    H.box(-.37, .672, -.735, .42, .008, .14, 0x0c0c0e); H.box(-.37, .858, -.735, .42, .008, .14, 0x0c0c0e);
    // Havalandırmalar
    for (const [x, w] of [[-.685, .13], [.27, .17], [.66, .16]]) {
      K.add(new RoundedBoxGeometry(w + .012, .062, .02, 2, .008), 0x8f959c, mat(x, .80, -.672 - Math.max(0, Math.abs(x) - .6) ** 2 * 1.6, -.16)); H.box(x, .80, -.662, w, .05, .012, 0x060607, -.16);
      for (let i = 0; i < 4; i++) H.box(x, .784 + i * .0115, -.655, w - .008, .0028, .008, 0x3a3d42, -.16);
    }
    // Orta ekran ve konsol
    K.add(new RoundedBoxGeometry(.292, .176, .014, 3, .006), 0x33363b, mat(.045, .962, -.655, -.12, -.20));
    H.box(.045, .78, -.668, .26, .035, .012, 0x111214, -.14); for (let i = 0; i < 6; i++) K.add(new RoundedBoxGeometry(.034, .016, .01, 1, .003), 0x4a4e54, mat(-.055 + i * .04, .78, -.660, -.14));
    S.add(new RoundedBoxGeometry(.25, .30, .95, 3, .03), dk, mat(.02, .44, -.25, .06)); H.add(new RoundedBoxGeometry(.18, .012, .5, 2, .005), 0x0b0b0d, mat(.02, .60, -.32, .06));
    if (spec.ev) K.add(new THREE.CylinderGeometry(.03, .034, .022, 24), 0xaab0b6, mat(.02, .62, -.30)); else {
      K.add(new THREE.CylinderGeometry(.007, .009, .12, 10), 0x9da3a9, mat(.02, .665, -.30, .15)); S.add(new THREE.SphereGeometry(.027, 16, 12), 0x17181a, mat(.02, .735, -.29, 0, 0, 0, 1, 1.25, 1)); K.add(new THREE.TorusGeometry(.024, .003, 8, 20), acc, mat(.02, .72, -.29, Math.PI / 2));
    }
    // Kapılar
    for (const s of [-1, 1]) {
      S.add(new RoundedBoxGeometry(.07, .46, 1.75, 3, .025), dk, mat(s * .83, .67, -.05)); S.add(new RoundedBoxGeometry(.08, .05, 1.8, 3, .02), md, mat(s * .82, .905, -.05));
      S.add(new RoundedBoxGeometry(.10, .055, .52, 3, .02), md, mat(s * .775, .70, -.12)); H.add(new RoundedBoxGeometry(.012, .012, 1.3, 1, .004), acc, mat(s * .792, .80, -.1));
      K.add(new RoundedBoxGeometry(.015, .022, .13, 2, .005), 0xa7adb3, mat(s * .785, .835, -.42));
      K.add(new THREE.TorusGeometry(.062, .004, 8, 32), 0x777c82, mat(s * .79, .56, -.55, 0, Math.PI / 2)); H.add(new THREE.CylinderGeometry(.06, .06, .008, 28), 0x0a0a0b, mat(s * .79, .56, -.55, 0, 0, Math.PI / 2));
      // Direkler
      beam(S, [s * .80, .89, -1.08], [s * .665, 1.40, -.30], .036, .062, 0x2a2b2e); beam(S, [s * .66, 1.40, -.32], [s * .60, 1.40, .9], .09, .06, 0x2a2b2e); beam(S, [s * .80, .9, .32], [s * .62, 1.39, .30], .05, .12, 0x2a2b2e);
      // Dış ayna gövdesi
      const mx = s * .985; H.add(new THREE.SphereGeometry(1, 20, 14), s < 0 ? 0x0f1012 : 0x0f1012, mat(mx, .965, -.685, 0, 0, 0, .135, .085, .06)); beam(H, [s * .84, .90, -.70], [s * .92, .945, -.70], .03, .04, 0x0f1012);
    }
    S.add(new RoundedBoxGeometry(1.34, .05, 1.3, 2, .02), 0x303134, mat(0, 1.425, .36)); S.add(new RoundedBoxGeometry(1.26, .055, .09, 2, .02), 0x303134, mat(0, 1.392, -.28));
    for (const x of [-.37, .37]) S.add(new RoundedBoxGeometry(.36, .012, .15, 2, .005), 0x35363a, mat(x, 1.385, -.19, .1));
    // Koltuklar
    for (const x of [-.37, .39]) {
      const z = x < 0 ? .30 : .12;
      S.add(new RoundedBoxGeometry(.46, .15, .50, 4, .05), st, mat(x, .44, z - .28)); for (const s of [-1, 1]) S.add(new RoundedBoxGeometry(.09, .2, .48, 4, .04), acc, mat(x + s * .21, .47, z - .28));
      S.add(new RoundedBoxGeometry(.44, .62, .13, 4, .05), st, mat(x, .82, z + .10, .2)); for (const s of [-1, 1]) S.add(new RoundedBoxGeometry(.09, .52, .17, 4, .04), acc, mat(x + s * .20, .80, z + .05, .2)); S.add(new RoundedBoxGeometry(.24, .16, .10, 4, .04), dk, mat(x, 1.22, z + .2, .2));
    }
    // Ön cam altı
    H.box(0, .845, -1.18, 1.5, .02, .12, 0x060607);
    const add = (g, m, sh = true) => { const q = new THREE.Mesh(g.build ? g.build() : g, m); q.castShadow = q.receiveShadow = sh; G.add(q); return q; };
    add(S, soft); add(H, hard); add(K, chrome);

    // Ekranlar
    const basic = (t, k) => new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(k, k, k) });
    this.gm = basic(this.gauT, 1); this.sm = basic(this.scrT, 1);
    const gm = add(new THREE.PlaneGeometry(.352, .1375), this.gm, false); gm.position.set(-.37, .752, -.745); gm.rotation.x = -.42;
    const sm = add(new THREE.PlaneGeometry(.274, .158), this.sm, false); sm.position.set(.0435, .9625, -.6465); sm.rotation.set(-.12, -.20, 0, 'YXZ');

    // Direksiyon
    const w = this.wheel = new THREE.Group(), L = new Geo(), M = new Geo(), P = new Geo();
    const flat = sport ? .82 : 1, rimR = sport ? .172 : .182;
    const pts = range(0, 6.2832, 72).slice(0, -1).map((a) => new THREE.Vector3(Math.cos(a) * rimR, Math.max(Math.sin(a), -flat) * rimR, 0));
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, .0158, 12, true); L.add(tube, 0x1a1b1d);
    L.add(new RoundedBoxGeometry(.118, .098, .045, 4, .02), 0x202125, mat(0, -.004, .004));
    for (const s of [-1, 1]) {
      beam(M, [s * .05, .004, 0], [s * (rimR - .008), .018, .002], .034, .012, 0x8d9399); P.add(new RoundedBoxGeometry(.05, .034, .012, 2, .005), 0x0d0d0f, mat(s * .088, .008, .012));
      for (let i = 0; i < 3; i++) M.add(new THREE.CylinderGeometry(.0048, .0048, .006, 12), 0x7a8086, mat(s * (.074 + i * .014), .008, .019, Math.PI / 2));
      M.add(new RoundedBoxGeometry(.028, .062, .005, 2, .002), sport ? acc : 0x3a3d42, mat(s * .138, .038, -.036, 0, 0, s * -.2));
      L.add(new THREE.TorusGeometry(rimR, .0172, 12, 10, .5), 0x111214, mat(0, 0, 0, 0, 0, s > 0 ? -.10 : Math.PI - .40));
    }
    beam(M, [-.018, -.04, 0], [-.024, -rimR * flat + .006, .002], .014, .01, 0x8d9399); beam(M, [.018, -.04, 0], [.024, -rimR * flat + .006, .002], .014, .01, 0x8d9399);
    if (sport) L.add(new THREE.TorusGeometry(rimR, .0168, 12, 8, .13), acc, mat(0, 0, 0, 0, 0, Math.PI / 2 - .065));
    M.add(new THREE.TorusGeometry(.0175, .002, 8, 28), 0xc9ced3, mat(0, .002, .028)); for (const s of [-1, 1]) M.box(s * .0055, .002, .028, .0035, .021, .002, 0xc9ced3, 0, 0, s * .42);
    for (const [g, m] of [[L, soft], [M, chrome], [P, hard]]) { const q = new THREE.Mesh(g.build(), m); q.castShadow = q.receiveShadow = true; w.add(q); }
    const wt = new THREE.Group(); wt.position.set(-.37, .80, -.44); wt.rotation.x = -.40; wt.add(w); G.add(wt);
    const col = new Geo(); col.add(new THREE.CylinderGeometry(.035, .05, .2, 20), 0x121315, mat(-.37, .745, -.545, Math.PI / 2 - .40)); beam(col, [-.40, .765, -.50], [-.55, .79, -.51], .012, .012, 0x111214); beam(col, [-.34, .765, -.50], [-.19, .785, -.51], .012, .012, 0x111214); add(col, hard);

    // Aynalar
    const mir = (x, y, z, wd, h, u0, u1, ry, rx) => {
      const g = new RoundedBoxGeometry(wd + .014, h + .014, .02, 3, .009); add(new Geo().add(g, 0x0d0d0f, mat(x, y, z, rx, ry)), hard);
      const p = new THREE.PlaneGeometry(wd, h), uv = p.attributes.uv; for (let i = 0; i < 4; i++) uv.setX(i, lerp(u1, u0, uv.getX(i)));
      const m = new THREE.Mesh(p, this.mirM); m.applyMatrix4(mat(x, y, z, rx, ry).multiply(mat(0, 0, .0108))); m.updateMatrixWorld(); G.add(m); return m;
    };
    this.mirM = new THREE.MeshBasicMaterial({ map: mirrorTex, color: 0xd8dde0 });
    this.mirrors = [mir(-.055, 1.268, -.46, .225, .056, .17, .83, -.42, .20), mir(-.985, .967, -.600, .215, .118, .70, 1, .34, .02), mir(.985, .967, -.600, .215, .118, 0, .30, -.40, .02)];
    beam(col, [0, 1.38, -.33], [-.05, 1.29, -.45], .02, .02, 0x0d0d0f);

    // Ön cam: çatlak ve silecekler
    const ws = new THREE.Group(); ws.position.set(0, .888, -1.10); ws.rotation.x = 1.06; G.add(ws);
    this.crack = new THREE.Mesh(new THREE.PlaneGeometry(1.44, .92).translate(0, .46, 0), new THREE.MeshBasicMaterial({ map: crack, transparent: true, opacity: 0, depthWrite: false })); ws.add(this.crack);
    this.wipers = [-.02, .66].map((x) => {
      const g = new Geo(); beam(g, [0, 0, -.015], [-.34, 0, -.03], .014, .008, 0x0a0a0b); beam(g, [-.12, .002, -.02], [-.60, .002, -.018], .008, .014, 0x070708);
      const q = new THREE.Group(); q.position.x = x; q.add(new THREE.Mesh(g.build(), hard)); const tip = new THREE.Object3D(); tip.position.x = -.60; q.add(tip); q.userData.tip = tip; ws.add(q); return q;
    });
    // Kaput
    const hood = new THREE.Mesh(model.hood, paintMat); hood.userData.keep = true; hood.position.set(0, WS.y - model.wsY + .012, WS.z - model.wsZ); G.add(hood); hood.receiveShadow = true;
    this.eye = new THREE.Vector3(EYE.x, model.wsY + EYE.y - WS.y, model.wsZ - WS.z);
    this.dial = null;
  }

  /** Silecek + ön cam gölgelendirici eşlemesi. rain 0..1 */
  wipe(dt, rain, u, aspect) {
    const per = rain > .5 ? 1.25 : 2.2;
    if (rain > 0 || this.wip > 0) { this.wip += dt; if (this.wip > per) this.wip = rain > 0 ? this.wip - per : 0; }
    const f = this.wip / per, sw = rain > 0 || this.wip > 0 ? .5 - .5 * Math.cos(f * Math.PI * 2) : 0, a0 = .05, a1 = 1.72;
    for (const w of this.wipers) w.rotation.z = -(a0 + (a1 - a0) * sw);
    if (!u) return;
    u.uWipe.value.set(f * per, per, a0 + .02, a1 + .1);
    const v = this._v || (this._v = new THREE.Vector3());
    [u.uP1, u.uP2].forEach((p, i) => {
      const w = this.wipers[i]; w.getWorldPosition(v).project(this.cam); const x = (v.x * .5 + .5) * aspect, y = v.y * .5 + .5;
      w.userData.tip.getWorldPosition(v).project(this.cam); p.value.set(x, y, Math.hypot((v.x * .5 + .5) * aspect - x, v.y * .5 + .5 - y));
    });
  }

  drawGauge(st) {
    const c = this.gau, g = c.getContext('2d'), W = c.width, H = c.height, sp = this.spec, ev = !!sp.ev, acc = this.accent;
    const A0 = Math.PI * .78, A1 = Math.PI * 2.22, stp = sp.vmax > 360 ? 40 : 20, max = Math.ceil((sp.vmax + 12) / stp) * stp, rmax = Math.ceil(sp.red / 1000) + 1;
    const dial = (g, cx, cy, r, n, lab, red) => {
      const bg = g.createRadialGradient(cx, cy, r * .2, cx, cy, r * 1.05); bg.addColorStop(0, '#15181d'); bg.addColorStop(.85, '#0a0c0f'); bg.addColorStop(1, '#23272d');
      g.fillStyle = bg; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); g.strokeStyle = '#3d434b'; g.lineWidth = 3; g.stroke();
      if (red !== undefined) { g.strokeStyle = '#e02418'; g.lineWidth = 10; g.beginPath(); g.arc(cx, cy, r - 12, lerp(A0, A1, red), A1); g.stroke(); }
      for (let i = 0; i <= n * 5; i++) { const a = lerp(A0, A1, i / (n * 5)), big = i % 5 === 0, r1 = r - 8, r0 = r1 - (big ? 20 : 10); g.strokeStyle = red !== undefined && i / (n * 5) >= red ? '#ff4a3a' : big ? '#f2f5f7' : '#8c949c'; g.lineWidth = big ? 4 : 2; g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke(); }
      g.fillStyle = '#f2f5f7'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let i = 0; i <= n; i++) { const a = lerp(A0, A1, i / n), t = lab(i); if (t === null) continue; g.font = `600 ${n > 12 ? 23 : 30}px ${FONT}`; g.fillText(t, cx + Math.cos(a) * (r - 50), cy + Math.sin(a) * (r - 50)); }
    };
    if (!this.dial) {
      const b = this.dial = document.createElement('canvas'); b.width = W; b.height = H; const q = b.getContext('2d'); q.fillStyle = '#050608'; q.fillRect(0, 0, W, H);
      const n = max / stp; dial(q, 212, 200, 190, n, (i) => (n > 12 && i % 2) ? null : i * stp);
      ev ? dial(q, 812, 200, 190, 10, (i) => i * 10) : dial(q, 812, 200, 190, rmax, (i) => i, (sp.red / 1000) / rmax);
      q.fillStyle = '#8c949c'; q.font = `500 22px ${FONT}`; q.textAlign = 'center'; q.fillText('km/sa', 212, 318); q.fillText(ev ? '% güç' : 'x1000 dev/dk', 812, 318);
    }
    g.drawImage(this.dial, 0, 0);
    const needle = (cx, cy, k) => { const a = lerp(A0, A1, clamp(k)); g.save(); g.translate(cx, cy); g.rotate(a); g.shadowColor = acc; g.shadowBlur = 14; g.fillStyle = '#ff5a2a'; g.beginPath(); g.moveTo(-26, -5); g.lineTo(158, -1.8); g.lineTo(158, 1.8); g.lineTo(-26, 5); g.fill(); g.shadowBlur = 0; g.fillStyle = '#1c2025'; g.beginPath(); g.arc(0, 0, 25, 0, 7); g.fill(); g.strokeStyle = '#4a5058'; g.lineWidth = 3; g.stroke(); g.restore(); };
    needle(212, 200, st.kmh / max); needle(812, 200, ev ? st.power : st.rpm / 1000 / rmax);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.font = `700 96px ${FONT}`; g.fillText(Math.round(st.kmh), 512, 112);
    g.fillStyle = acc; g.font = `700 60px ${FONT}`; g.fillText(st.gear, 512, 186);
    // Hasar ve nitro çubukları
    const bar = (y, k, col, t) => { g.fillStyle = '#20252b'; g.fillRect(500, y, 104, 14); g.fillStyle = col; g.fillRect(500, y, 104 * clamp(k), 14); g.fillStyle = '#9aa2aa'; g.font = `500 20px ${FONT}`; g.textAlign = 'left'; g.fillText(t, 428, y + 7); g.textAlign = 'center'; };
    bar(226, st.nitro, '#36b9e8', 'nitro'); bar(254, st.health, st.health < .35 ? '#ff3a2a' : '#5fc36a', 'gövde');
    const arrow = (x, s, on) => { g.fillStyle = on ? '#35e06a' : '#16201a'; g.beginPath(); g.moveTo(x + s * 26, 40); g.lineTo(x, 18); g.lineTo(x, 31); g.lineTo(x - s * 22, 31); g.lineTo(x - s * 22, 49); g.lineTo(x, 49); g.lineTo(x, 62); g.fill(); };
    arrow(442, -1, st.indL); arrow(582, 1, st.indR);
    if (st.lights) { g.fillStyle = '#4f9dff'; g.beginPath(); g.arc(505, 40, 12, -Math.PI / 2, Math.PI / 2, true); g.fill(); g.strokeStyle = '#4f9dff'; g.lineWidth = 3; for (let i = -1; i < 2; i++) { g.beginPath(); g.moveTo(514, 40 + i * 9); g.lineTo(530, 40 + i * 9); g.stroke(); } }
    this.gauT.needsUpdate = true;
  }

  drawScreen(st) {
    const g = this.scr.getContext('2d'), W = 512, H = 296, acc = this.accent; g.fillStyle = st.night ? '#0c1218' : '#18222b'; g.fillRect(0, 0, W, H);
    // Yol haritası
    g.save(); g.beginPath(); g.rect(0, 0, 330, H); g.clip(); const cx = 165, by = 250, k = .52;
    const line = (w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.beginPath(); st.map.forEach(([x, y], i) => i ? g.lineTo(cx + x * k, by - y * k) : g.moveTo(cx + x * k, by - y * k)); g.stroke(); };
    line(34, '#33424f'); line(26, '#55697a'); line(6, acc);
    for (const [x, y, d] of st.cars) { g.fillStyle = d < 0 ? '#ff6a55' : '#e8eef2'; g.beginPath(); g.arc(cx + x * k, by - y * k, 4.5, 0, 7); g.fill(); }
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx, by - 15); g.lineTo(cx + 11, by + 11); g.lineTo(cx, by + 5); g.lineTo(cx - 11, by + 11); g.fill(); g.restore();
    g.fillStyle = 'rgba(8,12,16,.82)'; g.fillRect(330, 0, 182, H); g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const row = (y, a, b) => { g.fillStyle = '#8fa0ad'; g.font = `500 21px ${FONT}`; g.fillText(a, 348, y); g.fillStyle = '#fff'; g.font = `700 38px ${FONT}`; g.fillText(b, 348, y + 38); };
    row(40, 'yol', st.km.toFixed(1) + ' km'); row(130, 'makas', String(st.near)); row(220, 'saat', st.clock);
    this.scrT.needsUpdate = true;
  }
}
