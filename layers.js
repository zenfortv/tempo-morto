// Layers: each one is a shader look over the same geometry.
// All share one uniforms object so palette / audio changes are instant.
import * as THREE from 'three';

export const PALETTES = [
  // REAL = the colours of the drawing itself (k-means of the picture, per model: models.json "pal"). The others recolour everything,
  // drawing and wall included: dark parts -> bg, middle -> base, light -> hi. acc = accent light, ui = text colour.
  { name: 'REAL', real: true, bg: '#070707', base: '#7d7d7d', hi: '#f2f2f2', acc: '#ffffff', ui: '#f2f2f2' },
  { name: 'PURPLE',         bg: '#0a0316', base: '#7b18e0', hi: '#ff9dfb', acc: '#ff3df2', ui: '#d58bff' },
  { name: 'DARK BLUE NEON', bg: '#01031a', base: '#1a2bff', hi: '#3df5ff', acc: '#00e5ff', ui: '#4fd8ff' },
  { name: 'RED N WHITE',    bg: '#120103', base: '#e00f1f', hi: '#ffffff', acc: '#ff3030', ui: '#ff6b6b' },
  { name: 'ACID GREEN',     bg: '#030a01', base: '#3fae00', hi: '#e2ff2e', acc: '#b6ff00', ui: '#c6ff00' },
  { name: 'BLACK N WHITE',  bg: '#070707', base: '#7d7d7d', hi: '#f2f2f2', acc: '#ffffff', ui: '#f2f2f2' },
];
// brightness -> palette colour
export const DUO = `vec3 duo(float y){ y = pow(clamp(y, 0.0, 1.0), 0.6); return mix(mix(uBg, uBase, smoothstep(0.04, 0.5, y)), uHi, smoothstep(0.48, 0.95, y)); }`;

export const uniforms = {
  uTime:  { value: 0 },
  uAudio: { value: 0 },
  uSlice: { value: 9 },      // height of the scan line; 9 = away
  uBg:    { value: new THREE.Color() },
  uBase:  { value: new THREE.Color() },
  uHi:    { value: new THREE.Color() },
  uAcc:   { value: new THREE.Color() },
  uPx:    { value: 1 },
  // REAL layer: the drawing projected from the front, in the mesh's own orientation
  uReal:    { value: null },
  uRealOn:  { value: 0 },
  uRealMat: { value: new THREE.Matrix3() },
  uRealMin: { value: new THREE.Vector2(-1, -1) },
  uRealMax: { value: new THREE.Vector2(1, 1) },
  // MIRROR reflects the wall photo of the place
  uEnv:     { value: null },
  uEnvOn:   { value: 0 },
  uColorOn: { value: 0 },
  uPrev:    { value: null }, uPrevOn: { value: 0 }, uProj: { value: null },   // MIRROR feedback: last frame
  uTint:    { value: 0 },      // 1 = a colour palette is on: recolour the drawing and the reflections
};

export function setPalette(p) {
  uniforms.uBg.value.set(p.bg);
  uniforms.uBase.value.set(p.base);
  uniforms.uHi.value.set(p.hi);
  uniforms.uTint.value = p.real ? 0 : 1;
  uniforms.uAcc.value.set(p.acc);
}

const COMMON = /* glsl */`
uniform float uTime, uSlice, uAudio, uPx;
uniform vec3 uBg, uBase, uHi, uAcc;
float scanK(float y){ float d = abs(y - uSlice); return (1.0 - smoothstep(0.0, 0.014, d)) * 0.9 + (1.0 - smoothstep(0.0, 0.13, d)) * 0.28; }      // bright core + glow
vec3 scanC(){ return uAcc / max(max(uAcc.r, max(uAcc.g, uAcc.b)), 0.02); }      // the piece's accent at full light (SPINE's own is nearly black)
float hash(vec3 p){ p = fract(p*0.3183099 + .1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash(i+vec3(0,0,0)),hash(i+vec3(1,0,0)),f.x), mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x), mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y), f.z); }
`;

const VERT = /* glsl */`
varying vec3 vObj; varying vec3 vN; varying vec3 vView;
void main(){
  vObj = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = -mv.xyz;
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG_HEAD = COMMON + /* glsl */`
varying vec3 vObj; varying vec3 vN; varying vec3 vView;
vec3 nrm(){ vec3 n = normalize(vN); return gl_FrontFacing ? n : -n; }
float fres(vec3 n){ return 1.0 - abs(dot(n, normalize(vView))); }
float lightK(vec3 n){ return clamp(dot(n, normalize(vec3(0.4, 0.8, 0.6))), 0.0, 1.0); }
`;

// --- 4. contour / topographic lines
const FRAG_CONTOUR = FRAG_HEAD + /* glsl */`
float iso(float v, float w){ float f = abs(fract(v) - 0.5); return 1.0 - smoothstep(0.0, fwidth(v) * w, 0.5 - f); }
void main(){
  vec3 n = nrm();
  float k = lightK(n);
  float a = iso(vObj.y * 26.0 - uTime * 0.6, 1.2);
  float b = iso(length(vObj.xz) * 14.0, 1.0) * 0.45;
  vec3 c = uBg + uBase * k * 0.22;
  c = mix(c, uHi, a);
  c = mix(c, uAcc, b * (0.4 + uAudio));
  c += uHi * pow(fres(n), 4.0) * 0.35 + scanC() * scanK(vObj.y);
  gl_FragColor = vec4(c, 1.0);
}`;

// --- real: the drawing's own pixels, projected onto the model from the front (like the mesh was made from it)
const VERT_REAL = /* glsl */`
uniform mat3 uRealMat;
varying vec3 vObj; varying vec3 vN; varying vec3 vView; varying vec3 vA; varying vec3 vAN;
void main(){
  vObj = position;
  vA = uRealMat * position;                 // as authored: x right, y up, z towards the viewer
  vAN = uRealMat * normal;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = -mv.xyz;
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG_REAL = FRAG_HEAD + /* glsl */`
uniform float uTint;
${DUO}
uniform sampler2D uReal; uniform float uRealOn; uniform vec2 uRealMin, uRealMax;
varying vec3 vA; varying vec3 vAN;
void main(){
  vec3 n = nrm();
  float key = clamp(dot(n, normalize(vec3(-0.45, 0.75, 0.55))), 0.0, 1.0);
  float rim = pow(1.0 - abs(dot(n, normalize(vView))), 3.0);
  vec3 c;
  if (uRealOn > 0.5) {
    vec2 uv = (vA.xy - uRealMin) / (uRealMax - uRealMin);
    vec3 tex = texture2D(uReal, uv).rgb;
    vec3 avg = texture2D(uReal, uv, 6.0).rgb;            // blurred colour for faces seen edge-on (no streaks)
    float facing = abs(normalize(vAN).z);
    c = mix(avg, tex, smoothstep(0.15, 0.55, facing));
    if (uTint > 0.5) c = duo(dot(c, vec3(0.299, 0.587, 0.114)) * 3.4 + 0.02);
    if (vAN.z < 0.0) c *= 0.78;                           // back: the drawing seen through, a bit darker
    c *= 0.62 + 0.5 * key;
    c += rim * 0.12;
  } else {
    c = mix(uBase * 0.25, uHi, 0.1 + key * 0.8) + uHi * rim * 0.3;
  }
  c *= 1.0 + uAudio * 0.3;                             // breathes with the kick
  c += scanC() * scanK(vObj.y);      // the scan line, when it passes
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

// --- mirror: liquid chrome. A bright photo studio + the real wall + the last frame (so the piece mirrors itself, again and again).
// "sn" = normals smoothed over the mesh (main.js smoothNormals): chrome shows every bump, so the reflections use a polished version of the surface.
const VERT_MIRROR = /* glsl */`
attribute vec3 sn;
varying vec3 vObj; varying vec3 vN; varying vec3 vView; varying vec3 vRaw;
void main(){
  vObj = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = -mv.xyz; vN = normalize(normalMatrix * sn); vRaw = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG_MIRROR = FRAG_HEAD + /* glsl */`
varying vec3 vRaw;
uniform sampler2D uEnv, uPrev; uniform float uEnvOn, uColorOn, uTint, uPrevOn; uniform mat4 uProj;
${DUO}
float box(float v, float a, float b, float soft){ return smoothstep(a - soft, a + soft, v) * smoothstep(b + soft, b - soft, v); }
// studio lights in direction r, already blurred by w (0 = sharp)
vec3 studio(vec3 r, float w){
  float s = 0.04 + w * 0.8;
  vec3 e = mix(vec3(0.05, 0.055, 0.065), vec3(0.34, 0.37, 0.42), smoothstep(-0.15, 1.0, r.y));                 // room: light falling from above
  e = mix(e, vec3(0.17, 0.16, 0.155), smoothstep(-0.12, -0.9, r.y));                                             // floor bounce
  e *= 1.0 - 0.8 * box(r.y, -0.16, 0.05, 0.05 + w);                                                            // dark horizon: gives chrome its contrast
  e += 1.9 * box(r.y, 0.6, 0.84, s) * box(r.x, -0.5, 0.34, s);                                                // big soft box above
  e += 1.5 * box(r.x, 0.7, 0.82, s) * box(r.y, -0.45, 0.62, s * 1.5);                                         // tall strip right
  e += vec3(0.85, 0.95, 1.1) * box(r.x, -0.9, -0.78, s) * box(r.y, -0.5, 0.5, s * 1.5);                        // cooler strip left
  e += 0.45 * box(r.y, -0.62, -0.52, s) * box(r.x, -0.5, 0.5, s * 2.0);                                          // low light
  e += 1.6 * box(r.x + r.y * 0.35 - sin(uTime * 0.4) * 1.3, -0.035, 0.035, 0.04 + w) * smoothstep(-0.4, 0.3, r.z);   // slow glint travelling over it
  return e;
}
void main(){
  vec3 n = normalize(vN); if (dot(vRaw, vView) < 0.0) n = -n;                                                   // side from the true surface
  vec3 v = normalize(vView);
  float nv = dot(n, v); if (nv < 0.04) { n = normalize(n + v * (0.04 - nv)); nv = 0.04; }                        // smoothed normal must not look away
  // where the surface bends faster than a pixel can show, blur the reflection instead of letting it sparkle (specular antialiasing)
  float w = clamp(0.02 + 0.45 * length(fwidth(n)), 0.0, 0.45);
  vec3 r = reflect(-v, n);
  vec3 e = studio(r, w);
  if (uEnvOn > 0.5) {                       // the real place around it
    vec3 ph = textureLod(uEnv, vec2(0.5 - r.x * 0.48, 0.5 + r.y * 0.48), 1.5 + w * 9.0).rgb;
    ph = mix(vec3(dot(ph, vec3(0.299, 0.587, 0.114))), ph, uColorOn);
    e = e * 0.9 + ph * 0.6;
  }
  if (uPrevOn > 0.5) {                      // feedback: follow the reflection a little way, look up what was on screen there one frame ago
    vec4 q = uProj * vec4(-vView + r * 0.5, 1.0); vec2 uv = q.xy / q.w * 0.5 + 0.5;
    vec2 m = smoothstep(0.0, 0.08, uv) * smoothstep(1.0, 0.92, uv);
    vec3 p = min(textureLod(uPrev, uv, 0.5 + w * 7.0).rgb, 1.6);
    float a = 0.55 * m.x * m.y * smoothstep(0.75, -0.2, r.z);      // rays coming back to the viewer see the studio, the others see the scene
    e = mix(e, p * 1.15, a);
  }
  float f = 0.86 + 0.14 * pow(1.0 - nv, 5.0);
  vec3 c = e * f;
  if (uTint > 0.5) { float y = dot(c, vec3(0.299, 0.587, 0.114)); c = duo(y * 0.8) * (0.55 + 0.75 * y); }
  c = 1.2 * (1.0 - exp(-c * 0.95)); c = mix(c, c * c * 1.15, 0.35);                                                                            // soft shoulder: lights glow, never clip flat
  c *= 1.0 + uAudio * 0.3;
  c += scanC() * scanK(vObj.y);
  gl_FragColor = vec4(c, 1.0);
}`;

// --- 3. points
const VERT_POINTS = COMMON + /* glsl */`
varying float vH; varying float vScan;
void main(){
  vec3 p = position;
  float nz = noise(p * 4.0 + vec3(0.0, uTime * 0.4, 0.0));
  p += normal * (nz - 0.5) * (0.02 + uAudio * 0.18);
  vH = p.y * 0.5 + 0.5;
  vScan = 1.0 - smoothstep(0.0, 0.07, abs(p.y - uSlice));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uPx * (1.35 + nz * 0.9 + vScan * 2.0) * (3.6 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG_POINTS = /* glsl */`
uniform vec3 uBase, uHi, uAcc;
varying float vH; varying float vScan;
vec3 scanC(){ return uAcc / max(max(uAcc.r, max(uAcc.g, uAcc.b)), 0.02); }
void main(){
  vec2 d = gl_PointCoord - 0.5;
  if (dot(d, d) > 0.25) discard;
  vec3 c = mix(uBase, uHi, 0.35 + 0.65 * vH) * 0.95 + scanC() * vScan;
  gl_FragColor = vec4(c, 1.0);
}`;

function mat(frag, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, ...(opts.extra || {}) },
    vertexShader: opts.vert || VERT,
    fragmentShader: frag,
    side: opts.side ?? THREE.FrontSide,
    transparent: !!opts.additive,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: !opts.additive,
  });
}

// each layer builds the objects to show for one geometry
export const LAYERS = [
  { name: 'REAL', bloom: 0.04, real: true, build(g) {
      return [new THREE.Mesh(g, mat(FRAG_REAL, { vert: VERT_REAL, side: THREE.DoubleSide }))];
  } },
  { name: 'MIRROR', bloom: 0.2, mirror: true, build(g) {
      return [new THREE.Mesh(g, mat(FRAG_MIRROR, { vert: VERT_MIRROR, side: THREE.DoubleSide }))];
  } },
  { name: 'CONTOUR', bloom: 0.4, build(g) {
      return [new THREE.Mesh(g, mat(FRAG_CONTOUR, { side: THREE.DoubleSide }))];
  } },
  { name: 'POINTS', bloom: 0.55, auto: true, build(g) {
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', g.getAttribute('position'));
      pg.setAttribute('normal', g.getAttribute('normal'));
      return [new THREE.Points(pg, mat(FRAG_POINTS, { vert: VERT_POINTS, additive: true }))];
  } },
];
