/* =============================================================================
   Novaryn: main.js
   Connects the page to the 3D stages: menu, pickers, books, contact card,
   scroll-driven process, and the loop that decides what gets drawn and how sharp.
   Load order: relief.js, scenes.js, town.js (home page only), main.js.
   ============================================================================= */
((NV) => {
  'use strict';

  const { Relief, clamp } = NV;
  const { City, Town, Shelf, Services, Work, Process, Mat } = NV.scenes;

  const WHATSAPP = 'https://wa.me/923207203369?text=';
  const NEEDS = ['a digital platform', 'a brand system', 'an online store', 'product and UX design'];
  const STAGES = { Hero: Town || City, Shelf, Services, Work, Process, Contact: Mat };
  const SECTIONS = ['services', 'work', 'process', 'contact'];

  /* Pickers. `every`: seconds between automatic changes until the visitor takes over. */
  const GROUPS = {
    shelf: { stage: 'Shelf', count: 3, every: 6.5 },
    svc: { stage: 'Services', count: 4, every: 6 },
    work: { stage: 'Work', count: 3, every: 7.5 },
    step: { stage: 'Process', count: 4 }
  };

  const el = {};
  document.querySelectorAll('[data-ref]').forEach((n) => { el[n.dataset.ref] = n; });
  const all = (s) => Array.from(document.querySelectorAll(s));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => reduce.matches;

  const state = { shelf: 0, svc: 0, work: 0, step: 0, brand: '', need: [false, false, false, false], book: [false, false], at: '' };
  let relief = null, stages = {}, shown = new Set(), io = null, raf = 0, last = 0, born = 0, frame = 0;
  let mouse = [0, 0];

  /* ===========================================================================
     State to page
     =========================================================================== */

  function show(group) {
    all(`[data-pick^="${group}:"]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pick === `${group}:${state[group]}`)));
    if (group === 'work') all('.nv-case').forEach((c) => c.classList.toggle('on', Number(c.dataset.case) === state.work));
    if (relief && !relief.ok) flat();
  }

  function pick(group, i, auto) {
    const g = GROUPS[group];
    if (!auto) g.used = true;
    if (stages[g.stage]) stages[g.stage].pick(i);
    if (state[group] !== i) { state[group] = i; show(group); }
  }

  function message() {
    const b = state.brand.trim(), w = NEEDS.filter((_, i) => state.need[i]);
    const list = w.length > 1 ? w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1] : w[0];
    return `Hi Novaryn, ${b ? `I’m with ${b} and ` : ''}I’d like to start a project.${list ? ` We need ${list}.` : ''}`;
  }

  function compose() {
    const text = message();
    all('[data-message]').forEach((n) => { n.textContent = text; });
    all('[data-wa]').forEach((n) => { n.href = WHATSAPP + encodeURIComponent(text); });
  }

  /* ===========================================================================
     Controls
     =========================================================================== */

  function controls() {
    const menu = document.querySelector('[data-menu]'), panel = document.getElementById('nv-mobile');
    const open = (o) => { menu.setAttribute('aria-expanded', String(o)); menu.setAttribute('aria-label', o ? 'Close menu' : 'Menu'); panel.classList.toggle('open', o); };
    if (menu && panel) {
      menu.addEventListener('click', () => open(menu.getAttribute('aria-expanded') !== 'true'));
      panel.addEventListener('click', (e) => { if (e.target.closest('a')) open(false); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') { open(false); menu.focus(); } });
    }

    all('[data-pick]').forEach((b) => {
      const [group, n] = b.dataset.pick.split(':'), i = Number(n);
      b.addEventListener('click', () => { pick(group, i); if (group === 'step') centre(b); });
      if (group === 'svc' || group === 'shelf') b.addEventListener('mouseenter', () => pick(group, i));
      if (group === 'svc') b.addEventListener('focus', () => pick(group, i));
    });
    all('.nv-case').forEach((c) => ['mouseenter', 'focusin'].forEach((t) => c.addEventListener(t, () => pick('work', Number(c.dataset.case)))));

    all('[data-book]').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.dataset.book), o = !state.book[i];
      state.book[i] = o; b.setAttribute('aria-pressed', String(o)); b.textContent = o ? 'Close the book' : 'Look inside';
      if (el['B' + i]) { el['B' + i].classList.toggle('open', o); if (still()) books(0); }
    }));

    const brand = document.getElementById('nv-brand');
    if (brand) brand.addEventListener('input', () => { state.brand = brand.value; compose(); if (stages.Contact) stages.Contact.say(brand.value); if (relief && !relief.ok) flat(); });
    all('[data-need]').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.dataset.need); state.need[i] = !state.need[i];
      b.setAttribute('aria-pressed', String(state.need[i])); compose();
      if (stages.Contact) stages.Contact.ripple((i - 1.5) * 30, 34, 4);
    }));
    window.addEventListener('pointermove', (e) => { mouse = [e.clientX, e.clientY]; }, { passive: true });
  }

  /* Line on the screen that decides which process step is current. */
  const aim = () => window.innerHeight * (window.innerWidth > 860 ? 0.5 : 0.68);
  const offset = (n) => { const r = n.getBoundingClientRect(); return r.top + r.height * 0.4 - aim(); };
  const centre = (n) => window.scrollBy({ top: offset(n), behavior: still() ? 'auto' : 'smooth' });

  /* Taps and sideways drags on a stage. Vertical swipes still scroll the page. */
  function input(name) {
    const c = el[name];
    if (c.dataset.live) return;
    c.dataset.live = 'true';
    const at = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    let d = null;
    const end = () => { d = null; const s = stages[name]; if (s && s.drop) s.drop(); };
    c.addEventListener('pointerdown', (e) => { d = { x: e.clientX, y: e.clientY, moved: 0, dx: 0 }; });
    window.addEventListener('pointermove', (e) => {
      const s = stages[name];
      if (!s || !shown.has(c)) return;
      const p = at(e);
      s.point(e.pointerType !== 'touch' && p[0] >= 0 && p[1] >= 0 && p[0] <= c.clientWidth && p[1] <= c.clientHeight ? p : null);
      if (d && e.pointerType === 'mouse' && !e.buttons) end(); /* the button was let go outside the window */
      if (!d) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      d.moved += Math.abs(dx) + Math.abs(dy); d.dx += dx; d.x = e.clientX; d.y = e.clientY;
      if (d.moved > 5 && s.drag) s.drag(dx, dy, p);
    }, { passive: true });
    window.addEventListener('pointerup', (e) => {
      const s = stages[name];
      if (d && s) {
        if (d.moved < 6) { if (s.tap) s.tap(at(e)); }
        else if (name === 'Work' && Math.abs(d.dx) > 50) pick('work', clamp(state.work - Math.sign(d.dx), 0, 2));
      }
      end();
    });
    window.addEventListener('pointercancel', end);
    document.documentElement.addEventListener('pointerleave', () => { if (stages[name]) stages[name].point(null); });
  }

  /* ===========================================================================
     Stages
     =========================================================================== */

  function make(name) {
    if (!el[name] || stages[name] || !relief.ok) return;
    let s = new STAGES[name](relief, el[name], still());
    /* No float render targets: the hero falls back to the plain white city. */
    if (s.mapOk === false) { STAGES.Hero = City; s = new City(relief, el[name], still()); }
    stages[name] = s;
    input(name);
    if (name === 'Services') s.pick(state.svc);
    if (name === 'Shelf') s.pick(state.shelf);
    if (name === 'Process') s.pick(state.step);
    if (name === 'Contact') s.say(state.brand);
    if (name === 'Work') { if (state.work) s.pick(state.work); s.onPick = (i) => pick('work', i); }
  }

  function start() {
    if (!relief) {
      relief = new Relief();
      if (relief.cv) {
        relief.cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stop(); });
        relief.cv.addEventListener('webglcontextrestored', () => { relief = null; start(); });
      }
    }
    shown = new Set();
    io = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) shown.add(e.target); else shown.delete(e.target);
      const s = Object.values(stages).find((q) => q.el === e.target);
      if (s) s.dirty = true;
    }), { rootMargin: '-72px 0px 0px 0px' }); /* a stage hidden behind the header is not drawn */
    [...Object.keys(STAGES), 'N0', 'B0', 'B1'].forEach((k) => { if (el[k]) io.observe(el[k]); });
    if (relief.ok) { relief.progs(true); relief.progs(false); make('Hero'); } else flat();
    last = born = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function stop() { cancelAnimationFrame(raf); if (io) io.disconnect(); stages = {}; }

  /* ===========================================================================
     Every frame
     =========================================================================== */

  /* How sharp to draw. The aim is 60 frames a second, so every second and a half it adds up the time lost to late frames.
     More than a twentieth, twice running: a step less sharp. If that doesn't help it goes back for good, because some
     screens simply run slower. After ten good seconds it climbs again in small steps, and stays below one that was too much. */
  let dpr = 0, cap = 2, since = 0, lost = 0, slow = 0, calm = 0, wait = 1, skip = 0, climbed = 0, trial = null, settled = false;
  function sharpness(now, raw) {
    const full = Math.min(2, window.devicePixelRatio || 1), top = Math.min(full, cap), low = 0.75 * Math.min(1, full);
    if (!dpr) dpr = Math.min(top, 1.5);
    if (raw > 1000 || now - born < 3000) { since = now; lost = 0; }
    else if ((lost += Math.max(0, raw - 20)) >= 0 && now - since > 1500) {
      const share = lost / (now - since); since = now; lost = 0; slow = share > 0.05 ? slow + 1 : 0; calm = share < 0.015 ? calm + 1 : 0;
      if (skip) { skip--; slow = 0; }
      else if (trial) { if (share > trial.share * 0.88) { dpr = trial.dpr; settled = true; } trial = null; slow = 0; }
      else if (slow > 1 && climbed) { dpr = cap = climbed; climbed = 0; skip = 1; }
      else if (slow > 1 && dpr > low && !settled) { trial = { dpr, share }; dpr = Math.max(low, dpr - 0.25); wait = 7; skip = 1; }
      else if (calm >= wait && dpr < top) { climbed = dpr; dpr = Math.min(top, dpr + full / 8); calm = 0; }
    }
    return Math.max(low, Math.min(dpr, top));
  }

  /* How much of the screen a stage covers. */
  const seen = (s) => { const r = s.el.getBoundingClientRect(); return r.width * Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 72)); };

  function tick(now) {
    raf = requestAnimationFrame(tick);
    const raw = now - last, dt = clamp(raw / 1000, 0, 0.05), quiet = still();
    last = now; frame++;

    const sharp = sharpness(now, raw);

    header();
    if (relief.ok) {
      /* Build a stage when it scrolls in, or one at a time once the opening has played. */
      const next = Object.keys(STAGES).find((k) => el[k] && !stages[k] && (shown.has(el[k]) || (now - born > 3200 && frame % 24 === 0)));
      if (next) make(next);
    }
    if (!quiet) Object.entries(GROUPS).forEach(([k, g]) => {
      if (!g.every || g.used || !el[g.stage] || !shown.has(el[g.stage])) return;
      g.clock = (g.clock || 0) + dt;
      if (g.clock > g.every) { g.clock = 0; pick(k, (state[k] + 1) % g.count, true); }
    });
    if (el.Process && shown.has(el.Process)) {
      let best = 0, d = Infinity;
      [0, 1, 2, 3].forEach((i) => { const q = Math.abs(offset(el['Step' + i])); if (q < d) { d = q; best = i; } });
      if (best !== state.step) pick('step', best, true);
    }
    const mat = stages.Contact;
    if (mat && shown.has(mat.el)) { const a = el.Slot.getBoundingClientRect(), b = mat.el.getBoundingClientRect(); if (b.height) mat.anchor = (a.top + a.height / 2 - b.top) / b.height; }

    /* The stage that fills most of the screen is drawn every frame. Another one peeking in gets every second frame:
       the one in which the city doesn't redraw its shadow map, so the work is spread evenly. */
    const live = Object.values(stages).filter((s) => shown.has(s.el) && (s.ready ? s.ready() : relief.ready(s.F.polar)) && s.fit(sharp)), main = live.reduce((a, s) => (a && seen(a) >= seen(s) ? a : s), null), busy = main && main.n !== undefined ? main.n % 2 === 0 : frame % 2;
    live.forEach((s) => {
      if (s.still) { if (s.dirty) { s.dirty = false; s.step(0, 0); s.draw(); } return; }
      s.owed = (s.owed || 0) + dt;
      if (s !== main && busy) return;
      /* Shade only the rows on screen, plus a margin for fast scrolling. */
      const r = s.el.getBoundingClientRect(), k = s.el.height / r.height;
      s.clip = [clamp(Math.floor((-140 - r.top) * k), 0, s.el.height), clamp(Math.ceil((window.innerHeight + 140 - r.top) * k), 0, s.el.height)];
      s.step(Math.min(0.05, s.owed), clamp(-r.top / s.H, -1, 1));
      s.owed = 0;
      s.draw();
    });
    if (!quiet) books(dt);
    count(now, quiet);
  }

  /* Header turns solid as the page scrolls; the menu marks the section being read. */
  function header() {
    if (el.Head) {
      const k = clamp(window.scrollY / 60, 0, 1), s = el.Head.style;
      s.background = `rgba(255,255,255,${0.92 * k})`;
      s.backdropFilter = s.webkitBackdropFilter = k > 0.05 ? `blur(${14 * k}px)` : 'none';
      s.boxShadow = `0 1px 0 rgba(10,10,10,${0.1 * k})`;
    }
    if (frame % 12) return;
    let at = '';
    SECTIONS.forEach((id) => { const n = document.getElementById(id); if (n && n.getBoundingClientRect().top < window.innerHeight * 0.45) at = id; });
    if (at === state.at) return;
    state.at = at;
    all('[data-nav]').forEach((a) => a.setAttribute('aria-current', String(a.dataset.nav === at)));
  }

  /* Books lean towards the cursor and slide aside to make room for an open cover. */
  const pose = [[30, 6, 0], [30, 6, 0]];
  function books(dt) {
    pose.forEach((b, i) => {
      const n = el['B' + i];
      if (!n || !shown.has(n)) return;
      const r = n.getBoundingClientRect(), o = state.book[i], quiet = still(), k = quiet ? 1 : 1 - Math.exp(-5 * dt);
      const x = quiet ? 0 : clamp((mouse[0] - r.left - r.width / 2) / window.innerWidth, -1, 1), y = quiet ? 0 : clamp((mouse[1] - r.top - r.height / 2) / 700, -1, 1);
      b[0] += ((o ? 8 : 30) + x * 16 - b[0]) * k; b[1] += (6 - y * 6 - b[1]) * k; b[2] += ((o ? 1 : 0) - b[2]) * k;
      n.firstElementChild.style.transform = `translateX(${(b[2] * 74).toFixed(1)}px) scale(${(1 - b[2] * 0.1).toFixed(3)}) rotateX(${b[1].toFixed(2)}deg) rotateY(${b[0].toFixed(2)}deg)`;
    });
  }

  let counted = false, from = 0;
  function count(now, quiet) {
    if (!counted && el.N0 && shown.has(el.N0)) { counted = true; if (!quiet) from = now; }
    if (!from) return;
    const t = Math.min(1, (now - from) / 1400), e = 1 - (1 - t) ** 4;
    [[40, '+', 0], [98.5, '%', 1], [6, '+', 0], [120, '+', 0]].forEach(([v, unit, dec], i) => { if (el['N' + i]) el['N' + i].textContent = (v * e).toFixed(dec) + unit; });
    if (t >= 1) from = 0;
  }

  /* ===========================================================================
     No WebGL 2: every stage gets a flat drawing of the same scene
     =========================================================================== */

  function flat() {
    const { Plan, SERVICES, STEPS, SHELVES, SHOTS, WHITE, LAND } = NV.plans;
    const get = (k) => { const c = el[k]; if (!c || !c.clientWidth) return null; c.width = c.clientWidth; c.height = c.clientHeight; const g = c.getContext('2d'); g.W = c.width; g.H = c.height; return g; };
    const ring = (g, x, y, r, w, colour, a, b) => { g.beginPath(); g.arc(x, y, r, a, b); g.lineWidth = w; g.strokeStyle = colour; g.lineCap = 'round'; g.stroke(); };
    const hero = get('Hero');
    if (hero) {
      const wide = hero.W > 860, x = wide ? hero.W * 0.715 : hero.W / 2, y = wide ? hero.H * 0.545 : hero.H - 230, k = wide ? hero.W / 1440 : hero.W / 560;
      for (let r = 74; r < 620; r += 46) ring(hero, x, y, r * k, 1, '#dfe4e1', 0, 7);
      ring(hero, x, y, 184 * k, 32 * k, '#1a1c1b', 0, Math.PI * 1.5);
      hero.beginPath(); hero.arc(x, y, 36 * k, 0, 7); hero.fillStyle = '#017346'; hero.fill();
    }
    const plan = (k, list, i, ground) => {
      const g = get(k); if (!g) return;
      const P = new Plan(96, 72, 0, ground, 1, 4, 4); list[i](P);
      const c = document.createElement('canvas'); c.width = 96; c.height = 72;
      const q = c.getContext('2d'), d = q.createImageData(96, 72);
      for (let p = 0; p < 96 * 72; p++) { d.data.set([P.c[p * 3], P.c[p * 3 + 1], P.c[p * 3 + 2], 255], p * 4); }
      q.putImageData(d, 0, 0);
      const s = Math.min(g.W / 100, g.H / 76); g.imageSmoothingEnabled = false; g.drawImage(c, (g.W - 96 * s) / 2, (g.H - 72 * s) / 2, 96 * s, 72 * s);
    };
    plan('Services', SERVICES, state.svc, WHITE); plan('Shelf', SHELVES, state.shelf, WHITE); plan('Process', STEPS, state.step, LAND);
    const mat = get('Contact');
    if (mat) {
      const a = el.Slot.getBoundingClientRect(), b = el.Contact.getBoundingClientRect(), t = (state.brand.trim() || 'Your brand').toUpperCase();
      mat.fillStyle = '#ffffff'; mat.textAlign = 'center'; mat.textBaseline = 'middle';
      mat.font = `800 ${Math.min(a.height * 0.5, mat.W * 1.15 / t.length)}px Archivo, sans-serif`; mat.fillText(t, mat.W / 2, a.top + a.height / 2 - b.top);
    }
    const work = get('Work');
    if (work) {
      const img = new Image();
      img.onload = () => { const k = Math.min(work.W * 0.8 / img.width, work.H * 0.86 / img.height); work.clearRect(0, 0, work.W, work.H); work.drawImage(img, (work.W - img.width * k) / 2, (work.H - img.height * k) / 2, img.width * k, img.height * k); };
      img.src = SHOTS[state.work][0];
    }
  }

  /* ===========================================================================
     Boot
     =========================================================================== */

  controls();
  ['shelf', 'svc', 'work', 'step'].forEach(show);
  start();
  reduce.addEventListener('change', () => { stop(); start(); });
  window.addEventListener('resize', () => { if (relief && !relief.ok) flat(); });
  /* The mat draws letters with Archivo, so rebuild them once the font is in. */
  if (document.fonts) document.fonts.load('800 40px Archivo').then(() => { const m = stages.Contact; if (m) { m.word = null; m.say(state.brand); } }).catch(() => {});
  /* The hero starts its city just past the headline, so it looks again when a font changes the width. */
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => { const h = stages.Hero; if (h) h.look = h.dirty = true; });
})(window.Novaryn);
