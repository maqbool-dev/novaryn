/* =============================================================================
   Novaryn: relief.js
   Draws thousands of columns from one height map with plain WebGL 2. One hidden
   context renders every stage on the page and copies the result into that
   stage's own 2D canvas, so the page never holds more than one GL context.
   No dependencies. Exposes Novaryn.Relief.
   ============================================================================= */
window.Novaryn = window.Novaryn || {};
((NV) => {
  'use strict';

  /* Relief: thousands of columns drawn from one height map. One WebGL2 context renders every
     stage on the page and copies each result into that stage's own 2D canvas. */
  const BOX = (() => {
    const v = [];
    const face = (n, a, b, c, d) => [a, b, c, a, c, d].forEach((p) => v.push(...p, ...n));
    face([0, 1, 0], [-0.5, 1, -0.5], [-0.5, 1, 0.5], [0.5, 1, 0.5], [0.5, 1, -0.5]);
    face([1, 0, 0], [0.5, 0, -0.5], [0.5, 1, -0.5], [0.5, 1, 0.5], [0.5, 0, 0.5]);
    face([-1, 0, 0], [-0.5, 0, 0.5], [-0.5, 1, 0.5], [-0.5, 1, -0.5], [-0.5, 0, -0.5]);
    face([0, 0, 1], [0.5, 0, 0.5], [0.5, 1, 0.5], [-0.5, 1, 0.5], [-0.5, 0, 0.5]);
    face([0, 0, -1], [-0.5, 0, -0.5], [-0.5, 1, -0.5], [0.5, 1, -0.5], [0.5, 0, -0.5]);
    return new Float32Array(v);
  })();
  const BALL = (() => {
    const v = [], A = 40, B = 24, p = (i, j) => { const t = i / B * Math.PI, f = j / A * Math.PI * 2; return [Math.sin(t) * Math.cos(f), Math.cos(t), Math.sin(t) * Math.sin(f)]; };
    for (let i = 0; i < B; i++) for (let j = 0; j < A; j++) { const a = p(i, j), b = p(i, j + 1), c = p(i + 1, j + 1), d = p(i + 1, j); [a, b, c, a, c, d].forEach((q) => v.push(...q)); }
    return new Float32Array(v);
  })();
  const GLSL_HEAD = `#version 300 es
  precision highp float; precision highp int; precision highp sampler2D;
  uniform sampler2D uH; uniform ivec2 uG; uniform float uMax;
  uniform vec4 uKey; uniform float uSoft; uniform vec3 uSun, uSky;
  uniform vec4 uBall; uniform vec3 uBallCol; uniform float uGlow;
  vec2 halfG() { return vec2(uG) * .5; }
  vec4 keyLight(vec3 P) { if (uKey.w < .5) return vec4(uKey.xyz, 1e4); vec3 v = uKey.xyz - P; float l = length(v); return vec4(v / l, l); }
  float ballShadow(vec3 P, vec3 L, float far) { vec3 c = uBall.xyz - P; float t = dot(c, L); if (t < 0. || t > far) return 1.; float d = length(c - L * t); return smoothstep(uBall.w * .72, uBall.w * (1.06 + t * .02), d); }
  vec3 lin(vec3 c) { return c * c * (c * .305306 + .682171) + c * .012523; }
  vec3 srgb(vec3 c) { return max(1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, 0.); }
  `;
  /* Square grid: walks cell by cell towards the light, so shadows are exact. */
  const GLSL_GRID = `
  float H(ivec2 c) { return texelFetch(uH, clamp(c, ivec2(0), uG - 1), 0).r; }
  float wideAt(vec2 xz) { return texture(uH, (xz + halfG()) / vec2(uG)).g; }
  uniform vec2 uRows; /* rows that can cast a shadow; rays start where they enter them */
  float marchShadow(vec3 P, vec3 L, float far) {
    float z0 = P.z + halfG().y, t0 = 0.; if (z0 < uRows.x || z0 > uRows.y) { if (abs(L.z) < 1e-4) return 1.; t0 = ((z0 < uRows.x ? uRows.x + .002 : uRows.y - .002) - z0) / L.z; if (t0 <= 0. || t0 > far || P.y + L.y * t0 > uMax) return 1.; }
    vec2 o = P.xz + halfG() + L.xz * t0, d = L.xz; ivec2 c = ivec2(floor(o)); ivec2 st = ivec2(d.x < 0. ? -1 : 1, d.y < 0. ? -1 : 1);
    vec2 inv = 1. / max(abs(d), vec2(1e-5)); vec2 f = fract(o); vec2 tm = vec2(d.x < 0. ? f.x : 1. - f.x, d.y < 0. ? f.y : 1. - f.y) * inv;
    float occ = 0.;
    for (int i = 0; i < 40; i++) {
      float t; if (tm.x < tm.y) { t = tm.x; tm.x += inv.x; c.x += st.x; } else { t = tm.y; tm.y += inv.y; c.y += st.y; } t += t0;
      float y = P.y + L.y * t; if (t > far || y > uMax || c.x < 0 || c.y < 0 || c.x >= uG.x || c.y >= uG.y) break;
      float h = texelFetch(uH, c, 0).r; occ = max(occ, (h - y - .06) / (t * uSoft + .06)); if (occ >= 1.) break;
    }
    return 1. - clamp(occ, 0., 1.);
  }`;
  /* Rings: ring i spans radius i..i+1, holds uRing[i].x segments and is turned by uRing[i].y. */
  const GLSL_POLAR = `
  uniform sampler2D uRing;
  const float TAU = 6.28318530718;
  vec4 cell(vec2 p) { float r = length(p); int i = int(r); if (i >= uG.y) return vec4(0.); vec2 q = texelFetch(uRing, ivec2(i, 0), 0).xy; float s = fract((atan(p.y, p.x) - q.y) / TAU) * q.x; return texelFetch(uH, ivec2(min(int(s), int(q.x) - 1), i), 0); }
  float wideAt(vec2 xz) { return cell(xz).g; }
  float marchShadow(vec3 P, vec3 L, float far) {
    vec2 o = P.xz, d = L.xz; float dd = dot(d, d), b = dot(o, d) / dd, oo = dot(o, o), t = 0., occ = 0.; int i = int(sqrt(oo)); if (i >= uG.y) return 1.;
    bool fwd = o.x * d.y - o.y * d.x > 0.; vec2 q = texelFetch(uRing, ivec2(i, 0), 0).xy; int j = int(fract((atan(o.y, o.x) - q.y) / TAU) * q.x), n = int(q.x);
    for (int k = 0; k < 34; k++) {
      float ri = float(i), k1 = b * b - (oo - ri * ri) / dd, t1 = k1 > 0. ? -b - sqrt(k1) : -1., t2 = -b + sqrt(max(b * b - (oo - (ri + 1.) * (ri + 1.)) / dd, 0.)); bool inw = t1 > t + 1e-4; float tr = inw ? t1 : t2;
      float a = q.y + (float(j) + (fwd ? 1. : 0.)) * TAU / q.x; vec2 e = vec2(cos(a), sin(a)); float den = d.x * e.y - d.y * e.x, ts = abs(den) > 1e-6 ? (o.y * e.x - o.x * e.y) / den : 1e9; if (ts <= t + 1e-4) ts = 1e9;
      if (tr < ts) { t = tr; i += inw ? -1 : 1; if (i < 0 || i >= uG.y) break; vec2 nq = texelFetch(uRing, ivec2(i, 0), 0).xy; if (nq != q) { q = nq; n = int(q.x); vec2 p = o + d * t; j = min(int(fract((atan(p.y, p.x) - q.y) / TAU) * q.x), n - 1); } }
      else { t = ts; j += fwd ? 1 : -1; if (j >= n) j = 0; if (j < 0) j = n - 1; }
      float y = P.y + L.y * t; if (t > far || y > uMax) break;
      occ = max(occ, (texelFetch(uH, ivec2(j, i), 0).r - y - .04) / (t * uSoft + .06)); if (occ >= 1.) break;
    }
    return 1. - clamp(occ, 0., 1.);
  }`;
  const VS_PIN = (polar) => GLSL_HEAD + (polar ? `
  layout(location=2) in vec2 aI; uniform sampler2D uRing;` : '') + `
  layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
  uniform sampler2D uC; uniform mat4 uVP; uniform float uBase; uniform ivec2 uWin;
  out vec3 vP; out vec2 vL; out vec3 vN; flat out ivec3 vF; flat out ivec2 vI; flat out vec4 vC; flat out vec4 vH; flat out vec2 vS;
  void main() {
    vF = ivec3(aN); vL = aP.xz; vS = vec2(1.);
    ${polar ? `ivec2 c = ivec2(aI); vH = texelFetch(uH, c, 0); vC = texelFetch(uC, c, 0); vec2 q = texelFetch(uRing, ivec2(c.y, 0), 0).xy;
    float st = 6.28318530718 / q.x, a = q.y + (aI.x + aP.z + .5) * st, r = aI.y + aP.x + .5; if (c.y == uG.y - 1 && aP.x > 0.) r += 400.; vec2 e = vec2(cos(a), sin(a)); vP = vec3(e.x * r, mix(uBase, vH.r, aP.y), e.y * r);
    vN = vec3(e.x * aN.x - e.y * aN.z, aN.y, e.y * aN.x + e.x * aN.z); vS = vec2(1., st * (aI.y + .5));` : `ivec2 c = ivec2(gl_InstanceID % uG.x, gl_InstanceID / uG.x + uWin.x); if (uWin.y == 1) c = ivec2(0); vH = texelFetch(uH, c, 0); vC = texelFetch(uC, c, 0);
    vP = uWin.y == 1 ? vec3(aP.x * float(uG.x) * 2., aP.y * -uBase + uBase, aP.z * float(uG.y) * 7.) : vec3(aP.x + float(c.x) + .5, mix(uBase, vH.r, aP.y), aP.z + float(c.y) + .5) - vec3(halfG().x, 0., halfG().y); vN = aN;`}
    vI = c; gl_Position = uVP * vec4(vP, 1.);${polar ? '' : ' if (uWin.y == 2 && abs(vH.r) < .03) gl_Position = vec4(2., 2., 2., 1.);'}
  }`;
  const FS_PIN = (polar) => GLSL_HEAD + (polar ? GLSL_POLAR : GLSL_GRID) + `
  in vec3 vP; in vec2 vL; in vec3 vN; flat in ivec3 vF; flat in ivec2 vI; flat in vec4 vC; flat in vec4 vH; flat in vec2 vS; uniform ivec2 uWin; uniform vec2 uFloor;
  uniform vec3 uBg; uniform vec4 uFade, uFade2, uWorld; uniform float uLine, uFall, uSheen, uLit; uniform vec4 uRule; uniform vec3 uCam; uniform sampler2D uImg0, uImg1, uImg2; uniform vec4 uSlot[3]; uniform vec3 uRes;
  out vec4 o;
  void main() {
    bool top = vF.y > 0; vec3 alb = lin(vC.rgb), G = normalize(vN); ivec2 I = vI; vec2 Lc = vL, fw = fwidth(vL) * vS; ${polar ? '' : 'if (uWin.y == 1) { vec2 q = vP.xz + halfG(); I = ivec2(floor(q)); Lc = fract(q) - .5; fw = fwidth(vP.xz); }'} float w = max(fw.x + fw.y, 1e-4);
    int slot = ${polar ? '0' : 'int(vC.a * 255. + .5)'};
    ${polar ? '' : `if (slot > 0) { vec4 r = uSlot[slot - 1]; vec2 uv = (vP.xz + halfG() - G.xz * .04 - r.xy) / r.zw, dx = dFdx(vP.xz) / r.zw, dy = dFdy(vP.xz) / r.zw; alb = lin((slot == 1 ? textureGrad(uImg0, uv, dx, dy) : slot == 2 ? textureGrad(uImg1, uv, dx, dy) : textureGrad(uImg2, uv, dx, dy)).rgb); }`}
    vec3 N = G; float ao, ln = 0.;
    if (top) {
      float s = 0.; vec2 tilt = vec2(0.); ${polar ? 'float r = length(vP.xz); vec2 u = vP.xz / max(r, 1e-3);' : ''}
      for (int i = 0; i < 4; i++) { vec2 d = i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1); float g = (.5 - dot(Lc, d)) * (i < 2 ? vS.x : vS.y);
        ${polar ? 'vec2 wd = u * d.x + vec2(-u.y, u.x) * d.y; float hn = cell(vP.xz + wd * (g + .3)).r;' : 'vec2 wd = d; float hn = H(I + ivec2(d));'}
        s += clamp((hn - vP.y) * .42, 0., 1.) * exp(-g * 2.1); float drop = clamp((vP.y - hn) * 3., 0., 1.);
        tilt += wd * drop * (1. - smoothstep(.02, .17, g)); ln = max(ln, (1. - smoothstep(0., w * .5 + .025, g)) * mix(.34, 1., clamp((hn - vP.y) * 4., 0., 1.)) * (1. - drop)); }
      N = normalize(vec3(tilt.x * .7, 1., tilt.y * .7));
      ao = (1. - .5 * clamp(s, 0., 1.)) * (1. - .55 * clamp((wideAt(vP.xz) - vP.y) * .17, 0., 1.));
    } else { float hn = ${polar ? 'cell(vP.xz + G.xz * .3).r' : 'H(I + ivec2(vF.xz))'}; ao = mix(mix(.9, .36, clamp((vH.r - hn) * .7, 0., 1.)), .9, clamp((vP.y - hn) * .24, 0., 1.)); }
    vec4 k = keyLight(vP); float nl = max(dot(N, k.xyz), 0.); float sh = nl > 0. ? marchShadow(vP + G * .02, k.xyz, k.w) * ballShadow(vP, k.xyz, k.w) : 0.;
    float att = uKey.w < .5 ? 1. : 1. / (1. + k.w * k.w * uFall);
    vec3 bc = uBall.xyz - vP; float bd2 = dot(bc, bc), bn = max(dot(N, bc / sqrt(bd2)), 0.);
    ao *= 1. - .75 * bn * clamp(uBall.w * uBall.w / bd2, 0., 1.);
    float norm = uKey.w < .5 ? uKey.y : 1.;
    vec3 lt = (uSun * nl * sh * att / norm + uSky * ao) * (top ? 1. : .94); if (slot > 0) lt = mix(lt, vec3(top ? .74 + .26 * sh : .4) * (.5 + .5 * ao), uLit);
    vec3 col = alb * lt;
    col += alb * uBallCol * uGlow * (.25 + .75 * bn) / (1. + bd2 * .012) + alb * (vH.a > 1.5 ? (top ? vH.a - 2. : 0.) : vH.a * (top ? 1. : .7) * (.35 + .65 * ao));
    if (!top && uFloor.x > 0. && slot == 0) {
      float y = vP.y / 1.15, fy = fwidth(y), tall = clamp((vH.r - 2.2) * .7, 0., 1.), fl = 1. - smoothstep(.06, .06 + fy, abs(fract(y) - .5) * -1. + .5); col *= 1. - uFloor.x * fl * tall * clamp(1.3 - fy * 2., 0., 1.);
      if (uFloor.y > 0.) { float side = vF.x != 0 ? Lc.y : Lc.x; vec3 q = fract(vec3(vec2(I) * vec2(.137, .311), floor(y)) * vec3(1.31, 1.73, .519) + .13); q += dot(q, q.yzx + 19.19); float r = fract((q.x + q.y) * q.z); if (r < uFloor.y) col += (fract(r * 911.) < .3 ? vec3(.05, .62, .24) : vec3(1., .72, .36)) * .75 * tall * smoothstep(.36, .28, abs(side)) * smoothstep(.34, .26, abs(fract(y) - .5)); }
    }
    if (slot == 0) col += uSheen * pow(max(dot(N, normalize(k.xyz + normalize(uCam - vP))), 0.), 22.) * (.25 + .75 * sh) * att;
    ln *= clamp(1.4 - w * 1.2, 0., 1.);
    if (uRule.w > 0.) { vec2 c = vP.xz + halfG(), d = abs(c - uRule.w * floor(c / uRule.w + .5)); float major = 1. - smoothstep(.05, .05 + w, min(d.x, d.y)); if (top && vC.r < .5) col = mix(col, uRule.rgb * (lt + .05), max(ln * uLine, major * .46)); } else col *= 1. - uLine * ln;
    col = col / (1. + max(max(col.r, max(col.g, col.b)) - .92, 0.) * .55);
    vec2 sp = vec2(gl_FragCoord.x, gl_FragCoord.y - uRes.z) / uRes.xy; sp.y = 1. - sp.y;
    float f = uFade.y > uFade.x ? smoothstep(uFade.x, uFade.y, dot(sp, uFade.zw)) : 1.; if (uWorld.z > 0.) { vec2 q = max(abs(vP.xz) - uWorld.xy, 0.); f *= 1. - smoothstep(0., uWorld.z, length(q)); }
    vec4 eg = clamp(vec4(sp.y, 1. - sp.y, 1. - sp.x, sp.x) / max(uFade2, vec4(1e-5)), 0., 1.); f *= eg.x * eg.y * eg.z * eg.w;
    o = vec4(mix(uBg, srgb(col), f), 1.);
  }`;
  const VS_BALL = `#version 300 es
  precision highp float; layout(location=0) in vec3 aP; uniform mat4 uVP; uniform vec4 uBall; uniform vec3 uSquash; out vec3 vP, vN;
  void main() { vN = normalize(aP / uSquash); vP = aP * uSquash * uBall.w + uBall.xyz; gl_Position = uVP * vec4(vP, 1.); }`;
  const FS_BALL = (polar) => GLSL_HEAD + (polar ? GLSL_POLAR : GLSL_GRID) + `
  in vec3 vP, vN; uniform vec3 uCam; out vec4 o;
  void main() {
    vec3 N = normalize(vN), V = normalize(uCam - vP); vec4 k = keyLight(vP); float nl = max(dot(N, k.xyz), 0.); float sh = marchShadow(vP + N * .1, k.xyz, k.w);
    float wide = wideAt(vP.xz); float ao = mix(.35, 1., clamp((vP.y - wide + uBall.w * .3) / uBall.w, 0., 1.));
    float up = N.y * .5 + .5; vec3 c = uBallCol * (uSun * nl * sh * 1.15 + uSky * ao * mix(.45, 1.05, up));
    float sp = pow(max(dot(N, normalize(k.xyz + V)), 0.), 30.) * sh; float fr = pow(1. - max(dot(N, V), 0.), 4.);
    c += sp * .2 + fr * vec3(.16, .3, .22) * uSky * ao + uBallCol * uGlow * .5; o = vec4(srgb(c), 1.);
  }`;
  const M4 = {
    mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) o[j * 4 + i] = a[i] * b[j * 4] + a[4 + i] * b[j * 4 + 1] + a[8 + i] * b[j * 4 + 2] + a[12 + i] * b[j * 4 + 3]; return o; },
    persp(f, as, n, r) { const t = 1 / Math.tan(f / 2), o = new Float32Array(16); o[0] = t / as; o[5] = t; o[10] = (r + n) / (n - r); o[11] = -1; o[14] = 2 * r * n / (n - r); return o; }
  };
  class Relief {
    constructor() {
      this.cv = document.createElement('canvas');
      const gl = this.gl = this.cv.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
      if (!gl) return;
      this.P = {};
      this.vaPin = this.vao(BOX, [[0, 3, 24, 0], [1, 3, 24, 12]]); this.vaBall = this.vao(BALL, [[0, 3, 12, 0]]);
      this.blank = this.tex(1, 1, gl.RGBA8, gl.UNSIGNED_BYTE, new Uint8Array([16, 19, 18, 255]), gl.LINEAR);
      this.ok = true;
    }
    /* Shaders compile in parallel off the main thread; ready() says when a pair can be used. */
    progs(polar) { const k = polar ? 'p' : 'g'; return this.P[k] || (this.P[k] = { pin: this.prog(VS_PIN(polar), FS_PIN(polar)), ball: this.prog(VS_BALL, FS_BALL(polar)) }); }
    prog(v, f) { const gl = this.gl, p = gl.createProgram(); [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]].forEach(([t, s]) => { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); }); gl.linkProgram(p); return { p, u: null }; }
    linked(q) {
      const gl = this.gl, par = this.par ??= gl.getExtension('KHR_parallel_shader_compile') || {}; if (q.u) return true; if (par.COMPLETION_STATUS_KHR && !gl.getProgramParameter(q.p, par.COMPLETION_STATUS_KHR)) return false;
      if (!gl.getProgramParameter(q.p, gl.LINK_STATUS)) { if (!this.bad) console.error(gl.getProgramInfoLog(q.p), gl.getAttachedShaders(q.p).map((h) => gl.getShaderInfoLog(h)).join('\n')); this.bad = true; return false; }
      q.u = {}; for (let i = 0; i < gl.getProgramParameter(q.p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(q.p, i).name; q.u[n] = gl.getUniformLocation(q.p, n); } return true;
    }
    ready(polar) { const P = this.progs(polar); return [P.pin, P.ball].map((q) => this.linked(q)).every(Boolean); }
    vao(data, at) { const gl = this.gl, a = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); at.forEach(([i, n, s, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, s, o); }); gl.bindVertexArray(null); return { a, n: data.length / (at[0][2] / 4) }; }
    tex(w, h, f, t, d, fl) { const gl = this.gl, x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texImage2D(gl.TEXTURE_2D, 0, f, w, h, 0, gl.RGBA, t, d); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, fl); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, fl); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return x; }
    image(src) { const gl = this.gl, x = this.tex(1, 1, gl.RGBA8, gl.UNSIGNED_BYTE, null, gl.LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8); return x; }
    field(n, m) {
      const gl = this.gl, k = n * m, F = { n, m, h: new Float32Array(k), v: new Float32Array(k), d: new Float32Array(k), H: new Float32Array(k * 4), C: new Uint8Array(k * 4).fill(255), t1: new Float32Array(k), max: 1 };
      F.tH = this.tex(n, m, gl.RGBA16F, gl.FLOAT, null, gl.LINEAR); F.tC = this.tex(n, m, gl.RGBA8, gl.UNSIGNED_BYTE, null, gl.NEAREST); return F;
    }
    /* rings: array of segment counts, one per unit of radius. Data texture is (max segments) x (rings). */
    polar(segs) {
      const gl = this.gl, n = Math.max(...segs), m = segs.length, F = this.field(n, m), idx = []; F.segs = segs; F.polar = true; F.R = new Float32Array(m * 4);
      segs.forEach((s, i) => { for (let j = 0; j < s; j++) idx.push(j, i); }); F.count = idx.length / 2; F.tR = this.tex(m, 1, gl.RGBA32F, gl.FLOAT, null, gl.NEAREST);
      const a = F.va = gl.createVertexArray(); gl.bindVertexArray(a); [[BOX, [[0, 3, 24, 0], [1, 3, 24, 12]]], [new Float32Array(idx), [[2, 2, 8, 0]]]].forEach(([d, at]) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); at.forEach(([i, c, st, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, c, gl.FLOAT, false, st, o); if (i === 2) gl.vertexAttribDivisor(2, 1); }); }); gl.bindVertexArray(null);
      return F;
    }
    uploadPolar(F, colors) {
      const gl = this.gl, { n, m, h, H, segs, R } = F; let mx = 0;
      for (let i = 0; i < m; i++) { const s = segs[i], o = i * n, w = Math.max(2, Math.round(s / (6.2832 * (i + 1)) * 3.5)); let q = 0; for (let j = -w; j <= w; j++) q += h[o + ((j % s) + s) % s]; const k = 1 / (w * 2 + 1); for (let j = 0; j < s; j++) { const p = (o + j) * 4, v = h[o + j]; if (v > mx) mx = v; H[p] = v; H[p + 1] = q * k; q += h[o + (j + w + 1) % s] - h[o + (j - w + s) % s]; } }
      F.max = mx + 0.01; gl.bindTexture(gl.TEXTURE_2D, F.tH); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, m, gl.RGBA, gl.FLOAT, H); gl.bindTexture(gl.TEXTURE_2D, F.tR); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, m, 1, gl.RGBA, gl.FLOAT, R);
      if (colors) { gl.bindTexture(gl.TEXTURE_2D, F.tC); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, m, gl.RGBA, gl.UNSIGNED_BYTE, F.C); }
    }
    /* Copies heights in, adds a small blurred copy used for wide ambient shading, uploads both. */
    upload(F, colors) {
      const gl = this.gl, { n, m, h, H, t1 } = F, R = 3, q = 1 / (R * 2 + 1); let mx = 0;
      for (let j = 0; j < m; j++) { let s = 0; const o = j * n; for (let i = -R; i <= R; i++) s += h[o + Math.min(n - 1, Math.max(0, i))]; for (let i = 0; i < n; i++) { t1[o + i] = s * q; s += h[o + Math.min(n - 1, i + R + 1)] - h[o + Math.max(0, i - R)]; } }
      for (let i = 0; i < n; i++) { let s = 0; for (let j = -R; j <= R; j++) s += t1[Math.min(m - 1, Math.max(0, j)) * n + i]; for (let j = 0; j < m; j++) { const p = j * n + i; H[p * 4] = h[p]; H[p * 4 + 1] = s * q; if (h[p] > mx) mx = h[p]; s += t1[Math.min(m - 1, j + R + 1) * n + i] - t1[Math.max(0, j - R) * n + i]; } }
      F.max = mx + 0.01; gl.bindTexture(gl.TEXTURE_2D, F.tH); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, m, gl.RGBA, gl.FLOAT, H);
      if (colors) { gl.bindTexture(gl.TEXTURE_2D, F.tC); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, m, gl.RGBA, gl.UNSIGNED_BYTE, F.C); }
    }
    camera(c, W, H) {
      const f = c.fov, D = (H / 2) / Math.tan(f / 2) / c.px, sp = Math.sin(c.pitch), cp = Math.cos(c.pitch), sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
      const z = [cp * sy, sp, cp * cy], y = [-sp * sy, cp, -sp * cy], x = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]], e = [c.x + z[0] * D, c.y + z[1] * D, c.z + z[2] * D];
      const V = new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1]);
      c.eye = e; c.X = x; c.Y = y; c.Z = z; c.D = D; c.W = W; c.H = H; c.VP = M4.mul(M4.persp(f, W / H, Math.max(1, D * 0.15), D * 3 + 200), V); return c;
    }
    /* Screen point (CSS px inside the stage) to a point on the plane y = h. */
    pick(c, px, py, h) {
      const t = Math.tan(c.fov / 2), a = (px / c.W * 2 - 1) * t * c.W / c.H, b = (1 - py / c.H * 2) * t, d = [0, 1, 2].map((i) => c.X[i] * a + c.Y[i] * b - c.Z[i]), k = (h - c.eye[1]) / d[1];
      return k > 0 ? [c.eye[0] + d[0] * k, c.eye[2] + d[2] * k] : null;
    }
    begin(w, h) { const c = this.cv; if (c.width < w || c.height < h) { c.width = Math.max(c.width, w); c.height = Math.max(c.height, h); } this.w = w; this.h = h; const gl = this.gl; gl.viewport(0, c.height - h, w, h); gl.scissor(0, c.height - h, w, h); gl.enable(gl.SCISSOR_TEST); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); }
    /* clip: [first, last] pixel row to draw, or nothing for the whole stage. */
    draw(F, s, cam, out, clip) {
      const gl = this.gl, w = out.width, h = out.height; this.begin(w, h); const y0 = clip ? clip[0] : 0, rows = (clip ? clip[1] : h) - y0; if (rows < 1) return; gl.scissor(0, this.cv.height - y0 - rows, w, rows); const bg = s.bg, cl = s.clear || bg;
      gl.clearColor(cl[0], cl[1], cl[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const PR = this.progs(F.polar), L = s.key, b = s.ball || [0, -999, 0, 0.01], set = (P) => {
        const u = P.u; gl.useProgram(P.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, F.tH); gl.uniform1i(u.uH, 0); gl.uniform2i(u.uG, F.n, F.m); gl.uniform1f(u.uMax, F.max); gl.uniform4f(u.uKey, L[0], L[1], L[2], L[3]); gl.uniform1f(u.uSoft, s.soft); gl.uniform3fv(u.uSun, s.sun); gl.uniform3fv(u.uSky, s.sky);
        gl.uniform4f(u.uBall, b[0], b[1], b[2], b[3]); gl.uniform3fv(u.uBallCol, s.ballCol || [0.004, 0.17, 0.062]); gl.uniform1f(u.uGlow, s.glow || 0); gl.uniformMatrix4fv(u.uVP, false, cam.VP); if (u.uCam) gl.uniform3fv(u.uCam, cam.eye); if (u.uRows) gl.uniform2f(u.uRows, s.rows ? s.rows[0] : 0, s.rows ? s.rows[1] : F.m); if (F.polar) { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, F.tR); gl.uniform1i(u.uRing, 4); } return u;
      };
      let u = set(PR.pin); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, F.tC); gl.uniform1i(u.uC, 1);
      if (!F.polar) { for (let i = 0; i < 3; i++) { gl.activeTexture(gl.TEXTURE5 + i); gl.bindTexture(gl.TEXTURE_2D, (s.img && s.img[i]) || this.blank); gl.uniform1i(u['uImg' + i], 5 + i); } gl.uniform4fv(u['uSlot[0]'], s.slots || new Float32Array(12)); }
      gl.uniform1f(u.uLit, s.lit || 0); gl.uniform2fv(u.uFloor, s.floor || [0, 0]); gl.uniform4fv(u.uRule, s.rule || [0, 0, 0, 0]); gl.uniform1f(u.uBase, s.base ?? -3); gl.uniform3f(u.uBg, bg[0], bg[1], bg[2]); gl.uniform4fv(u.uFade, s.fade || [0, 0, 0, 0]); gl.uniform4fv(u.uWorld, s.world || [0, 0, 0, 0]); gl.uniform4fv(u.uFade2, s.edge || [0, 0, 0, 0]); gl.uniform1f(u.uLine, s.line ?? 0.1); gl.uniform1f(u.uFall, s.fall ?? 0.0011); gl.uniform1f(u.uSheen, s.sheen ?? 0.03); gl.uniform3f(u.uRes, w, h, this.cv.height - h);
      gl.bindVertexArray(F.polar ? F.va : this.vaPin.a); if (s.rows) { gl.uniform2i(u.uWin, 0, 1); gl.drawArraysInstanced(gl.TRIANGLES, 0, this.vaPin.n, 1); gl.uniform2i(u.uWin, s.rows[0], 2); gl.drawArraysInstanced(gl.TRIANGLES, 0, this.vaPin.n, F.n * (s.rows[1] - s.rows[0])); } else { if (u.uWin) gl.uniform2i(u.uWin, 0, 0); gl.drawArraysInstanced(gl.TRIANGLES, 0, this.vaPin.n, F.polar ? F.count : F.n * F.m); }
      if (s.ball) { gl.disable(gl.CULL_FACE); u = set(PR.ball); gl.uniform3fv(u.uSquash, s.squash || [1, 1, 1]); gl.bindVertexArray(this.vaBall.a); gl.drawArrays(gl.TRIANGLES, 0, this.vaBall.n); }
      gl.bindVertexArray(null); out.getContext('2d').drawImage(this.cv, 0, y0, w, rows, 0, y0, w, rows);
    }
  }

  NV.Relief = Relief;
  NV.BALL = BALL;
})(window.Novaryn);
