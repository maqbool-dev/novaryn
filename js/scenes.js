/* =============================================================================
   Novaryn: scenes.js
   What each stage builds, as heights and colours on a grid of columns.
     City      hero: rings of a circular city around the green dot
     Services  four service models that rebuild into each other
     Shelf     products page: book, tool panel, templates
     Work      project screens glowing in a city at night
     Process   survey, floor plan, building site, city
     Mat       contact: the visitor's brand built on a cutting mat
   Exposes Novaryn.scenes and Novaryn.plans.
   ============================================================================= */
((NV) => {
  'use strict';

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const ramp = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  const random = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l, 0]; };
  const PAPER = [250, 251, 250], INK = [26, 28, 27], GREEN = [1, 115, 70];

  /* One canvas on the page. Subclasses fill in layout(), step() and the light setup in this.S. */
  class Stage {
    constructor(R, el, still) { this.R = R; this.el = el; this.still = still; this.T = 0; this.p = null; this.rip = []; this.cam = { x: 0, y: 0, z: 0, px: 8, fov: 0.5, pitch: 1.3, yaw: 0 }; this.tx = 0; this.ty = 0; this.grow = still ? 1 : 0; this.b = { x: 0, y: 4, z: 0, hop: null }; }
    fit(dpr) {
      const w = this.el.clientWidth, h = this.el.clientHeight; if (w < 2 || h < 2) return false; const W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (this.el.width !== W || this.el.height !== H) { this.el.width = W; this.el.height = H; this.dirty = true; }
      if (this.W !== w || this.H !== h) { this.W = w; this.H = h; this.layout(); this.dirty = true; } return true;
    }
    /* Pointer in stage pixels, or null when it is elsewhere. */
    point(p) { this.p = p; }
    tilt(dt, a) { const k = 1 - Math.exp(-4 * dt), x = this.p ? this.p[0] / this.W - 0.5 : 0, y = this.p ? this.p[1] / this.H - 0.5 : 0; this.tx += (x * a - this.tx) * k; this.ty += (y * a - this.ty) * k; }
    ripple(x, z, amp) { if (this.still) return; this.rip.push({ x, z, amp, t: 0 }); if (this.rip.length > 4) this.rip.shift(); }
    hop(x, z, y, lift, then) { const b = this.b; if (this.still) { b.x = x; b.z = z; b.y = y; this.dirty = true; return; } const d = Math.hypot(x - b.x, z - b.z); b.hop = { x0: b.x, z0: b.z, y0: b.y, x1: x, z1: z, y1: y, t: 0, dur: clamp(0.34 + d * 0.012, 0.4, 0.95), lift: lift ?? 5 + d * 0.28, then }; }
    /* Moves the dot along its jump. Returns true while it is in the air. */
    air(dt) {
      const b = this.b, h = b.hop; b.sq = (b.sq ?? 0) * Math.exp(-9 * dt); if (!h) return false; h.t = Math.min(1, h.t + dt / h.dur); const t = h.t;
      b.x = mix(h.x0, h.x1, t); b.z = mix(h.z0, h.z1, t); b.y = mix(h.y0, h.y1, t) + 4 * h.lift * t * (1 - t);
      if (t >= 1) { b.hop = null; b.sq = 1; if (h.then) h.then(); } return true;
    }
    squash() { const b = this.b, s = (b.sq || 0) * 0.26 * Math.cos((1 - (b.sq || 0)) * 9), u = b.hop ? 0.09 * Math.sin(b.hop.t * Math.PI) : 0; return [1 + s * 0.6 - u * 0.5, 1 - s + u, 1 + s * 0.6 - u * 0.5]; }
  }

  /* Hero: the site's old orbits and nodes, built as a circular city that turns around the green dot. */
  class City extends Stage {
    constructor(R, el, still) {
      super(R, el, still); const rnd = random(11);
      const G = this.G = [[0, 8, 44, 0, 'plaza'], [8, 9, 60, 0, 'street'], [9, 12, 72, 0.16, 'nodes'], [12, 13, 72, 0, 'street'], [13, 20, 110, -0.1, 'lots', 3.4], [20, 21, 120, 0, 'street'], [21, 25, 168, 0.075, 'ring'], [25, 26, 168, 0, 'street'], [26, 36, 200, -0.05, 'lots', 5], [36, 37, 200, 0, 'street'], [37, 40, 264, 0.045, 'posts'], [40, 41, 264, 0, 'street'], [41, 56, 300, -0.028, 'lots', 4], [56, 57, 300, 0, 'street'], [57, 59, 360, 0.04, 'arc'], [59, 60, 360, 0, 'street'], [60, 78, 330, -0.014, 'lots', 2.2], [78, 104, 300, 0.01, 'lots', 1.4]];
      const segs = []; this.of = []; G.forEach((g, k) => { for (let i = g[0]; i < g[1]; i++) { segs.push(g[2]); this.of.push(k); } });
      const F = this.F = R.polar(segs), { n, m } = F, k = n * m; this.base = new Float32Array(k); this.ph = new Float32Array(k); this.co = new Float32Array(k); this.si = new Float32Array(k);
      for (let i = 0; i < m; i++) for (let j = 0; j < segs[i]; j++) { const a = (j + 0.5) / segs[i] * Math.PI * 2; this.co[i * n + j] = Math.cos(a); this.si[i * n + j] = Math.sin(a); }
      const paint = (p, c) => { F.C[p * 4] = c[0]; F.C[p * 4 + 1] = c[1]; F.C[p * 4 + 2] = c[2]; F.C[p * 4 + 3] = 0; }, B = this.base;
      G.forEach(([a, b, s, , kind, H]) => {
        for (let i = a; i < b; i++) for (let j = 0; j < s; j++) {
          const p = i * n + j, t = (j + 0.5) / s; paint(p, PAPER); B[p] = kind === 'plaza' ? 0.35 : 0;
          if (kind === 'nodes') { const on = j % 12 < 3; B[p] = on ? 5.2 : 1.5; if (on) paint(p, GREEN); }
          if (kind === 'ring') { const on = t < 0.75; B[p] = on ? 7.4 : 0.4; if (on) paint(p, INK); }
          if (kind === 'posts') { B[p] = j % 4 < 2 ? 4.6 : 0.5; if (j % 24 < 2) { B[p] = 6.4; paint(p, INK); } }
          if (kind === 'arc') { const on = t < 0.3; B[p] = on ? 5.5 : 0.5; if (on) paint(p, GREEN); }
        }
        if (kind !== 'lots') return;
        for (let j = 0; j < s;) { const w = Math.min(s - j, 3 + Math.floor(rnd() * 7)); for (let i = a; i < b;) { const d = Math.min(b - i, 2 + Math.floor(rnd() * 5)), t = rnd(), h = t < 0.16 ? 0.15 : t < 0.72 ? H * (0.18 + rnd() * 0.3) : H * (0.55 + rnd() * 0.5), f = rnd() * 6.28, tier = h > H * 0.5 && w > 4 && d > 3;
          for (let q = i; q < i + d; q++) for (let r = j; r < j + w; r++) { const p = q * n + r, gap = r === j + w - 1 || (q === i + d - 1 && i + d < b); B[p] = gap ? 0.1 : h + (tier && q > i && q < i + d - 2 && r > j && r < j + w - 2 ? H * 0.22 : 0); this.ph[p] = f; } i += d; } j += w; }
      });
      this.S = { bg: [1, 1, 1], clear: [0.7, 0.72, 0.71], key: unit([-0.56, 0.62, -0.55]), soft: 0.11, sun: [0.622, 0.597, 0.58], sky: [0.375, 0.405, 0.408], glow: 0.35, line: 0.2, base: -1.2, floor: [0.13, 0] };
      this.spin = 0; this.vs = 0; this.away = 0; this.T = still ? 9 : 0; this.fresh = true;
    }
    layout() {
      const { W, H, cam } = this, wide = W > 860; this.wide = wide; cam.px = wide ? clamp(Math.min(W * 0.0056, H * 0.0098), 5.4, 12) : clamp(W * 0.0148, 5.2, 9);
      const cx = wide ? W * 0.715 : W * 0.5, cy = wide ? H * 0.545 : H - Math.min(250, W * 0.56); cam.x = -(cx - W / 2) / cam.px; cam.z = -(cy - H / 2) / cam.px / 0.96;
      this.S.fade = wide ? [Math.min(0.58, 540 / W + 0.04), Math.min(0.8, 540 / W + 0.26), 1, 0.13] : [(cy - 226) / H, (cy - 126) / H, 0, 1]; const f = this.S.fade, { n, m } = this.F; this.flat = new Float32Array(n * m);
      for (let i = 0; i < m; i++) for (let j = 0; j < this.F.segs[i]; j++) { const p = i * n + j; this.flat[p] = 1; } this.cx = cx; this.cy = cy; this.f = f;
    }
    drag(dx) { this.vs = clamp(this.vs + dx * 0.0002, -0.035, 0.035); }
    tap(p) { const q = this.R.pick(this.cam, p[0], p[1], 3); if (!q || Math.hypot(q[0], q[1]) > 74) return; this.away = 2.6; this.hop(q[0], q[1], 7, undefined, () => this.ripple(q[0], q[1], 5)); }
    step(dt, scroll) {
      this.T += dt; const T = this.T, { F, G, base, ph, co, si, cam, b, W, H, f, cx, cy } = this, { n, m, segs, h } = F, px = cam.px;
      if (this.grow < 1) this.grow = Math.min(1, this.grow + dt / 1.9); this.tilt(dt, 1); this.spin += this.vs; this.vs *= Math.exp(-2.6 * dt);
      const lay = this.still ? 0 : clamp(scroll, 0, 1); cam.pitch = (this.wide ? 1.29 : 1.2) - this.ty * 0.1 - lay * 0.5; cam.yaw = this.tx * 0.16; this.R.camera(cam, W, H);
      const P = this.p && !this.still ? this.R.pick(cam, this.p[0], this.p[1], 2.5) : null; this.rip = this.rip.filter((r) => (r.t += dt) < 2.6);
      /* Left alone, the dot goes for a jump of its own every few seconds. */
      this.idle = P || b.hop || this.grow < 1 ? 0 : (this.idle || 0) + dt; if (this.idle > 5 && this.away <= 0 && !this.still) { const a = Math.random() * 6.283, r = (this.wide ? 26 : 15) + Math.random() * (this.wide ? 18 : 10); this.idle = 0; this.away = 1.7; this.hop(Math.cos(a) * r, Math.sin(a) * r, 7, undefined, () => this.ripple(Math.cos(a) * r, Math.sin(a) * r, 4.4)); }
      if (!this.air(dt)) { this.away -= dt; if (this.away <= 0 && Math.hypot(b.x, b.z) > 4) this.hop(0, 0, 4.7, undefined, () => this.ripple(0, 0, 4)); else if (this.away <= 0) { let x = 0, z = 0; if (P) { const l = Math.hypot(P[0], P[1]) || 1, k = Math.min(3, l * 0.2) / l; x = P[0] * k; z = P[1] * k; } const e = 1 - Math.exp(-3 * dt); b.x += (x - b.x) * e; b.z += (z - b.z) * e; b.y += (4.7 - b.y) * e; } }
      const rest = Math.hypot(b.x, b.z) > 8, ease = Math.min(1, dt * 7), g = this.grow * 1.7;
      for (let i = 0; i < m; i++) {
        const s = segs[i], w = G[this.of[i]][3] * T + this.spin * (1 + (i % 3) * 0.12), c = Math.cos(w), d = Math.sin(w), r = i + 0.5, pulse = 1 + 0.28 * Math.sin(r * 0.17 - T * 1.15), up = ramp(0, 0.62, g - r * 0.0125), pl = i < 8 ? 0.35 + 0.3 * Math.sin(r * 1.3 - T * 2.6) * ramp(8, 3, r) : 0; F.R[i * 4] = s; F.R[i * 4 + 1] = w % 6.28318530718;
        for (let j = 0; j < s; j++) {
          const p = i * n + j, x = r * (co[p] * c - si[p] * d), z = r * (si[p] * c + co[p] * d); let v = i < 8 ? pl : base[p]; if (ph[p]) v *= pulse * (1 + 0.22 * Math.sin(T * 0.8 + ph[p]));
          v *= up * ramp(f[0] - 0.05, f[1] - 0.06, (cx + x * px) / W * f[2] + (cy + z * px) / H * f[3]);
          if (P) { const a = x - P[0], e = z - P[1], q = a * a + e * e; if (q < 420) v += 6 * Math.exp(-q / 95) * (i < 8 ? 0.25 : 1) * up; }
          for (let k = 0; k < this.rip.length; k++) { const o = this.rip[k], a = x - o.x, e = z - o.z, q = Math.sqrt(a * a + e * e) - o.t * 30; if (q < 12 && q > -22) v += o.amp * Math.exp(-o.t * 1.5 - q * q / 60) * (0.6 + 0.4 * Math.cos(q * 0.5)); }
          if (rest) { const a = x - b.x, e = z - b.z, q = a * a + e * e; if (q < 60) v *= 1 - 0.75 * Math.exp(-q / 26) * (b.hop ? b.hop.t : 1); }
          h[p] += (Math.max(0, v) - h[p]) * (this.still ? 1 : ease);
        }
      }
      if (rest && !b.hop) b.y += (5.6 - b.y) * Math.min(1, dt * 6);
    }
    draw() { const { b, S } = this; S.ball = [b.x, b.y * (0.2 + 0.8 * ramp(0, 0.5, this.grow)), b.z, 4.4]; S.squash = this.squash(); this.R.uploadPolar(this.F, this.fresh); this.fresh = false; this.R.draw(this.F, S, this.cam, this.el, this.clip); }
  }

  const MIST = [231, 235, 233], ASH = [190, 198, 194], MINT = [196, 239, 214], LEAF = [23, 178, 106], PINE = [5, 51, 33], WHITE = [255, 255, 255];
  /* A drawing board: every call sets both the height and the colour of the cells it covers. */
  class Plan {
    /* u: columns per drawing unit. ox, oy: where the drawing starts, in columns. */
    constructor(n, m, z = 0, c = PAPER, u = 1, ox = 0, oy = 0) { this.n = n; this.m = m; this.u = u; this.ox = ox; this.oy = oy; this.h = new Float32Array(n * m).fill(z); this.c = new Uint8Array(n * m * 3); for (let i = 0; i < n * m; i++) this.c.set(c, i * 3); }
    put(i, j, z, c) { if (i < 0 || j < 0 || i >= this.n || j >= this.m) return; const p = j * this.n + i; this.h[p] = z * this.u; if (c) this.c.set(c, p * 3); }
    fill(x0, y0, x1, y1, z, c, inside) { const { u, ox, oy } = this; for (let j = Math.floor(y0 * u + oy) - 1; j <= Math.ceil(y1 * u + oy); j++) for (let i = Math.floor(x0 * u + ox) - 1; i <= Math.ceil(x1 * u + ox); i++) { const a = (i + 0.5 - ox) / u, b = (j + 0.5 - oy) / u; if (inside(a, b)) this.put(i, j, typeof z === 'function' ? z(a, b) : z, c); } return this; }
    /* Finished height at a point in drawing units. */
    at(x, y) { return this.h[clamp(Math.floor(y * this.u + this.oy), 0, this.m - 1) * this.n + clamp(Math.floor(x * this.u + this.ox), 0, this.n - 1)]; }
    rect(x, y, w, h, z, c) { return this.fill(x, y, x + w, y + h, z, c, (a, b) => a > x && a < x + w && b > y && b < y + h); }
    round(x, y, w, h, r, z, c) { return this.fill(x, y, x + w, y + h, z, c, (a, b) => { const u = Math.max(Math.abs(a - x - w / 2) - w / 2 + r, 0), v = Math.max(Math.abs(b - y - h / 2) - h / 2 + r, 0); return u * u + v * v <= r * r; }); }
    disc(x, y, r, z, c) { return this.fill(x - r, y - r, x + r, y + r, z, c, (a, b) => (a - x) ** 2 + (b - y) ** 2 <= r * r); }
    arc(x, y, r, w, a0, a1, z, c) { return this.fill(x - r - w, y - r - w, x + r + w, y + r + w, z, c, (a, b) => { const d = Math.hypot(a - x, b - y); let t = Math.atan2(b - y, a - x); while (t < a0) t += Math.PI * 2; return Math.abs(d - r) <= w / 2 && t <= a1; }); }
    line(p, w, z, c) { for (let k = 0; k + 1 < p.length; k++) { const [x0, y0] = p[k], [x1, y1] = p[k + 1], dx = x1 - x0, dy = y1 - y0, l = dx * dx + dy * dy || 1; this.fill(Math.min(x0, x1) - w, Math.min(y0, y1) - w, Math.max(x0, x1) + w, Math.max(y0, y1) + w, z, c, (a, b) => { const t = clamp(((a - x0) * dx + (b - y0) * dy) / l, 0, 1); return Math.hypot(a - x0 - dx * t, b - y0 - dy * t) <= w / 2; }); } return this; }
    poly(p, z, c) { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return this.fill(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), z, c, (a, b) => { let s = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > b !== p[j][1] > b && a < (p[j][0] - p[i][0]) * (b - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) s = !s; return s; }); }
    /* Text drawn at column resolution. Returns the width it took. */
    type(str, x, y, w, h, z, c, o = {}) {
      const g = (Plan.g = Plan.g || document.createElement('canvas').getContext('2d', { willReadFrequently: true })), k = 4; g.canvas.width = Math.max(1, Math.ceil(w * k)); g.canvas.height = Math.max(1, Math.ceil(h * k)); const f = (s) => `${o.weight || 800} ${s}px Archivo, "Arial Black", sans-serif`;
      let s = h * k * 1.38; g.font = f(s); const tw = g.measureText(str).width; if (tw > w * k) s *= w * k / tw; g.font = f(s); g.textBaseline = 'alphabetic'; g.fillStyle = '#fff'; g.textAlign = o.align || 'center'; const mt = g.measureText('H').actualBoundingBoxAscent, cx = o.align === 'left' ? 0 : w * k / 2; g.fillText(str, cx, (h * k + mt) / 2);
      const d = g.getImageData(0, 0, g.canvas.width, g.canvas.height).data, W = g.canvas.width; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let a = 0; for (let v = 0; v < k; v++) for (let u = 0; u < k; u++) a += d[((j * k + v) * W + i * k + u) * 4 + 3] || 0; if (a / (k * k) > 118) this.put(Math.round(x) + i, Math.round(y) + j, z, c); } return s / k;
    }
  }
  const mark = (P, x, y, s, z, c) => { const r = 0.3516 * s, w = 0.1123 * s; P.arc(x, y, r, w, 0, Math.PI * 1.5, z, c); P.disc(x, y - r, w / 2, z, c); P.disc(x + r, y, w / 2, z, c); };

  /* A square table of columns that can sink and rebuild itself as another plan. */
  class Table extends Stage {
    constructor(R, el, still, n, m) {
      super(R, el, still); this.n = n; this.m = m; this.F = R.field(n, m); this.F.C.fill(0); this.plan = null; this.next = null; this.k = 1; this.fresh = true; this.o = [n / 2, m / 2]; this.d = new Float32Array(n * m); this.v = new Float32Array(n * m); this.lift = 4; this.reach = 42;
    }
    /* o: cell the change spreads from. */
    show(P, o) { if (this.still || !this.plan) { this.plan = P; this.next = null; this.k = 1; this.paint(P); this.dirty = true; return; } if (this.next) { this.plan = this.next; } this.next = P; this.k = 0; this.o = o || [this.n / 2, this.m / 2]; }
    paint(P) { const C = this.F.C, c = P.c; for (let i = 0, k = this.n * this.m; i < k; i++) { C[i * 4] = c[i * 3]; C[i * 4 + 1] = c[i * 3 + 1]; C[i * 4 + 2] = c[i * 3 + 2]; } this.fresh = true; }
    extra() { return 0; }
    heights(dt, speed = 1.15) {
      const { n, m, F, plan, next, o, d, v } = this, h = F.h, C = F.C, A = plan.h, B = next && next.h, P = this.p && !this.still ? this.R.pick(this.cam, this.p[0], this.p[1], 2) : null; this.at = P; if (this.grow < 1) this.grow = Math.min(1, this.grow + dt / 1.6);
      if (B) this.k += dt * speed; const far = Math.hypot(Math.max(o[0], n - o[0]), Math.max(o[1], m - o[1])), k = this.k, g = this.grow * 1.8, R = this.reach; this.rip = this.rip.filter((r) => (r.t += dt) < 2); if (B) this.fresh = true;
      for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
        const p = j * n + i, x = i + 0.5 - n / 2, z = j + 0.5 - m / 2; let y = A[p];
        if (B) { const q = clamp((k - Math.hypot(i - o[0], j - o[1]) / far * 0.85) / 0.62, 0, 1); if (q > 0) { if (q < 0.45) { const e = q / 0.45; y = A[p] * (1 - e * e); } else { const e = (q - 0.45) / 0.55, s = 1 - (1 - e) ** 3; y = B[p] * (s + 0.16 * Math.sin(e * Math.PI) * (1 - e)); C[p * 4] = next.c[p * 3]; C[p * 4 + 1] = next.c[p * 3 + 1]; C[p * 4 + 2] = next.c[p * 3 + 2]; } } }
        if (g < 1.8) y *= ramp(0, 0.7, g - Math.hypot(x, z) / far * 0.9);
        let e = 0; if (P) { const a = x - P[0], b = z - P[1], q = a * a + b * b; if (q < R * 5) e = this.lift * Math.exp(-q / R); } for (let r = 0; r < this.rip.length; r++) { const w = this.rip[r], a = x - w.x, b = z - w.z, q = Math.sqrt(a * a + b * b) - w.t * 34; if (q < 8 && q > -14) e += w.amp * Math.exp(-w.t * 2.2 - q * q / 26); }
        if (this.still) h[p] = y; else { v[p] += (e - d[p]) * 90 * dt; v[p] *= Math.exp(-13 * dt); d[p] += v[p] * dt; const w = d[p]; h[p] = Math.max(-0.4, y + (w > 0.05 ? w - 0.05 : w < -0.05 ? w + 0.05 : 0)); }
      }
      if (B && k >= 1.5) { this.plan = next; this.next = null; this.paint(next); }
    }
    top(x, z) { const i = clamp(Math.floor(x + this.n / 2), 0, this.n - 1), j = clamp(Math.floor(z + this.m / 2), 0, this.m - 1); return this.F.h[j * this.n + i]; }
    draw() { if (this.b && this.S.ball) { const b = this.b, r = this.b.r; this.S.ball = [b.x, b.y, b.z, r]; this.S.squash = this.squash(); } this.R.upload(this.F, this.fresh); this.fresh = false; this.R.draw(this.F, this.S, this.cam, this.el, this.clip); }
  }

  const SERVICES = [
    (P) => { P.round(0, 0, 88, 64, 3, 1.6, PAPER).round(0, 0, 88, 7, 3, 2.6, MIST).rect(0, 4, 88, 3, 2.6, MIST).disc(4.5, 3.5, 1.5, 3.8, GREEN).disc(9.5, 3.5, 1.5, 3.4, ASH).disc(14.5, 3.5, 1.5, 3.4, ASH).round(24, 2, 40, 3, 1.5, 3.4, WHITE);
      P.rect(0, 7, 16, 54, 2.3, [242, 245, 243]).rect(3, 11, 9, 2, 3.6, INK).round(2, 16, 12, 4, 1, 3.4, GREEN); for (let i = 0; i < 6; i++) P.rect(3, 23 + i * 5, 6 + (i * 5) % 5, 2, 3, ASH);
      P.rect(21, 11, 33, 4, 4.8, INK).rect(21, 17, 25, 4, 4.8, INK).rect(21, 24, 29, 1, 2.6, ASH).rect(21, 27, 23, 1, 2.6, ASH).round(21, 31, 14, 6, 2, 5.6, GREEN).round(37, 31, 12, 6, 2, 3.4, WHITE);
      P.round(57, 10, 28, 28, 2, 2.8, WHITE); [6, 9, 8, 13, 17, 22].forEach((l, i) => P.rect(59 + i * 4.2, 36 - l, 3, l, 4 + l * 0.52, i === 5 ? GREEN : i === 4 ? LEAF : INK));
      for (let i = 0; i < 3; i++) { const x = 21 + i * 22; P.round(x, 42, 20, 18, 2, 3.2, WHITE).rect(x + 2, 44, 16, 8, 5 + i * 0.6, [INK, MINT, ASH][i]).rect(x + 2, 54, 11, 1, 4, ASH).rect(x + 2, 57, 7, 1, 4, ASH); } },
    (P) => { P.round(0, 0, 88, 64, 3, 1, PAPER); P.arc(30, 34, 27, 1, 0, 7, 1.7, MINT).rect(1, 33, 59, 1, 1.7, MINT).rect(29, 3, 1, 59, 1.7, MINT).arc(30, 34, 15.2, 1, 0, 7, 1.7, MINT); mark(P, 30, 34, 54, 9.5, INK);
      [[INK, 11], [PINE, 9], [GREEN, 7.2], [LEAF, 5.4], [MINT, 3.6]].forEach(([c, z], i) => P.round(65, 4 + i * 11.4, 19, 9.6, 1.6, z, c)); },
    (P) => { P.round(0, 0, 88, 64, 3, 1.4, PAPER).round(0, 0, 88, 7, 3, 2.6, MIST).rect(0, 4, 88, 3, 2.6, MIST).round(26, 2, 32, 3, 1.5, 3.6, WHITE).rect(4, 2, 12, 3, 4, INK).disc(83, 3.5, 2, 4.4, GREEN);
      for (let r = 0; r < 2; r++) for (let q = 0; q < 3; q++) { const x = 3 + q * 19.5, y = 10 + r * 26.5; P.round(x, y, 17.5, 24.5, 2, 2.8, [240, 243, 241]).rect(x + 2, y + 20, 8, 1, 3.8, ASH).rect(x + 12, y + 19.5, 3.5, 2.5, 4.6, INK); }
      P.poly([[7, 13], [10, 12], [13.5, 12], [16.5, 13], [19, 17], [16, 19], [16, 27], [7.5, 27], [7.5, 19], [4.5, 17]], 7, INK);
      P.round(26, 14, 9, 12, 2, 7.4, GREEN).arc(35, 20, 3.2, 1.6, -1.7, 1.7, 6, GREEN).round(27.5, 15.5, 6, 3, 1, 5, PINE);
      P.poly([[45.5, 17], [55.5, 17], [57, 28], [44, 28]], 7.4, LEAF).arc(50.5, 17, 3, 1.4, Math.PI, Math.PI * 2, 6.4, INK);
      P.poly([[5, 45], [9, 41], [11, 44.5], [18, 48], [18, 51.5], [5, 51.5]], 6.4, WHITE).rect(5, 51, 13.5, 2, 7, INK);
      P.round(27, 43, 7, 11, 1.6, 7, ASH).rect(29, 39, 3, 4, 9, INK).rect(27, 47, 7, 3, 8, WHITE);
      P.poly([[47.5, 40], [53.5, 40], [57, 47], [44, 47]], 8.4, INK).rect(50, 47, 1.6, 6, 5, ASH).rect(47, 53, 7.6, 1.6, 5.4, INK);
      P.round(63, 10, 22, 51, 2, 4.2, WHITE).rect(65.5, 13, 9, 2, 5.4, INK); [GREEN, INK, LEAF].forEach((c, i) => P.round(65.5, 18 + i * 8, 6, 6, 1, 6.6, c).rect(73, 19 + i * 8, 9, 1, 5.2, ASH).rect(73, 22 + i * 8, 5, 1, 5.2, ASH)); P.rect(65.5, 43.5, 17, 1, 5, MIST).rect(65.5, 46, 6, 2, 5.6, INK).rect(76, 46, 6.5, 2, 5.6, INK).round(65.5, 51, 17, 7, 2, 8.4, GREEN); },
    (P) => { P.round(0, 0, 88, 64, 3, 0.9, PAPER).line([[15, 32], [44, 32], [73, 32]], 2, 2.2, LEAF); [4, 33, 62].forEach((x, k) => { P.round(x, 7, 22, 50, 4, 4.2, INK).round(x + 1.5, 8.5, 19, 47, 3, 5.4, WHITE).rect(x + 8, 10, 6, 1, 6, ASH); });
      for (let i = 0; i < 5; i++) { const y = 15 + i * 7.6; P.disc(9, y + 1.5, 2, 7.4, i === 2 ? GREEN : ASH).rect(12.5, y, 9, 1, 6.6, i === 2 ? INK : ASH).rect(12.5, y + 2.6, 6, 1, 6.4, MIST); }
      P.rect(37, 14, 11, 2, 7, INK); [[1, 20], [0, 27]].forEach(([on, y]) => P.round(44, y, 8, 4, 2, 6.8, on ? GREEN : ASH).disc(on ? 50 : 46, y + 2, 1.7, 9, WHITE).rect(37, y + 1.4, 5, 1, 6.4, ASH)); P.round(37, 36, 14, 2, 1, 6.6, MIST).round(37, 36, 9, 2, 1, 6.8, GREEN).disc(46, 37, 2.2, 9, WHITE).round(37, 45, 14, 6, 2, 7.6, INK);
      P.disc(73, 25, 7.6, 7.6, GREEN).line([[69, 25.2], [72, 28.4], [77.4, 21.8]], 2.3, 10, WHITE).rect(67, 38, 12, 2, 7, INK).rect(68.5, 42, 9, 1, 6.4, ASH).round(66, 47, 14, 5, 2, 6.8, MIST); }
  ];
  /* Where the dot goes in each plan: it is the customer, so it ends on the thing that matters. */
  const TRIPS = [[[28, 34], [82.5, 20], [31, 48], [82.5, 20]], [[43.9, 20.1]], [[12, 19], [31, 21], [68.5, 21], [74, 54.5]], [[17, 32], [48, 22], [73, 25]]];
  class Services extends Table {
    constructor(R, el, still, set = SERVICES, trips = TRIPS, big = 1) {
      const u = 1.4, n = 158, m = 124; super(R, el, still, n, m); this.u = u; this.trips = trips; this.big = big; this.plans = set.map((f) => { const P = new Plan(n, m, 0, PAPER, u, Math.round((n - 88 * u) / 2), Math.round((m - 64 * u) / 2)); f(P); return P; });
      this.S = { bg: [1, 1, 1], clear: [1, 1, 1], key: unit([-0.66, 0.62, -0.34]), soft: 0.1, sun: [0.65, 0.625, 0.605], sky: [0.35, 0.38, 0.385], glow: 0.3, line: 0.14, base: -1, ball: [0, 0, 0, 3], world: [64, 47, 15, 0] };
      this.b = { x: 0, y: 5, z: 0, r: 3, hop: null }; this.i = 0; this.leg = 0; this.wait = 0.6; this.turn = 0; this.vt = 0; this.lift = 4; this.reach = 60; this.show(this.plans[0]); this.place();
    }
    size() { return (this.i === this.big ? 6.6 : 3) * this.u; }
    seat() { return this.size() * (this.i === this.big ? 0.86 : 1); }
    /* Stop k of the current trip as [x, z, height] in the world. */
    spot(k) { const t = this.trips[this.i], q = t[k % t.length], P = this.plans[this.i]; return [q[0] * this.u + P.ox - this.n / 2, q[1] * this.u + P.oy - this.m / 2, P.at(q[0], q[1])]; }
    place() { const [x, z, y] = this.spot(this.trips[this.i].length - 1); Object.assign(this.b, { x, z, y: y + this.seat(), r: this.size() }); }
    pick(i) { if (i === this.i) return; const o = [this.b.x + this.n / 2, this.b.z + this.m / 2]; this.i = i; this.leg = 0; this.wait = 0.75; this.show(this.plans[i], o); if (this.still) this.place(); }
    drag(dx) { this.vt += dx * 0.0009; }
    layout() { const { W, H, cam } = this; cam.px = Math.min(W / 169, H / 126); cam.y = 3; cam.x = 2; cam.z = 2; }
    step(dt) {
      this.T += dt; this.tilt(dt, 1); this.turn += this.vt; this.vt *= Math.exp(-4 * dt); this.turn *= Math.exp(-0.5 * dt); const { cam, b } = this; cam.yaw = -0.5 + 0.07 * Math.sin(this.T * 0.35) * (this.still ? 0 : 1) + this.tx * 0.5 + this.turn; cam.pitch = 0.86 - this.ty * 0.22; this.R.camera(cam, this.W, this.H); this.heights(dt);
      if (this.still) return; b.r += (this.size() - b.r) * (1 - Math.exp(-6 * dt)); if (this.air(dt)) return; this.wait -= dt;
      if (this.wait <= 0) { const [x, z, y] = this.spot(this.leg++); this.wait = this.i === this.big ? 4 : 1.7; this.hop(x, z, y + this.seat(), undefined, () => this.ripple(x, z, -2.6)); } else b.y += (this.top(b.x, b.z) + this.seat() - b.y) * Math.min(1, dt * 14);
    }
    tap(p) { const q = this.R.pick(this.cam, p[0], p[1], 4); if (!q || Math.abs(q[0]) > 64 || Math.abs(q[1]) > 47) return; this.wait = 2.4; this.hop(q[0], q[1], this.top(q[0], q[1]) + this.seat(), undefined, () => this.ripple(q[0], q[1], 4.4)); }
  }


  /* Products page: the same table, set as an open book, a tool panel and a stack of templates. */
  const SHELVES = [
    (P) => { const lift = (x) => 2.6 + 3.4 * (1 - Math.min(1, Math.abs(x - 44) / 40)) ** 2; P.round(1, 4, 86, 57, 2, 1.4, GREEN).fill(3, 6, 43.4, 59, (x) => lift(x), WHITE, (x, y) => x > 3 && x < 43.4 && y > 6 && y < 59).fill(44.6, 6, 85, 59, (x) => lift(x), WHITE, (x, y) => x > 44.6 && x < 85 && y > 6 && y < 59);
      const bar = (x, y, w, h, z, c) => P.fill(x, y, x + w, y + h, (a) => lift(a) + z, c, (a, b) => a > x && a < x + w && b > y && b < y + h); bar(8, 11, 25, 3.4, 1.6, INK); bar(8, 16.4, 18, 3.4, 1.6, INK); for (let i = 0; i < 9; i++) bar(8, 24 + i * 3.6, [30, 28, 30, 21, 30, 29, 30, 26, 14][i], 1.2, 0.6, i === 3 ? GREEN : ASH); bar(50, 11, 30, 20, 1.6, MINT); P.arc(65, 25.4, 8.6, 1.8, Math.PI, Math.PI * 2, 6.6, INK).line([[65, 25.4], [70, 19.6]], 1.6, 8.4, GREEN); for (let i = 0; i < 6; i++) bar(50, 35.4 + i * 3.6, [30, 28, 30, 30, 25, 17][i], 1.2, 0.6, ASH); P.rect(43.2, 3, 1.7, 60, 7.4, LEAF); },
    (P) => { P.round(0, 2, 88, 60, 5, 2, PAPER).round(3, 5, 40, 54, 3, 3, MIST).arc(23, 27, 13.5, 4.4, Math.PI * 0.75, Math.PI * 2.25, 8.4, INK).arc(23, 27, 13.5, 4.4, Math.PI * 0.75, Math.PI * 1.7, 10.4, GREEN).disc(23, 27, 6.4, 6.2, WHITE).line([[23, 27], [30, 19]], 2, 8.6, INK).rect(10, 46, 26, 3, 5, INK).rect(15, 51.4, 16, 1.4, 4.2, ASH);
      [[14, GREEN], [28, INK], [21, LEAF]].forEach(([w, c], i) => { const y = 10 + i * 9; P.round(49, y, 33, 2.6, 1.3, 3.4, MIST).round(49, y, w, 2.6, 1.3, 4.6, c).disc(49 + w, y + 1.3, 3, 8.2, WHITE); }); [0, 1, 2].forEach((i) => { const x = 49 + i * 11.6; P.round(x, 37, 9.6, 5.4, 2.7, 4, i === 1 ? ASH : GREEN).disc(x + (i === 1 ? 2.7 : 6.9), 39.7, 2.2, 7.4, WHITE); }); P.round(49, 47.6, 33, 9.4, 2.4, 8, GREEN).rect(58, 51.6, 15, 1.6, 9, WHITE); },
    (P) => { P.round(0, 0, 88, 64, 3, 0.8, PAPER); [[2, 9, 2.4, INK], [24, 5, 5.6, GREEN], [46, 11, 8.8, LEAF]].forEach(([x, y, z, c], k) => { P.round(x, y, 40, 49, 1.6, z, WHITE).rect(x + 3, y + 3, 34, 4, z + 1.8, c).rect(x + 3, y + 10, 34, 15, z + 1, MINT).line([[x + 4, y + 11], [x + 36, y + 24]], 1, z + 1.9, WHITE).line([[x + 36, y + 11], [x + 4, y + 24]], 1, z + 1.9, WHITE); [0, 1, 2].forEach((i) => P.rect(x + 3 + i * 12, y + 28.4, 10, 8, z + 1.2 + (k === 2 ? i * 0.8 : 0), i === k ? c : MIST)); P.rect(x + 3, y + 40, 24, 1.2, z + 0.9, ASH).rect(x + 3, y + 43.4, 17, 1.2, z + 0.9, ASH); }); }
  ];
  const READS = [[[20, 24.6], [37, 38.4], [58, 45], [65, 20]], [[33.6, 18.4], [77, 11.4], [65, 52]], [[15, 41], [44, 17], [79, 44]]];
  class Shelf extends Services { constructor(R, el, still) { super(R, el, still, SHELVES, READS, -1); } }

  /* Work: three real screens set into a city at night. They light the blocks around them. */
  const SHOTS = [['assets/work-picsly.webp', 34, 21, 72, 45, [255, 170, 30]], ['assets/work-holodeck.webp', 122, 29, 72, 45, [70, 170, 255]], ['assets/work-amaryn.webp', 211, 16, 36, 58, [255, 222, 190]]];
  class Work extends Table {
    constructor(R, el, still) {
      const n = 290, m = 92; super(R, el, still, n, m); const P = new Plan(n, m, 0, [33, 38, 36]), rnd = random(23); this.lift = 5; this.reach = 40; this.i = 0;
      for (let y = 0; y < m;) { const d = 4 + Math.floor(rnd() * 5); for (let x = 0; x < n;) { const w = 4 + Math.floor(rnd() * 7), t = rnd(), z = t < 0.2 ? 0.2 : 0.8 + rnd() * rnd() * 6, c = 30 + Math.floor(rnd() * 16); for (let j = y; j < y + d - 1; j++) for (let i = x; i < x + w - 1; i++) P.put(i, j, z + (z > 3 && i > x && i < x + w - 2 && j > y && j < y + d - 2 ? 1.2 : 0), [c, c + 4, c + 2]); x += w; } y += d; }
      this.glow = new Float32Array(n * m); this.spark = []; for (let k = 0; k < 190; k++) this.spark.push([Math.floor(rnd() * n), Math.floor(rnd() * m), rnd() * 6.28, rnd() < 0.7]);
      SHOTS.forEach(([, x, y, w, h], k) => { for (let j = y - 3; j < y + h + 3; j++) for (let i = x - 3; i < x + w + 3; i++) { const inn = i >= x && j >= y && i < x + w && j < y + h; P.put(i, j, inn ? 3.4 : 0, inn ? [20, 24, 22] : [36, 42, 39]); if (inn) { const p = j * n + i; this.F.C[p * 4 + 3] = k + 1; } } }); this.night = P; this.show(P);
      this.S = { bg: [0.035, 0.043, 0.039], key: unit([-0.5, 0.7, -0.5]), soft: 0.12, sun: [0.2, 0.225, 0.215], sky: [0.09, 0.105, 0.098], glow: 1.7, line: 0.1, base: -1.5, sheen: 0.012, lit: 1, floor: [0.2, 0.1], ballCol: [0.006, 0.31, 0.11], ball: [0, 0, 0, 2.6], img: [null, null, null], slots: new Float32Array(SHOTS.flatMap((q) => q.slice(1, 5))), world: [n / 2 - 14, m / 2 - 12, 12, 0], edge: [0.12, 0.1, 0, 0] };
      this.view = this.frame(0); this.b = { ...this.b, r: 2.6 }; const h = this.home(0); this.b.x = h[0]; this.b.z = h[1]; this.b.y = 6; SHOTS.forEach((q, k) => this.load(q, k));
    }
    async load([url, x, y, w, h, ac], k) {
      try {
        const bmp = await createImageBitmap(await (await fetch(url)).blob()); this.S.img[k] = this.R.image(bmp); const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); g.canvas.width = w; g.canvas.height = h; g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, { n, m, F } = this, c = this.night.c, R = 13;
        /* Spill the screen's own colours onto the blocks around it. */
        for (let j = Math.max(0, y - R); j < Math.min(m, y + h + R); j++) for (let i = Math.max(0, x - R); i < Math.min(n, x + w + R); i++) { const p = j * n + i; if (F.C[p * 4 + 3]) continue; const u = clamp(i, x, x + w - 1) - x, v = clamp(j, y, y + h - 1) - y, dist = Math.hypot(i - x - u, j - y - v); let r = 0, a = 0, b = 0, q = 0; for (let e = -6; e <= 6; e += 2) for (let f = -6; f <= 6; f += 2) { const s = (clamp(v + e, 0, h - 1) * w + clamp(u + f, 0, w - 1)) * 4; r += d[s]; a += d[s + 1]; b += d[s + 2]; q++; } const l = Math.max(r, a, b) / q / 255, s = (0.62 + 0.38 * Math.sqrt(l)) * Math.exp(-dist * dist / 52), t = Math.max(1, Math.max(r, a, b) / q) / 235, g = 0.72 - 0.4 * l; this.glow[p] = Math.max(this.glow[p], s * (0.42 + 0.5 * Math.min(1, l * 1.6))); r = mix(r / q / t, ac[0], g); a = mix(a / q / t, ac[1], g); b = mix(b / q / t, ac[2], g); c[p * 3] = mix(c[p * 3], r, s); c[p * 3 + 1] = mix(c[p * 3 + 1], a, s); c[p * 3 + 2] = mix(c[p * 3 + 2], b, s); }
        this.paint(this.night); this.dirty = true;
      } catch (e) { this.dirty = true; }
    }
    home(k) { const [, x, y, w, h] = SHOTS[k]; return [x + w + 0.5 - this.n / 2, y + h + 0.5 - this.m / 2]; }
    frame(k) { const [, x, y, w, h] = SHOTS[k], W = this.W || 1440, H = this.H || 780; return { x: x + w / 2 - this.n / 2, z: y + h / 2 - this.m / 2, px: Math.min(W * (W > 860 ? 0.64 : 0.88) / w, H * 0.8 / h) }; }
    layout() { this.view = this.frame(this.i); }
    pick(k) { if (k === this.i) return; const h = this.home(k); this.i = k; this.from = { ...this.view }; this.fly = 0; if (this.still) { this.view = this.frame(k); this.b.x = h[0]; this.b.z = h[1]; this.dirty = true; return; } this.hop(h[0], h[1], 6, 26, () => this.ripple(h[0], h[1], 5)); if (this.onPick) this.onPick(k); }
    step(dt) {
      this.T += dt; this.tilt(dt, 1); const { cam, b, n, m, F } = this; let arc = 0;
      if (this.from) { this.fly = Math.min(1, this.fly + dt / 1.15); const e = this.fly < 0.5 ? 4 * this.fly ** 3 : 1 - (-2 * this.fly + 2) ** 3 / 2, to = this.frame(this.i); arc = Math.sin(this.fly * Math.PI); this.view = { x: mix(this.from.x, to.x, e), z: mix(this.from.z, to.z, e), px: mix(this.from.px, to.px, e) }; if (this.fly >= 1) this.from = null; }
      cam.x = this.view.x; cam.z = this.view.z; cam.y = 3; cam.px = this.view.px * (1 - 0.24 * arc); cam.pitch = 1.32 - 0.42 * arc - this.ty * 0.16; cam.yaw = this.tx * 0.2 - 0.1 * arc; this.R.camera(cam, this.W, this.H); this.heights(dt);
      if (!this.still) { const k = SHOTS[this.i], w = (this.T * 26) % 190 - 30, H = F.h; for (let j = k[2]; j < k[2] + k[4]; j++) for (let i = k[1]; i < k[1] + k[3]; i++) { const q = i - k[1] + (j - k[2]) * 0.6 - w; if (q > -9 && q < 9) H[j * n + i] += 1.2 * Math.exp(-q * q / 16); } }
      const G = F.H; for (let p = 0; p < n * m; p++) G[p * 4 + 3] = this.glow[p] * 0.95; this.spark.forEach(([x, y, f, g]) => { const p = y * n + x; if (F.C[p * 4 + 3]) return; F.C[p * 4] = g ? 40 : 255; F.C[p * 4 + 1] = g ? 200 : 236; F.C[p * 4 + 2] = g ? 125 : 200; G[p * 4 + 3] = 2.6 + 0.4 * Math.sin(this.T * 1.6 + f); }); this.fresh = true;
      if (!this.air(dt)) b.y += (this.top(b.x, b.z) + b.r - b.y) * Math.min(1, dt * 12 + (this.still ? 1 : 0));
    }
    tap(p) { const q = this.R.pick(this.cam, p[0], p[1], 3.4); if (!q) return; const x = q[0] + this.n / 2, y = q[1] + this.m / 2, k = SHOTS.findIndex((s) => x >= s[1] && y >= s[2] && x < s[1] + s[3] && y < s[2] + s[4]); if (k >= 0 && k !== this.i) this.pick(k); else this.ripple(q[0], q[1], 5); }
  }

  /* Process: the same plot of land at four moments. Survey, drawing, building site, city. */
  const LAND = [233, 238, 235], BOARD = [250, 252, 251];
  const noise = (() => { const r = random(5), g = Array.from({ length: 4096 }, () => r()), v = (x, y) => g[((x & 63) * 64 + (y & 63)) & 4095]; return (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = ramp(0, 1, x - i), b = ramp(0, 1, y - j); return mix(mix(v(i, j), v(i + 1, j), a), mix(v(i, j + 1), v(i + 1, j + 1), a), b); }; })();
  const land = (x, y) => { const f = 0.62 * noise(x * 0.052 + 3, y * 0.052 + 8) + 0.38 * noise(x * 0.12 + 20, y * 0.12), e = Math.min(1, Math.min(x + 6, 94 - x, y + 6, 70 - y) / 20); return Math.max(0, Math.floor((f * 1.5 - 0.42) * e * 11)); };
  const FLAGS = [[17, 17], [70, 12], [44, 33], [22, 50], [72, 48]];
  const ROOMS = [[0, 0, 88, 8], [3, 12, 44, 25], [51, 12, 34, 25], [3, 41, 25, 20], [31.5, 41, 25, 20], [60, 41, 25, 20]];
  const STEPS = [
    (P) => { P.fill(-8, -8, 96, 72, (x, y) => land(x, y) * 1.25, BOARD, (x, y) => land(x, y) > 0); P.fill(-8, -8, 96, 72, (x, y) => land(x, y) * 1.25, MINT, (x, y) => land(x, y) > 7);
      for (let k = 0; k < FLAGS.length; k++) { const a = FLAGS[k], b = FLAGS[(k + 1) % FLAGS.length]; for (let t = 0; t < 1; t += 0.055) { const x = mix(a[0], b[0], t), y = mix(a[1], b[1], t); P.disc(x, y, 0.75, land(x, y) * 1.25 + 0.7, GREEN); } } FLAGS.forEach(([x, y], k) => P.disc(x, y, 1.1, land(x, y) * 1.25 + 7, k === 2 ? GREEN : INK)); },
    (P) => { P.round(-3, -3, 94, 70, 2, 1, BOARD); ROOMS.forEach(([x, y, w, h], k) => { if (k === 2 || k > 2) P.line([[x + 1, y + 1], [x + w - 1, y + h - 1]], 0.9, 1.5, MINT).line([[x + w - 1, y + 1], [x + 1, y + h - 1]], 0.9, 1.5, MINT); P.line([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], 1.4, 3.4, INK); });
      P.rect(7, 17, 30, 1.2, 2, ASH).rect(7, 21, 24, 1.2, 2, ASH).rect(7, 25, 27, 1.2, 2, ASH).round(7, 29, 13, 5, 1.5, 3.4, GREEN).rect(4, 3.4, 9, 1.4, 2, ASH).rect(60, 3.4, 6, 1.4, 2, ASH).rect(69, 3.4, 6, 1.4, 2, ASH).rect(78, 3.4, 6, 1.4, 2, ASH); },
    (P) => { P.round(-3, -3, 94, 70, 2, 1, BOARD); ROOMS.forEach(([x, y, w, h]) => P.line([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], 1.4, 2.6, ASH)); P.rect(1, 1, 86, 6, 4.4, INK).rect(4, 3, 9, 2, 5.6, WHITE).round(74, 2.4, 11, 3.4, 1, 6, GREEN);
      P.rect(7, 16, 33, 4, 8, INK).rect(7, 22, 25, 4, 8, INK).round(7, 29.5, 14, 5.5, 1.5, 9, GREEN); P.rect(53, 14, 30, 21, 7, LEAF); mark(P, 68, 25.5, 19, 11, WHITE); P.disc(72.8, 20.6, 2.4, 13, WHITE);
      P.rect(5, 43, 21, 10, 9, INK).rect(5, 55, 15, 1.4, 4, ASH).rect(5, 58, 10, 1.4, 4, ASH); P.rect(33.5, 43, 21, 10, 5.4, MINT); for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) P.rect(62.5 + i * 4.6, 43.5 + j * 4.6, 1.2, 1.2, 10.5, ASH); },
    (P) => { const rnd = random(77); for (let y = -30; y < 94;) { const d = 5 + Math.floor(rnd() * 5); for (let x = -34; x < 122;) { const w = 5 + Math.floor(rnd() * 7), q = Math.hypot((x + w / 2 - 44) / 1.25, y + d / 2 - 32), t = rnd(), z = Math.max(0.6, (17 - q * 0.23) * (0.28 + 0.8 * rnd() * rnd()) + 1.5), c = t < 0.09 ? INK : t < 0.16 ? GREEN : t < 0.21 ? LEAF : t < 0.29 ? MINT : BOARD; P.rect(x, y, w - 1.4, d - 1.4, z, c); if (w > 6 && d > 5 && z > 5) P.rect(x + 1.4, y + 1.4, w - 4.2, d - 4.2, z + 2, c); x += w; } y += d; }
      P.round(33, 21, 22, 22, 3, 5, BOARD).round(36, 24, 16, 16, 2, 21, WHITE).round(38.5, 26.5, 11, 11, 2, 25, GREEN); }
  ];
  const WALKS = [FLAGS.map(([x, y]) => [x, y]), [[4, 32], [49, 9.9], [49, 38.9], [29.8, 50], [58, 50], [13.5, 31.5]], [[23, 18], [14, 32], [57, 31], [15, 48], [44, 48]], [[44, 32]]];
  class Process extends Table {
    constructor(R, el, still) {
      const u = 1.35, n = 168, m = 132; super(R, el, still, n, m); this.u = u; this.plans = STEPS.map((f) => { const P = new Plan(n, m, 0, LAND, u, Math.round((n - 88 * u) / 2), Math.round((m - 64 * u) / 2)); f(P); return P; });
      this.S = { bg: LAND.map((v) => v / 255), key: unit([-0.7, 0.5, -0.32]), soft: 0.1, sun: [0.68, 0.645, 0.61], sky: [0.32, 0.36, 0.375], glow: 0.35, line: 0.13, floor: [0.15, 0], base: -1, ball: [0, 0, 0, 3], world: [66, 50, 17, 0], edge: [0.05, 0.05, 0.1, 0.03] };
      this.i = still ? 3 : 0; this.leg = 0; this.wait = 0.5; this.turn = 0; this.vt = 0; this.lift = 4; this.reach = 60; this.pose = { pitch: 0.86, zoom: 1, y: 3 }; this.show(this.plans[this.i]); const s = this.spot(0); this.b = { x: s[0], z: s[1], y: s[2] + 4, r: 2.8 * u, hop: null };
    }
    spot(k) { const t = WALKS[this.i], q = t[k % t.length], P = this.plans[this.i]; return [q[0] * this.u + P.ox - this.n / 2, q[1] * this.u + P.oy - this.m / 2, P.at(q[0], q[1])]; }
    pick(i) { if (i === this.i) return; const o = [this.b.x + this.n / 2, this.b.z + this.m / 2]; this.i = i; this.leg = 0; this.wait = 0.8; this.show(this.plans[i], o); if (this.still) { const s = this.spot(0); Object.assign(this.b, { x: s[0], z: s[1], y: s[2] + this.b.r }); } }
    drag(dx) { this.vt += dx * 0.0009; }
    layout() { this.fitPx = Math.min(this.W / 170, this.H / 104); }
    step(dt) {
      this.T += dt; this.tilt(dt, 1); this.turn += this.vt; this.vt *= Math.exp(-4 * dt); this.turn *= Math.exp(-0.5 * dt); const { cam, b, pose } = this, k = this.still ? 1 : 1 - Math.exp(-2.2 * dt), to = [[0.8, 1.04, 4], [1.02, 0.95, 1], [0.84, 0.98, 4], [0.62, 1.12, 9]][this.i]; pose.pitch += (to[0] - pose.pitch) * k; pose.zoom += (to[1] - pose.zoom) * k; pose.y += (to[2] - pose.y) * k;
      cam.px = this.fitPx * pose.zoom; cam.y = pose.y; cam.z = 2; cam.yaw = 0.48 + 0.1 * Math.sin(this.T * 0.22) * (this.still ? 0 : 1) + this.tx * 0.45 + this.turn; cam.pitch = pose.pitch - this.ty * 0.2; this.R.camera(cam, this.W, this.H); this.heights(dt, 0.95); if (this.still) return;
      /* The site is still being worked on: posts and one half-built block move like pistons. */
      if (this.i === 2 && !this.next) { const { n, F, u } = this, P = this.plan; for (let y = 43; y < 54; y += 1 / u) for (let x = 33; x < 85; x += 1 / u) { const i = Math.floor(x * u + P.ox), j = Math.floor(y * u + P.oy), p = j * n + i, z = P.h[p]; if (z > 4 && (x > 60 || x < 55)) F.h[p] += Math.sin(this.T * 1.9 + Math.floor(x / 4.6) * 1.3 + Math.floor(y / 4.6) * 0.9) * (x > 60 ? 3.4 : 1.6); } }
      if (this.air(dt)) return; this.wait -= dt; if (this.wait <= 0) { const [x, z, y] = this.spot(++this.leg); this.wait = this.i === 3 ? 1.6 : 1.1; this.hop(x, z, y + b.r, undefined, () => this.ripple(x, z, this.i === 3 ? 3 : -2)); } else b.y += (this.top(b.x, b.z) + b.r - b.y) * Math.min(1, dt * 14);
    }
    tap(p) { const q = this.R.pick(this.cam, p[0], p[1], 5); if (!q || Math.abs(q[0]) > 66 || Math.abs(q[1]) > 50) return; this.wait = 2; this.hop(q[0], q[1], this.top(q[0], q[1]) + this.b.r, undefined, () => this.ripple(q[0], q[1], 4.4)); }
  }

  /* Contact: a cutting mat under a lamp. Whatever the visitor types is built out of it. */
  class Mat extends Table {
    constructor(R, el, still) {
      super(R, el, still, 260, 150); const G = [1, 98, 59], k = this.n * this.m; this.goal = new Float32Array(k); this.wait = new Float32Array(k); this.s = new Float32Array(k); this.plan = new Plan(this.n, this.m, 0, G); this.paint(this.plan); this.mat = G; this.lamp = [-44, 30, -20]; this.anchor = 0.5;
      this.S = { bg: [1 / 255, 84 / 255, 51 / 255], key: [0, 20, 0, 1], soft: 0.09, sun: [1.2, 1.155, 1.07], sky: [0.4, 0.44, 0.425], glow: 0.7, line: 0.2, rule: [0.4, 0.76, 0.58, 10], base: -1, fall: 0.00017, sheen: 0.02, ball: [0, 0, 0, 4.4], ballCol: [0.016, 0.42, 0.17] }; this.b = { x: 0, y: 4.4, z: 0, r: 4.4, hop: null }; this.word = null; this.span = 172; this.say('Your brand');
    }
    /* Builds the typed name. Long names break into two rows; the dot lands as the full stop. */
    say(text) {
      text = (text || '').trim() || 'Your brand'; if (text === this.word) return; const first = this.word === null; this.word = text; const { n, m, span } = this, P = new Plan(n, m, 0, this.mat), up = text.toUpperCase(), words = up.split(/\s+/); let rows = [up];
      const fits = span > 120 ? 11 : 6; if (up.length > fits && words.length > 1) { let best = 1, d = 1e9; for (let k = 1; k < words.length; k++) { const v = Math.abs(words.slice(0, k).join(' ').length - words.slice(k).join(' ').length); if (v < d) { d = v; best = k; } } rows = [words.slice(0, best).join(' '), words.slice(best).join(' ')]; }
      const h = span > 120 ? (rows.length > 1 ? 25 : 42) : rows.length > 1 ? 24 : 30, gap = 4, x0 = Math.round((n - span) / 2) - 4, y0 = Math.round((m - rows.length * h - (rows.length - 1) * gap) / 2); this.j0 = y0 - 14; this.j1 = y0 + rows.length * h + gap + 14; rows.forEach((r, k) => P.type(r, x0, y0 + k * (h + gap), span, h, 11, WHITE)); this.goal.set(P.h);
      let end = x0, base = y0 + h; for (let j = m - 1, hit = false; j >= 0 && !hit; j--) for (let i = 0; i < n; i++) if (P.h[j * n + i] > 0) { base = j; hit = true; break; } for (let j = base - 9; j <= base; j++) for (let i = n - 1; i >= 0; i--) if (P.h[j * n + i] > 0) { end = Math.max(end, i); break; }
      this.dot = [end + 7.6 - n / 2, base - 3.2 - m / 2]; for (let p = 0; p < n * m; p++) this.wait[p] = first ? 0 : this.T + Math.random() * 0.14 + (p % n) / n * 0.12;
      if (this.still || first) { Object.assign(this.b, { x: this.dot[0], z: this.dot[1], y: 4.4 }); this.dirty = true; } else { clearTimeout(this.late); this.late = setTimeout(() => this.hop(this.dot[0], this.dot[1], 4.4, 18, () => this.ripple(this.dot[0], this.dot[1], 5)), 240); }
    }
    layout() { const s = this.W > 860 ? 172 : 92; this.cam.px = this.W / (s * 1.235); if (s !== this.span) { const w = this.word; this.span = s; this.word = null; this.lo = this.hi = undefined; this.s.fill(0); this.F.h.fill(0); this.paint(this.plan); this.say(w); } }
    step(dt) {
      this.T += dt; this.tilt(dt, 1); const { cam, b, n, m, F, goal, s, v } = this, h = F.h, C = F.C, T = this.T, P = this.p && !this.still ? this.R.pick(cam, this.p[0], this.p[1], 4) : null; cam.pitch = 1.14 - this.ty * 0.14; cam.yaw = this.tx * 0.2; cam.y = 2; cam.x = 0; cam.z = (0.5 - this.anchor) * this.H / cam.px / Math.sin(cam.pitch); this.R.camera(cam, this.W, this.H);
      /* The lamp hangs over the cursor, or drifts on its own when nobody is there. */
      const to = P ? [clamp(P[0], -118, 118), clamp(P[1], -76, 76)] : [Math.sin(T * 0.42) * 80, Math.cos(T * 0.6) * 20 - 20], k = 1 - Math.exp(-(P ? 7 : 1.6) * dt); this.lamp[0] += (to[0] - this.lamp[0]) * k; this.lamp[2] += (to[1] - this.lamp[2]) * k; this.S.key = this.still ? [-58, 40, -36, 1] : [this.lamp[0], 30, this.lamp[2], 1]; this.rip = this.rip.filter((r) => (r.t += dt) < 2.4); const busy = this.rip.length > 0; this.lo = Math.min(this.lo ?? this.j0, this.j0); this.hi = Math.max(this.hi ?? this.j1, this.j1);
      for (let j = 0; j < m; j++) { const live = j >= this.lo && j < this.hi; if (!live) continue; const rim = Math.min(1, (j - this.lo) / 10, (this.hi - 1 - j) / 10); for (let i = 0; i < n; i++) { const p = j * n + i; if (live) { if (this.still) s[p] = goal[p]; else { const g = T >= this.wait[p] ? goal[p] : s[p] > 5.5 ? 11 : 0; v[p] += (g - s[p]) * 150 * dt; v[p] *= Math.exp(-15 * dt); s[p] += v[p] * dt; } }
        let e = 0; if (busy) { const x = i + 0.5 - n / 2, z = j + 0.5 - m / 2; for (let r = 0; r < this.rip.length; r++) { const w = this.rip[r], a = x - w.x, c = z - w.z, q = Math.sqrt(a * a + c * c) - w.t * 58; if (q < 11 && q > -18) e += w.amp * Math.exp(-w.t * 2 - q * q / 48); } } h[p] = Math.max(0, s[p] + e * rim);
        if (live) { const a = clamp((s[p] - 0.5) / 1.4, 0, 1), G = this.mat; C[p * 4] = mix(G[0], 252, a); C[p * 4 + 1] = mix(G[1], 253, a); C[p * 4 + 2] = mix(G[2], 251, a); } } }
      this.fresh = true; this.S.rows = [this.lo, this.hi]; if (!this.air(dt) && !this.still) b.y += (Math.max(0, this.top(b.x, b.z)) + b.r - b.y) * Math.min(1, dt * 14);
    }
    tap(p) { const q = this.R.pick(this.cam, p[0], p[1], 3); if (q) this.ripple(q[0], q[1], 5); }
  }

  NV.clamp = clamp;
  NV.scenes = { City, Shelf, Services, Work, Process, Mat };
  NV.kit = { Stage, random, ramp, unit };
  NV.plans = { Plan, SERVICES, STEPS, SHELVES, SHOTS, WHITE, LAND };
})(window.Novaryn);
