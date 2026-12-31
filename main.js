import * as THREE from 'three';
import { GLTFLoader } from 'three/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/jsm/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/jsm/postprocessing/OutputPass.js';
import { LAYERS, PALETTES, DUO, uniforms, setPalette } from './layers.js';
import { Hands, trackingFiles, toScreen, toCursor } from './hands.js';
import { loading } from './load.js';
import { Head } from './head.js';
import { Eye } from './eye.js';
import { Cross, CANS, CAPS } from './cross.js';
import { Sound, TRACKS } from './sound.js';
import { Arcade } from './arcade.js';
import { Shake } from './shake.js';
import { t as tr, put, setLang, lang } from './lang.js';

const $ = (id) => document.getElementById(id);
const body = document.body;
const isMobile = matchMedia('(pointer: coarse)').matches;

// ---------- renderer / scene
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const PX = Math.min(devicePixelRatio, isMobile ? 1.5 : 2);
renderer.setPixelRatio(PX);
uniforms.uPx.value = PX;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
// distance that fits a 2-unit model: closer on wide screens, further on phones in portrait
const baseZ = () => { const a = innerWidth / innerHeight; return a < 0.8 ? 4.0 / a : 4.4; };
camera.position.set(0, 0, 4.6);
const pivot = new THREE.Group();
scene.add(pivot);
const holder = new THREE.Group();   // per-model base rotation
pivot.add(holder);

// ---------- wall: the real place the piece was painted. PHOTO = flat print, RELIEF = the photo pushed into 3D by its
// depth map (floor, sink, door come forward), POINTS = the same as a scanned point cloud. The piece's shadow falls on it.
const WALL_Z = -2.4;
const WALL_MODES = ['RELIEF', 'POINTS', 'PHOTO', 'OFF'];
const texLoader = new THREE.TextureLoader();
const wallTex = new Map();
function greyTex(v = 128) {
  const c = document.createElement('canvas'); c.width = c.height = 4;
  const x = c.getContext('2d'); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(0, 0, 4, 4);
  return new THREE.CanvasTexture(c);
}
function concreteTex() {   // fallback wall for models without a photo
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d'); x.fillStyle = '#8a8a88'; x.fillRect(0, 0, 512, 512);
  const d = x.getImageData(0, 0, 512, 512);
  for (let i = 0; i < d.data.length; i += 4) { const v = (Math.random() - 0.5) * 38; d.data[i] += v; d.data[i + 1] += v; d.data[i + 2] += v; }
  x.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.userData.aspect = 1; return t;
}
const flatDepth = greyTex(128); flatDepth.userData.ref = 0.5;
const wallU = {
  map: { value: null }, dmap: { value: flatDepth }, uDim: { value: 0.3 }, uColor: { value: 0 },
  uDepth: { value: 0 }, uRef: { value: 0.5 }, uPt: { value: 2 }, uTime: uniforms.uTime,
  uTint: { value: 0 }, uBg: uniforms.uBg, uBase: uniforms.uBase, uHi: uniforms.uHi,   // colour palettes
  uPaint: { value: null }, uCross: { value: 0 },   // CROSSING: spray layer over the photo
  uShadow: { value: null }, uLightVP: { value: new THREE.Matrix4() }, uShadowK: { value: 0.55 },
};
const WALL_VERT = `uniform sampler2D dmap; uniform float uDepth, uRef, uPt; uniform mat4 uLightVP;
  varying vec2 vUv; varying float vD; varying vec4 vL;
  void main(){ vUv = uv; float d = texture2D(dmap, uv).r; vD = d;
    vec3 p = position; p.z += (d - uRef) * uDepth;          // the painted wall stays on the plane, nearer things come out
    vL = uLightVP * modelMatrix * vec4(p, 1.0);              // where this bit of wall is, seen from the light
    vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
    gl_PointSize = uPt * (6.0 / -mv.z); }`;
const WALL_FRAG = (points) => `uniform vec3 uBg, uBase, uHi; uniform float uTint; ${DUO}
  uniform sampler2D map, uShadow, uPaint; uniform float uCross, uDim, uColor, uShadowK;
  varying vec2 vUv; varying float vD; varying vec4 vL;
  float shade(){                                              // soft silhouette shadow, 9 taps
    vec2 q = vL.xy / vL.w * 0.5 + 0.5; float s = 0.0;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += texture2D(uShadow, q + vec2(i, j) * 0.006).r;
    return s / 9.0 * step(0.0, q.x) * step(q.x, 1.0) * step(0.0, q.y) * step(q.y, 1.0); }
  void main(){ vec2 e = smoothstep(0.0, 0.14, vUv) * smoothstep(1.0, 0.86, vUv);
    ${points ? 'vec2 q = gl_PointCoord - 0.5; if (dot(q, q) > 0.25) discard;' : 'if (length(vec2(dFdx(vD), dFdy(vD))) > 0.03) discard;   // no rubber sheets at depth jumps'}
    vec3 c = texture2D(map, vUv).rgb; float g = dot(c, vec3(0.299, 0.587, 0.114));
    if (uTint > 0.5) c = duo(g * 0.9) * 0.8; else c = mix(vec3(g), c, uColor);
    c *= uDim * e.x * e.y * ${points ? '1.5' : '1.0'};
    c *= 1.0 - uShadowK * shade();
    if (uCross > 0.5) { vec4 s = texture2D(uPaint, vUv); c = mix(c, s.rgb, s.a); }
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;
const wallMat = new THREE.ShaderMaterial({ uniforms: wallU, vertexShader: WALL_VERT, fragmentShader: WALL_FRAG(false), depthWrite: true });
const wallPtsMat = new THREE.ShaderMaterial({ uniforms: wallU, vertexShader: WALL_VERT, fragmentShader: WALL_FRAG(true), depthWrite: true });
const wall = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 320, 320), wallMat);
const wallPts = new THREE.Points(new THREE.PlaneGeometry(1, 1, 420, 420), wallPtsMat);
for (const o of [wall, wallPts]) { o.position.z = WALL_Z; o.renderOrder = -2; o.frustumCulled = false; scene.add(o); }
// shadow: each frame the piece's silhouette is drawn from the light into a small texture; the wall reads it at its own
// (relief) surface, so the shadow is one even soft tone and follows both the object and the 3D wall
const LIGHT = new THREE.Vector3(0.42, -0.5, -1).normalize();
const shadowRT = new THREE.WebGLRenderTarget(isMobile ? 256 : 512, isMobile ? 256 : 512);
const lightCam = new THREE.OrthographicCamera(-1.8, 1.8, 1.8, -1.8, 0.1, 20);
lightCam.position.copy(LIGHT).multiplyScalar(-6); lightCam.lookAt(0, 0, 0); lightCam.updateMatrixWorld();
const shadowScene = new THREE.Scene(); shadowScene.background = new THREE.Color(0x000000);
const shadowMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
shadowMesh.matrixAutoUpdate = false; shadowMesh.frustumCulled = false; shadowScene.add(shadowMesh);
wallU.uShadow.value = shadowRT.texture;
const shadow = shadowMesh;   // geometry is set per model
function renderShadow() {
  holder.updateWorldMatrix(true, false);
  shadowMesh.matrix.copy(holder.matrixWorld); shadowMesh.matrixWorld.copy(holder.matrixWorld);
  renderer.setRenderTarget(shadowRT); renderer.render(shadowScene, lightCam); renderer.setRenderTarget(null);
  wallU.uLightVP.value.multiplyMatrices(lightCam.projectionMatrix, lightCam.matrixWorldInverse);
}
function loadTex(url, srgb, onload) {
  const t = texLoader.load(url, (t) => { t.userData.aspect = t.image.width / t.image.height; onload && onload(t); });
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.userData.aspect = 1; return t;
}
function depthRef(t, paint) {
  // depth value at the middle of the painting: that surface stays on the wall plane (where the shadow falls)
  const c = document.createElement('canvas'); c.width = t.image.width; c.height = t.image.height;
  const x = c.getContext('2d'); x.drawImage(t.image, 0, 0);
  const all = x.getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height);
  for (let i = 0; i < a.length; i++) a[i] = all[i * 4];
  t.userData.depth = { w: c.width, h: c.height, a };      // kept for aiming the spray at the relief
  const px = x.getImageData(Math.floor((paint[0] + paint[2]) / 2 * c.width), Math.floor((paint[1] + paint[3]) / 2 * c.height), 1, 1).data;
  return px[0] / 255;
}
function setWall(m) {
  const key = m.wall || '_concrete';
  const paint = m.paint || [0.25, 0.25, 0.75, 0.75];
  if (!wallTex.has(key)) {
    if (m.wall) {
      const e = { map: loadTex('walls/' + m.wall, true), dmap: null };
      e.dmap = loadTex('walls/' + m.wall.replace(/\.jpg$/, '_d.png'), false, (t) => {
        t.userData.ref = depthRef(t, paint); if (wallU.dmap.value === t) wallU.uRef.value = t.userData.ref; });
      e.dmap.userData.ref = 0.5;
      wallTex.set(key, e);
    } else wallTex.set(key, { map: concreteTex(), dmap: flatDepth });
  }
  const e = wallTex.get(key);
  wallU.map.value = e.map; wallU.dmap.value = e.dmap; wallU.uRef.value = e.dmap.userData.ref;
  uniforms.uEnv.value = e.map;
  // where the painting sits in the photo (fractions x0,y0,x1,y1): it gets lined up behind the 3D piece
  wall.userData.paint = paint;
}
// gentle camera drift + pointer/hand: the wall's depth gives parallax, so the room reads as 3D
const par = { x: 0, y: 0, tx: 0, ty: 0 };
addEventListener('pointermove', (e) => { par.tx = (e.clientX / innerWidth - 0.5) * 2; par.ty = (e.clientY / innerHeight - 0.5) * 2; });
// HEAD: the screen is a window. The camera sits where the viewer's eyes are and the picture is skewed (off-axis) so the plane at
// planeZ stays glued to the glass: the piece keeps its place, the room moves behind it. cx, cy = middle of the window on that plane.
let head = null;
const headOn = () => state.head && head;
function lookFromHead(planeZ, cx, cy, gain, lean) {
  const D = camera.position.z - planeZ, E = lean ? Math.max(D * Math.pow(head.d, 0.7), Math.min(D, 2.2)) : D;
  const ex = THREE.MathUtils.clamp(head.x * gain, -0.8, 0.8) * D, ey = THREE.MathUtils.clamp(head.y * gain, -0.5, 0.5) * D;
  camera.position.set(cx + ex, cy + ey, planeZ + E); camera.quaternion.identity(); camera.updateMatrixWorld();
  const hh = D * TAN / 2, hw = hh * camera.aspect, s = camera.near / E;
  camera.projectionMatrix.makePerspective((-hw - ex) * s, (hw - ex) * s, (hh - ey) * s, (-hh - ey) * s, camera.near, camera.far);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
function toggleHead() {
  if (!head) { if (!camStream) toggleGestures(); return; }     // starting the camera turns it on
  state.head = !state.head;
  if (state.head) head.recentre(); else camera.updateProjectionMatrix();
  syncButtons(); toast(state.head ? 'HEAD ON' : 'HEAD OFF');
}

function fitWall(dt) {
  if (state.cross) return fitCross(dt);
  const t = uniforms.uTime.value;
  par.x += (par.tx + Math.sin(t * 0.13) * 0.5 - par.x) * Math.min(1, dt * 1.5);
  par.y += (par.ty * 0.6 + Math.cos(t * 0.09) * 0.25 - par.y) * Math.min(1, dt * 1.5);
  const mode = WALL_MODES[state.wallMode];
  const amp = mode === 'OFF' || headOn() ? 0 : 0.45;
  // WALL ONLY: no piece, the photo in full light. What turned the piece now moves the viewer a little to the side
  pivot.visible = !state.solo; wallU.uShadowK.value = state.solo ? 0 : 0.55;
  camera.position.x = par.x * amp + (state.solo && amp ? Math.sin(view.yaw) * 0.9 : 0); camera.position.y = -par.y * amp * 0.6 + (state.solo && amp ? Math.sin(view.pitch) * 0.7 : 0);
  camera.lookAt(0, 0, 0);
  // size the photo so the painted piece on it looks as big as the 2-unit model, centred behind it
  const D = camera.position.z - WALL_Z, k = D / camera.position.z;
  const a = wallU.map.value?.userData.aspect || 1;
  const [x0, y0, x1, y1] = wall.userData.paint || [0.25, 0.25, 0.75, 0.75];
  const Wp = 2.2 * k / Math.max(x1 - x0, (y1 - y0) / a);
  for (const o of [wall, wallPts]) {
    o.scale.set(Wp, Wp / a, 1);
    o.position.set((0.5 - (x0 + x1) / 2) * Wp, ((y0 + y1) / 2 - 0.5) * Wp / a, WALL_Z);
  }
  wallU.uDepth.value = mode === 'PHOTO' ? 0 : Wp * 0.55;   // relief depth scales with the room
  wallU.uPt.value = PX * 1.6;
  const on = mode !== 'OFF' && !state.camBg;
  wall.visible = on && mode !== 'POINTS'; wallPts.visible = on && mode === 'POINTS';
  uniforms.uEnvOn.value = on ? 1 : 0;
  const colour = PALETTES[state.palette].real;
  wallU.uTint.value = colour ? 0 : 1;
  wallU.uColor.value = colour ? 1 : 0; uniforms.uColorOn.value = colour ? 1 : 0;
  wallU.uDim.value = state.solo ? 0.8 : colour ? 0.27 : 0.3;
  if (on && !state.solo) renderShadow();
  if (headOn()) lookFromHead(0, 0, 0, 1.3, true);
}

// ---------- CROSSING: spray on the walls. The can is hidden: shake a hand / the mouse / the phone like a can (shake.js), or click the ??? icon three times.
// Who does not find it is asked after 45 s of playing, or after seeing every piece; from then on the icon says SPRAY. Seeing every piece once unlocks the RAINBOW can. Yes = the wall becomes
// a point cloud to spray on. Only moving / zooming the wall and the can work there, everything else is locked.
const cross = new Cross(isMobile ? 768 : 1024);
const CROSS_N = isMobile ? 420 : 700;
let crossGeo = null, crossBack = null, normalGeo = wallPts.geometry;
const pan = { x: 0, y: 0, tx: 0, ty: 0 };
const crossWall = { x: 0, y: 0, z: WALL_Z, w: 1, h: 1, ref: 0.5, amount: 0, depth: null };
const TAN = Math.tan(THREE.MathUtils.degToRad(19)) * 2;      // view height per unit of distance (38 degree lens)
const keep = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('tempo-morto-' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('tempo-morto-' + k, JSON.stringify(v)); } catch { /* private window */ } } };
const seen = new Set(), found = new Set(keep.get('seen', []));      // this tour / ever
const own = () => models.filter((m) => !m.blobUrl), rainbow = () => models.length && own().every((m) => found.has(m.file));
let askTimer = 0, offered = false, canFound = keep.get('can', false), played = 0;
const OFFER = 45;
function offerCan() { if (offered || state.cross || asking()) return; if ($('handhelp').classList.contains('show')) return setTimeout(offerCan, 3000); ask(); }
function ask() { offered = true; showCanIcon(true); $('ask').classList.add('show'); }
function showCanIcon(on) { canFound ||= on; if (on) keep.set('can', true); put(gestIcon.querySelector('i'), canFound ? 'SPRAY' : '???'); gestIcon.classList.toggle('secret', !canFound); }
const gestIcon = document.querySelector('.g[data-g=spray]');
const shake = new Shake((p) => { sound?.rattle(); gestIcon.classList.remove('shake'); void gestIcon.offsetWidth; gestIcon.classList.add('shake'); gestIcon.style.setProperty('--p', p); clearTimeout(shake.t); shake.t = setTimeout(() => gestIcon.style.removeProperty('--p'), 900); }, () => { if (canShake()) ask(); });
const canShake = () => !state.cross && !asking() && !askTimer && $('intro').classList.contains('hide') && !document.body.classList.contains('loading');
addEventListener('pointermove', (e) => { if (canShake() && e.isPrimary) shake.feed('mouse', e.clientX, e.clientY, Math.min(60, innerWidth * 0.12), performance.now()); });
if (window.DeviceMotionEvent && !DeviceMotionEvent.requestPermission) addEventListener('devicemotion', (e) => { const a = e.acceleration; if (a?.x != null && canShake()) shake.push(Math.hypot(a.x, a.y, a.z), performance.now()); });      // iPhones ask for a permission first: there the finger shakes
function offerClock(dt) { if (offered || state.cross || asking() || !$('intro').classList.contains('hide') || $('handhelp').classList.contains('show')) return; if ((played += dt) > OFFER) offerCan(); }
const asking = () => $('ask').classList.contains('show');
function tourStep(file) {
  if (state.cross) return;
  const had = rainbow(); seen.add(file);
  if (own().some((m) => m.file === file)) { found.add(file); keep.set('seen', [...found]); }
  $('lblSeen').textContent = own().filter((m) => found.has(m.file)).length + '/' + own().length;
  if (!had && rainbow()) { cross.can = CANS.length - 1; syncCross(); setTimeout(() => { toast('RAINBOW CAN UNLOCKED', 2600); sound?.good(5); }, 1300); }
  if (asking() || askTimer || !models.every((m) => m.blobUrl || seen.has(m.file))) return;
  askTimer = setTimeout(() => { askTimer = 0; ask(); }, 2500);   // let the last piece be seen first
}
function answerCross(yes) {
  if (!asking()) return;
  $('ask').classList.remove('show'); seen.clear(); seen.add(models[state.model].file);     // another full tour asks again
  offered = true; if (yes) enterCross(); else toast('RESPECT');
}
function enterCross() {
  crossBack = { tool: state.tool, camBg: state.camBg };
  state.cross = true; state.camBg = false; applyPalette();
  Object.assign(pan, { x: 0, y: 0, tx: 0, ty: 0 }); view.tZoom = 1;
  crossGeo ||= new THREE.PlaneGeometry(1, 1, CROSS_N, CROSS_N);
  wallPts.geometry = crossGeo; pivot.visible = false; bloom.strength = 0.06;
  if (hands) hands.crossing = true;
  body.classList.add('cross');
  barNames('BACK', 'WALL');
  for (const g of ['reset']) gestEls[g].classList.add('locked');
  offered = true; showCanIcon(true); clearTimeout(askTimer); askTimer = 0;
  setTool('spray'); syncCross(); syncButtons(); sound?.rattle(); toast('CROSSING', 2500);
  const e = wallU.map.value; cross.wall(models[state.model].wall || '_concrete', e?.userData.aspect || 1).ready.then(() => { if (state.cross && cross.cur?.old) toast('YOUR PAINT IS STILL HERE', 2500); });
  hintOff = false; $('crosshint').classList.add('show');      // goes away once the first paint is on the wall
}
function exitCross() {
  if (!state.cross) return;
  endRound(); $('result').classList.remove('show'); cross.save(); undoOff(); syncPaint();
  state.cross = false; state.camBg = crossBack.camBg; applyPalette(); view.tZoom = 1;
  wallPts.geometry = normalGeo; pivot.visible = true; wallU.uCross.value = 0;
  if (hands) hands.crossing = false;
  cross.strokes = {}; cross.at = {}; mouseSpray = null; sound?.spray(0, 0);
  for (const r of reticles) r.style.display = 'none';
  body.classList.remove('cross'); $('crosshint').classList.remove('show');
  barNames('LAYER', 'MODEL');
  document.querySelectorAll('.g.locked').forEach((e) => e.classList.remove('locked'));
  par.x = par.y = 0; view.lastTouch = performance.now();
  buildLayer(); setTool(crossBack.tool); syncButtons(); toast('');
  skin(models[state.model], true);
}
const barNames = (ok, rock) => { put(document.querySelector('.g[data-g=ok] i'), ok); put(document.querySelector('.g[data-g=rock] i'), rock); };
function syncCross() {
  document.documentElement.style.setProperty('--can', CANS[cross.can].hex);
  put($('lblCan'), CANS[cross.can].name); put($('lblCap'), CAPS[cross.cap].name);
}
function nextCan() { cross.can = (cross.can + 1) % CANS.length; if (CANS[cross.can].secret && !rainbow()) cross.can = 0; syncCross(); sound?.rattle(); toast(CANS[cross.can].name); }
// CLEAN WALL: for 7 seconds the same button brings the paint back. CLEAN ALL (outside the spray) asks a second press
let undoT = 0, sureT = 0;
const undoOff = () => { clearTimeout(undoT); undoT = 0; cross.before = null; put($('lblClean'), 'CLEAN WALL'); };
function cleanWall() {
  if (game.run) return;
  if (undoT) { cross.undo(); undoOff(); return toast('PAINT IS BACK'); }
  cross.clean(); if (!cross.before) return toast('ALREADY CLEAN');
  toast('CLEAN'); put($('lblClean'), 'UNDO'); undoT = setTimeout(undoOff, 7000);
}
const sureOff = () => { clearTimeout(sureT); sureT = 0; put($('lblCleanAll'), 'CLEAN ALL WALLS'); };
async function cleanAll() {
  if (!sureT) { put($('lblCleanAll'), 'SURE?'); sureT = setTimeout(sureOff, 4000); return; }
  sureOff(); await cross.cleanAll(); for (const t of skins.values()) t.dispose(); skins.clear();
  const m = models[state.model]; uniforms.uReal.value = m.real ? realTex.get(m.real) : null; toast('ALL WALLS CLEAN'); syncPaint();
}
const syncPaint = async () => body.classList.toggle('haspaint', await cross.painted());
function nextCap() { cross.cap = (cross.cap + 1) % CAPS.length; syncCross(); toast(CAPS[cross.cap].name + ' CAP'); }
function nextCrossWall() {      // next piece painted on a different wall
  if (game.run) return; cross.save(); undoOff();
  let i = state.model;
  do i = (i + 1) % models.length; while (i !== state.model && models[i].wall === models[state.model].wall);
  Object.assign(pan, { tx: 0, ty: 0 }); view.tZoom = 1;
  showModel(i).then(() => toast(models[state.model].name));
}
// screen pixels -> wall units at the current zoom
const crossUnit = () => (camera.position.z - WALL_Z) * TAN / innerHeight;
function movePan(dx, dy) {
  if (game.run) return;
  const u = crossUnit(), lx = crossWall.w * 0.45, ly = crossWall.h * 0.45;
  pan.tx = THREE.MathUtils.clamp(pan.tx - dx * u, -lx, lx); pan.ty = THREE.MathUtils.clamp(pan.ty + dy * u, -ly, ly);
}
const zoomCross = (k) => { if (!game.run) view.tZoom = THREE.MathUtils.clamp(view.tZoom * k, 0.35, 1.7); };
function fitCross(dt) {
  const k = Math.min(1, dt * 9);
  pan.x += (pan.tx - pan.x) * k; pan.y += (pan.ty - pan.y) * k;
  camera.position.x = pan.x * 1.25; camera.position.y = pan.y * 1.25;   // a little turn while moving, so the cloud reads as 3D
  if (headOn()) lookFromHead(WALL_Z, pan.x, pan.y, 0.8, false);      // the wall stays under the can, only its relief turns
  else { camera.lookAt(pan.x, pan.y, WALL_Z); camera.updateMatrixWorld(); }
  const e = wallU.map.value, a = e?.userData.aspect || 1, [x0, y0, x1, y1] = wall.userData.paint;
  const Wp = 2.2 * (baseZ() - WALL_Z) / baseZ() / Math.max(x1 - x0, (y1 - y0) / a);
  Object.assign(crossWall, { x: (0.5 - (x0 + x1) / 2) * Wp, y: ((y0 + y1) / 2 - 0.5) * Wp / a, w: Wp, h: Wp / a,
    ref: wallU.uRef.value, amount: Wp * 0.55, depth: wallU.dmap.value.userData.depth || null });
  wallPts.scale.set(Wp, Wp / a, 1); wallPts.position.set(crossWall.x, crossWall.y, WALL_Z);
  wall.visible = false; wallPts.visible = true;
  wallU.uDepth.value = crossWall.amount; wallU.uColor.value = 1; wallU.uTint.value = 0; wallU.uDim.value = 0.6; wallU.uShadowK.value = 0;
  wallU.uPt.value = Wp / CROSS_N * innerHeight * PX / (TAN * 6) * 1.25;   // points just touch each other at any zoom
  const ready = e?.image && models[state.model];
  wallU.uCross.value = ready ? 1 : 0;
  if (!ready) return;
  wallU.uPaint.value = cross.use(models[state.model].wall || '_concrete', a);
  if (mouseSpray) cross.spray('mouse', mouseSpray.x, mouseSpray.y, CAPS[cross.cap].r, camera, crossWall);
  if (!hintOff && Object.keys(cross.strokes).length) { hintOff = true; setTimeout(() => $('crosshint').classList.remove('show'), 1500); }
  cross.tick(dt); playRound(dt);
  sound?.spray(Object.keys(cross.strokes).length, CAPS[cross.cap].r);
}
let mouseSpray = null, hintOff = true;
const reticles = [$('reticle'), $('reticle2')];
function showCan(i, x, y, r) {
  reticles[i].style.setProperty('--r', Math.max(5, r / crossUnit()) + 'px');
  Object.assign(reticles[i].style, { display: 'block', left: x + 'px', top: y + 'px' });
}
// hands in CROSSING: index up = aim, bent = spray, two open hands = move + zoom the wall, victory = colour, rock = next wall, circle (thumb + index) = back
const canAt = {};
function crossGestures(list, now) {
  ball(list, now, (m) => { movePan(m.dx * innerWidth * 1.4, m.dy * innerHeight * 1.4); zoomCross(1 / m.grow); });
  const held = list.filter((h) => h.gesture === 'spray' || h.gesture === 'point');
  for (const k in canAt) if (!held.some((h) => h.side === k)) { delete canAt[k]; cross.stop(k); }
  reticles.forEach((r, i) => { if (!held[i]) r.style.display = 'none'; });
  held.forEach((h, i) => {
    // aim with the knuckle: it stays still while the finger presses the cap
    const t = toCursor(h.lm[5]), c = canAt[h.side], p = c ? { x: c.x + (t.x - c.x) * 0.4, y: c.y + (t.y - c.y) * 0.4 } : t;
    canAt[h.side] = p;
    const r = CAPS[cross.cap].r * THREE.MathUtils.clamp(THREE.MathUtils.mapLinear(h.size, 0.12, 0.38, 1.7, 0.6), 0.6, 1.7);
    showCan(i, p.x, p.y, r);
    const b = h.gesture === 'spray' && document.elementFromPoint(p.x, p.y)?.closest('.aim');      // spray a button = press it
    if (aimed(h.side, b, now) || (h.gesture === 'spray' && $('result').classList.contains('show'))) { cross.stop(h.side); return; }
    if (h.gesture === 'spray') cross.spray(h.side, p.x, p.y, r, camera, crossWall); else cross.stop(h.side);
  });
  for (const h of list) {
    const ms = { victory: 450, rock: 600, ok: 900 }[h.gesture];
    if (!ms || h.st.fired || now - h.st.since < ms || game.run) continue;
    h.st.fired = true;
    if (h.gesture === 'victory') nextCan(); else if (h.gesture === 'rock') nextCrossWall(); else { exitCross(); return; }
  }
}

// a button under a spraying hand fills up, then clicks
const aims = {};
function aimed(side, el, now) {
  const a = aims[side];
  if (a && a.el !== el) { a.el.style.removeProperty('--p'); delete aims[side]; }
  if (!el) return false;
  const s = aims[side] ||= { el, t: now }, p = (now - s.t) / 600; el.style.setProperty('--p', Math.min(1, p));
  if (p >= 1 && !s.done) { s.done = true; el.style.removeProperty('--p'); el.click(); }
  return true;
}

// ---------- ARCADE: 20 seconds a level, a mission each (arcade.js has the rules, here is what you see and hear)
const ringEls = new Map();
let record = keep.get('record20', 0);      // the points of the old 60 second round don't compare
let musicBack = null, musicWas = null, roundMusic = true;      // track after the round, track before it, false = the player changed ARCADE to something else: later rounds leave the music alone
const wallAt = (u, v) => ({ x: (u - 0.5) * crossWall.w, y: (v - 0.5) * crossWall.h });
const ringR = () => Math.max(0.22, 44 * crossUnit()) * (hands && state.gestures ? 1.4 : 1);
const game = new Arcade((others) => {
  const [x0, y0, x1, y1] = wall.userData.paint, r = ringR();
  for (let i = 0; i < 50; i++) {
    const u = THREE.MathUtils.lerp(Math.max(0.02, x0 - 0.12), Math.min(0.98, x1 + 0.12), Math.random()), v = 1 - THREE.MathUtils.lerp(Math.max(0.02, y0 - 0.1), Math.min(0.98, y1 + 0.1), Math.random());
    const s = cross.toScreen(u, v, camera, crossWall), a = wallAt(u, v);
    if (s.x < innerWidth * 0.1 || s.x > innerWidth * 0.9 || s.y < innerHeight * 0.2 || s.y > innerHeight * 0.76) continue;
    if (others.every((o) => { const b = wallAt(o.u, o.v); return Math.hypot(a.x - b.x, a.y - b.y) > r * 2.3; })) return { u, v };
  }
}, (what, g) => {
  if (what === 'level') { put($('mT'), g.mission); put($('mP'), g.mission + ' HOW'); $('mL').textContent = tr('LEVEL') + ' ' + g.lv; $('mission').classList.add('show'); lightOff(); toast(''); if (g.lv > 1) sound?.good(4 + g.lv); }
  else if (what === 'goal') { toast('GOAL', 700); sound?.good(9); }
  else if (what === 'light') { $('patrol').className = g; if (g) toast(g === 'on' ? 'HANDS OFF' : 'THEY ARE COMING', 1400); else toast(''); if (g === 'warn') sound?.siren(); }
  else if (what === 'count') { sound?.count(false); toast(String(g), 700); }
  else if (what === 'go') { $('mission').classList.remove('show'); sound?.count(true); toast('GO', 600); }
  else if (what === 'hit') { cross.splat(g.u, g.v, ringR() * 1.15, crossWall, CANS[g.id % 7].hex); sound?.good(game.combo); pop(g, '+' + g.pts, 'win'); }
  else if (what === 'miss') { sound?.bad(); pop(g, tr('LATE'), 'lose'); }
  else if (what === 'siren') { sound?.siren(); pop(g, tr('BUSTED') + ' -2s', 'lose'); }
  else if (what === 'end') { endRound(); showResult(g); }
});
const lightOff = () => { $('patrol').className = ''; };
function pop(g, text, cls) {
  const s = cross.toScreen(g.u, g.v, camera, crossWall), e = document.createElement('div');
  e.className = 'pop ' + cls; e.textContent = text; e.style.left = s.x + 'px'; e.style.top = s.y + 'px';
  $('rings').append(e); setTimeout(() => e.remove(), 700);
}
function startRound() {
  if (!state.cross || game.run) return;
  $('result').classList.remove('show'); $('crosshint').classList.remove('show'); hintOff = true;
  Object.assign(pan, { tx: 0, ty: 0 }); view.tZoom = 1; setTool('spray'); toast('');
  body.classList.add('playing'); game.start();
  if (sound) { musicBack = musicWas = sound.track; if (roundMusic && sound.track !== 'OFF') sound.play('ARCADE'); syncButtons(); }
}
function endRound() {
  game.stop(); lightOff(); $('mission').classList.remove('show'); body.classList.remove('playing'); for (const e of ringEls.values()) e.remove(); ringEls.clear(); cross.save();
  if (sound) { sound.level = 0; if (musicBack) sound.play(musicBack, 1.5); } musicBack = null; syncButtons();
}
function showResult(r) {
  const best = r.score > record; if (best) { record = r.score; keep.set('record20', record); }
  $('rScore').textContent = r.score.toLocaleString(lang.now); put($('rRank'), r.rank);
  $('rBest').textContent = best ? tr('NEW RECORD') : tr('RECORD') + ' ' + record.toLocaleString(lang.now);
  $('rInfo').textContent = `${tr('LEVEL')} ${r.lv}: ${r.got}/${r.goal} · COMBO ${r.top}`;
  mouseSpray = null; cross.stop('mouse'); $('result').classList.add('show');
}
function playRound(dt) {
  if (!game.run) return;
  const r = ringR();
  game.tick(dt, Object.values(cross.at).map((h) => ({ ...wallAt(h.u, h.v), u: h.u, v: h.v })), wallAt, r);
  if (!game.run) return;
  if (sound) sound.level = game.level;
  $('gTime').textContent = Math.ceil(game.left); $('gScore').textContent = game.score.toLocaleString(lang.now); $('gCombo').textContent = game.combo > 1 ? '×' + game.combo : '';
  $('gGoal').textContent = game.got + '/' + game.goal; $('gGoal').classList.toggle('ok', game.got >= game.goal);
  $('game').classList.toggle('hurry', game.left <= 5 && game.got < game.goal);
  const live = new Set(game.rings.map((g) => g.id));
  for (const [id, e] of ringEls) if (!live.has(id)) { e.remove(); ringEls.delete(id); }
  for (const g of game.rings) {
    let e = ringEls.get(g.id);
    if (!e) { e = document.createElement('div'); e.className = 'ring' + (g.siren ? ' siren' : '') + (g.run ? ' run' : ''); e.style.setProperty('--c', CANS[g.id % 7].hex); e.innerHTML = '<i></i><b></b>'; if (g.siren) { e.insertAdjacentHTML('beforeend', '<em>🚨</em>'); sound?.count(false); } $('rings').append(e); ringEls.set(g.id, e); }
    const s = cross.toScreen(g.u, g.v, camera, crossWall);
    e.style.transform = `translate(${s.x}px, ${s.y}px)`; e.style.setProperty('--r', r / crossUnit() + 'px'); e.style.setProperty('--life', g.life); e.style.setProperty('--fill', Math.min(1, g.fill));
  }
}

// ---------- PAINT THE BONES: what you sprayed over the drawing becomes the skin of the 3D piece. "skin" in models.json (tools/make_skins.py) says
// where the piece's picture sits in the wall photo; without it a piece keeps its own colours
const skins = new Map(), picture = async (u) => { const i = new Image(); i.src = u; await i.decode(); return i; };
async function skin(m, tell) {
  if (!m?.skin) return;
  try {
    const [real, photo] = await Promise.all([picture('real/' + m.real), picture('walls/' + m.wall)]), w = cross.wall(m.wall, photo.width / photo.height);
    await w.ready;
    const [a, b, k, d2, e, f] = m.skin, W = w.c.width, H = w.c.height, c = document.createElement('canvas'); c.width = real.width; c.height = real.height;
    const x = c.getContext('2d'); // photo -> the piece's own picture: the inverse of m.skin, in pixels
    x.setTransform(new DOMMatrix([a * W / c.width, b * H / c.width, k * W / c.height, d2 * H / c.height, e * W, f * H]).inverse()); x.drawImage(w.c, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 64) if (d[i] > 60) n++;
    x.globalCompositeOperation = 'destination-over'; x.drawImage(real, 0, 0);
    skins.get(m.file)?.dispose(); skins.delete(m.file);
    if (n > d.length / 64 * 0.01) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; skins.set(m.file, t); }
    if (models[state.model] !== m) return;
    uniforms.uReal.value = skins.get(m.file) || realTex.get(m.real);
    if (tell && skins.has(m.file)) { state.layer = LAYERS.findIndex((l) => l.real); buildLayer(); view.tYaw += Math.PI * 2; view.lastTouch = performance.now(); toast('YOUR PAINT IS ON THE BONES', 2600); sound?.good(7); }
  } catch (e) { console.error('skin', e); }
}

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.35, 0.6);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// MIRROR feedback: the scene is drawn small into two pictures in turn, each reflecting the other, so the chrome shows itself inside itself
const FB = isMobile ? 0.35 : 0.5;
const fb = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
let fbCold = true;
uniforms.uProj.value = camera.projectionMatrix;
function feedback() {
  if (!LAYERS[state.layer].mirror || state.cross) { fbCold = true; return; }
  uniforms.uPrev.value = fb[0].texture; uniforms.uPrevOn.value = fbCold ? 0 : 1;
  renderer.setRenderTarget(fb[1]); renderer.render(scene, camera); renderer.setRenderTarget(null);
  fb.reverse(); fbCold = false;
  uniforms.uPrev.value = fb[0].texture; uniforms.uPrevOn.value = 1;
}

function resize() {
  for (const t of fb) t.setSize(Math.round(innerWidth * PX * FB), Math.round(innerHeight * PX * FB));
  fbCold = true;
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  bloom.resolution.set(w / 2, h / 2);
  camera.aspect = w / h;
  // keep the model inside narrow (phone) screens
  camera.position.z = baseZ() * view.zoom;
  camera.updateProjectionMatrix();
}

// ---------- state
// opens on Giga's original drawing in its own colours (REAL layer + REAL palette); B/W looks are one tap away
const state = { model: 0, layer: Math.max(0, LAYERS.findIndex((l) => l.real)), palette: Math.max(0, PALETTES.findIndex((p) => p.real)), paused: false, gestures: false, camBg: false, wallMode: 0, tool: 'rotate', cross: false, head: true };
const view = { roll: 0, tRoll: 0, yaw: 0, pitch: 0.15, tYaw: 0, tPitch: 0.15, zoom: 1, tZoom: 1, spin: 0.12, lastTouch: 0 };
let models = [];
const geoCache = new Map();
let current = null;   // { geo, objects }
let holderTilt = [0, 0, 0];

// ---------- models
const loader = new GLTFLoader();

// polished normals for the MIRROR layer: average every normal with its neighbours, some rounds. Vertices at the same place count as one.
function smoothNormals(geo, rounds = 14) {
  const P = geo.attributes.position, N = geo.attributes.normal, n = P.count, ix = geo.index?.array, ids = new Int32Array(n), map = new Map();
  let m = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.round(P.getX(i) * 4e3) + ',' + Math.round(P.getY(i) * 4e3) + ',' + Math.round(P.getZ(i) * 4e3);
    let q = map.get(k); if (q === undefined) map.set(k, q = m++); ids[i] = q;
  }
  let a = new Float32Array(m * 3), b = new Float32Array(m * 3);
  for (let i = 0; i < n; i++) { const q = ids[i] * 3; a[q] += N.getX(i); a[q + 1] += N.getY(i); a[q + 2] += N.getZ(i); }
  const norm = (v) => { for (let q = 0; q < v.length; q += 3) { const l = Math.hypot(v[q], v[q + 1], v[q + 2]) || 1; v[q] /= l; v[q + 1] /= l; v[q + 2] /= l; } };
  norm(a);
  const T = ix ? ix.length : n, at = (t) => ids[ix ? ix[t] : t] * 3;
  for (let k = 0; k < rounds; k++) {
    for (let q = 0; q < a.length; q++) b[q] = a[q] * 2;
    for (let t = 0; t < T; t += 3) { const x = at(t), y = at(t + 1), z = at(t + 2);
      for (let c = 0; c < 3; c++) { const s = a[x + c] + a[y + c] + a[z + c]; b[x + c] += s - a[x + c]; b[y + c] += s - a[y + c]; b[z + c] += s - a[z + c]; } }
    norm(b); [a, b] = [b, a];
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) out.set(a.subarray(ids[i] * 3, ids[i] * 3 + 3), i * 3);
  geo.setAttribute('sn', new THREE.BufferAttribute(out, 3));
}

function prepGeometry(root) {
  // bake every mesh into one position+normal geometry, centred and sized to 2 units
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    parts.push(g);
  });
  if (!parts.length) throw new Error('no mesh in file');
  let geo = parts.length === 1 ? parts[0] : mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  geo.computeBoundingBox();
  const bb = geo.boundingBox, c = new THREE.Vector3(), s = new THREE.Vector3();
  bb.getCenter(c); bb.getSize(s);
  const k = 2 / Math.max(s.x, s.y, s.z);
  geo.translate(-c.x, -c.y, -c.z); geo.scale(k, k, k);
  // the longest axis becomes Y (CONTOUR draws its lines along it)
  if (s.x >= s.y && s.x >= s.z) { geo.rotateZ(Math.PI / 2); holderTilt = [0, 0, -Math.PI / 2]; }
  else if (s.z >= s.y && s.z >= s.x) { geo.rotateX(Math.PI / 2); holderTilt = [-Math.PI / 2, 0, 0]; }
  else holderTilt = [0, 0, 0];
  smoothNormals(geo);
  geo.userData.tilt = holderTilt;
  geo.computeBoundingSphere();
  // REAL layer: positions turned back to how the mesh was made (front = the drawing), and their x/y box
  const m3 = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...holderTilt)));
  const pos = geo.attributes.position, v = new THREE.Vector3(), lo = new THREE.Vector2(1e9, 1e9), hi = new THREE.Vector2(-1e9, -1e9);
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix3(m3); lo.min(v); hi.max(v); }
  geo.userData.real = { mat: m3, lo, hi };
  return geo;
}

async function loadModel(i) {
  const m = models[i];
  if (!geoCache.has(m.file)) {
    toast(tr('LOADING') + ' ' + tr(m.name) + ' …', 0);
    const gltf = m.blobUrl ? await loader.loadAsync(m.blobUrl) : await loader.loadAsync('models/' + m.file);
    geoCache.set(m.file, prepGeometry(gltf.scene));
    toast('');
  }
  return geoCache.get(m.file);
}

const titleLine = () => { const m = models[state.model]; if (m) $('hudModel').textContent = tr(m.name) + (m.by ? ' — ' + tr(m.by) : ''); };
function switchLang() { setLang(lang.now === 'it' ? 'en' : 'it'); titleLine(); lastHud = 0; }
let showToken = 0;
async function showModel(i) {
  state.model = (i + models.length) % models.length;
  const my = ++showToken;
  const m = models[state.model];
  const geo = await loadModel(state.model);
  if (my !== showToken) return;          // a newer switch started while this one was loading
  // undo the axis turn so the model still stands as authored, then the optional per-model rotation
  const r = (m.rot || [0, 0, 0]).map(THREE.MathUtils.degToRad), t = geo.userData.tilt;
  holder.rotation.set(r[0] + t[0], r[1] + t[1], r[2] + t[2]);
  current = { geo, objects: [] };
  shadow.geometry = geo;
  setWall(m);
  setReal(m, geo);
  if (state.cross) bloom.strength = 0.06; else buildLayer();
  put($('lblModel'), m.name); titleLine();
  tourStep(m.file);
}

function buildLayer() {
  if (!current) return;
  // clear everything in the holder: the objects of the previous layer AND of the previous model
  for (const o of [...holder.children]) { holder.remove(o); if (o.isPoints) o.geometry.dispose(); o.material.dispose(); }
  const L = LAYERS[state.layer];
  current.objects = L.build(current.geo);
  for (const o of current.objects) holder.add(o);
  bloom.strength = L.bloom;
  put($('lblLayer'), L.name);
}

// REAL: the drawing's own pixels and palette for this model
const realTex = new Map();
function setReal(m, geo) {
  if (m.real && !realTex.has(m.real)) realTex.set(m.real, loadTex('real/' + m.real, true));
  uniforms.uReal.value = m.real ? skins.get(m.file) || realTex.get(m.real) : null;
  if (m.skin && !skins.has(m.file)) skin(m);      // paint of an earlier visit
  uniforms.uRealOn.value = m.real ? 1 : 0;
  const r = geo.userData.real;
  uniforms.uRealMat.value.copy(r.mat); uniforms.uRealMin.value.copy(r.lo); uniforms.uRealMax.value.copy(r.hi);
  if (PALETTES[state.palette].real) applyPalette();
}
function applyPalette() {
  const p = PALETTES[state.palette];
  const q = p.real ? { ...p, ...(models[state.model]?.pal || {}) } : p;
  setPalette(q);
  scene.background = state.camBg ? new THREE.Color('#000') : new THREE.Color(q.bg);
  document.documentElement.style.setProperty('--acc', q.ui);
}

function nextLayer(d = 1) { if (state.solo) toggleSolo(true);      // a new layer has to be seen: the piece comes back
  state.layer = (state.layer + d + LAYERS.length) % LAYERS.length; buildLayer(); toast(LAYERS[state.layer].name); }
function nextPalette(d = 1) {
  state.palette = (state.palette + d + PALETTES.length) % PALETTES.length;
  const p = PALETTES[state.palette];
  applyPalette();
  put($('lblPalette'), p.name);
  toast(p.name);
}
function nextModel(d = 1) { showModel(state.model + d).then(() => toast(models[state.model].name)); }
function resetView() { view.placed = 0; away.moved = false; view.tRoll = Math.round(view.roll / (2 * Math.PI)) * 2 * Math.PI; view.tYaw = 0; view.tPitch = 0.15; view.tZoom = 1; head?.recentre(); toast('RESET'); }

// ---------- toast
let toastT = 0;
function toast(t, ms = 1100) {
  const el = $('toast');
  el.textContent = tr(t); el.classList.toggle('show', !!t);
  clearTimeout(toastT);
  if (t && ms) toastT = setTimeout(() => el.classList.remove('show'), ms);
}

// ---------- buttons
const actions = {
  lang: () => switchLang(), model: () => nextModel(), layer: () => nextLayer(), palette: () => nextPalette(),
  gestures: () => toggleGestures(), cambg: () => toggleCamBg(), mic: () => toggleMic(), head: () => toggleHead(),
  rec: () => toggleRec(), shot: () => { wantShot = true; },
  crossyes: () => answerCross(true), crossno: () => answerCross(false), crossexit: () => exitCross(),
  crosscan: () => nextCan(), crosscap: () => nextCap(), crosswall: () => nextCrossWall(), crossclean: () => cleanWall(), cleanall: () => cleanAll(),
  spray: () => enterCross(), arcade: () => startRound(), stopround: () => { endRound(); toast('STOP'); }, free: () => $('result').classList.remove('show'),
  music: () => {
    initSound(); if (!sound) return;
    const n = TRACKS.length, t = TRACKS[(TRACKS.indexOf(sound.track) + (game.run ? n - 1 : 1)) % n];      // in a round the first press goes ARCADE -> CHILL
    if (game.run) { roundMusic = t === 'ARCADE'; musicBack = roundMusic ? musicWas : t; }
    sound.play(t); keep.set('music', game.run ? musicBack : t); syncButtons(); toast(tr('MUSIC') + ' ' + tr(t)); },
  solo: () => toggleSolo(), wall: () => { state.wallMode = (state.wallMode + 1) % (WALL_MODES.length - (state.solo ? 1 : 0)); syncButtons(); toast(tr('WALL') + ' ' + tr(WALL_MODES[state.wallMode])); },
};
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); actions[b.dataset.act](); }));

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (asking()) { if (k === 'y' || k === 'enter') answerCross(true); else if (k === 'n' || k === 'escape') answerCross(false); return; }
  if (k === 'n') return actions.music();
  if (state.cross) {
    if (game.run) { if (k === 'escape') actions.stopround(); else if (k === 'c') nextCap(); return; }
    if ($('result').classList.contains('show') && (k === 'escape' || k === 'enter' || k === ' ')) { e.preventDefault(); return k === 'escape' ? actions.free() : startRound(); }
    if (k === 'a') startRound(); else if (k === 'x') cleanWall(); else if (k === 'escape') exitCross(); else if (k === 'p') nextCan(); else if (k === 'c') nextCap(); else if (k === 'm') nextCrossWall();
    else if (k === 'g') toggleGestures(); else if (k === 'h') toggleHead(); else if (k === 'r') { head?.recentre(); pan.tx = pan.ty = 0; view.tZoom = 1; }
    return;
  }
  if (k === 'l' || k === 'arrowright') nextLayer();
  else if (k === 'arrowleft') nextLayer(-1);
  else if (k === 'p') nextPalette();
  else if (k === 'm') nextModel();
  else if (k === 'g') toggleGestures();
  else if (k === 'h') toggleHead();
  else if (k === 'r') resetView();
  else if (k === 'w') actions.wall();
  else if (k === 'o') toggleSolo();
  else if (k === ' ') state.paused = !state.paused;
  else if (k >= '1' && k <= '9' && +k <= LAYERS.length) { state.layer = +k - 1; buildLayer(); toast(LAYERS[state.layer].name); }
});

// ---------- mouse / touch
const ptrs = new Map();
let pinchStart = 0, zoomStart = 1;
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); view.lastTouch = performance.now();
  if (state.cross) { $('result').classList.remove('show'); cross.stop('mouse'); mouseSpray = state.tool === 'spray' && ptrs.size === 1 ? { x: e.clientX, y: e.clientY } : null; } });
const lift = (e) => { ptrs.delete(e.pointerId); mouseSpray = null; cross.stop('mouse'); if (ptrs.size < 2) pinchStart = 0; };
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('pointermove', (e) => {   // the can's circle follows the mouse
  if (!state.cross || e.pointerType === 'touch') return;
  if (state.tool === 'spray') showCan(0, e.clientX, e.clientY, CAPS[cross.cap].r); else reticles[0].style.display = 'none';
});
canvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  view.lastTouch = performance.now();
  if (state.cross) {      // drag = spray, or move / zoom the wall with the sphere tool; two fingers always move + zoom
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      if (pinchStart) zoomCross(pinchStart / d);
      pinchStart = d; movePan(dx / 2, dy / 2);
    } else if (mouseSpray) mouseSpray = { x: e.clientX, y: e.clientY };
    else if (state.tool === 'zoom') zoomCross(1 + dy * 0.005);
    else if (state.tool === 'rotate') movePan(dx, dy);
    return;
  }
  if (ptrs.size === 1) {
    if (state.tool === 'zoom') view.tZoom = THREE.MathUtils.clamp(view.tZoom * (1 + (e.clientY - p.y) * 0.005), 0.45, 2.2);
    else {
      view.tYaw += (e.clientX - p.x) * 0.008;
      view.tPitch = THREE.MathUtils.clamp(view.tPitch + (e.clientY - p.y) * 0.006, -1.3, 1.3);
    }
  }
  p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (!pinchStart) { pinchStart = d; zoomStart = view.tZoom; }
    view.tZoom = THREE.MathUtils.clamp(zoomStart * pinchStart / d, 0.45, 2.2);
  } else pinchStart = 0;
});
canvas.addEventListener('wheel', (e) => { if (state.cross) return zoomCross(1 + e.deltaY * 0.001); view.tZoom = THREE.MathUtils.clamp(view.tZoom * (1 + e.deltaY * 0.001), 0.45, 2.2); }, { passive: true });

// drag & drop your own GLB
addEventListener('dragover', (e) => { e.preventDefault(); body.classList.add('dragging'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) body.classList.remove('dragging'); });
addEventListener('drop', async (e) => {
  e.preventDefault(); body.classList.remove('dragging');
  const f = [...e.dataTransfer.files].find((f) => /\.(glb|gltf)$/i.test(f.name));
  if (state.cross) return toast('LOCKED WHILE CROSSING');
  if (!f) return toast('ONLY .GLB FILES');
  models.push({ file: 'drop:' + f.name + ':' + f.size, name: f.name.replace(/\.(glb|gltf)$/i, '').toUpperCase().slice(0, 18), blobUrl: URL.createObjectURL(f) });
  try { await showModel(models.length - 1); } catch (err) { models.pop(); toast('COULD NOT READ FILE'); console.error(err); }
});

// ---------- clickable gesture bar: test every gesture with the mouse / touch, no camera needed.
// ROTATE sets what a drag on the model does (again = ZOOM), SPRAY opens the wall;
// LAYER / COLOUR / MODEL / RESET fire like the held hand sign, with the same hold bar.
const TOOL_OF = { spray: 'spray' };
function setTool(t) {
  state.tool = t;
  document.querySelectorAll('.g').forEach((e) => {
    const g = e.dataset.g;
    e.classList.toggle('tool', g === 'sphere' ? (t === 'rotate' || t === 'zoom') : TOOL_OF[g] === t);
  });
  const pz = document.querySelector('.g[data-g="sphere"] .mode');
  if (pz) put(pz, t === 'zoom' ? 'ZOOM' : state.cross ? 'MOVE' : 'ROTATE');
  if (state.cross) return toast(t === 'spray' ? 'DRAG = SPRAY' : t === 'zoom' ? 'DRAG UP / DOWN = ZOOM' : 'DRAG = MOVE');
  toast(t === 'zoom' ? 'DRAG UP / DOWN = ZOOM' : 'DRAG = ROTATE');
}
const FIRE = { ok: () => nextLayer(), victory: () => nextPalette(), rock: () => nextModel(), reset: () => resetView() };
document.querySelectorAll('.g').forEach((el) => el.addEventListener('click', (e) => {
  e.stopPropagation();
  const g = el.dataset.g;
  if (asking()) return g === 'ok' ? answerCross(true) : g === 'rock' ? answerCross(false) : undefined;
  if (g === 'spray' && !state.cross) return canFound ? enterCross() : shake.turn(performance.now(), 2);      // still hidden: a click shakes it
  if (game.run) return;
  if (state.cross) {
    if (el.classList.contains('locked')) return toast('LOCKED WHILE CROSSING');
    if (g === 'victory') nextCan(); else if (g === 'ok') exitCross(); else if (g === 'rock') nextCrossWall(); else if (g === 'sphere') setTool(state.tool === 'rotate' ? 'zoom' : 'rotate'); else setTool('spray');
    return;
  }
  if (FIRE[g]) {
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    FIRE[g]();
  } else if (g === 'sphere') setTool(state.tool === 'rotate' ? 'zoom' : 'rotate');
}));
// ---------- camera + gestures
const video = $('cam');
let hands = null, camStream = null, eye = null, toldLight = false;

async function startCamera() {
  loading.show('ALLOW THE CAMERA');
  try {
    const files = trackingFiles((v) => loading.progress(0.04 + v * 0.74, 250)); files.catch(() => {});      // downloads while the browser asks for the camera
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, aspectRatio: { ideal: 16 / 9 }, frameRate: { ideal: 30 } }, audio: false });
    video.srcObject = camStream;
    await video.play();
    loading.say('LOADING HAND TRACKING …');
    await files;
    loading.progress(0.97, 5000); await new Promise((r) => setTimeout(r, 60));      // no progress to read from here on: a slow walk, even while the page is busy
    eye = new Eye(video);
    const h = new Hands(video, $('handCanvas')); await h.init(); h.crossing = state.cross; hands = h;
    try { const h = new Head(video); await h.init(); head = h; } catch (e) { console.error('head tracking', e); }   // hands work without it
    if (!state.cross && state.model === 0) { view.yaw = view.tYaw = 0; view.pitch = view.tPitch = 0.15; view.lastTouch = performance.now(); }      // the real piece takes over where the grey one was
    await loading.done();
  } catch (e) { loading.hide(); camStream?.getTracks().forEach((t) => t.stop()); camStream = eye = null; throw e; }
  toast('GESTURES ON');
  state.gestures = true;
  syncButtons();
}

async function toggleGestures() {
  if (!hands) {
    try { await startCamera(); } catch (e) { console.error(e); toast('NO CAMERA'); }
    return;
  }
  state.gestures = !state.gestures;
  syncButtons();
}
function toggleSolo(quiet) {
  state.solo = !state.solo;
  if (state.solo) { if (WALL_MODES[state.wallMode] === 'OFF') state.wallMode = 0; if (state.camBg) { state.camBg = false; applyPalette(); } }
  syncButtons(); if (quiet !== true) toast(state.solo ? 'WALL ONLY' : 'PIECE IS BACK');
}
function toggleCamBg() {
  if (!camStream) return toast('TURN GESTURES ON FIRST');
  state.camBg = !state.camBg; if (state.camBg) state.solo = false;
  applyPalette();
  syncButtons();
}
function syncButtons() {
  body.classList.toggle('gestures', state.gestures);
  body.classList.toggle('cambg', state.camBg);
  put($('lblMusic'), sound?.track || keep.get('music', 'CHILL')); $('btnMusic').classList.toggle('on', !!sound && sound.track !== 'OFF');
  $('lblGest').textContent = state.gestures ? 'ON' : 'OFF';
  $('btnGest').classList.toggle('on', state.gestures);
  $('btnCamBg').querySelector('b').textContent = state.camBg ? 'ON' : 'OFF';
  $('btnSolo').querySelector('b').textContent = state.solo ? 'ON' : 'OFF'; $('btnSolo').classList.toggle('on', !!state.solo);
  $('btnHead').querySelector('b').textContent = headOn() ? 'ON' : 'OFF';
  $('btnMic').querySelector('b').textContent = audio ? 'ON' : 'OFF';
  put($('btnWall').querySelector('b'), WALL_MODES[state.wallMode]);
}

const brackets = [$('bracket'), $('bracket2')];
const gestEls = Object.fromEntries([...document.querySelectorAll('.g')].map((e) => [e.dataset.g, e]));
const HOLD = { ok: 450, victory: 450, rock: 500, thumb: 600 };      // a closed hand is a resting hand: it does nothing
const SIGN = { sphere: 'HOLD', point: 'AIM', fist: 'REST', other: '…' };

// SPHERE: the two hands hold a ball. Moving them together rolls it, one hand forward and the other back turns it, one up and the other down
// tilts it, apart = bigger. Only ONE of these at a time: the move that is clearly the biggest over the last moments wins ('turn', 'zoom' or
// 'tilt'); hands kept still = nothing moves. A move that starts just before the hands leave was the hands leaving: it is undone.
let hold = null;
const WIN = 350, START = 0.018, REST = 0.007;      // ms; hand travel as a part of the picture width, at laptop distance
const poseNow = () => [view.tYaw, view.tPitch, view.tRoll, view.tZoom, pan.tx, pan.ty];
const poseBack = (q) => { [view.tYaw, view.tPitch, view.tRoll, view.tZoom, pan.tx, pan.ty] = q; };
function ball(list, now, move) {
  const two = list.filter((h) => h.gesture === 'sphere');
  if (two.length < 2 || two.some((h) => h.raw && h.raw !== 'sphere')) {      // hands leaving, or lost for a frame or two
    if (!hold) return;
    hold.gap = true;
    if (now - hold.at > 250) { if (hold.mode && hold.at - hold.since < 350) poseBack(hold.pose); hold = null; }
    return;
  }
  const W = video.videoWidth || 16, H = video.videoHeight || 9;
  const [a, b] = two.map((h) => { const q = [0, 5, 9, 17].map((i) => h.lm[i]), D = (i, j) => Math.hypot(h.lm[i].x - h.lm[j].x, (h.lm[i].y - h.lm[j].y) * H / W);
    return { x: 1 - q.reduce((s, p) => s + p.x, 0) / 4, y: q.reduce((s, p) => s + p.y, 0) / 4 * H / W, s: Math.log(D(0, 9) + D(0, 5) + D(0, 17)), size: D(0, 9) }; }).sort((p, q) => p.x - q.x);
  // everything in picture widths. far from the camera the same move looks smaller: g makes up for it
  const raw = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(b.x - a.x, b.y - a.y), r: Math.atan2(b.y - a.y, b.x - a.x), s: b.s - a.s, size: Math.max(a.size, b.size) };
  if (!hold) hold = { n: raw, hist: [], mode: null, since: now, pose: null };
  else if (hold.gap) { const size = hold.n.size; hold.n = { ...raw, size }; hold.hist = []; }      // back after a gap: go on from here, no jump
  hold.gap = false;
  const o = hold.n, n = {}, dt = Math.max(1, now - (hold.at ?? now - 33)) / 33;
  for (const k in raw) n[k] = o[k] + (raw[k] - o[k]) * (1 - Math.pow(k === 's' ? 0.85 : k === 'size' ? 0.95 : 0.65, dt));
  hold.n = n; hold.at = now;
  const g = THREE.MathUtils.clamp(0.14 / n.size, 0.7, 2.2), hist = hold.hist;
  hist.push({ ...n, t: now }); while (hist.length > 2 && now - hist[1].t >= WIN) hist.shift();
  const w = hist[0], m = {      // how far the hands went in the last moments, per kind of move
    turn: Math.hypot(n.x - w.x, n.y - w.y, (n.s - w.s) * 0.12) * g, zoom: Math.abs(n.d - w.d) / 2 * g, tilt: Math.abs(n.r - w.r) * n.d / 2 * g };
  // one hand forward and one back also brings them closer in the picture: that is not a zoom
  m.zoom = Math.max(0, m.zoom - Math.abs(n.s - w.s) * 0.12 * g);
  const best = Object.keys(m).reduce((p, q) => (m[q] > m[p] ? q : p)), was = hold.mode;
  if (!was) { if (m[best] > START && Object.keys(m).every((k) => k === best || m[best] > m[k] * 1.5)) hold.mode = best; }      // clear winner only
  else if (now - w.t > WIN * 0.7 && m[best] < REST) hold.mode = null;
  else if (best !== was && m[best] > 0.03 && m[best] > m[was] * 2.5) hold.mode = best;
  if (!was && hold.mode) { hold.since = now; hold.pose = poseNow(); }
  if (!hold.mode) return;
  const from = was === hold.mode ? o : w;      // a move that just got recognised counts from where it began
  const is = (k) => (hold.mode === k ? 1 : 0), q = hist.findLast((e) => now - e.t >= 90) || w;      // speed over the last tenth of a second, also when camera frames come late
  const v = (e, ms) => Math.hypot(n.x - e.x, n.y - e.y) * g / Math.max(0.03, ms / 1000), speed = Math.max(v(q, now - q.t), v(o, dt * 33));
  move({ dx: (n.x - from.x) * g * is('turn'), dy: (n.y - from.y) * W / H * g * is('turn'), turn: (n.s - from.s) * is('turn'), speed,
    tilt: (n.r - from.r) * is('tilt'), grow: is('zoom') ? n.d / from.d : 1 });
}

function handleGestures(now) {
  const fresh = hands.update(now);
  const list = hands.hands;
  const active = new Set(list.map((h) => h.gesture));
  for (const k in gestEls) {
    gestEls[k].classList.toggle('on', active.has(k));
    // hold progress for the gestures that fire after a hold
    const h = list.find((h) => h.gesture === k);
    const ms = state.cross && k === 'ok' ? 900 : HOLD[k], pr = h && ms ? Math.min(1, (now - h.st.since) / ms) : 0;
    gestEls[k].style.setProperty('--p', h && h.st.fired ? 1 : pr);
  }

  // one tracking box per hand
  brackets.forEach((br, i) => {
    const h = list[i];
    if (!h) { br.style.display = 'none'; return; }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of h.lm) { const s = toScreen(p, video); x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y); }
    Object.assign(br.style, { display: 'block', left: x0 - 12 + 'px', top: y0 - 12 + 'px', width: x1 - x0 + 24 + 'px', height: y1 - y0 + 24 + 'px' });
    br.querySelector('span').textContent = `${tr((h.gesture === 'sphere' && hold && { turn: 'ROTATE', zoom: 'ZOOM', tilt: 'TILT' }[hold.mode]) || SIGN[h.gesture] || h.gesture.toUpperCase())} ${tr(h.side.toUpperCase())} × ${h.size.toFixed(3)}`;
  });

  if (asking()) for (const [b, signs] of [['crossyes', ['ok', 'thumb']], ['crossno', ['rock']]]) {      // the answer fills up while the sign is held
    const h = list.find((h) => signs.includes(h.gesture) && !h.st.fired); document.querySelector(`#ask [data-act=${b}]`).style.setProperty('--p', h ? Math.min(1, (now - h.st.since) / HOLD[h.gesture]) : 0);
  }
  if (state.cross) { if (fresh || !list.length) crossGestures(list, now); return; }
  if (!fresh && list.length) return;
  if (!hold && canShake()) for (const h of list) if (!list.some((o) => o !== h && o.gesture === 'sphere' && h.gesture === 'sphere')) shake.feed(h.side, h.lm[9].x, h.lm[9].y * (video.videoHeight || 9) / (video.videoWidth || 16), 0.04, now);
  // slow = precise, fast = big turns (so: quick sweep, bring the hands back slowly, sweep again = all the way round)
  ball(list, now, (m) => {
    const k = 5 + 6.5 * THREE.MathUtils.smoothstep(m.speed, 0.2, 0.6);
    view.tYaw += m.dx * k + THREE.MathUtils.clamp(m.turn, -0.08, 0.08) * 2;
    view.tPitch = THREE.MathUtils.clamp(view.tPitch + m.dy * k * 0.5, -1.45, 1.45);
    view.tRoll -= m.tilt * 0.8;
    view.tZoom = THREE.MathUtils.clamp(view.tZoom / m.grow, 0.4, 2.5);
    view.lastTouch = now;
  });
  if (hold) { view.lastTouch = now; view.placed = now; away.moved = true; }      // placed by hand: stays where it was put
  if (!list.length) return;

  // held gestures fire once per hold, from either hand
  for (const h of list) {
    const ms = HOLD[h.gesture];
    if (!ms || h.st.fired || now - h.st.since < ms) continue;
    h.st.fired = true;
    if (asking()) { if (h.gesture === 'ok' || h.gesture === 'thumb') answerCross(true); else if (h.gesture === 'rock') answerCross(false); continue; }
    if (h.gesture === 'ok') nextLayer();
    else if (h.gesture === 'victory') nextPalette();
    else if (h.gesture === 'rock') nextModel();
  }
}

// ---------- music + spray sound: made live by sound.js, starts with the first click (browsers want one)
let sound = null;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function initSound() {
  if (sound) { if (sound.ctx.state === 'suspended' && !document.hidden) sound.ctx.resume(); return; }
  try { sound = new Sound(); sound.ctx.resume(); sound.play(TRACKS.includes(keep.get('music', 'CHILL')) ? keep.get('music', 'CHILL') : 'CHILL'); cross.ondrip = () => sound.drip(); syncButtons(); } catch (e) { sound = null; console.error('sound', e); }
}
addEventListener('pointerdown', initSound, true); addEventListener('keydown', initSound, true);
document.addEventListener('visibilitychange', () => { if (sound) document.hidden ? sound.ctx.suspend() : sound.ctx.resume(); });

// ---------- audio
let audio = null;
async function toggleMic() {
  if (audio) { audio.stream.getTracks().forEach((t) => t.stop()); audio.ctx.close(); audio = null; uniforms.uAudio.value = 0; syncButtons(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const ctx = new AudioContext();
    const an = ctx.createAnalyser(); an.fftSize = 512; an.smoothingTimeConstant = 0.6;
    ctx.createMediaStreamSource(stream).connect(an);
    audio = { stream, ctx, an, buf: new Uint8Array(an.frequencyBinCount), avg: 0.05 };
    toast('AUDIO ON');
  } catch (e) { toast('NO MICROPHONE'); }
  syncButtons();
}
function readAudio() {
  if (!audio) {      // no microphone: the piece moves with our own kick
    if (!sound) return;
    sound.tick(); sound.kick *= 0.88; const v = calm ? 0 : sound.kick * (sound.track === 'ARCADE' ? 0.6 : 0.2);
    uniforms.uAudio.value = v; document.documentElement.style.setProperty('--kick', calm ? 0 : sound.kick.toFixed(2)); return;
  }
  if (sound) sound.tick();
  audio.an.getByteFrequencyData(audio.buf);
  let s = 0; for (let i = 1; i < 12; i++) s += audio.buf[i];   // low end ≈ kick + bass
  const lvl = s / (11 * 255);
  audio.avg += (lvl - audio.avg) * 0.01;
  const hit = Math.max(0, lvl - audio.avg) * 3.0;
  uniforms.uAudio.value += (hit - uniforms.uAudio.value) * (hit > uniforms.uAudio.value ? 0.6 : 0.12);
}

// ---------- record / snapshot
let rec = null, wantShot = false;
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
function toggleRec() {
  const btn = $('btnRec');
  if (rec) { rec.stop(); return; }
  const music = sound && sound.track !== 'OFF' ? sound.tap() : null;
  const types = music ? ['video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'] : ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  const chunks = [];
  const pics = canvas.captureStream(30); if (music) pics.addTrack(music);
  rec = new MediaRecorder(pics, { mimeType, videoBitsPerSecond: 12e6 });
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    download(new Blob(chunks, { type: rec.mimeType }), `tempo-morto-${stamp()}.${rec.mimeType.includes('mp4') ? 'mp4' : 'webm'}`);
    rec = null; btn.classList.remove('on'); btn.textContent = '● REC';
  };
  rec.start(500);
  btn.classList.add('on'); btn.textContent = '■ STOP';
}

// ---------- HUD readout
let fps = 60, lastHud = 0;
function hud(now) {
  if (now - lastHud < 120) return;
  lastHud = now;
  const g = current?.geo;
  const verts = g ? g.attributes.position.count : 0;
  const row = (k, v) => tr(k) + '\t' + v, signs = hands && state.gestures ? hands.gesture.split(' + ').map((x) => tr(x.toUpperCase())).join(' + ') : '—';
  if (state.cross) {
    $('readout').textContent = [row('MODE', tr('CROSSING')), row('COLOUR', tr(CANS[cross.can].name)), row('CAP', tr(CAPS[cross.cap].name)), row('ZOOM', (1 / view.zoom).toFixed(2) + 'x'), row('HAND', signs), row('FPS', fps.toFixed(0))].join('\n');
    return;
  }
  $('readout').textContent = [
    row('LAYER', tr(LAYERS[state.layer].name)), row('COLOUR', tr(PALETTES[state.palette].name)), row('VERTS', verts.toLocaleString(lang.now)),
    row('YAW', (THREE.MathUtils.radToDeg(view.yaw) % 360).toFixed(1) + '°'),
    row('AUDIO', '|'.repeat(Math.round(uniforms.uAudio.value * 12)).padEnd(12, '.')), row('HAND', signs),
    row('CAM', eye ? eye.fps.toFixed(0) + ' FPS' + (eye.k > 0 ? '  BOOST ' + Math.round(eye.k * 100) + '%' : '') : '—'),
    row('HEAD POS', headOn() ? (head.tracking ? `${head.x.toFixed(2)} ${head.y.toFixed(2)}` : tr('SEARCHING')) : '—'), row('FPS', fps.toFixed(0))].join('\n');
}

// ---------- reset without a sign: take the hands away and the piece goes back to its place, ready for the next person. The RESET icon fills up meanwhile
const AWAY = 10, away = { t: 0, moved: false };
function handsAway(dt, now) {
  const wait = away.moved && hands && state.gestures && !state.cross && !asking() && !hands.hands.length && now - lastMouse > AWAY * 1000;
  away.t = wait ? away.t + dt : 0;
  gestEls.reset.style.setProperty('--p', Math.min(1, Math.max(0, away.t - 3) / (AWAY - 3)));      // three seconds of nothing first: hands often just drop out for a moment
  if (away.t >= AWAY) { away.t = 0; resetView(); }
}

// ---------- help to find the hands: the tracker looks for palms, so two open hands facing the camera are the easiest to catch.
// Shown when the camera is on and no hand is seen: soon the first time, later only after a longer pause and not while the mouse is in use
const help = { lost: 0, found: false, on: 0, both: 0, rest: 0 };
let lastMouse = -1e9; addEventListener('pointerdown', () => { lastMouse = performance.now(); }, true);
function handHelp(dt, now) {
  const el = $('handhelp'), list = hands && state.gestures && (hands.landmarker || hands.ready) ? hands.hands : null, open = el.classList.contains('show');
  const hide = () => { el.classList.remove('show'); help.on = help.both = help.lost = 0; };
  if (!list || asking() || $('result').classList.contains('show')) { if (open) hide(); help.lost = 0; return; }
  help.lost = list.length ? 0 : help.lost + dt; help.rest -= dt;
  if (!open) {
    if (list.length) { help.found = true; return; }
    if (help.lost < (game.run ? 3 : help.found ? 12 : 2.5) || help.rest > 0 || (help.found && !game.run && now - lastMouse < 12000)) return;
    el.classList.add('show'); help.on = 0; return;
  }
  help.on += dt;
  const side = { l: false, r: false }; for (const h of list) side[toScreen(h.lm[9], video).x < innerWidth / 2 ? 'l' : 'r'] = true;
  if (list.length > 1) side.l = side.r = true;
  $('hhL').classList.toggle('ok', side.l); $('hhR').classList.toggle('ok', side.r); $('hhDark').classList.toggle('show', !!eye && eye.k > 0.4);
  if (!list.length) { help.both = 0; if (help.found && help.on > 9) { hide(); help.rest = 40; } return; }      // resting: don't insist
  help.both += dt * (list.length > 1 ? 3 : 1);
  if (help.both < 1.5) return;                       // two hands: half a second; one hand is enough too, a little later
  if (list.length > 1) { toast('HANDS FOUND'); sound?.good(3); } help.found = true; hide();
}

// ---------- the scan line: passes over the piece by itself now and then (every 9-26 s), up or down. No gesture, nothing to control
const scan = { next: 5, t: -1, dir: 1, len: 3 };
function scanLine(dt) {
  if (scan.t < 0) { if ((scan.next -= dt) > 0) return; Object.assign(scan, { t: 0, dir: Math.random() < 0.5 ? 1 : -1, len: 2.4 + Math.random() * 1.6 }); }
  scan.t += dt / scan.len;
  if (scan.t >= 1) { Object.assign(scan, { t: -1, next: 9 + Math.random() * 17 }); uniforms.uSlice.value = 9; return; }
  uniforms.uSlice.value = scan.dir * THREE.MathUtils.lerp(-1.1, 1.1, scan.t);
}

// ---------- loop
const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.1);
  const now = performance.now();
  fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
  if (eye && ((hands && state.gestures) || headOn())) {
    const pic = eye.see(now, !!hands?.hands.length);          // the webcam picture, repaired when the light is bad
    if (hands) hands.src = pic; if (head) head.src = pic;
    if (eye.k > 0.4 && !toldLight && head) { toldLight = true; toast('LOW LIGHT: CAMERA BOOST ON', 2500); }
  }
  if (hands && state.gestures) handleGestures(now);
  handHelp(dt, now); handsAway(dt, now); offerClock(dt);
  if (headOn()) head.update(now, dt);
  readAudio();
  if (!state.paused) uniforms.uTime.value += dt;

  if (!state.paused && !state.cross) scanLine(dt);
  // idle: spin slowly
  const idle = now - view.lastTouch > 2500, still = view.placed && now - view.placed < 20000;
  if (idle && !still && !state.paused && !(headOn() && head.tracking)) view.tYaw += view.spin * dt;

  const k = Math.min(1, dt * 7);
  view.yaw += (view.tYaw - view.yaw) * k;
  view.pitch += (view.tPitch - view.pitch) * k;
  view.zoom += (view.tZoom - view.zoom) * k;
  view.roll += (view.tRoll - view.roll) * k;
  pivot.rotation.set(view.pitch, view.yaw, view.roll, 'ZXY');      // tilt last: always around the line of sight
  camera.position.z = baseZ() * view.zoom;
  fitWall(dt);

  feedback();
  composer.render();
  if (wantShot) { wantShot = false; canvas.toBlob((b) => download(b, `tempo-morto-${stamp()}.png`)); }
  hud(now);
}

// ---------- start
async function boot() {
  loading.say('LOADING …'); loading.progress(0.3, 200);
  const files = { n: 0, all: 0 }; THREE.DefaultLoadingManager.onStart = THREE.DefaultLoadingManager.onProgress = (_, n, all) => { Object.assign(files, { n, all }); loading.progress(0.35 + 0.6 * n / Math.max(4, all), 250); };
  resize(); addEventListener('resize', resize);
  setPalette(PALETTES[0]); nextPalette(0);
  models = await (await fetch('models/models.json')).json();
  await showModel(0); syncPaint();
  for (let t = 0; files.n < files.all && t < 6000; t += 50) await new Promise((r) => setTimeout(r, 50));      // the wall and the drawing too, but don't wait forever
  toast(''); showCanIcon(false);
  frame();
  $('startCam').onclick = async () => {
    $('introMsg').textContent = '';
    try { await startCamera(); $('intro').classList.add('hide'); }
    catch (e) { console.error(e); $('introMsg').textContent = tr('Camera not available') + ' (' + (e.name || e.message) + '). ' + tr('You can still use mouse or touch.'); }
  };
  $('startNoCam').onclick = () => $('intro').classList.add('hide');
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  THREE.DefaultLoadingManager.onStart = THREE.DefaultLoadingManager.onProgress = undefined; await loading.done();
}
boot().catch((e) => { console.error(e); loading.say('COULD NOT LOAD. RELOAD THE PAGE'); });

// small hook for testing
window.gigascan = { help, away, scan, uniforms, box: () => wall.userData.paint, state, view, nextLayer, nextPalette, nextModel, setTool, layers: LAYERS, palettes: PALETTES, camera, get eye() { return eye; }, get head() { return head; }, set head(h) { head = h; }, get hands() { return hands; }, set hands(h) { hands = h; }, cross, exitCross, pan, game, startRound, skins, shake, pivot, enterCross, get played() { return played; }, set played(v) { played = v; }, get sound() { return sound; } };
