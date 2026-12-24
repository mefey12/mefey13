import { clamp, rng } from './util.js';

const ENG = {
  i4: { cyl: 4, amp: [1, .9, .96, .88], f: [92, 210, 430, 900], g: [1, .7, .42, .16], base: 2400, dec: 34 },
  i6: { cyl: 6, amp: [1, .95, .97, .93, .98, .94], f: [80, 190, 390, 820], g: [1, .75, .45, .15], base: 2400, dec: 38 },
  v8: { cyl: 8, amp: [1, .62, .9, .7, 1, .55, .86, .74], f: [62, 128, 280, 640], g: [1.2, .95, .5, .2], base: 2400, dec: 26 },
  v8f: { cyl: 8, amp: [1, .92, .97, .9, .99, .93, .96, .91], f: [98, 240, 560, 1240], g: [.9, .85, .65, .35], base: 3400, dec: 44 },
  v12: { cyl: 12, amp: [1, .96, .98, .95, .99, .97, 1, .96, .98, .95, .99, .97], f: [70, 170, 350, 720], g: [1.1, .7, .35, .1], base: 2400, dec: 34 },
  w16: { cyl: 16, amp: [1, .8, .92, .7, .96, .82, .9, .74, 1, .8, .92, .7, .96, .82, .9, .74], f: [58, 130, 300, 700], g: [1.25, .9, .5, .2], base: 2400, dec: 30 },
  v12s: { cyl: 12, amp: [1, .9, .96, .92, .98, .9, 1, .93, .95, .9, .97, .92], f: [105, 260, 620, 1350], g: [.8, .85, .7, .4], base: 3600, dec: 48 }
};

export class Sound {
  constructor() { this.on = false; this.vol = .8; }
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(); this.master = c.createGain(); this.master.gain.value = this.vol;
    const cmp = c.createDynamicsCompressor(); cmp.threshold.value = -14; cmp.ratio.value = 5; this.master.connect(cmp).connect(c.destination);
    this.game = c.createGain(); this.game.gain.value = 0; this.game.connect(this.master);
    const n = c.sampleRate * 3, nb = this.noise = c.createBuffer(1, n, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type, f, q) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(this.game); s.start(0, Math.random() * 2); return { b, g }; };
    this.wind = loop('bandpass', 500, .5); this.tyre = loop('lowpass', 260, .4); this.squeal = loop('bandpass', 1150, 9); this.rainN = loop('highpass', 2600, .3); this.scr = loop('bandpass', 2100, 1.6);
    this.hornG = c.createGain(); this.hornG.gain.value = 0; const hf = c.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 2400; hf.connect(this.hornG).connect(this.game);
    for (const f of [415, 523]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const g = c.createGain(); g.gain.value = .22; o.connect(g).connect(hf); o.start(); }
    this.eng = []; this.on = true;
  }
  engine(kind) {
    if (!this.ctx) return; const c = this.ctx;
    for (const s of this.eng) { try { s.src.stop(); } catch { /* zaten durmuş kaynak */ } s.src.disconnect(); s.g.disconnect(); }
    this.eng = []; this.kind = kind;
    this.ef = this.ef || c.createBiquadFilter(); this.ef.type = 'lowpass'; this.ef.Q.value = .6;
    if (!this.eg) { this.eg = c.createGain(); this.eg.gain.value = 0; this.ef.connect(this.eg).connect(this.game); }
    if (kind === 'ev') {
      for (const [k, v, t] of [[1, .10, 'triangle'], [2.02, .05, 'sine'], [5.1, .03, 'sine']]) { const o = c.createOscillator(), g = c.createGain(); o.type = t; o.frequency.value = 80 * k; g.gain.value = v; o.connect(g).connect(this.ef); o.start(); this.eng.push({ src: o, g, k }); }
      return;
    }
    const E = ENG[kind], sr = c.sampleRate, cyc = 10, len = Math.round(cyc * 120 / E.base * sr), R = rng(kind.length * 31 + E.cyl);
    for (const load of [1, 0]) {
      const b = c.createBuffer(1, len, sr), d = b.getChannelData(0), N = cyc * E.cyl;
      for (let i = 0; i < N; i++) {
        const t0 = (i + (R() - .5) * .035) / N * len, a = E.amp[i % E.cyl] * (.92 + R() * .16), pl = Math.min(len, sr * .09) | 0; let lp = 0;
        for (let j = 0; j < pl; j++) {
          const t = j / sr; let v = 0; for (let k = 0; k < 4; k++) v += Math.sin(6.2832 * E.f[k] * t) * E.g[k] * Math.exp(-t * E.dec * (1 + k * .8)) * (load ? 1 : 1 - k * .24);
          lp += ((R() * 2 - 1) - lp) * .35; v += lp * Math.exp(-t * 95) * (load ? .55 : .2);
          d[(Math.floor(t0) + j + len) % len] += v * a;
        }
      }
      let m = 0, avg = 0; for (let i = 0; i < len; i++) avg += d[i]; avg /= len; for (let i = 0; i < len; i++) { d[i] = Math.tanh((d[i] - avg) * (load ? .9 : .6)); m = Math.max(m, Math.abs(d[i])); } for (let i = 0; i < len; i++) d[i] *= .8 / m;
      const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; g.gain.value = 0; s.connect(g).connect(this.ef); s.start(); this.eng.push({ src: s, g, load });
    }
  }
  update(st) {
    if (!this.on) return; const t = this.ctx.currentTime, S = (p, v, k = .05) => p.setTargetAtTime(v, t, k);
    if (this.kind === 'ev') { const f = 60 + st.v * 11; for (const e of this.eng) S(e.src.frequency, f * e.k); S(this.eg.gain, (.10 + st.thr * .32) * clamp(st.v / 6 + st.thr * .4)); S(this.ef.frequency, 3200); }
    else if (this.eng.length) {
      const r = st.rpm / ENG[this.kind].base; for (const e of this.eng) { S(e.src.playbackRate, r, .025); S(e.g.gain, e.load ? .2 + st.thr * .8 : .75 - st.thr * .55, .06); }
      S(this.ef.frequency, (st.inside ? 620 : 1500) + st.thr * (st.inside ? 1500 : 3800) + st.rpm * .16); S(this.eg.gain, (st.inside ? .34 : .46) * (.62 + st.thr * .5) * (1 + st.tunnel * .35));
    }
    const k = clamp(st.v / 80); S(this.wind.g.gain, k * k * (st.inside ? .34 : .55)); S(this.wind.b.frequency, 260 + k * 900); S(this.tyre.g.gain, clamp(st.v / 45) * (st.wet ? .55 : .36)); S(this.tyre.b.frequency, 170 + k * 330 + (st.wet ? 500 : 0));
    S(this.squeal.g.gain, st.slip * (st.wet ? .12 : .55), .04); S(this.squeal.b.frequency, 950 + st.slip * 350); S(this.rainN.g.gain, st.rain * (st.inside ? .085 : .05) * (1 - st.tunnel)); S(this.scr.g.gain, st.scrape * .5, .03); S(this.hornG.gain, st.horn ? .5 : 0, .012);
  }
  play(v) { if (this.on) this.game.gain.setTargetAtTime(v ? 1 : 0, this.ctx.currentTime, .12); }
  setVol(v) { this.vol = v; if (this.on) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, .05); }
  burst({ f = 500, f2 = f, q = 1, g = .5, t = .3, pan = 0, type = 'bandpass', at = .005, out = null }) {
    if (!this.on) return; const c = this.ctx, n = c.currentTime, s = c.createBufferSource(), b = c.createBiquadFilter(), a = c.createGain(), p = c.createStereoPanner();
    s.buffer = this.noise; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, n); b.frequency.exponentialRampToValueAtTime(Math.max(30, f2), n + t); a.gain.setValueAtTime(.0001, n); a.gain.exponentialRampToValueAtTime(g, n + at); a.gain.exponentialRampToValueAtTime(.0001, n + t); p.pan.value = pan;
    s.connect(b).connect(a).connect(p).connect(out || this.game); s.start(n, Math.random() * 2); s.stop(n + t + .05);
  }
  tone(f, t, g = .15, type = 'sine', delay = 0, f2 = f) {
    if (!this.on) return; const c = this.ctx, n = c.currentTime + delay, o = c.createOscillator(), a = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, n); o.frequency.exponentialRampToValueAtTime(f2, n + t); a.gain.setValueAtTime(.0001, n); a.gain.exponentialRampToValueAtTime(g, n + .008); a.gain.exponentialRampToValueAtTime(.0001, n + t); o.connect(a).connect(this.master); o.start(n); o.stop(n + t + .03);
  }
  pass(pan, rel, big) { this.burst({ f: big ? 420 : 760, f2: big ? 170 : 300, q: .7, g: clamp(rel / 45) * (big ? .95 : .6), t: big ? .7 : .42, pan: clamp(pan, -1, 1), at: .09 }); }
  crash(k) { this.burst({ type: 'lowpass', f: 900, f2: 70, q: .5, g: .5 + k * .5, t: .5 + k * .5 }); this.burst({ type: 'highpass', f: 2600, f2: 5200, q: .7, g: .22 * k + .06, t: .35 + k * .7, at: .02 }); this.tone(95, .3, .4 * k, 'triangle', 0, 38); }
  shift() { this.burst({ type: 'lowpass', f: 340, f2: 120, g: .32, t: .09 }); }
  tick(h) { this.burst({ f: h ? 2300 : 1700, q: 6, g: .16, t: .03, at: .001 }); }
  combo(n) { const s = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21][Math.min(9, n - 1)]; this.tone(523 * 2 ** (s / 12), .16, .10, 'triangle'); this.tone(784 * 2 ** (s / 12), .22, .07, 'triangle', .06); }
  ui() { this.tone(660, .06, .05, 'triangle'); }
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, .3, .12, 'triangle', i * .11)); }
  bad() { this.tone(260, .28, .12, 'triangle'); this.tone(196, .5, .12, 'triangle', .2); }
}
