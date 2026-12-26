// EYE: looks at the webcam picture and repairs it only when it is poor (dark room, cheap webcam, light behind the person).
// A good picture goes to the hand / face tracking untouched. A poor one goes through a small shader: noise smoothing, then every area is
// lifted according to its own brightness (so a dark hand in front of a bright window comes up too), then local contrast.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const VS = '#version 300 es\nout vec2 uv; void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }';
const HEAD = '#version 300 es\nprecision highp float; in vec2 uv; out vec4 o; uniform sampler2D t, old; uniform float k, lod, keep; uniform vec2 px;\nfloat L(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }\n';
// 1: shrink properly + average over time where nothing moves (grain changes every frame, the room doesn't)
const F1 = HEAD + `void main(){
  vec3 c = textureLod(t, uv, lod).rgb, p = texture(old, uv).rgb, a = vec3(0.0), b = vec3(0.0);
  for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) { vec2 q = uv + vec2(i, j) * px; a += textureLod(t, q, lod).rgb; b += texture(old, q).rgb; }
  float d = abs(L(a) - L(b)) / 25.0, l = L(b) / 25.0;                       // change of a small area: grain cancels out in it, a moving hand doesn't
  o = vec4(mix(p, c, max(keep, smoothstep(0.012 + 0.02 * l, 0.03 + 0.08 * l, d))), 1.0); }`;
// 2: smooth what is left, lift every area by its own brightness, local contrast
const F2 = HEAD + `void main(){
  vec3 c = texture(t, uv).rgb, s = c; float w = 1.0, l = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) l += L(texture(t, uv + vec2(i, j) * px).rgb) / 9.0;
  for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) { if (i == 0 && j == 0) continue;
    vec3 q = texture(t, uv + vec2(i, j) * px).rgb; float d = (L(q) - l) / (0.025 + l * 0.16), g = exp(-d * d - float(i * i + j * j) * 0.12); s += q * g; w += g; }
  c = mix(c, s / w, k);
  float m = max(0.5 * L(textureLod(t, uv, 4.0).rgb) + 0.5 * L(textureLod(t, uv, 6.0).rgb), 0.012);
  float up = mix(m, max(m, 0.5 * pow(m / 0.5, 0.3)), k);
  c = c * up / m; float y = L(c); c = mix(c, vec3(y), 0.35 * k);             // less colour: colour grain is the worst part
  o = vec4(clamp(up + (c - up) * (1.0 + 0.3 * k), 0.0, 1.0), 1.0); }`;

export class Eye {
  constructor(video) {
    this.video = video; this.need = 0; this.k = 0; this.fps = 30; this.nextLook = 0; this.lastTime = -1; this.lastFrame = 0; this.lastHand = 0; this.width = 400; this.keep = 0.16;
    this.m = document.createElement('canvas'); this.m.width = 64; this.m.height = 36; this.mx = this.m.getContext('2d', { willReadFrequently: true });
    this.c = document.createElement('canvas');
    const g = this.gl = this.c.getContext('webgl2', { antialias: false, depth: false, preserveDrawingBuffer: true });
    if (!g) return;
    const prog = (fs) => { const p = g.createProgram();
      for (const [type, src] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, fs]]) { const s = g.createShader(type); g.shaderSource(s, src); g.compileShader(s);
        if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error('eye shader: ' + g.getShaderInfoLog(s)); g.attachShader(p, s); }
      g.linkProgram(p); g.useProgram(p); g.uniform1i(g.getUniformLocation(p, 'old'), 1);
      p.u = Object.fromEntries(['k', 'lod', 'keep', 'px'].map((n) => [n, g.getUniformLocation(p, n)])); return p; };
    try { this.p1 = prog(F1); this.p2 = prog(F2); } catch (e) { console.error(e); this.gl = null; return; }
    this.half = !!g.getExtension('EXT_color_buffer_float') || !!g.getExtension('EXT_color_buffer_half_float');   // finer steps than 8 bit in the dark
    const tex = () => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); for (const [a, b] of [[g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, a, b); return t; };
    this.src = tex(); this.acc = [0, 1].map(() => ({ t: tex(), f: g.createFramebuffer() }));
  }

  // light = what to tell the user: 0 good, else how strong the repair is
  get boost() { return this.k; }

  // how much help the picture needs, 0..1: dark overall, or a big part of it lost in the shadows
  look(src = this.video) {
    this.mx.drawImage(src, 0, 0, 64, 36); const d = this.mx.getImageData(0, 0, 64, 36).data, v = [];
    for (let i = 0; i < d.length; i += 4) v.push((d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255);
    v.sort((a, b) => a - b); const at = (q) => v[Math.floor(q * (v.length - 1))];
    this.mid = at(0.5);
    return clamp(Math.max((0.36 - at(0.5)) / 0.2, (0.13 - at(0.3)) / 0.09), 0, 1);
  }

  draw(src, k) {
    const g = this.gl, w = src.videoWidth || src.width, h = src.videoHeight || src.height, s = Math.min(1, this.width / w), W = Math.round(w * s), H = Math.round(h * s);
    let first = this.stale; this.stale = false;
    if (this.c.width !== W || this.c.height !== H || !this.sized) {
      this.sized = first = true; this.c.width = W; this.c.height = H; g.viewport(0, 0, W, H);
      for (const a of this.acc) { g.bindTexture(g.TEXTURE_2D, a.t);
        if (this.half) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, W, H, 0, g.RGBA, g.HALF_FLOAT, null); else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, W, H, 0, g.RGBA, g.UNSIGNED_BYTE, null);
        g.generateMipmap(g.TEXTURE_2D); g.bindFramebuffer(g.FRAMEBUFFER, a.f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, a.t, 0); }
    }
    const [now, old] = this.acc; this.acc.reverse();
    g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, old.t);
    g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, this.src);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, src); g.generateMipmap(g.TEXTURE_2D);
    const run = (p, f) => { g.useProgram(p); g.uniform1f(p.u.k, k); g.uniform1f(p.u.keep, first ? 1 : this.keep); g.uniform2f(p.u.px, 1 / W, 1 / H); g.uniform1f(p.u.lod, Math.max(0, Math.log2(w / W)));
      g.bindFramebuffer(g.FRAMEBUFFER, f); g.drawArrays(g.TRIANGLES, 0, 3); };
    run(this.p1, now.f);
    g.bindTexture(g.TEXTURE_2D, now.t); g.generateMipmap(g.TEXTURE_2D); run(this.p2, null);
    return this.c;
  }

  // call once per screen frame; returns what the trackers should look at: the video itself, or the repaired copy
  see(now, handFound) {
    const v = this.video;
    if (!this.gl || v.readyState < 2) return v;
    if (v.currentTime === this.lastTime) return this.out || v;
    if (this.lastFrame) this.fps += (1000 / Math.max(5, now - this.lastFrame) - this.fps) * 0.08;
    this.lastTime = v.currentTime; this.lastFrame = now;
    if (now > this.nextLook) { this.nextLook = now + 400; this.need += (this.look() - this.need) * (this.looked ? 0.35 : 1); this.looked = true; }
    if (handFound) this.lastHand = now;
    // no hand for a while in poor light: try stronger and weaker repairs in turn; the one that finds the hand stays while it is in view
    const lost = now - this.lastHand > 1200;
    if (lost) this.k = this.need < 0.12 ? 0 : clamp(this.need * [1, 0.6, 1.4][Math.floor(now / 350) % 3], 0, 1);
    else if (this.need < 0.06) this.k = 0;
    if (this.k > 0) this.out = this.draw(v, this.k); else { this.out = v; this.stale = true; }
    return this.out;
  }
}
