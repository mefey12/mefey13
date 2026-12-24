import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, lerp, curve, surface, range, Geo, mat } from './util.js';

const BLACK = 0x0b0c0e, DARK = 0x17191c, GLASS = 0x0a0e12;
const HEAD = 0xfff1d8, TAIL = 0xff0a06, IND = 0xff6a00;

/** Aracın dış gövdesi. Ön taraf -Z, sol taraf -X, zemin y=0. */
export function buildCar(s) {
  const { L, W, H, wr = .33, sill = .2 } = s, hwM = W / 2;
  const zf = -L / 2 + s.fo, zr = L / 2 - s.ro, zu = (u) => -L / 2 + u * L, uz = (z) => (z + L / 2) / L;
  const T = curve(s.top), [a, b, c, d] = s.gh, rd = s.rd ?? .04;
  const ef = (u) => clamp((.14 - u) / .14), er = (u) => clamp((u - .86) / .14);
  const hw = (u) => hwM * (1 - .12 * ef(u) ** 2 - .10 * er(u) ** 2);
  const nose = s.nose ?? 1;
  const zoff = (u, f, t) => ef(u) ** 3 * nose * (.24 * f * f + .16 * (2 * t - .8) ** 2) - er(u) ** 3 * (.17 * f * f + .1 * (2 * t - 1) ** 2);
  const prof = curve([[0, .925], [.16, .98], [.42, 1], [.60, .985], [.66, .994], [.86, .962], [1, .90]]);
  const R = wr + .065;
  const bottom = (u) => {
    const z = zu(u);
    for (const w of [zf, zr]) { const q = z - w; if (Math.abs(q) <= R) return Math.max(sill, wr + Math.sqrt(Math.max(0, R * R - q * q))); }
    return sill;
  };
  const side = (sg) => (u, t) => {
    const B = bottom(u), y = B + (T(u) - B) * t, tt = (y - sill) / (T(u) - sill);
    return [sg * hw(u) * prof(tt), y, zu(u) + zoff(u, 1, tt)];
  };
  const crown = .045;
  const top = (u, f) => [f * hw(u) * .9, T(u) + (1 - f * f) * crown, zu(u) + zoff(u, f, 1)];
  const cap = (front) => (f, t) => {
    const u = front ? 0 : 1;
    return [f * hw(u) * prof(t), sill + (T(u) - sill) * t + (1 - f * f) * crown * t * t, zu(u) + zoff(u, f, t)];
  };
  const paint = new Geo(), trim = new Geo(), glass = new Geo(), lamp = new Geo(), hood = new Geo();

  // İstasyonlar: tekdüze + çamurluk kemerleri
  let us = range(0, 1, 44);
  for (const w of [zf, zr]) {
    for (let i = 0; i <= 14; i++) us.push(uz(w - R * Math.cos(Math.PI * i / 14)));
    us.push(uz(w - R - .001), uz(w + R + .001));
  }
  us.push(a, b, c, d); us.sort((x, y) => x - y);
  us = us.filter((u, i) => u >= 0 && u <= 1 && (i === 0 || u - us[i - 1] > 1e-5));
  const ts = [0, .1, .22, .34, .46, .56, .62, .68, .78, .87, .94, 1];
  for (const sg of [-1, 1]) paint.raw(surface(us, ts, side(sg)).a);
  const tp = surface(us, range(-1, 1, 12), top, { center: [0, 0, 0], cls: (u) => u < a + .012 ? 'h' : (u > a + .03 && u < d - .03) ? '' : 'p' });
  paint.raw(tp.p); paint.raw(tp.h); hood.raw(tp.h);
  for (const fr of [true, false]) paint.raw(surface(range(-1, 1, 40), range(0, 1, 26), cap(fr), { center: [0, .6, 0] }).a);

  // Kabin
  const yr = (u) => {
    if (u < b) return lerp(T(a), H - .03, ((u - a) / (b - a)) ** .88);
    if (u < c) { const k = (u - b) / (c - b); return H - .03 + .035 * Math.sin(Math.PI * k) - rd * k * k; }
    return lerp(H - .03 - rd, T(d), ((u - c) / (d - c)) ** (s.rearPow ?? 1.2));
  };
  const tum = s.tumble ?? .66;
  const xAt = (u, y) => lerp(hw(u) * .885, hwM * tum, clamp((y - T(u)) / (H - T(u))) ** 1.15);
  const gside = (sg) => (u, t) => { const y = lerp(T(u) - .015, Math.max(T(u) - .01, yr(u) - .04), t); return [sg * xAt(u, y), y, zu(u)]; };
  const gtop = (u, f) => { const y = Math.max(T(u) - .01, yr(u) - .04); return [f * xAt(u, y), y + .04 * (1 - Math.abs(f) ** 2.6), zu(u)]; };
  let gs = range(a, d, 34).concat([b, c]);
  const pil = s.pillars || [];
  for (const p of pil) gs.push(p - .011, p + .011);
  gs.sort((x, y) => x - y); gs = gs.filter((u, i) => i === 0 || u - gs[i - 1] > 1e-5);
  const cEnd = s.cp ?? (c + (d - c) * .35);
  for (const sg of [-1, 1]) {
    const o = surface(gs, [0, .07, .2, .4, .6, .78, .9, 1], gside(sg), {
      center: [0, .9, 0], cls: (u, t) => {
        if (t > .9 || t < .07 || u > cEnd || yr(u) - T(u) < .13) return 'p';
        if (u < b && t > .78) return 'p';
        for (const p of pil) if (Math.abs(u - p) < .011) return 't';
        if (s.panel && u > s.panel) return 'p';
        return 'g';
      }
    });
    paint.raw(o.p); trim.raw(o.t, BLACK); glass.raw(o.g, GLASS);
  }
  const o = surface(gs, [-1, -.93, -.6, -.3, 0, .3, .6, .93, 1], gtop, {
    center: [0, .9, 0], cls: (u, f) => {
      const e = Math.abs(f) > .93;
      if (u < b) return e ? 'p' : 'g';
      if (u > c) return e || s.panel ? 'p' : 'g';
      return s.darkRoof && !e ? 't' : 'p';
    }
  });
  paint.raw(o.p); trim.raw(o.t, BLACK); glass.raw(o.g, GLASS);

  // Yüzeye oturan yamalar
  const capPatch = (g, fr, f0, f1, t0, t1, col, off = .012, l = 0) => {
    const base = cap(fr), sgn = fr ? -1 : 1;
    g.raw(surface(range(f0, f1, 14), range(t0, t1, 6), (f, t) => { const p = base(f, t); p[2] += sgn * off; p[0] *= 1.004; return p; }).a, col, l);
  };
  const sidePatch = (g, u0, u1, t0, t1, col, off = .006, l = 0, slant = 0) => {
    for (const sg of [-1, 1]) {
      const f = side(sg);
      g.raw(surface(range(u0, u1, 6), range(t0, t1, 5), (u, t) => { const p = f(u + slant * t, t); p[0] += sg * off; return p; }).a, col, l < 0 ? (sg < 0 ? 2 : 3) : l);
    }
  };
  const F = s.face || {};
  const hl = F.head || [.5, .97, .60, .78];
  for (const sg of [-1, 1]) {
    const q = (x) => sg * x;
    capPatch(trim, true, q(hl[0] - .02), q(hl[1] + .02), hl[2] - .03, hl[3] + .03, BLACK, .006);
    capPatch(lamp, true, q(hl[0]), q(hl[1] - .12), hl[2], hl[3], HEAD, .012, 0);
    capPatch(lamp, true, q(hl[1] - .1), q(hl[1]), hl[2], hl[3], IND, .012, sg < 0 ? 2 : 3);
    const tl = F.tail || [.55, .99, .60, .80];
    capPatch(trim, false, q(tl[0] - .02), q(tl[1]), tl[2] - .03, tl[3] + .03, BLACK, .006);
    capPatch(lamp, false, q(tl[0]), q(tl[1] - .14), tl[2], tl[3], TAIL, .012, 1);
    capPatch(lamp, false, q(tl[1] - .12), q(tl[1]), tl[2], tl[3], IND, .012, sg < 0 ? 2 : 3);
    capPatch(trim, true, q(.62), q(.95), .10, .30, BLACK, .008);
  }
  if (F.bar) capPatch(lamp, false, -.55, .55, F.bar[0], F.bar[1], TAIL, .013, 1);
  if (F.grille !== false) {
    const gr = F.grille || [.46, .50, .80];
    capPatch(trim, true, -gr[0], gr[0], gr[1], gr[2], BLACK, .008);
    for (let i = 0; i < 4; i++) { const t = lerp(gr[1] + .03, gr[2] - .04, i / 3); capPatch(trim, true, -gr[0] * .95, gr[0] * .95, t, t + .012, 0x55585c, .016); }
  }
  capPatch(trim, true, -.58, .58, .08, .32, BLACK, .008);
  capPatch(trim, true, -.26, .26, .335, .435, 0xe8e8e2, .02);
  capPatch(trim, false, -.27, .27, F.plate ?? .42, (F.plate ?? .42) + .12, 0xe8e8e2, .02);
  capPatch(trim, false, -.8, .8, .02, .2, BLACK, .01);
  // Kapı çizgileri, kollar, marşpiyel
  for (const u of s.doors || []) sidePatch(trim, u - .0012, u + .0012, .08, .97, 0x050505, .003);
  for (const u of s.handles || []) sidePatch(trim, u, u + .035, .73, .765, 0x2a2c30, .022);
  sidePatch(trim, uz(zf + R + .04), uz(zr - R - .04), 0, .09, BLACK, .012);
  if (s.cladding) for (const w of [zf, zr]) for (const sg of [-1, 1]) {
    trim.raw(surface(range(-.06, Math.PI + .06, 18), [0, 1], (t, k) => {
      const r = R - .015 + k * .07; const z = w - r * Math.cos(t), y = Math.max(sill, wr + r * Math.sin(t));
      return [sg * (hw(clamp(uz(z))) * prof((y - sill) / (T(uz(z)) - sill)) + .012), y, z];
    }).a, BLACK);
  }
  // Alt gövde, teker yuvası, aynalar
  trim.box(0, .36, 0, W * .70, .36, L * .90, 0x060607);
  for (const w of [zf, zr]) for (const sg of [-1, 1]) {
    trim.raw(surface(range(0, Math.PI, 16), [.62, .95], (t, k) => { const z = w - (R + .004) * Math.cos(t); return [sg * hwM * k, Math.min(wr + (R + .004) * Math.sin(t), T(uz(z)) - .10), z]; }, { center: [sg * hwM * .8, 60, w] }).a, 0x050506);
    { const y1 = Math.min(wr + R, T(uz(w)) - .06); trim.box(sg * hwM * .62, (sill + y1) / 2, w, .02, y1 - sill, R * 2, 0x050506); }
  }
  trim.box(0, sill + .03, (zf + zr) / 2, W * .9, .08, zr - zf - 2 * R, 0x060607);
  const my = T(a) + .10, mz = zu(a) + .42;
  for (const sg of [-1, 1]) {
    paint.add(new THREE.SphereGeometry(1, 14, 10), 0xffffff, mat(sg * (hwM + .07), my, mz, 0, 0, 0, .125, .078, .075));
    trim.box(sg * (hwM - .03), my - .055, mz + .01, .14, .03, .06, BLACK);
  }
  if (s.spoiler) {
    const y = T(1) + s.spoiler, z = L / 2 - .16;
    trim.add(new RoundedBoxGeometry(W * .86, .03, .26, 2, .012), BLACK, mat(0, y, z, -.12));
    for (const sg of [-1, 1]) trim.box(sg * W * .28, y - s.spoiler / 2, z, .03, s.spoiler, .12, BLACK);
  }
  if (s.roofRails) for (const sg of [-1, 1]) trim.box(sg * W * .33, H - .035, zu((b + c) / 2 + .02), .035, .04, L * (c - b) * .72, 0x8a8d92);
  for (const sg of s.exhaust || []) trim.add(new THREE.CylinderGeometry(.045, .045, .14, 12), 0x8d9298, mat(sg * W * .33, sill + .06, L / 2 - .08, Math.PI / 2));

  return {
    paint: paint.build(), trim: trim.build(), glass: glass.build(), lamp: lamp.buildLamp(), hood: hood.build(),
    L, W, H, wheels: [[-1, zf], [1, zf], [-1, zr], [1, zr]].map(([sg, z]) => ({ x: sg * (hwM - .115), z, r: wr, w: s.ww || .22, front: z === zf })),
    headY: sill + (T(0) - sill) * .7, tailY: sill + (T(1) - sill) * .72, wsZ: zu(a), wsY: T(a), noseZ: -L / 2, tailZ: L / 2, lightX: hwM * .66
  };
}

/** Kutu gövdeli araçlar: kamyon, otobüs, tır */
function buildBig(kind) {
  const paint = new Geo(), trim = new Geo(), glass = new Geo(), lamp = new Geo();
  const rb = (g, x, y, z, w, h, l, col, r = .06) => g.add(new RoundedBoxGeometry(w, h, l, 3, r), col, mat(x, y, z));
  let L, W, H, wheels;
  const lamps = (zF, zR, y, yr, w) => {
    for (const sg of [-1, 1]) {
      lamp.box(sg * w * .37, y, zF - .01, .34, .17, .05, HEAD, 0, 0, 0, 0);
      lamp.box(sg * w * .47, y, zF, .10, .17, .08, IND, 0, 0, 0, sg < 0 ? 2 : 3);
      lamp.box(sg * w * .40, yr, zR + .02, .26, .12, .04, TAIL, 0, 0, 0, 1);
      lamp.box(sg * w * .29, yr, zR + .02, .12, .12, .04, IND, 0, 0, 0, sg < 0 ? 2 : 3);
    }
    trim.box(0, yr - .16, zR, w * .96, .14, .06, 0x111214);
    trim.box(0, yr, zR + .02, .5, .11, .03, 0xe8e8e2);
  };
  if (kind === 'bus') {
    L = 11.8; W = 2.5; H = 3.25;
    rb(paint, 0, 1.78, 0, W, 2.86, L, 0xffffff, .16);
    rb(trim, 0, .42, 0, W * .97, .3, L * .97, 0x0c0d0f, .05);
    for (const sg of [-1, 1]) {
      glass.box(sg * W / 2, 2.22, .1, .03, .98, L - .9, GLASS);
      for (let i = 0; i < 7; i++) trim.box(sg * (W / 2 + .012), 2.22, -L / 2 + 1.5 + i * 1.5, .02, .98, .06, BLACK);
      trim.box(sg * (W / 2 + .004), 1.35, 0, .01, .14, L - .4, 0x9aa2aa);
      trim.box(sg * (W / 2 + .2), 2.5, -L / 2 - .12, .2, .42, .12, BLACK);
    }
    glass.box(0, 2.12, -L / 2 - .005, W * .9, 1.5, .03, GLASS);
    glass.box(0, 2.45, L / 2 + .005, W * .8, .75, .03, GLASS);
    trim.box(0, 3.02, -L / 2 - .012, W * .66, .22, .03, 0x050505);
    trim.box(0, .62, -L / 2 - .02, W * .7, .2, .04, BLACK);
    lamps(-L / 2 - .02, L / 2, .82, 1.0, W);
    wheels = [[-1, -3.5], [1, -3.5], [-1, 2.7], [1, 2.7]].map(([s, z]) => ({ x: s * (W / 2 - .16), z, r: .49, w: .3, front: z < 0 }));
    for (const w of wheels) trim.add(new THREE.CylinderGeometry(.58, .58, .02, 20), 0x050506, mat(Math.sign(w.x) * (W / 2 + .004), .5, w.z, 0, 0, Math.PI / 2));
  } else {
    const semi = kind === 'semi';
    L = semi ? 14.6 : 7.6; W = 2.5; H = semi ? 3.9 : 3.35;
    const z0 = -L / 2, cabL = semi ? 2.2 : 1.85, cabH = semi ? 2.75 : 2.1, cy = .62 + cabH / 2;
    rb(paint, 0, cy, z0 + cabL / 2 + .05, W * .97, cabH, cabL, 0xffffff, .15);
    glass.box(0, .62 + cabH * .64, z0 + .045, W * .84, cabH * .32, .03, GLASS, -.03);
    for (const sg of [-1, 1]) {
      glass.box(sg * W * .486, .62 + cabH * .64, z0 + .75, .03, cabH * .28, .85, GLASS);
      trim.box(sg * (W / 2 + .16), .62 + cabH * .66, z0 + .1, .16, .55, .1, BLACK);
      trim.box(sg * W * .487, .62 + cabH * .3, z0 + 1.2, .02, cabH * .5, .012, BLACK);
    }
    trim.box(0, 1.15, z0 + .035, W * .62, .5, .04, BLACK);
    for (let i = 0; i < 4; i++) trim.box(0, 1.0 + i * .11, z0 + .015, W * .58, .025, .03, 0x7b7f85);
    rb(trim, 0, .6, z0 + .12, W * .97, .36, .3, 0x1a1c1f, .06);
    trim.box(0, .72, .3, .95, .24, L - 1.2, 0x0d0e10);
    const bz0 = z0 + cabL + (semi ? .85 : .18), bl = L / 2 - bz0, by0 = semi ? 1.15 : 1.02, bh = H - by0;
    rb(paint, 0, by0 + bh / 2, bz0 + bl / 2, W, bh, bl, 0xe6e6e6, .035);
    for (const sg of [-1, 1]) {
      trim.box(sg * (W / 2 + .003), by0 + .05, bz0 + bl / 2, .02, .1, bl, 0x33363a);
      for (let i = 0; i < bl / 1.1; i++) paint.box(sg * (W / 2 + .004), by0 + bh / 2, bz0 + .5 + i * 1.1, .015, bh * .94, .05, 0xc9c9c9);
      trim.box(sg * W * .45, .72, bz0 + bl * .42, .05, .42, bl * .42, 0x2a2d31);
    }
    trim.box(0, by0 + bh / 2, L / 2 + .004, .03, bh * .95, .02, 0x33363a);
    for (const x of [-.7, -.35, .35, .7]) trim.box(x, by0 + bh / 2, L / 2 + .02, .025, bh * .9, .03, 0x8b9096);
    lamps(z0 - .04, L / 2, .66, .86, W);
    const zs = semi ? [z0 + 1.0, z0 + 3.5, L / 2 - 3.6, L / 2 - 2.4, L / 2 - 1.2] : [z0 + 1.0, L / 2 - 1.7];
    wheels = zs.flatMap((z, i) => [-1, 1].map((s) => ({ x: s * (W / 2 - .17), z, r: .48, w: i ? .42 : .3, front: i === 0 })));
  }
  return {
    paint: paint.build(), trim: trim.build(), glass: glass.build(), lamp: lamp.buildLamp(), L, W, H, wheels,
    headY: .8, tailY: .9, noseZ: -L / 2, tailZ: L / 2, lightX: W * .38, big: true
  };
}

const SHAPES = {
  hatch: { L: 3.98, W: 1.75, H: 1.47, wr: .31, fo: .82, ro: .66, sill: .2, top: [[0, .66], [.06, .74], [.20, .86], [.27, .92], [.5, .94], [.85, .97], [.97, .96], [1, .92]], gh: [.255, .45, .86, .985], rd: .07, pillars: [.60], cp: .84, doors: [.335, .60], handles: [.545], tumble: .70, face: { tail: [.66, .99, .62, .93], plate: .40 }, exhaust: [1] },
  sedan: { L: 4.68, W: 1.83, H: 1.44, wr: .335, fo: .90, ro: 1.02, sill: .19, top: [[0, .64], [.05, .72], [.18, .84], [.29, .91], [.5, .94], [.80, .965], [.95, .97], [1, .93]], gh: [.275, .43, .69, .855], rd: .05, pillars: [.565, .70], cp: .745, doors: [.345, .565, .72], handles: [.51, .665], face: { tail: [.52, .99, .66, .86], grille: [.42, .52, .82] }, exhaust: [-1, 1] },
  suv: { L: 4.62, W: 1.90, H: 1.70, wr: .375, fo: .90, ro: .86, sill: .27, top: [[0, .82], [.05, .92], [.18, 1.03], [.26, 1.08], [.5, 1.10], [.9, 1.13], [1, 1.10]], gh: [.255, .41, .88, .98], rd: .05, pillars: [.55, .745], cp: .90, doors: [.325, .55, .755], handles: [.495, .70], cladding: true, roofRails: true, tumble: .74, face: { grille: [.48, .46, .86], tail: [.6, .99, .66, .88] } },
  van: { L: 5.3, W: 1.98, H: 2.2, wr: .35, fo: .95, ro: .98, sill: .24, top: [[0, .86], [.05, .97], [.12, 1.08], [.18, 1.14], [.5, 1.16], [1, 1.18]], gh: [.165, .315, .975, .998], rd: .02, pillars: [.42], panel: .425, doors: [.235, .42, .62], handles: [.375, .44], tumble: .84, rearPow: 1, nose: .8, face: { tail: [.86, .99, .55, .97], plate: .5 } },
  coupe: { L: 4.55, W: 1.90, H: 1.33, wr: .345, fo: .90, ro: .98, sill: .15, top: [[0, .56], [.05, .65], [.2, .80], [.32, .87], [.5, .885], [.74, .94], [.92, .95], [1, .90]], gh: [.305, .47, .64, .90], rd: .045, pillars: [.655], cp: .70, doors: [.365, .655], handles: [.60], tumble: .62, spoiler: .045, face: { head: [.52, .97, .62, .76], grille: [.40, .36, .62], tail: [.46, .99, .68, .82], bar: [.72, .76] }, exhaust: [-1, 1] },
  super: { L: 4.52, W: 1.99, H: 1.16, wr: .355, fo: .98, ro: .92, sill: .12, top: [[0, .46], [.05, .54], [.18, .73], [.26, .77], [.42, .76], [.62, .86], [.8, .92], [.94, .90], [1, .84]], gh: [.225, .44, .58, .90], rd: .03, pillars: [.60], cp: .625, doors: [.30, .585], handles: [], tumble: .56, darkRoof: true, spoiler: .17, nose: 1.25, ww: .28, face: { head: [.56, .97, .66, .80], grille: false, tail: [.40, .99, .74, .82], bar: [.76, .80], plate: .4 }, exhaust: [-.4, .4] },
  ev: { L: 4.74, W: 1.93, H: 1.43, wr: .36, fo: .86, ro: .94, sill: .17, top: [[0, .62], [.05, .71], [.16, .83], [.24, .89], [.5, .92], [.8, .97], [.95, .985], [1, .95]], gh: [.225, .42, .64, .93], rd: .05, pillars: [.555, .725], cp: .765, doors: [.30, .545, .735], handles: [.49, .68], darkRoof: true, tumble: .65, face: { grille: false, head: [.48, .97, .72, .82], tail: [.45, .99, .74, .82], bar: [.76, .80] } }
};

export const PLAYER_CARS = [
  { id: 'serce', ad: 'Serçe 1.4', sinif: 'Hatchback', shape: 'hatch', hp: 110, kg: 1120, vmax: 192, mu: .95, brake: 9.2, awd: .55, gears: 5, red: 6500, fiyat: 0, renk: '#c8231f', ses: 'i4', ic: 0xb0452a, notr: 'Hafif ve çevik. Trafikte ince işler için ideal ilk araba.' },
  { id: 'poyraz', ad: 'Poyraz 2.0T', sinif: 'Sedan', shape: 'sedan', hp: 205, kg: 1440, vmax: 238, mu: 1.0, brake: 9.8, awd: .6, gears: 6, red: 6800, fiyat: 9000, renk: '#1d4f91', ses: 'i4', ic: 0x2f6fb5, notr: 'Dengeli turbo sedan. Uzun yolda güven verir.' },
  { id: 'bozkir', ad: 'Bozkır 3.0', sinif: 'SUV', shape: 'suv', hp: 320, kg: 1960, vmax: 244, mu: .98, brake: 9.6, awd: 1, gears: 8, red: 6300, fiyat: 22000, renk: '#3f4a3c', ses: 'i6', ic: 0x8a6a3c, notr: 'Dört çeker, yüksek sürüş. Yağmurda ve karda en sakin duran araç.' },
  { id: 'karayel', ad: 'Karayel V8', sinif: 'Kupe', shape: 'coupe', hp: 460, kg: 1580, vmax: 294, mu: 1.08, brake: 10.8, awd: .62, gears: 7, red: 7400, fiyat: 48000, renk: '#e0a100', ses: 'v8', ic: 0xe0a100, notr: 'Arkadan itişli V8. Gazı incelikle ver, karşılığını alırsın.' },
  { id: 'simsek', ad: 'Şimşek E', sinif: 'Elektrikli', shape: 'ev', hp: 640, kg: 2060, vmax: 268, mu: 1.06, brake: 10.6, awd: 1, gears: 1, red: 16000, fiyat: 82000, renk: '#dfe5e8', ses: 'ev', ic: 0x2fa7a0, notr: 'Vites yok, bekleme yok. Tork ilk anda hazır.' },
  { id: 'zipkin', ad: 'Zıpkın GT', sinif: 'Süper spor', shape: 'super', hp: 780, kg: 1420, vmax: 346, mu: 1.22, brake: 12.4, awd: .8, gears: 7, red: 8600, fiyat: 150000, renk: '#e2480f', ses: 'v10', ic: 0xe2480f, notr: 'Alçak, geniş ve acımasız. 300 üstünde bile dönmek ister.' }
];

export const TRAFFIC = [
  { shape: 'hatch', w: 24, v: [22, 32] }, { shape: 'sedan', w: 28, v: [24, 36] }, { shape: 'suv', w: 18, v: [24, 35] },
  { shape: 'van', w: 10, v: [22, 30] }, { shape: 'truck', w: 9, v: [19, 25] }, { shape: 'bus', w: 5, v: [21, 27] }, { shape: 'semi', w: 6, v: [19, 24] }
];
const cache = {};
export function model(shape) {
  if (cache[shape]) return cache[shape];
  return cache[shape] = SHAPES[shape] ? buildCar(SHAPES[shape]) : buildBig(shape);
}

let wheelGeo;
/** Birim teker: yarıçap 1, genişlik 1, eksen X. Dış yüz +X. */
export function wheelGeometry() {
  if (wheelGeo) return wheelGeo;
  const g = new Geo(), rot = new THREE.Matrix4().makeRotationZ(-Math.PI / 2);
  const tyre = new THREE.LatheGeometry([[.66, -.5], [.80, -.5], [.93, -.46], [.985, -.36], [1, -.2], [1, .2], [.985, .36], [.93, .46], [.80, .5], [.70, .48], [.67, .44]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
  g.add(tyre, 0x111113, rot);
  g.add(new THREE.LatheGeometry([[.68, .46], [.66, .40], [.62, .30], [.60, -.4]].map(([x, y]) => new THREE.Vector2(x, y)), 28).scale(1, 1, 1), 0xa9afb6, rot);
  g.add(new THREE.CylinderGeometry(.46, .46, .08, 24), 0x6c7075, new THREE.Matrix4().makeTranslation(.05, 0, 0).multiply(rot));
  g.add(new THREE.CylinderGeometry(.62, .62, .04, 24), 0x08080a, new THREE.Matrix4().makeTranslation(-.25, 0, 0).multiply(rot));
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + (i % 2 ? -.11 : .11);
    g.add(new THREE.BoxGeometry(.12, .56, .085), 0xb9bfc6, new THREE.Matrix4().makeRotationX(a).multiply(new THREE.Matrix4().makeTranslation(.33, .37, 0)));
  }
  g.add(new THREE.CylinderGeometry(.13, .15, .16, 16), 0x9ba1a8, new THREE.Matrix4().makeTranslation(.34, 0, 0).multiply(rot));
  return wheelGeo = g.build();
}

/** Lamba malzemesi: köşe başına lampId (0 far, 1 stop, 2 sol, 3 sağ sinyal), araç başına 4 parlaklık */
export function lampMaterial(instanced) {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true });
  if (!instanced) m.userData.lamp = { value: new THREE.Vector4(1, 1, 0, 0) };
  m.onBeforeCompile = (sh) => {
    if (!instanced) sh.uniforms.uLamp = m.userData.lamp;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float lampId;\n${instanced ? 'attribute vec4 iLamp;' : 'uniform vec4 uLamp;'}`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        { vec4 L = ${instanced ? 'iLamp' : 'uLamp'};
          float k = lampId < .5 ? L.x : lampId < 1.5 ? L.y : lampId < 2.5 ? L.z : L.w;
          vColor.rgb *= .12 + k; }`);
  };
  m.customProgramCacheKey = () => 'lamp' + instanced;
  return m;
}
