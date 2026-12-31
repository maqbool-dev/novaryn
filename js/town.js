/* =============================================================================
   Novaryn: town.js
   The home page hero: an architect's drawing that turns into a model city, lit like a real one.
     plan()      where every building, tree, road and person goes
     build()     meshes, shaders and render targets
     measure()   where the text is, so the ink stays faint behind it and the city starts past it
     breathe()   how far each building has risen off the drawing
     step()      the dot, the sun, the cursor and the camera
     draw()      height map from above, then the city, then the lens
   Exposes Novaryn.scenes.Town. If it can't run, main.js uses scenes.City instead.
   ============================================================================= */
((NV) => {
  'use strict';
  const { Stage, random, ramp, unit } = NV.kit, { clamp } = NV;

  /* The hero city as a real architect's model: curved buildings in plaster and basswood, moss trees,
     a canal, small cars and people, sunlight with soft shadows and light bouncing between walls.
     Everything is instanced; a small map of heights and colours seen from above feeds the lighting. */
  const TOWN_COMMON_SRC = `#version 300 es
  precision highp float; precision highp int; precision highp sampler2D;
  INVARIANT
  const float TAU = 6.28318530718;
  uniform float uT, uGrow, uPress; uniform float uRot[8], uRotM[8]; uniform vec4 uCur, uBall; uniform vec4 uEv[6]; uniform int uN;
  float hash(vec2 p) { uvec2 q = uvec2(ivec2(floor(p + .5))) * uvec2(1597334673u, 3812015801u); return float(((q.x ^ q.y) * 1597334673u) >> 8) / 16777215.; }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { return noise(p) * .55 + noise(p * 2.1 + 7.) * .3 + noise(p * 4.3 + 19.) * .15; }
  /* How far the ground is pushed up at p: a hill under the cursor and a ring that runs out from each landing. */
  float lift(vec2 p) { vec2 d = p - uCur.xy; float h = uCur.z * exp(-dot(d, d) / uCur.w); for (int i = 0; i < 6; i++) { if (i >= uN) break; vec4 e = uEv[i]; float q = length(p - e.xy) - e.z * 24.; h += e.w * exp(-e.z * 1.7 - q * q / (q > 0. ? 7. : 26.)); } return h; }
  /* Greenery: always around the middle, and spreading from wherever the dot has landed. */
  float bloom(vec2 p) { float g = 0.; for (int i = 0; i < 6; i++) { if (i >= uN) break; vec4 e = uEv[i]; float r = length(p - e.xy); g = max(g, smoothstep(0., 1., (e.z * 13. - r) / 4.) * smoothstep(17., 8., r + 3. * noise(p * .5)) * (1. - smoothstep(10., 14., e.z + noise(p) * 2.))); } return g; }
  float press(vec2 p) { vec2 d = p - uBall.xz; return 1. - uPress * .94 * exp(-dot(d, d) / 24.); }
  float rise(float r) { return smoothstep(0., .5, uGrow * 1.55 - r * .0135); }
  uniform vec4 uEdge, uLens, uGuard[6]; uniform vec2 uView; uniform float uDense;
  /* 0 behind words, 1 clear of them: nothing gets built where someone is reading. */
  float hush(vec2 s) { float a = 1.; for (int i = 0; i < 4; i++) { vec4 g = uGuard[i]; vec2 d = max(max(g.xy - s, s - g.zw) * uView / uDense - vec2(0., 14.), 0.); a = min(a, smoothstep(4., 38., length(d))); } return a; }
  /* 0: still an ink drawing on paper, 1: built. True past the edge, under the cursor, and wherever the dot has landed. */
  float built(vec2 s, vec2 p, float j) { float k = max(uLens.z * (1. - smoothstep(uLens.w * .5, uLens.w, length(p - uLens.xy) + j * 60.)), smoothstep(.12, .5, bloom(p))); if (k > 0.) k *= hush(s); return max(k, smoothstep(uEdge.x, uEdge.y, dot(s, uEdge.zw) + j)) * rise(length(p)); }
  `;
  const TOWN_COMMON = TOWN_COMMON_SRC.replace('INVARIANT\n', ''), TOWN_COMMON_V = TOWN_COMMON_SRC.replace('INVARIANT', 'invariant gl_Position;');
  const TOWN_FLAT_FS = `#version 300 es\nprecision highp float; out vec4 o; void main() { o = vec4(1.); }`;
  const TOWN_LIGHT = `
  uniform sampler2D uHm; uniform float uE, uTexel, uMaxH, uPx; uniform vec3 uSunDir, uSunCol, uSkyCol, uCam;
  vec2 huv(vec2 p) { return p / (2. * uE) + .5; }
  /* Sun shadow: a cone traced through the height map, so edges soften with distance like a real lamp or sun. */
  float sunlit(vec3 P, vec3 N) {
    float occ = 1., t = .16; vec3 Q = P + N * .1;
    for (int i = 0; i < 18; i++) { vec3 q = Q + uSunDir * t; if (q.y > uMaxH || max(abs(q.x), abs(q.z)) > uE - .4) break; float w = t * .06 + .07, h = textureLod(uHm, huv(q.xz), log2(max(w * 1.7 / uTexel, 1.))).r; occ = min(occ, clamp((q.y - h) / w * .5 + .5, 0., 1.)); if (occ < .01) break; t += max(.16, t * .20); }
    vec3 c = uBall.xyz - Q; float b = dot(c, uSunDir); if (b > 0.) { float d = length(c - uSunDir * b); occ = min(occ, smoothstep(uBall.w * (.86 - b * .012), uBall.w * (1.04 + b * .03), d)); }
    return occ * occ * (3. - 2. * occ);
  }
  /* Open sky around a point, and the colour of whatever blocks it. */
  float skylight(vec3 P, vec3 N, out vec3 bounce) {
    float vis = 0., ws = 0.; bounce = vec3(0.); vec3 Q = P + N * .12; float flatN = step(.6, N.y);
    for (int i = 0; i < 8; i++) { float a = (float(i) + .5) * TAU / 8.; vec2 d = vec2(cos(a), sin(a)); float w = mix(max(dot(normalize(N.xz + 1e-4), d), 0.), 1., flatN); if (w < .05) continue; float hor = 0.; vec3 c = vec3(0.);
      for (int j = 0; j < 2; j++) { float s = j == 0 ? .62 : 2.9; vec4 h = textureLod(uHm, huv(Q.xz + d * s), j == 0 ? .5 : 2.5); float g = (h.r - Q.y) / s; if (g > hor) { hor = g; c = h.gba; } }
      float sn = hor / sqrt(1. + hor * hor); vis += w * (1. - sn); bounce += w * sn * c; ws += w; }
    vec3 b = uBall.xyz - Q; float bd = dot(b, b); float bo = clamp(dot(N, b / sqrt(bd)), 0., 1.) * uBall.w * uBall.w / bd; bounce = bounce / ws + bo * vec3(.02, .16, .07); return vis / ws * (1. - .8 * clamp(bo, 0., 1.));
  }
  float cloud(vec2 p) { return mix(.74, 1., smoothstep(.36, .62, fbm(p * .022 + vec2(uT * .035, uT * .02)))); }
  vec3 film(vec3 c) { c = c * (c * 2.51 + .03) / (c * (c * 2.43 + .59) + .14); return pow(clamp(c * .985, 0., 1.), vec3(1. / 2.2)); }
  vec3 lit(vec3 P, vec3 N, vec3 alb, float k) {
    vec3 b; float s = skylight(P, N, b), nl = max(dot(N, uSunDir), 0.);
    return alb * (uSunCol * nl * k * cloud(P.xz) + uSkyCol * s * (.55 + .45 * N.y) + b * .62);
  }
  /* ---- the drawing: ink lines and light washes on white paper ---- */
  uniform float uQuiet[6];
  vec2 scr() { return vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uView; }
  /* Ink steps back behind the headline, the text and the menu so they stay easy to read. */
  float inkAt(vec2 s) { float a = 1.; for (int i = 0; i < 6; i++) { vec4 g = uGuard[i]; vec2 d = max(max(g.xy - s, s - g.zw), 0.) * uView / uDense; a = min(a, mix(uQuiet[i], 1., smoothstep(0., 130., length(d)))); } return a; }
  float stroke(float d, float w, float px) { return 1. - smoothstep(w - px * .5, w + px * .7, d); }
  const vec3 PEN = vec3(.27, .36, .325);
  vec3 sheet(vec3 c, float ink, float a, float shade) { return mix(vec3(1.), mix(c, PEN, ink), a) * mix(vec3(.735, .775, .775), vec3(1.), shade); }
  /* Grain is never drawn finer than the screen can show (cells per unit, at least 2.4 pixels each). Finer grain sparkles as soon as the city moves. */
  float fine(float f) { return min(f, uPx / 2.4); }
  /* A dark line where l is 0, w wide and k strong. Lines thinner than a pixel get wider and fainter instead of breaking up into dots. f: how fast l changes, per unit. */
  float groove(float l, float w, float k, float f) { float q = max(w, f * 1.1 / uPx); return 1. - k * w / q * (1. - smoothstep(0., q, l)); }
  vec3 wood(vec2 p, float seed) { float g = noise(vec2(p.x * .22 + seed * 31., p.y * 2.6 + seed * 9.)), f = noise(vec2(p.x * .9, p.y * fine(17.)) + seed * 50.); vec3 a = mix(vec3(.52, .40, .275), vec3(.68, .565, .425), g * .8 + .2 * f); return (seed < .14 ? a * vec3(.46, .40, .35) : seed < .42 ? a * vec3(.88, .83, .76) : a) * (.88 + .18 * f); }
  vec3 plaster(vec2 p, float seed) { return mix(vec3(.70, .685, .655), vec3(.78, .77, .75), seed) * (.95 + .07 * noise(p * fine(7.))); }
  vec3 ink(vec2 p, float seed) { return vec3(.040, .040, .038) * (.7 + .7 * noise(vec2(p.x * .5, p.y * fine(9.)) + seed * 40.)); }
  vec3 grass(vec2 p) { float n = fbm(p * 1.7), m = noise(p * fine(11.)); return mix(vec3(.070, .135, .045), vec3(.185, .27, .085), n) * (.72 + .5 * m); }
  `;
  /* ---- buildings and everything else made of curved blocks ---- */
  const TOWN_BLOCK_VS = (map) => TOWN_COMMON_V + `
  layout(location=0) in vec3 aP; layout(location=1) in float aF; layout(location=2) in vec4 aA; layout(location=3) in vec4 aB; layout(location=4) in vec4 aC; layout(location=6) in vec4 aL; layout(location=7) in vec4 aM;
  uniform mat4 uVP; out vec3 vP, vN, vM; out vec4 vS; flat out vec4 vC; flat out vec4 vD; flat out float vF; out float vB; flat out float vK;
  void main() {
    float rot = uRot[int(aB.w)], r = mix(aA.x, aA.y, aP.x), a = mix(aA.z, aA.w, aP.z) + rot; vec2 e = vec2(cos(a), sin(a));
    float up = aL.x * aL.w, sc = aL.y * aL.w, g = aL.z, tri = 1. - abs(2. * aP.x - 1.), top = aB.x + aB.z * tri, sit = .05 + .03 * step(.01, aB.y) + .004 * aC.w, y = up + (aB.y + aP.y * top) * sc + sit, ym = aM.x * aM.w + (aB.y + aP.y * top) * aM.y * aM.w + sit, am = a - rot + uRotM[int(aB.w)]; if (aP.y < .5 && aB.y == 0.) y = ym = -1.;
    vM = vec3(cos(am) * r, ym, sin(am) * r);
    vK = aL.w; vB = g; vP = vec3(e.x * r, y, e.y * r); float w = (aA.y - aA.x) * .5, s = aB.z / w;
    vN = aF < .5 ? normalize(vec3(-e.x * s, 1., -e.y * s)) : aF < 1.5 ? normalize(vec3(e.x * s, 1., e.y * s)) : aF < 2.5 ? vec3(e.x, 0., e.y) : aF < 3.5 ? vec3(-e.x, 0., -e.y) : aF < 4.5 ? vec3(e.y, 0., -e.x) : vec3(-e.y, 0., e.x);
    float arc = (aA.w - aA.z) * r; vS = vec4(aF < 1.5 ? vec2(aP.z * arc, (aP.x - .5) * 2. * w) : aF < 3.5 ? vec2(aP.z * arc, (y - up) / max(sc, .05)) : vec2(aP.x * 2. * w, (y - up) / max(sc, .05)), aP.x, aP.z); vC = aC; vD = vec4(aB.x, aB.y, 2. * w, (aA.w - aA.z) * (aA.x + aA.y) * .5); vF = aF; gl_Position = uVP * vec4(vP, 1.);
  }`;
  const TOWN_BLOCK_FS = (map) => TOWN_COMMON + TOWN_LIGHT + `
  in vec3 vP, vN, vM; in vec4 vS; flat in vec4 vC; flat in vec4 vD; flat in float vF; in float vB; flat in float vK; out vec4 o;
  vec3 stuff(float m, vec2 p, float seed) { return m < .5 ? plaster(p, seed) : m < 1.5 ? wood(p, seed) : m < 2.5 ? ink(p, seed) : m < 3.5 ? grass(vP.xz) : vec3(.10, .13, .14); }
  void main() {
    bool roof = vF < 1.5; vec3 N = normalize(vN); float seed = vC.z; vec3 alb = stuff(roof ? vC.y : vC.x, vS.xy, seed);
    ${map ? 'if (roof) alb = mix(alb, grass(vP.xz), vB * step(vC.w, 1.5) * .9); o = vec4(vP.y, alb * .8);' : `
    float glow = 0., gloss = 0., real = smoothstep(.10, .45, vK), S = dot(N, uSunDir) > 0. ? sunlit(vM, N) : 0.; vec3 paper = vec3(1.);
    if (real < 1.) {
      vec2 s = scr(); float a = inkAt(s), px = max(length(fwidth(vP.xz)) * .75, 1e-3), sh = roof ? S : .5; vec3 wash = vC.w > 2.5 && vC.w < 3.5 || vC.y > 2.5 ? vec3(.80, .90, .755) : vC.y > 1.5 ? vec3(.74, .77, .76) : vC.y > .5 ? mix(vec3(.945, .905, .845), vec3(.975, .95, .905), seed) : vec3(.985, .985, .975);
      vec2 e = vec2((.5 - abs(vS.z - .5)) * vD.z, (.5 - abs(vS.w - .5)) * vD.w); vec2 ra = normalize(vP.xz + 1e-4), ta = vec2(-ra.y, ra.x); float away = max(e.x < e.y ? -dot(ra * sign(vS.z - .5), uSunDir.xz) : -dot(ta * sign(vS.w - .5), uSunDir.xz), 0.);
      float ink = stroke(min(e.x, e.y), .05 + .17 * smoothstep(.2, .7, away) * step(vD.y, .01), px); if (vC.w > .5 && vC.w < 1.5) ink = max(ink, .75 * stroke(abs(vS.z - .5) * vD.z, .035, px)); else if (vC.w < .5 && vD.z > 1.6) ink = max(ink, .4 * stroke(abs(min(e.x, e.y) - .34), .03, px)); if (vC.w > 1.5 && vC.w < 2.5) ink *= .6;
      paper = roof ? sheet(wash, ink * .85, a, sh) : sheet(vec3(.93), .25, a, .6); if (real <= 0.) { o = vec4(paper, 1.); return; }
    }
    if (roof) {
      if (vC.y < 1.5 && vC.w < 1.5) alb = mix(alb, grass(vP.xz), smoothstep(.25, .75, vB + (noise(vP.xz * 3.) - .5) * .5));
      vec2 e = vec2((.5 - abs(vS.z - .5)) * vD.z, (.5 - abs(vS.w - .5)) * vD.w); float d = min(e.x, e.y);
      if (vC.w < .5 && vD.z > 1.) { float e1 = max(.02, .6 / uPx), rim = smoothstep(.19 + e1, .19 - e1, d); alb = mix(alb, stuff(vC.x, vS.xy, seed) * 1.04, rim); float in1 = smoothstep(.22 - e1, .22 + e1, d) * smoothstep(.62, .24, d); alb *= 1. - .42 * in1; }
      if (vC.w > .5 && vC.w < 1.5) { alb *= groove(abs(fract(vS.y * 2.6) - .5), .12, .18, 2.6); }
      if (vC.w > 3.5) { alb *= groove(1. - abs(fract(vS.x * 1.15) - .5) * 2., .2, .45, 2.3); }
    } else {
      float y = vS.y, x = vS.x, len = vF < 3.5 ? vD.w : vD.z;
      if (vC.w < 3.5 && y > .1 && vD.x > 1.1) {
        float fh = .98, n = max(1., floor(len / .78)), u = fract(x / len * n), fy = (y - .12) / fh, v = fract(fy), px = fwidth(x / len * n), py = fwidth(fy); bool in0 = fy < floor((vD.x - .25) / fh);
        float win = smoothstep(.24 - px, .24 + px, u) * smoothstep(.76 + px, .76 - px, u) * smoothstep(.22 - py, .22 + py, v) * smoothstep(.80 + py, .80 - py, v) * (in0 ? 1. : 0.) * clamp(1.6 - max(px, py) * 1.6, .35, 1.);
        float sh = smoothstep(.80, .58, v); float id = hash(vec2(floor(x / len * n), floor(fy)) + seed * 91. + vF * 7.);
        vec3 gl = mix(vec3(.035, .045, .05), vec3(.13, .17, .19), sh * (.4 + .6 * id)); alb = mix(alb, gl, win); gloss = win; glow = win * step(.90, id) * .55; float band = smoothstep(.06, .0, abs(v - .06)); alb *= 1. - .10 * band;
      }
      if (vC.w > 3.5) { alb *= groove(abs(fract(vS.x * 2.3) - .5) * 2., .3, .4, 4.6); }
    }
    vec3 c = lit(vM, N, alb, S); if (gloss > 0.) { vec3 V = normalize(uCam - vP), R = reflect(-V, N); c += gloss * uSkyCol * .16 * pow(1. - max(dot(N, V), 0.), 2.) * smoothstep(-.1, .5, R.y); } c += glow * vec3(1., .72, .38);
    o = vec4(mix(paper, film(c), real), 1.);`}
  }`;
  /* ---- ground: plaza paving, ring roads, canal, card base ---- */
  const TOWN_GROUND_VS = TOWN_COMMON + `
  layout(location=0) in vec3 aP; uniform mat4 uVP; out vec3 vP; void main() { vP = vec3(aP.x, 0., aP.z) * 400.; gl_Position = uVP * vec4(vP, 1.); }`;
  const TOWN_GROUND_FS = (map) => TOWN_COMMON + TOWN_LIGHT + `
  in vec3 vP; uniform vec4 uRoads[4]; uniform vec2 uCanal; uniform vec3 uPad; out vec4 o;
  void main() {
    float tc = cos(uRot[7]), ts = sin(uRot[7]); vec2 p = vec2(tc * vP.x + ts * vP.z, tc * vP.z - ts * vP.x); float r = length(p), a = atan(p.y, p.x), px = fwidth(r), g = bloom(vP.xz); vec3 alb = mix(vec3(.70, .675, .63), vec3(.76, .74, .70), fbm(p * .9)) * (.97 + .05 * noise(p * fine(14.))); float water = 0.;
    if (r < 9.2) { float ring = abs(fract(r / 1.15) - .5) * 2.3, n = floor(r / 1.15), k = max(6., floor((n + .5) * 1.15 * TAU / 1.9)), rad = abs(fract((a + n * .37) / TAU * k) - .5) * TAU / k * r * 2.; float j = max(smoothstep(.07 + px, .07, 1.15 - ring), smoothstep(.09 + px, .09, rad)); alb = mix(vec3(.74, .72, .675), vec3(.80, .785, .75), hash(vec2(n, floor((a + n * .37) / TAU * k)))) * (1. - .28 * j); }
    if (r > 21.4 && r < 26.3) { float st = abs(fract(r / .98) - .5) * 1.96, k = floor(23.8 * TAU / 1.5), rad = abs(fract(a / TAU * k + floor(r / .98) * .5) - .5) * TAU / k * r * 2.; alb = mix(vec3(.62, .605, .565), vec3(.70, .69, .655), hash(vec2(floor(r / .98), floor(a / TAU * k + floor(r / .98) * .5)))) * (1. - .2 * max(smoothstep(.06 + px, .06, .98 - st), smoothstep(.07 + px, .07, rad))); }
    { float d = length(vP.xz - uPad.xy), w = fwidth(d); if (d < 3.3) { float ring = abs(fract(d / .82) - .5) * 1.64; alb = mix(vec3(.40, .52, .43), vec3(.70, .70, .66), step(1., mod(floor(d / .82), 2.))) * (1. - .22 * smoothstep(.06 + w, .06, .82 - ring)); } }
    for (int i = 0; i < 4; i++) { vec4 q = uRoads[i]; if (r > q.x && r < q.y) { alb = vec3(.36, .355, .345) * (.92 + .14 * noise(p * fine(9.))); float mid = abs(r - (q.x + q.y) * .5), da = fract(a / TAU * floor(q.x * TAU / 2.2)); alb = mix(alb, vec3(.82), smoothstep(.06 + px, .06, mid) * step(da, .5) * .8); float kerb = min(r - q.x, q.y - r); alb = mix(alb, vec3(.74, .72, .68), smoothstep(.2 + px, .2, kerb)); } }
    if (r > uCanal.x && r < uCanal.y) { float e = min(r - uCanal.x, uCanal.y - r); water = smoothstep(.16, .2, e); alb = mix(vec3(.74, .72, .68), vec3(.035, .10, .085), water); }
    if (water < .5) alb = mix(alb, grass(p), smoothstep(.35, .8, g + (noise(p * 2.4) - .5) * .5) * (r < 9.2 ? .0 : .85));
    if (r > 78.) alb = mix(alb, grass(p) * 1.5, .75 * smoothstep(78., 82., r));
    ${map ? 'o = vec4(water > .5 ? -.3 : 0., alb * .8);' : `
    vec3 N = vec3(0., 1., 0.); vec3 c; vec2 s0 = scr(); float S = textureLod(uHm, huv(vP.xz + uSunDir.xz * 7.), 6.).r < .004 && textureLod(uHm, huv(vP.xz), 5.).r < .004 && distance(vP.xz, uBall.xz) > 24. ? 1. : sunlit(vP + vec3(0., .02, 0.), N); float real = smoothstep(.25, .75, built(s0, vP.xz, (fbm(vP.xz * .16) - .5) * .16)); vec3 paper = vec3(1.);
    if (real < 1.) {
      float a0 = inkAt(s0), ink = 0., px = max(length(fwidth(p)) * .75, 1e-3); vec3 wash = vec3(1.);
      for (int i = 0; i < 4; i++) { vec4 q = uRoads[i]; if (r > q.x - .3 && r < q.y + .3) { ink = max(ink, stroke(min(abs(r - q.x), abs(r - q.y)), .045, px) * .9); ink = max(ink, stroke(abs(r - (q.x + q.y) * .5), .035, px) * step(fract(a / TAU * floor(q.x * TAU / 2.2)), .5) * .6); } }
      if (r < 9.2) { float n = floor(r / 1.15); ink = max(ink, .5 * stroke(abs(fract(r / 1.15 + .5) - .5) * 1.15, .03, px)); float k = max(6., floor((n + .5) * 1.15 * TAU / 1.9)); ink = max(ink, .4 * stroke(abs(fract((a + n * .37) / TAU * k + .5) - .5) * TAU / k * r, .03, px)); }
      if (r > uCanal.x && r < uCanal.y) { wash = vec3(.80, .895, .88); ink = max(ink, .35 * stroke(abs(fract(r * 1.6 + .12 * sin(a * 90. + uT)) - .5) / 1.6, .02, px)); } ink = max(ink, stroke(min(abs(r - uCanal.x), abs(r - uCanal.y)), .05, px));
      float open = smoothstep(77., 80., r); if (open > 0.) {
        float hgt = (fbm(p * .021 + 11.) * 1.15 + .22 * noise(p * .075)) * 15., f = max(fwidth(hgt), 1e-4), l = abs(fract(hgt + .5) - .5) / f, major = step(mod(floor(hgt + .5), 5.), .5); ink = max(ink, open * mix(.40, .62, major) * (1. - smoothstep(major * .15 + .2, major * .3 + 1.1, l)) * smoothstep(.004, .016, f * uDense * 8.5 / uPx));
        float woods = smoothstep(.50, .74, fbm(p * .05 + 40.)) * open; wash = mix(wash, vec3(.89, .945, .86), woods);
      }
      /* the setting-out lines every plan starts from: centre lines and a graduated circle */
      float deg = a / TAU * 360., arm = abs(fract(deg / 30. + .5) - .5) * 30. / 360. * TAU * r; ink = max(ink, .5 * stroke(arm, .02, px) * step(29.5, r) * step(fract(r / 3.4), .72)); float tick = abs(fract(deg + .5) - .5) / 360. * TAU * r, five = step(abs(mod(deg + .5, 5.) - .5), .5); ink = max(ink, .65 * max(stroke(abs(r - 84.), .035, px), stroke(tick, .025, px) * step(84., r) * step(r, 84.7 + five * .9)));
      paper = sheet(wash, ink * .8, a0, S); if (real <= 0.) { o = vec4(paper, 1.); return; }
    }
    vec3 b; float sk = skylight(vP, N, b); if (water > .5) { vec2 q = p * 1.5; float t = uT * .7; vec2 w = vec2(noise(q * 1.7 + t) - noise(q * 1.7 - t * .8 + 9.), noise(q * 1.9 - t + 4.) - noise(q * 1.9 + t * .9 + 13.)); N = normalize(vec3(w.x * .16, 1., w.y * .16)); vec3 V = normalize(uCam - vP), R = reflect(-V, N); float f = .03 + .97 * pow(1. - max(dot(N, V), 0.), 5.); 
      c = alb * (uSunCol * S * .8 + uSkyCol * sk) + uSkyCol * (.17 + f) * sk * .52 + uSunCol * pow(max(dot(R, uSunDir), 0.), 160.) * S * 1.6; }
    else c = alb * (uSunCol * uSunDir.y * S * cloud(vP.xz) + uSkyCol * sk + b * .62);
    o = vec4(mix(paper, film(c), real), 1.);`}
  }`;
  /* ---- trees and hedges: little clumps of dyed moss ---- */
  const TOWN_TREE_VS = TOWN_COMMON_V + `
  layout(location=0) in vec3 aP; layout(location=2) in vec4 aA; layout(location=3) in vec4 aB; layout(location=6) in vec4 aL; layout(location=7) in vec4 aM; uniform mat4 uVP; out vec3 vP, vN, vO, vM; flat out vec2 vC; out float vL; flat out float vK; out vec2 vR; flat out float vZ;
  void main() {
    float a = aA.y + uRot[int(aA.w)], s = aA.z, up = aL.x * aL.w, sc = aL.y, g = aL.z; vK = aL.w; vR = aP.xz; vec2 e = vec2(cos(a), sin(a)) * aA.x;
    if (aB.z > .5) { float k = clamp(g * 1.35 - aB.x * .35, 0., 1.); s *= k * (1. + .55 * sin(k * 3.14159) * (1. - k)); } s *= smoothstep(0., .6, sc) * mix(.86, 1., vK); vZ = s;
    vec3 q = aP; float n = noise(aP.xy * 2.3 + aB.x * 40.) + noise(aP.yz * 2.7 + aB.x * 17.) - 1.; q *= 1. + n * .34; q.y *= aB.w; vO = aP * 2. + aB.x * 30.; vN = normalize(aP + vec3(n * .3)); float h = (q.y + aB.w * .92) * s * max(vK, .03) + .1; vL = clamp(q.y * .5 + .55, 0., 1.);
    vec2 sw = vec2(sin(uT * 1.3 + e.x * .4), cos(uT * 1.1 + e.y * .4)) * .05 * h; vP = vec3(e.x + q.x * s + sw.x, up + aB.y * sc * vK + h, e.y + q.z * s + sw.y); vC = aB.xz; gl_Position = uVP * vec4(vP, 1.);
    float am = aA.y + uRotM[int(aA.w)]; vM = vP + vec3(cos(am) * aA.x - e.x, aM.x * aM.w + aB.y * aM.y * aM.w - up - aB.y * sc * vK, sin(am) * aA.x - e.y);
  }`;
  const TOWN_TREE_FS = (map) => TOWN_COMMON + TOWN_LIGHT + `
  in vec3 vP, vN, vO, vM; flat in vec2 vC; in float vL; flat in float vK; in vec2 vR; flat in float vZ; out vec4 o;
  void main() {
    float leaf = vZ * uPx / (2. * 2.4), s = vC.x, n = noise(vO.xy * min(2.4, leaf)) * .6 + noise(vO.yz * min(5., leaf)) * .4; vec3 alb = mix(mix(vec3(.045, .105, .045), vec3(.10, .185, .07), s), vec3(.24, .33, .12), n * n) * (.75 + .5 * n);
    ${map ? 'o = vec4(vP.y, alb);' : `float real = smoothstep(.10, .45, vK); vec3 paper = vec3(1.); if (real < 1.) { float d = length(vR), px = fwidth(d); paper = sheet(mix(vec3(.80, .90, .74), vec3(.88, .94, .82), s), max(stroke(1. - d, .10, px), stroke(d, .10, px) * .7) * .8, inkAt(scr()), 1.); if (real <= 0.) { o = vec4(paper, 1.); return; } }
    vec3 N = normalize(vN + (vec3(noise(vO.xy * min(6., leaf)), noise(vO.yz * min(6., leaf)), noise(vO.zx * min(6., leaf))) - .5) * 1.1); vec3 b; float k = skylight(vM, vec3(0., 1., 0.), b), nl = clamp((dot(N, uSunDir) + .35) / 1.35, 0., 1.), sh = sunlit(vM + vec3(0., .25, 0.), N);
    o = vec4(mix(paper, film(alb * (uSunCol * nl * mix(.25, 1., sh) * 1.25 * cloud(vP.xz) + uSkyCol * (.35 + .65 * k) * mix(.35, 1., vL) + b * .4)), real), 1.);`}
  }`;
  /* ---- cars, boats and people ---- */
  const TOWN_MOTE_VS = TOWN_COMMON + `
  layout(location=0) in vec3 aP; layout(location=1) in float aF; layout(location=2) in vec4 aA; layout(location=3) in vec4 aB; uniform mat4 uVP; out vec3 vP, vN; flat out vec2 vC; out vec3 vL;
  void main() {
    float r = aA.x + (aB.w > .5 && aB.w < 1.5 ? .5 * sin(uT * .35 + aB.z * 40.) : 0.), a = aA.y + uT * aA.z / aA.x + uRot[7]; vec2 e = vec2(cos(a), sin(a)); float up = lift(e * r), g = smoothstep(.55, .9, rise(r)); vec3 q = vec3((aP.x - .5) * aB.y, aP.y * aA.w, (aP.z - .5) * aB.x) * g;
    if (aB.w < .5) { float m = aP.y; q.x *= 1. - .22 * m; q.z *= 1. - .34 * m; } if (aB.w > .5 && aB.w < 1.5) q.y += abs(sin(uT * 5. + aB.z * 50.)) * .04; if (aB.w > 1.5) q.y -= .22;
    vP = vec3(e.x * (r + q.x) - e.y * q.z, up + q.y + .02, e.y * (r + q.x) + e.x * q.z); vN = aF < .5 ? vec3(0., 1., 0.) : aF < 1.5 ? vec3(e.x, 0., e.y) : aF < 2.5 ? -vec3(e.x, 0., e.y) : aF < 3.5 ? vec3(-e.y, 0., e.x) : vec3(e.y, 0., -e.x); vC = aB.zw; vL = aP; vec4 q0 = uVP * vec4(e.x * r, 0., e.y * r, 1.); float real = smoothstep(.3, .7, built(vec2(q0.x, -q0.y) / q0.w * .5 + .5, e * r, 0.)); vec3 mid = vec3(e.x * r, 0., e.y * r); vP = mid + (vP - mid) * real; gl_Position = uVP * vec4(vP, 1.);
  }`;
  const TOWN_MOTE_FS = TOWN_COMMON + TOWN_LIGHT + `
  in vec3 vP, vN; flat in vec2 vC; in vec3 vL; out vec4 o;
  void main() { float s = vC.x; vec3 alb = vC.y < .5 ? (s < .42 ? vec3(.82, .81, .79) : s < .62 ? vec3(.05) : s < .78 ? vec3(.012, .19, .085) : s < .9 ? vec3(.42, .44, .45) : vec3(.62, .17, .10)) : vC.y < 1.5 ? (s < .5 ? vec3(.78, .76, .72) : s < .74 ? vec3(.06, .06, .07) : s < .87 ? vec3(.012, .19, .085) : vec3(.52, .36, .22)) : vec3(.84, .82, .78);
    if (vC.y < .5 && vN.y < .5 && vL.y > .45) alb = vec3(.05, .06, .07); if (vC.y > 1.5 && vN.y > .5 && vL.z > .3 && vL.z < .62) alb = vec3(.50, .35, .21); vec3 N = normalize(vN); o = vec4(film(lit(vP, N, alb, dot(N, uSunDir) > 0. ? sunlit(vP, N) : 0.)), 1.); }`;
  /* ---- birds ---- */
  const TOWN_BIRD_VS = TOWN_COMMON + `
  layout(location=0) in vec3 aP; layout(location=2) in vec4 aA; uniform mat4 uVP; out vec3 vP; out float vW;
  void main() { float t = uT * aA.z / aA.x + aA.y, glide = smoothstep(-.2, .5, sin(uT * .45 + aA.w * 9.)), w = mix(.22, sin(uT * 8.5 + aA.y * 31.) * .75, glide), s = abs(aP.x); vec2 e = vec2(cos(t), sin(t)), c = vec2(9., -6.) * sin(aA.w * 7.); vec3 q = vec3(aP.x, s < .5 ? s * w : .5 * w + (s - .5) * w * .35, aP.z) * .78; vP = vec3(c.x + e.x * (aA.x + q.x) - e.y * q.z, 15. + aA.w * 5. + q.y, c.y + e.y * (aA.x + q.x) + e.x * q.z); vW = (s < .5 ? w : w * .35) * sign(aP.x); gl_Position = uVP * vec4(vP, 1.); }`;
  const TOWN_BIRD_FS = TOWN_COMMON + `in vec3 vP; in float vW; out vec4 o; void main() { o = vec4(mix(vec3(.80, .82, .84), vec3(.99), clamp(.6 - vW, 0., 1.)), 1.); }`;
  /* ---- the dot: a ball of living moss ----
     Its blades are only two or three pixels wide, so one look per pixel makes them flicker whenever the ball
     rolls. Each pixel looks along 16 lines instead and averages what they hit. Light changes slowly over the
     ball, so it is worked out once per pixel. */
  const TOWN_BALL_VS = TOWN_COMMON + `
  uniform mat4 uVP; uniform vec3 uSquash, uEye; out vec3 vP;
  void main() { vec3 to = normalize(uBall.xyz - uEye), side = normalize(cross(to, vec3(0., 1., 0.))); vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; vP = uBall.xyz + (side * q.x + cross(side, to) * q.y) * uBall.w * 1.1 * max(uSquash.x, uSquash.y); gl_Position = uVP * vec4(vP, 1.); }`;
  const TOWN_BALL_FS = TOWN_COMMON + TOWN_LIGHT + `
  in vec3 vP; uniform mat4 uVP; uniform mat3 uTurn; uniform vec3 uSquash; uniform float uFine; out vec4 o; const int RAYS = 16, STEPS = 9;
  /* Where a blade stands in its cell, and how tall it is. */
  vec3 rnd3(vec2 p) { uvec3 v = uvec3(uvec2(ivec2(p)), 7u) * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return vec3(v >> 8u) / 16777215.; }
  void main() {
    /* This pixel's line of sight from level with the middle of the ball, measured so that a squashed ball is round again. */
    vec3 see = normalize(vP - uCam), to = normalize(uBall.xyz - uCam), at = vP - uBall.xyz; at = (at - see * dot(at, to) / dot(see, to)) / uSquash; vec3 ax = dFdx(at), ay = dFdy(at), d = see / uSquash; float R = uBall.w, a = dot(d, d);
    float b0 = dot(at, d), far = length(at - d * b0 / a); if (far > R * 1.04 + length(ax) + length(ay)) discard; vec3 P = at - d * (b0 + sqrt(max(b0 * b0 - a * (dot(at, at) - R * R * .98), 0.))) / a, N = normalize(P), n0 = N * uTurn; P = P * uSquash + uBall.xyz;
    float nl = clamp((dot(N, uSunDir) + .3) / 1.3, 0., 1.), sh = nl > 0. ? sunlit(P + N * .3, N) : 0., low = clamp((P.y - uBall.y) / R * .5 + .62, .12, 1.); vec3 light = uSunCol * nl * sh * 1.15 + uSkyCol * low * .95 + vec3(.22, .2, .12) * (1. - low);
    float patch0 = noise(n0.xy * 2.6 + 3.) * .5 + noise(n0.yz * 2.9 + 9.) * .5, hits = 0.; vec3 sum = vec3(0.);
    for (int i = 0; i < RAYS; i++) {
      vec2 s = fract(.5 + float(i) * vec2(.7548777, .5698403)) - .5; vec3 e0 = at + ax * s.x + ay * s.y; float above = 1., clump = -1., tall = 1.; vec2 last = vec2(1e5); vec3 leaf[4];
      /* Down through the moss, from the tips to the ball underneath, until this line meets a blade. */
      for (int k = STEPS; k >= 0; k--) {
        float v = float(k) / float(STEPS), r = R * (.925 + .085 * v); vec3 e = e0 + vec3(0., .025 * R * v * v, 0.); float b = dot(e, d), q = b * b - a * (dot(e, e) - r * r); if (q < 0.) continue;
        vec3 n = (e - d * (b + sqrt(q)) / a) * uTurn, m = abs(n), g = m.y > m.x && m.y > m.z ? vec3(n.xz / m.y, n.y < 0. ? 1. : 0.) : m.x > m.z ? vec3(n.yz / m.x, n.x < 0. ? 4. : 3.) : vec3(n.xy / m.z, n.z < 0. ? 7. : 6.);
        vec2 uv = atan(g.xy) * uFine, cell = floor(uv - .5) + g.z * 97.; if (clump < 0.) { clump = noise(uv * 6.67 / uFine + g.z * 37. + 5.); tall = .6 + .5 * clump; } if (v > tall) { above = v; continue; }
        if (cell != last) { last = cell; for (int j = 0; j < 4; j++) leaf[j] = rnd3(cell + vec2(j & 1, j >> 1)); } float top = 0., tint = .5; uv -= cell - g.z * 97. + .5;
        for (int j = 0; j < 4; j++) { vec3 c = leaf[j]; float y = (.45 + .55 * c.z) * tall * clamp((.72 - length(uv - vec2(j & 1, j >> 1) - (c.xy - .5) * .85)) / .6, 0., 1.); if (y > top) { top = y; tint = c.z; } }
        if (v > top && k > 0) { above = v - top; continue; } if (k < STEPS) v += (top - v) / (above + top - v + 1e-4) / float(STEPS); v = clamp(v, 0., 1.);
        vec3 alb = mix(vec3(.006, .040, .018), mix(vec3(.012, .150, .062), mix(vec3(.060, .260, .085), vec3(.16, .30, .075), patch0 * tint), tint * .7 + clump * .35), .10 + .95 * v); sum += film(alb * light * mix(.78, 1.12, v)); hits++; break;
      }
    }
    if (hits < .5) discard; o = vec4(sum, hits) / float(RAYS); vec4 z = uVP * vec4(P, 1.); gl_FragDepth = z.z / z.w * .5 + .5;
  }`;
  const TOWN_QUAD_VS = `#version 300 es
  out vec2 uv; void main() { uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(uv * 2. - 1., 0., 1.); }`;
  /* ---- lens: sharp around the dot, softer towards the edges, fading into the page ---- */
  const TOWN_LENS_FS = `#version 300 es
  precision highp float; in vec2 uv; uniform sampler2D uS; uniform vec2 uPx, uFocus; uniform vec4 uEdge; uniform float uAsp, uT, uK, uSpin; uniform mat4 uVP; uniform vec3 uDot; out vec4 o;
  /* How far this spot of the city moves on screen while the shutter is open: down to the ground, round by uSpin, back to the screen. */
  vec2 slide() {
    vec2 q = uv * 2. - 1.; vec4 k = uVP * vec4(0., 2., 0., 1.), X = uVP[0], Z = uVP[2]; vec2 a = X.xy - q * X.w, b = Z.xy - q * Z.w, r = q * k.w - k.xy, p = vec2(r.x * b.y - b.x * r.y, a.x * r.y - a.y * r.x) / (a.x * b.y - b.x * a.y);
    float s = sin(uSpin), c = cos(uSpin); vec4 n = k + X * (p.x * c - p.y * s) + Z * (p.x * s + p.y * c); return n.xy / n.w * .5 + .5 - uv;
  }
  void main() {
    vec2 q = (uv - uFocus) * vec2(uAsp, 1.); float on = smoothstep(uEdge.y - .03, uEdge.y + .16, dot(vec2(uv.x, 1. - uv.y), uEdge.zw)), coc = smoothstep(.20, .74, length(q * vec2(.6, 1.))) * 4.2 * on; vec3 c = texture(uS, uv).rgb; vec2 size = vec2(textureSize(uS, 0)), mv = abs(uSpin) > 1e-4 && length((uv - uDot.xy) * size) > uDot.z ? slide() : vec2(0.); float run = length(mv * size);
    if (coc > .35 || run > .75) { vec3 s = c; float w = 1.; float lod = log2(max(max(coc * uK * .55, run * .09), 1.)); for (int i = 1; i < 14; i++) { float r = sqrt(float(i) / 14.) * coc, a = float(i) * 2.39996; vec2 at = uv + vec2(cos(a), sin(a)) * r * uPx + mv * (fract(float(i) * .618034) - .5); if (run > .75 && length((at - uDot.xy) * size) < uDot.z) continue; vec3 t = textureLod(uS, at, lod).rgb; float k = 1. + dot(t, t) * .55; s += t * k; w += k; } c = s / w; }
    c += (fract(sin(dot(gl_FragCoord.xy + fract(uT) * 60., vec2(12.9898, 78.233))) * 43758.5453) - .5) * .014 * on; o = vec4(c, 1.);
  }`;

  class Town extends Stage {
    constructor(R, el, still) {
      super(R, el, still); const gl = this.gl = R.gl; this.E = 84; this.HM = 1024; this.ev = []; this.rot = new Float32Array(8); this.spin = 0; this.vs = 0; this.pull = 0; this.held = false; this.away = 0; this.turn = [1, 0, 0, 0, 1, 0, 0, 0, 1]; this.bloomed = 0;
      this.speeds = [0, 0.035, -0.022, 0.03, -0.014, 0.011, -0.007, 0]; this.roads = [[13, 14.7, 0, 0], [40, 43, 0, 0], [57, 58.8, 0, 0], [500, 500, 0, 0]]; this.canal = [26.5, 29.2]; this.b = { x: 0, y: 4.5, z: 0, hop: null }; if (still) this.T = 12;
      this.plan(); this.build(); if (still) this.ev.push({ x: 30, z: -18, t: 4, amp: 0.001 });
    }
    /* ---- the plan of the city ---- */
    plan() {
      const rnd = random(29), TAU = Math.PI * 2, B = this.blocks = [], T = this.trees = [], M = this.motes = [];
      const block = (g, r0, r1, a0, a1, h, o = {}) => B.push([r0, r1, a0, a1, h, o.base || 0, o.ridge || 0, g, o.wall ?? 0, o.roof ?? o.wall ?? 0, o.seed ?? rnd(), o.kind ?? 0, o.rc ?? (r0 + r1) / 2, o.ac ?? (a0 + a1) / 2]);
      const tree = (g, r, a, s, o = {}) => T.push([r, a, s, g, o.seed ?? rnd(), o.base || 0, o.latent ? 1 : 0, o.tall ?? 0.95 + rnd() * 0.35, o.rc ?? r, o.ac ?? a]);
      const lot = (g, r0, r1, a0, a1, o) => {
        const rm = (r0 + r1) / 2, D = r1 - r0, W = (a1 - a0) * rm, t = rnd(), rc = rm, ac = (a0 + a1) / 2, h = o.lo + (o.hi - o.lo) * rnd() ** 1.5, wall = rnd() < o.wood ? 1 : 0, c = { rc, ac };
        if (t < o.park) { block(g, r0, r1, a0, a1, 0.14, { ...c, wall: 0, roof: 3, kind: 3 }); const n = Math.round(D * W * 0.17); for (let i = 0; i < n; i++) tree(g, r0 + 0.6 + rnd() * (D - 1.2), a0 + (0.6 + rnd() * (W - 1.2)) / rm, 0.55 + rnd() * 0.75, { ...c, base: 0.1 }); return; }
        if (D > 4.4 && W > 5.6 && t < o.park + o.court) {
          const w = 1.35, k = w / rm, gable = rnd() < 0.5, op = { ...c, wall, roof: gable ? 1 : wall, ridge: gable ? 0.75 : 0, kind: gable ? 1 : 0, seed: rnd() };
          block(g, r1 - w, r1, a0, a1, h, op); block(g, r0, r0 + w, a0, a1, h * (0.8 + rnd() * 0.3), { ...op, seed: rnd() }); block(g, r0 + w, r1 - w, a0, a0 + k, h * 0.92, { ...op, kind: 0, ridge: 0 }); block(g, r0 + w, r1 - w, a1 - k, a1, h * 0.92, { ...op, kind: 0, ridge: 0 });
          block(g, r0 + w, r1 - w, a0 + k, a1 - k, 0.12, { ...c, wall: 0, roof: 3, kind: 3 }); for (let i = 0; i < 3; i++) tree(g, r0 + w + 0.5 + rnd() * (D - 2 * w - 1), a0 + k + (0.5 + rnd() * (W - 2 * w - 1)) / rm, 0.5 + rnd() * 0.35, { ...c, base: 0.1 }); return;
        }
        const gable = D < 4 && rnd() < o.gable; block(g, r0, r1, a0, a1, h, { ...c, wall, roof: gable ? 1 : rnd() < 0.12 ? 3 : wall, ridge: gable ? 0.55 + D * 0.2 : 0, kind: gable ? 1 : 0 });
        if (gable) return; if (rnd() < 0.45 && D > 2.2 && W > 2.6) { const i = 0.45 + rnd() * 0.5, h2 = 0.9 + rnd() * (h > 4 ? 3 : 1.2); block(g, r0 + i, r1 - i, a0 + i / rm, a1 - i / rm, h2, { ...c, base: h, wall: rnd() < 0.3 ? 1 : wall }); if (rnd() < 0.5) block(g, r0 + i + 0.4, r0 + i + 1, a0 + (i + 0.4) / rm, a0 + (i + 1.1) / rm, 0.4, { ...c, base: h + h2, wall: 2, kind: 2 }); }
        else { const n = 1 + Math.floor(rnd() * 3); for (let i = 0; i < n; i++) { const x = r0 + 0.4 + rnd() * Math.max(0.1, D - 1.5), z = a0 + (0.4 + rnd() * Math.max(0.1, W - 1.7)) / rm, s = 0.35 + rnd() * 0.5; block(g, x, x + s, z, z + (0.4 + rnd() * 0.8) / rm, 0.25 + rnd() * 0.35, { ...c, base: h, wall: rnd() < 0.4 ? 2 : rnd() < 0.5 ? 1 : 0, kind: 2 }); } }
        const n = Math.round(D * W * 0.13); for (let i = 0; i < n; i++) tree(g, r0 + 0.5 + rnd() * (D - 1), a0 + (0.5 + rnd() * (W - 1)) / rm, 0.3 + rnd() * 0.38, { ...c, base: h, latent: true });
      };
      const row = (g, r0, r1, o) => { const rm = (r0 + r1) / 2, end = TAU; let a = rnd() * 0.2; const s = a; while (a < s + end - 0.01) { let a1 = a + (o.w0 + rnd() * (o.w1 - o.w0)) / rm; if (s + end - a1 < o.w0 * 0.8 / rm) a1 = s + end; const av = (((a + a1) / 2 - s) / (TAU / 8)) % 1; if (o.avenue && (av < o.avenue / rm * 2.2)) { const m = (a + a1) / 2; tree(g, rm, m - 0.6 / rm, 0.7); tree(g, r0 + 0.8, m + 0.5 / rm, 0.65); tree(g, r1 - 0.8, m + 0.4 / rm, 0.7); } else lot(g, r0, r1, a + 0.32 / rm, a1 - 0.32 / rm, o); a = a1; } };
      /* green heart: six groves on a ring around the plaza */
      for (let k = 0; k < 6; k++) { const a = k * TAU / 6; block(1, 9.8, 12.4, a - 0.27, a + 0.27, 0.35, { wall: 0, roof: 3, kind: 3, rc: 11.1, ac: a }); for (let i = 0; i < 13; i++) tree(1, 10.2 + rnd() * 1.9, a - 0.22 + rnd() * 0.44, 0.65 + rnd() * 0.62, { base: 0.3, rc: 11.1, ac: a }); block(1, 10.2, 11.9, a + 0.36, a + 0.68, 0.9 + rnd() * 0.7, { wall: k % 2, roof: 1, ridge: 0.7, kind: 1 }); }
      row(2, 15.2, 17.8, { lo: 1.6, hi: 3.2, w0: 2, w1: 4.6, wood: 0.34, park: 0.1, court: 0, gable: 0.75 }); row(2, 18.4, 21, { lo: 1.8, hi: 3.8, w0: 2.2, w1: 5, wood: 0.28, park: 0.08, court: 0, gable: 0.6 });
      /* the ring from the logo: one long dark timber building, open at the top right */
      const r0 = 21.8, r1 = 25.8, half = (r1 - r0) / 2, rm = (r0 + r1) / 2, H = 5.4, a0 = 0, a1 = Math.PI * 1.5, N = 60; for (let i = 0; i < N; i++) { const p = a0 + (a1 - a0) * i / N, q = a0 + (a1 - a0) * (i + 1) / N; block(3, r0, r1, p, q, H, { wall: 2, kind: 4, seed: 0.5 }); block(3, r0 + 0.9, r0 + 1.5, p, q, 0.16, { base: H, wall: 1, kind: 5, seed: 0.4 }); }
      for (let i = 0; i < 9; i++) { const x0 = half * i / 9, x1 = half * (i + 1) / 9, w = Math.sqrt(Math.max(0.05, half * half - ((x0 + x1) / 2) ** 2)); block(3, rm - w, rm + w, a1 + x0 / rm, a1 + x1 / rm, H, { wall: 2, kind: 4, seed: 0.5 }); block(3, rm - w, rm + w, a0 - x1 / rm, a0 - x0 / rm, H, { wall: 2, kind: 4, seed: 0.5 }); }
      for (let i = 0; i < 74; i++) tree(3, 24.4 + rnd() * 0.5, a0 + (a1 - a0) * (i + 0.5) / 74, 0.34 + rnd() * 0.12, { base: H, latent: i % 3 > 0 });
      row(4, 29.9, 34.4, { lo: 2.4, hi: 7.2, w0: 3, w1: 8.5, wood: 0.27, park: 0.1, court: 0.55, gable: 0.4, avenue: 1.3 }); row(4, 35, 39.5, { lo: 2.6, hi: 8.6, w0: 3, w1: 9, wood: 0.24, park: 0.1, court: 0.5, gable: 0.4, avenue: 1.3 });
      for (let i = 0; i < 108; i++) { const a = i * TAU / 108; tree(7, 40.05, a, 0.62 + rnd() * 0.2); tree(7, 42.95, a + 0.02, 0.62 + rnd() * 0.2); }
      row(5, 43.7, 48.4, { lo: 2, hi: 6.6, w0: 3.2, w1: 9.5, wood: 0.27, park: 0.13, court: 0.5, gable: 0.45, avenue: 1.4 }); row(5, 49, 52.2, { lo: 1.8, hi: 5, w0: 2.6, w1: 7, wood: 0.4, park: 0.12, court: 0, gable: 0.6 }); row(5, 52.8, 56.6, { lo: 1.6, hi: 4.4, w0: 2.6, w1: 8, wood: 0.4, park: 0.16, court: 0.3, gable: 0.6 });
      row(6, 59.2, 62.8, { lo: 1.2, hi: 3, w0: 2.4, w1: 6.5, wood: 0.45, park: 0.24, court: 0, gable: 0.7 }); row(6, 63.6, 67, { lo: 1, hi: 2.6, w0: 2.4, w1: 6, wood: 0.45, park: 0.3, court: 0, gable: 0.7 }); row(6, 68, 71.6, { lo: 0.9, hi: 2, w0: 2.4, w1: 6, wood: 0.5, park: 0.36, court: 0, gable: 0.7 });
      row(6, 72.6, 76, { lo: 0.9, hi: 1.9, w0: 2.6, w1: 6, wood: 0.4, park: 0.42, court: 0, gable: 0.8 }); for (let i = 0; i < 520; i++) { const q = rnd(); tree(7, 78 + q * q * 26, rnd() * TAU, 0.9 + rnd() * 1.1); }
      /* life: [radius, angle, speed, height, length, width, seed, kind] */
      const lane = (r, n, v) => { for (let i = 0; i < n; i++) M.push([r, (i + rnd() * 0.7) * TAU / n, v * (0.85 + rnd() * 0.3), 0.42, 1.05, 0.5, rnd(), 0]); }; lane(13.45, 9, 1.5); lane(14.25, 8, -1.4); lane(41, 34, 2.3); lane(42, 32, -2.1); lane(57.5, 30, 1.9); lane(58.3, 28, -1.8);
      for (let i = 0; i < 90; i++) M.push([5.4 + rnd() * 3.6, rnd() * TAU, (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.35), 0.62, 0.2, 0.2, rnd(), 1]); for (let i = 0; i < 90; i++) M.push([[26.25, 29.5, 39.85, 43.3][i % 4], rnd() * TAU, (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.35), 0.62, 0.2, 0.2, rnd(), 1]);
      for (let i = 0; i < 9; i++) M.push([27.3 + (i % 2) * 1.1, i * TAU / 9, (i % 2 ? -1 : 1) * (0.5 + rnd() * 0.3), 0.34, 2.1, 0.62, rnd(), 2]);
    }
    /* ---- meshes, buffers, programs, targets ---- */
    build() {
      const gl = this.gl, S = 5, v = [], quad = (f, a, b, c, d) => [a, b, c, a, c, d].forEach((p) => v.push(p[0], p[1], p[2], f));
      for (let i = 0; i < S; i++) { const a = i / S, b = (i + 1) / S; quad(0, [0, 1, a], [0, 1, b], [0.5, 1, b], [0.5, 1, a]); quad(1, [0.5, 1, a], [0.5, 1, b], [1, 1, b], [1, 1, a]); quad(2, [1, 0, a], [1, 1, a], [1, 1, b], [1, 0, b]); quad(3, [0, 0, b], [0, 1, b], [0, 1, a], [0, 0, a]); }
      [[0, 0.5], [0.5, 1]].forEach(([p, q]) => { quad(4, [p, 0, 0], [p, 1, 0], [q, 1, 0], [q, 0, 0]); quad(5, [q, 0, 1], [q, 1, 1], [p, 1, 1], [p, 0, 1]); });
      const box = []; { const q = (f, a, b, c, d) => [a, b, c, a, c, d].forEach((p) => box.push(...p, f)); q(0, [0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]); q(1, [1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]); q(2, [0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]); q(3, [1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]); q(4, [0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]); }
      const t = (1 + Math.sqrt(5)) / 2, nv = (p) => { const l = Math.hypot(...p); return p.map((x) => x / l); }, V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(nv), ico = [];
      [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].forEach((f) => { const [a, b, c] = f.map((i) => V[i]), m = (p, q) => nv(p.map((x, i) => x + q[i])), d = m(a, b), e = m(b, c), g = m(c, a); [[a, d, g], [b, e, d], [c, g, e], [d, e, g]].forEach((tr) => { if (tr[0][1] + tr[1][1] + tr[2][1] > -1.35) tr.forEach((p) => ico.push(...p)); }); });
      const mesh = (verts, stride, attrs, inst, per) => { const a = gl.createVertexArray(); gl.bindVertexArray(a); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW); attrs.forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, o * 4); }); let count = 0; if (inst) { const w = inst[0].length, d = gl.createBuffer(); count = inst.length; gl.bindBuffer(gl.ARRAY_BUFFER, d); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(inst.flat()), gl.STATIC_DRAW); per.forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, w * 4, o * 4); gl.vertexAttribDivisor(i, 1); }); } gl.bindVertexArray(null); return { a, n: verts.length / stride, count }; };
      this.mBlock = mesh(v, 4, [[0, 3, 0], [1, 1, 3]], this.blocks, [[2, 4, 0], [3, 4, 4], [4, 4, 8]]); this.mTree = mesh(ico, 3, [[0, 3, 0]], this.trees, [[2, 4, 0], [3, 4, 4]]); this.mMote = mesh(box, 4, [[0, 3, 0], [1, 1, 3]], this.motes, [[2, 4, 0], [3, 4, 4]]); this.mGround = mesh([-1, 0, -1, -1, 0, 1, 1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0, -1], 3, [[0, 3, 0]]); { const rb = random(5), f = []; for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) f.push([30 + k * 13 + (i % 3) * 1.9, k * 2.2 + Math.abs(i - 2.5) * 0.05 + rb() * 0.03, 5 + k, k * 0.31 + rb() * 0.05]); const bird = []; [-1, 1].forEach((s) => [[0, .30], [0, -.10], [.5, .16], [.5, .16], [0, -.10], [.5, -.06], [.5, .16], [.5, -.06], [1.15, -.22]].forEach(([x, z]) => bird.push(x * s, 0, z))); bird.push(-.07, 0, .5, .07, 0, .5, 0, 0, -.42, -.07, 0, .5, 0, 0, .62, .07, 0, .5); this.mBird = mesh(bird, 3, [[0, 3, 0]], f, [[2, 4, 0]]); } this.empty = gl.createVertexArray();
      /* rc, ac, group and a little randomness per building and tree, plus the buffer they fill each frame */
      const alive = (m, list, rc, g, sd) => { m.at = new Float32Array(list.flatMap((q) => [q[rc], q[rc + 1], q[g], q[sd]])); m.life = new Float32Array(list.length * 4); m.buf = gl.createBuffer(); gl.bindVertexArray(m.a); gl.bindBuffer(gl.ARRAY_BUFFER, m.buf); gl.bufferData(gl.ARRAY_BUFFER, m.life, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(6); gl.vertexAttribPointer(6, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(6, 1); m.was = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, m.was); gl.bufferData(gl.ARRAY_BUFFER, m.life, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(7); gl.vertexAttribPointer(7, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(7, 1); gl.bindVertexArray(null); }; alive(this.mBlock, this.blocks, 12, 7, 10); alive(this.mTree, this.trees, 8, 3, 4);
      const R = this.R, P = this.P = { block: R.prog(TOWN_BLOCK_VS(0), TOWN_BLOCK_FS(0)), blockM: R.prog(TOWN_BLOCK_VS(1), TOWN_BLOCK_FS(1)), ground: R.prog(TOWN_GROUND_VS, TOWN_GROUND_FS(0)), groundM: R.prog(TOWN_GROUND_VS, TOWN_GROUND_FS(1)), tree: R.prog(TOWN_TREE_VS, TOWN_TREE_FS(0)), treeM: R.prog(TOWN_TREE_VS, TOWN_TREE_FS(1)), mote: R.prog(TOWN_MOTE_VS, TOWN_MOTE_FS), ball: R.prog(TOWN_BALL_VS, TOWN_BALL_FS), bird: R.prog(TOWN_BIRD_VS, TOWN_BIRD_FS), lens: R.prog(TOWN_QUAD_VS, TOWN_LENS_FS), blockZ: R.prog(TOWN_BLOCK_VS(0), TOWN_FLAT_FS) }; this.list = Object.values(P);
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'); const n = this.HM; this.tMap = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tMap); gl.texStorage2D(gl.TEXTURE_2D, Math.log2(n) + 1, gl.RGBA16F, n, n); [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, x]) => gl.texParameteri(gl.TEXTURE_2D, k, x));
      this.fMap = gl.createFramebuffer(); const d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, n, n); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fMap); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tMap, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d); this.mapOk = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    ready() { return this.list.map((q) => this.R.linked(q)).every(Boolean); }
    targets(w, h) {
      if (this.tw === w && this.th === h) return; const gl = this.gl; this.tw = w; this.th = h; if (this.fMs) { gl.deleteFramebuffer(this.fMs); gl.deleteFramebuffer(this.fRs); gl.deleteRenderbuffer(this.rC); gl.deleteRenderbuffer(this.rD); gl.deleteTexture(this.tS); }
      const s = Math.min(4, gl.getParameter(gl.MAX_SAMPLES)); this.rC = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.rC); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, s, gl.RGBA8, w, h); this.rD = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.rD); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, s, gl.DEPTH_COMPONENT24, w, h);
      this.fMs = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fMs); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.rC); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.rD);
      this.tS = this.R.tex(w, h, gl.RGBA8, gl.UNSIGNED_BYTE, null, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); this.fRs = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fRs); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tS, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    fit(dpr) { return super.fit(Math.min(dpr, 1.5)); }
    layout() {
      const { W, H, cam } = this, wide = W > 860; this.wide = wide; cam.px = wide ? clamp(Math.min(W * 0.0059, H * 0.0102), 5.6, 13) : clamp(W * 0.0156, 5.4, 9.5); this.cx = wide ? W * 0.715 : W * 0.5; this.cy = wide ? H * 0.55 : H - Math.min(240, W * 0.55);
      this.aim = wide ? [0.545, 0.665, 1, 0.13] : [(this.cy - 236) / H, (this.cy - 126) / H, 0, 1]; this.measure(); this.edge = this.aim.slice();
    }
    /* Boxes around the words on top of the picture, as fractions of it: headline, paragraph, hint, menu, badge, buttons. */
    measure() {
      const host = this.el.parentElement, o = this.el.getBoundingClientRect(), box = (list) => { let b = null; list.forEach((n) => { if (!n) return; const w = document.createTreeWalker(n, 4); while (w.nextNode()) { if (!w.currentNode.data.trim()) continue; const q = document.createRange(); q.selectNodeContents(w.currentNode); const c = (w.currentNode.parentElement.closest('.nv-btn') || q).getBoundingClientRect(); if (c.width) b = b ? [Math.min(b[0], c.left), Math.min(b[1], c.top), Math.max(b[2], c.right), Math.max(b[3], c.bottom)] : [c.left, c.top, c.right, c.bottom]; } }); return b ? [(b[0] - o.left) / o.width, (b[1] - o.top) / o.height, (b[2] - o.left) / o.width, (b[3] - o.top) / o.height] : [2, 2, 2, 2]; };
      const words = host && host.querySelector('.nv-herotext'), kids = words ? Array.from(words.children) : [], h = kids.findIndex((n) => n.tagName === 'H1'); const p = kids.slice(h + 1).filter((n) => n.tagName === 'P'); this.boxes = [box([kids[h]]), box([p[0]]), box([p[1]]), [0, 0, this.wide ? Math.min(0.62, 600 / this.W) : 1, 72 / this.H], box(kids.slice(0, Math.max(0, h))), box(kids.slice(h + 1).filter((n) => n.tagName !== 'P'))];
      const seen = this.boxes.filter((q, i) => i !== 3 && q[2] <= 1); if (!seen.length) return; const a = this.wide ? Math.max(...seen.map((q) => q[2] + 0.13 * (q[1] + q[3]) / 2 + 0.006)) : Math.max(...seen.map((q) => q[3])) + 26 / this.H; if (a < 0.9) this.aim = this.wide ? [a, a + 0.12, 1, 0.13] : [a, a + 92 / this.H, 0, 1];
    }
    /* Same as hush() in the shaders, for buildings. */
    hush(u, v) { let a = 1; for (let i = 0; i < 4; i++) { const q = this.boxes[i], x = Math.max(q[0] - u, u - q[2], 0) * this.W, y = Math.max(Math.max(q[1] - v, v - q[3]) * this.H - 14, 0); a = Math.min(a, ramp(4, 38, Math.hypot(x, y))); } return a; }
    /* The dot never lands behind words: the nearest clear spot to where it was sent. */
    clear(x, z) {
      const { W, H, boxes } = this, V = this.cam.VP, rx = 5.4 * this.cam.px / W, ry = 5.4 * this.cam.px / H, far = Math.hypot(x, z); if (far > 74) { x *= 74 / far; z *= 74 / far; }
      const ok = (x, z) => { if (Math.hypot(x, z) > 74.01) return false; const w = V[3] * x + V[7] * 4.5 + V[11] * z + V[15], u = (V[0] * x + V[4] * 4.5 + V[8] * z + V[12]) / w * 0.5 + 0.5, v = 0.5 - (V[1] * x + V[5] * 4.5 + V[9] * z + V[13]) / w * 0.5; return u > rx && u < 1 - rx && v > ry && v < 1 - ry && !boxes.some((q) => u > q[0] - rx && u < q[2] + rx && v > q[1] - ry && v < q[3] + ry); };
      for (let r = 0; r < 70; r += 2) for (let i = 0; i < 20; i++) { const a = i * 0.31416, p = [x + Math.cos(a) * r, z + Math.sin(a) * r]; if (ok(p[0], p[1])) return p; } return [x, z];
    }
    /* Dragging turns the city like a model on a turntable: the half that was grabbed, near or far, goes where the hand goes.
       Let go and it coasts to a stop. pull: what is still to be turned; vs: radians a second. */
    drag(dx, dy, p) {
      const q = this.R.pick(this.cam, p[0], p[1], 2); if (!q || this.still) return; if (!this.held) { this.held = true; this.side = q[1] < 0 ? 1 : -1; }
      const r = Math.hypot(q[0], q[1]) || 1; this.pull += (this.side * dx + q[0] / r * dy / Math.sin(this.cam.pitch)) / (clamp(r, 24, 60) * this.cam.px * 1.1);
    }
    drop() { this.held = false; this.pull = 0; }
    land(x, z, amp) { this.ev.push({ x, z, t: 0, amp }); if (this.ev.length > 6) this.ev.shift(); }
    tap(p) { let q = this.R.pick(this.cam, p[0], p[1], 3); if (!q || Math.hypot(q[0], q[1]) > 110) return; q = this.clear(q[0], q[1]); this.away = 3.4; if (this.still) this.ev = [{ x: q[0], z: q[1], t: 4, amp: 0.001 }]; this.hop(q[0], q[1], 4.6, undefined, () => this.land(q[0], q[1], 3.2)); }
    breathe(m, dt) {
      const { at, life } = m, { cur, ev, b, press, rot, grow, edge, lens, cam } = this, gl = this.gl, V = cam.VP, snap = this.still || !m.k; if (!m.k) { m.k = new Float32Array(at.length / 4); m.v = new Float32Array(at.length / 4); }
      for (let i = 0, n = 0; i < at.length; i += 4, n++) {
        const r = at[i], a = at[i + 1] + rot[at[i + 2]], x = r * Math.cos(a), z = r * Math.sin(a), sd = at[i + 3], o = n * 4; let up = 0, g = 0, d = (x - cur[0]) ** 2 + (z - cur[1]) ** 2; if (d < 420) up = cur[2] * Math.exp(-d / 70);
        for (let j = 0; j < ev.length; j++) { const e = ev[j], q = Math.hypot(x - e.x, z - e.z), w = q - e.t * 24; if (e.t < 3 && w < 9 && w > -16) up += e.amp * Math.exp(-e.t * 1.7 - w * w / (w > 0 ? 7 : 26)); if (q < 17) g = Math.max(g, ramp(0, 1, (e.t * 13 - q) / 4) * (1 - ramp(8, 17, q + sd * 3)) * (1 - ramp(10, 14, e.t + sd * 2))); }
        const w = V[3] * x + V[11] * z + V[15], sx = (V[0] * x + V[8] * z + V[12]) / w * 0.5 + 0.5, sy = 0.5 - (V[1] * x + V[9] * z + V[13]) / w * 0.5; let k = ramp(0.12, 0.5, g); if (lens[2] > 0.01) k = Math.max(k, lens[2] * (1 - ramp(6, 13, Math.hypot(x - lens[0], z - lens[1]) + sd * 3.5))); if (k > 0) k *= this.hush(sx, sy); k = Math.max(k, ramp(edge[0], edge[1], sx * edge[2] + sy * edge[3] + (sd - 0.5) * 0.12)) * ramp(0, 0.5, grow * 1.55 - r * 0.0135);
        if (snap) m.k[n] = k; else { m.v[n] += ((k - m.k[n]) * 80 - m.v[n] * 9.5) * dt; m.k[n] += m.v[n] * dt; }
        d = (x - b.x) ** 2 + (z - b.z) ** 2; life[o] = up; life[o + 1] = d < 130 && press ? 1 - press * 0.94 * Math.exp(-d / 24) : 1; life[o + 2] = g; life[o + 3] = Math.max(0, m.k[n]);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, m.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, life);
    }
    roll(dx, dz) { const l = Math.hypot(dx, dz); if (l < 1e-5) return; const a = l / 4.4, x = dz / l, z = -dx / l, c = Math.cos(a), s = Math.sin(a), k = 1 - c, m = [c + x * x * k, -z * s * -1, x * z * k, -z * s, c, x * s, x * z * k, -x * s, c + z * z * k], t = this.turn, o = []; m[1] = z * s; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = m[j] * t[i * 3] + m[3 + j] * t[i * 3 + 1] + m[6 + j] * t[i * 3 + 2]; this.turn = o; }
    step(dt, scroll) {
      this.T += dt; const { cam, b, W, H } = this; if (this.grow < 1) this.grow = Math.min(1, this.grow + dt / 2.4); this.tilt(dt, 1);
      if (this.held) { const q = this.pull * (1 - Math.exp(-20 * dt)); this.pull -= q; this.spin += q; this.vs += (clamp(q / Math.max(dt, 0.004), -2.6, 2.6) - this.vs) * (1 - Math.exp(-12 * dt)); } else { this.spin += this.vs * dt; this.vs *= Math.exp(-1.6 * dt); }
      const turning = this.held || Math.abs(this.vs) > 0.3; this.speeds.forEach((s, i) => { this.rot[i] = (this.T * s + this.spin * (i === 7 ? 0.9 : 1 + (i % 3) * 0.1)) % 6.28318530718; });
      const lay = this.still ? 0 : clamp(scroll, 0, 1), az = -2.44 + this.tx * 1.15 + (this.still ? 0 : 0.1 * Math.sin(this.T * 0.11)), el = 0.66 + this.ty * 0.34 - lay * 0.26; this.sun = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el), 0]; cam.pitch = (this.wide ? 1.06 : 1.02) - this.ty * 0.12 - lay * 0.42; cam.yaw = this.tx * 0.2; cam.y = 1.5; const sp = Math.sin(cam.pitch); cam.x = -(this.cx - W / 2) / cam.px; cam.z = -(this.cy - H / 2) / cam.px / sp; this.R.camera(cam, W, H);
      const P = this.p && !this.still ? this.R.pick(cam, this.p[0], this.p[1], 2) : null; this.ev = this.ev.filter((e) => (e.t += dt) < 16); this.cur = this.cur || [0, 0, 0]; const e = 1 - Math.exp(-6 * dt); if (P) { this.cur[0] += (P[0] - this.cur[0]) * (this.cur[2] < 0.05 ? 1 : e); this.cur[1] += (P[1] - this.cur[1]) * (this.cur[2] < 0.05 ? 1 : e); } this.cur[2] += ((P && !turning ? 2.6 : 0) - this.cur[2]) * e; this.dt = dt; this.lens = this.lens || [0, 0, 0]; if (this.still || this.look || this.n % 90 === 1) { this.look = false; this.measure(); } const glide = this.still ? 1 : 1 - Math.exp(-4 * dt); this.edge = this.edge.map((v, i) => v + (this.aim[i] - v) * glide);
      const over = P && this.boxes.some((q) => this.p[0] / W > q[0] - 0.008 && this.p[0] / W < q[2] + 0.008 && this.p[1] / H > q[1] - 0.01 && this.p[1] / H < q[3] + 0.01); if (P) { const q = this.lens[2] < 0.05 ? 1 : e; this.lens[0] += (P[0] - this.lens[0]) * q; this.lens[1] += (P[1] - this.lens[1]) * q; } this.lens[2] += ((P && !over && !turning ? 1 : 0) - this.lens[2]) * (1 - Math.exp(-5 * dt));
      const x = b.x, z = b.z; this.idle = P || b.hop || this.grow < 1 ? 0 : (this.idle || 0) + dt; if (this.idle > 4.5 && this.away <= 0 && !this.still) { this.hops = (this.hops || 0) + 1; const onPad = this.hops % 2 === 1, a = onPad ? -Math.PI / 4 + this.rot[3] + this.speeds[3] * 0.7 : Math.random() * 6.283, r = onPad ? 23.8 : (this.wide ? 30 : 15) + Math.random() * (this.wide ? 16 : 10); this.idle = 0; this.away = onPad ? 3.4 : 2.6; let u = Math.cos(a) * r, v = Math.sin(a) * r; if (this.wide && this.hops % 4 === 2) { const q = this.R.pick(cam, W * (0.36 + Math.random() * 0.14), H * (0.82 + Math.random() * 0.1), 3); if (q) [u, v] = q; } if (!onPad) [u, v] = this.clear(u, v); this.hop(u, v, 4.6, undefined, () => this.land(u, v, 2.8)); }
      if (!this.air(dt)) { this.away -= dt; const far = Math.hypot(b.x, b.z) > 4; if (this.away <= 0 && far) this.hop(0, 0, 4.5, undefined, () => this.land(0, 0, 2)); else if (this.away <= 0) { let u = 0, v = 0; if (P) { const l = Math.hypot(P[0], P[1]) || 1, k = Math.min(2.6, l * 0.16) / l; u = P[0] * k; v = P[1] * k; } const q = 1 - Math.exp(-2.6 * dt); b.x += (u - b.x) * q; b.z += (v - b.z) * q; } b.y += (4.45 - b.y) * Math.min(1, dt * 8); }
      const pa = -Math.PI / 4 + this.rot[3]; this.pad = [Math.cos(pa) * 23.8, Math.sin(pa) * 23.8, 0];
      this.roll(b.x - x, b.z - z); const on = b.hop ? (Math.hypot(b.hop.x1, b.hop.z1) > 8 ? ramp(0.55, 1, b.hop.t) : 0) : Math.hypot(b.x, b.z) > 8 ? 1 : 0; this.press = b.hop && on === 0 && Math.hypot(b.hop.x0, b.hop.z0) > 8 ? Math.max(0, 1 - b.hop.t * 3) : on;
    }
    draw() {
      const gl = this.gl, R = this.R, { cam, b, P } = this, w = this.el.width, h = this.el.height; this.targets(w, h); this.breathe(this.mBlock, this.dt); this.breathe(this.mTree, this.dt); const ev = new Float32Array(24); this.ev.forEach((e, i) => ev.set([e.x, e.z, e.t, e.amp], i * 4)); const E = this.E, sun = this.sun;
      const top = new Float32Array([1 / E, 0, 0, 0, 0, 0, -0.02, 0, 0, 1 / E, 0, 0, 0, 0, 0, 1]), use = (q, vp) => { const u = q.u; gl.useProgram(q.p); gl.uniform1f(u.uT, this.T); gl.uniform1f(u.uGrow, this.grow); gl.uniform1f(u.uPress, this.press || 0); if (u['uRot[0]']) gl.uniform1fv(u['uRot[0]'], this.rot); if (u['uRotM[0]']) gl.uniform1fv(u['uRotM[0]'], this.rotM); if (u['uEv[0]']) gl.uniform4fv(u['uEv[0]'], ev); if (u.uN) gl.uniform1i(u.uN, this.ev.length); gl.uniform4f(u.uCur, this.cur[0], this.cur[1], this.cur[2], 70); gl.uniform4f(u.uBall, b.x, b.y, b.z, 4.4); if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, vp); if (u['uRoads[0]']) gl.uniform4fv(u['uRoads[0]'], new Float32Array(this.roads.flat())); if (u.uCanal) gl.uniform2fv(u.uCanal, this.canal); if (u.uPad) gl.uniform3fv(u.uPad, this.pad || [17, -17, 0]); if (u.uEdge) gl.uniform4fv(u.uEdge, this.edge); if (u.uLens) gl.uniform4f(u.uLens, this.lens[0], this.lens[1], this.lens[2], 13); if (u.uView) gl.uniform2f(u.uView, w, h); if (u.uDense) gl.uniform1f(u.uDense, w / this.W); if (u.uPx) gl.uniform1f(u.uPx, cam.px * w / this.W); if (u['uGuard[0]']) gl.uniform4fv(u['uGuard[0]'], new Float32Array(this.boxes.flat())); if (u['uQuiet[0]']) gl.uniform1fv(u['uQuiet[0]'], [0.34, 0.15, 0.15, 0.3, 0.3, 0.35]);
        if (u.uHm) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tMap); gl.uniform1i(u.uHm, 0); gl.uniform1f(u.uE, E); gl.uniform1f(u.uTexel, 2 * E / this.HM); gl.uniform1f(u.uMaxH, 13); gl.uniform3f(u.uSunDir, sun[0], sun[1], sun[2]); gl.uniform3f(u.uSunCol, 1.52, 1.34, 1.08); gl.uniform3f(u.uSkyCol, 0.40, 0.47, 0.56); gl.uniform3fv(u.uCam, cam.eye); } return u; };
      const inst = (m) => { gl.bindVertexArray(m.a); if (m.count) gl.drawArraysInstanced(gl.TRIANGLES, 0, m.n, m.count); else gl.drawArrays(gl.TRIANGLES, 0, m.n); };
      gl.disable(gl.SCISSOR_TEST); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); this.n = (this.n || 0) + 1;
      /* The height map is redrawn every other frame. In between, buildings and trees are lit where they stood when it was drawn (aM, uRotM):
         a roof that has sunk since then would count as shaded by itself, and blink. */
      if (this.n % 2 || this.still || Math.abs(this.spin - this.spinM) > 7e-4) { this.spinM = this.spin; this.rotM = this.rot.slice(); [this.mBlock, this.mTree].forEach((m) => { gl.bindBuffer(gl.ARRAY_BUFFER, m.was); gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.life); }); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fMap); gl.viewport(0, 0, this.HM, this.HM); gl.clearColor(0, 0.55, 0.53, 0.5); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null); 
        /* Houses and trees first, without their undersides; the ground is then only worked out where it shows. */
        const above = (q, m) => { use(q, top); gl.bindTexture(gl.TEXTURE_2D, null); inst(m); }; gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); above(P.blockM, this.mBlock); above(P.treeM, this.mTree); gl.cullFace(gl.BACK); gl.disable(gl.CULL_FACE); above(P.groundM, this.mGround);
        gl.bindTexture(gl.TEXTURE_2D, this.tMap); gl.generateMipmap(gl.TEXTURE_2D); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fMs); gl.viewport(0, 0, w, h); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST); const [c0, c1] = this.clip || [0, h]; gl.scissor(0, h - c1, w, Math.max(0, c1 - c0)); gl.enable(gl.CULL_FACE); gl.colorMask(false, false, false, false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 2); use(P.blockZ, cam.VP); inst(this.mBlock); gl.disable(gl.POLYGON_OFFSET_FILL); gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL); use(P.tree, cam.VP); inst(this.mTree); use(P.block, cam.VP); inst(this.mBlock); use(P.mote, cam.VP); inst(this.mMote); gl.disable(gl.CULL_FACE); if (this.grow > 0.95) { use(P.bird, cam.VP); inst(this.mBird); } use(P.ground, cam.VP); inst(this.mGround);
      /* The ball goes last, blended, so the edge of the moss is soft. uFine: blades per radian, 2.4 pixels apart. */
      let u = use(P.ball, cam.VP); gl.uniformMatrix3fv(u.uTurn, false, new Float32Array(this.turn)); gl.uniform3fv(u.uSquash, this.squash()); gl.uniform1f(u.uFine, 4.4 * cam.px * Math.min(1.5, window.devicePixelRatio || 1) / 2.4); gl.uniform3fv(u.uEye, cam.eye); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND); gl.depthFunc(gl.LESS);
      gl.disable(gl.SCISSOR_TEST); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fMs); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fRs); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tS); gl.generateMipmap(gl.TEXTURE_2D);
      R.begin(w, h); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); u = P.lens.u; gl.useProgram(P.lens.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tS); gl.uniform1i(u.uS, 0); const k = h / this.H; gl.uniform2f(u.uPx, k / w, k / h); gl.uniform2f(u.uFocus, this.cx / this.W, 1 - this.cy / this.H); gl.uniform4fv(u.uEdge, this.edge); gl.uniform1f(u.uAsp, w / h); gl.uniform1f(u.uK, k); gl.uniform1f(u.uT, this.T % 10);
      const V = cam.VP, bw = V[3] * b.x + V[7] * b.y + V[11] * b.z + V[15], open = this.still ? 0 : (this.spin - (this.spinWas ?? this.spin)) * 0.55; this.spinWas = this.spin; gl.uniformMatrix4fv(u.uVP, false, V); gl.uniform1f(u.uSpin, clamp(open, -0.08, 0.08)); gl.uniform3f(u.uDot, (V[0] * b.x + V[4] * b.y + V[8] * b.z + V[12]) / bw * 0.5 + 0.5, (V[1] * b.x + V[5] * b.y + V[9] * b.z + V[13]) / bw * 0.5 + 0.5, 4.7 * cam.px * w / this.W * cam.D / bw);
      gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null); gl.enable(gl.DEPTH_TEST);
      this.el.getContext('2d').drawImage(R.cv, 0, 0, w, h, 0, 0, w, h);
    }
  }

  NV.scenes.Town = Town;
})(window.Novaryn);
