// Webcam hand tracking with MediaPipe Hand Landmarker, all on-device.
// Turns 21 landmarks per hand into a few gestures + continuous values.
import { FilesetResolver, HandLandmarker } from './vendor/mediapipe/vision_bundle.mjs';
import { grab } from './load.js';

const LINKS = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// the two big files (17 MB), downloaded once with real progress and shared with the head tracking
let files = null;
export function trackingFiles(onProgress) {
  return files ||= (async () => {
    const fileset = await FilesetResolver.forVisionTasks(new URL('./vendor/mediapipe/wasm', import.meta.url).href), task = new URL('./vendor/hand_landmarker.task', import.meta.url).href;
    const W = 9.5e6, M = 7.82e6, p = [0, 0], tell = (i) => (v) => { p[i] = v; onProgress?.((p[0] * W + p[1] * M) / (W + M)); };
    try {
      const [wasm, model] = await Promise.all([grab(fileset.wasmBinaryPath, W, 'application/wasm', tell(0)), grab(task, M, 'application/octet-stream', tell(1))]);
      return { fileset: { ...fileset, wasmBinaryPath: wasm }, model };
    } catch (e) { files = null; throw e; }
  })();
}

export class Hands {
  constructor(video, previewCanvas) {
    this.video = video;
    this.pc = previewCanvas;
    this.pctx = previewCanvas.getContext('2d');
    this.landmarker = null;
    this.lastTime = -1;
    this.hands = [];          // [{lm, gesture, size, side, st}]
    this.slots = {};          // per hand side: stable gesture, hold start, fired flag
    this.gesture = 'none';
  }

  async init() {
    const { fileset, model } = await trackingFiles();
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: model, delegate },
      runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4,
    });
    try { this.landmarker = await HandLandmarker.createFromOptions(fileset, opts('GPU')); }
    catch (e) { console.warn('GPU delegate failed, using CPU', e); this.landmarker = await HandLandmarker.createFromOptions(fileset, opts('CPU')); }
  }

  // hand open around something round: thumb away from the fingers and no finger rolled up. w = landmarks in metres (3D), so it works
  // with the palms facing each other, when the camera only sees the hands from the side.
  static open(w, held) {
    if (!w) return false;
    const d = (a, b) => Math.hypot(w[a].x - w[b].x, w[a].y - w[b].y, w[a].z - w[b].z), S = d(0, 9) || 1e-3;
    const long = (m) => d(m, m + 3) / (d(m, m + 1) + d(m + 1, m + 2) + d(m + 2, m + 3) || 1), L = [5, 9, 13, 17].map(long).sort((a, b) => a - b);
    return L[0] > (held ? 0.5 : 0.62) && L[1] > (held ? 0.6 : 0.7) && d(4, 8) > S * (held ? 0.3 : 0.42);
  }

  // how far the index stands up along the hand: 1 = straight up, about 0.7 = pressing a cap, 0 = rolled in. Counts a bent finger and a
  // straight one tipping forward alike.
  static indexUp(w) {
    const v = (a, b) => [w[b].x - w[a].x, w[b].y - w[a].y, w[b].z - w[a].z], len = (q) => Math.hypot(...q) || 1e-6;
    const palm = v(0, 9), tip = v(5, 8), full = len(v(5, 6)) + len(v(6, 7)) + len(v(7, 8));
    return (palm[0] * tip[0] + palm[1] * tip[1] + palm[2] * tip[2]) / len(palm) / full;
  }
  // the spray can: finger up = aim, finger pressed down = spray, measured against this person's own "up". Sprays only after aiming once.
  static can(st, w, now) {
    if (now - (st.canAt ?? -1e9) > 500) { st.top = 0; st.down = false; }      // hand was doing something else: pick up the can again
    st.canAt = now;
    const u = Hands.indexUp(w);
    if (u > 0.7) st.top = Math.max(st.top - 0.002, u);
    if (!st.top) return 'point';
    st.down = st.down ? u < st.top - 0.1 : u < st.top - 0.17;                 // press a little = on, back up = off
    return st.down ? 'spray' : 'point';
  }

  // the Tuneli sign: thumb and index tips closed in a circle, the other fingers up. w = 3D landmarks when there are any
  static circle(lm, w, held) {
    const q = w || lm, d = (a, b) => Math.hypot(q[a].x - q[b].x, q[a].y - q[b].y, w ? q[a].z - q[b].z : 0);
    // the index must be bent: a flat or sideways hand also has the two tips close together
    const straight = d(5, 8) / (d(5, 6) + d(6, 7) + d(7, 8) || 1); if (straight > (held ? 0.95 : 0.9)) return false;
    return d(4, 8) < d(0, 9) * (held ? 0.6 : 0.47);      // nearly closed is enough, and once seen it may open a little
  }

  static classify(lm, w, held) {
    const size = dist(lm[0], lm[9]) || 1e-3;
    const ext = (tip, pip) => dist(lm[tip], lm[0]) > dist(lm[pip], lm[0]) * 1.12;
    const idx = ext(8, 6), mid = ext(12, 10), rng = ext(16, 14), pky = ext(20, 18);
    const thumbOut = dist(lm[4], lm[9]) > dist(lm[3], lm[9]) * 1.12 && dist(lm[4], lm[5]) > size * 0.55;
    const n = idx + mid + rng + pky;
    if (mid + rng + pky >= 2 && Hands.circle(lm, w, held)) return 'ok';
    if (n === 0) {
      // thumbs up: only a second way to say yes to the spray question
      if (thumbOut && lm[4].y < lm[3].y && lm[4].y < lm[5].y - size * 0.25) return 'thumb';
      return 'fist';
    }
    if (n === 4) return 'palm';
    if (idx && !mid && !rng && !pky) return 'point';
    if (idx && mid && !rng && !pky) return 'victory';
    if (idx && pky && !mid && !rng) return 'rock';
    return 'other';
  }

  // CROSSING mode: the hand holds a spray can. Three fingers closed around it; index up = aim, index bent on the cap = spray.
  static classifyCross(lm, w, held) {
    const size = dist(lm[0], lm[9]) || 1e-3;
    const ext = (tip, pip) => dist(lm[tip], lm[0]) > dist(lm[pip], lm[0]) * 1.12;
    const idx = ext(8, 6), mid = ext(12, 10), rng = ext(16, 14), pky = ext(20, 18);
    const s = Hands.classify(lm, w, held); if (s === 'ok' || s === 'rock') return s;      // back to the pieces / next wall
    if (!mid && !rng && !pky) return idx ? 'point' : 'spray';
    if (idx && mid && !rng && !pky) return 'victory';
    return 'other';
  }

  update(now) {
    const v = this.video;
    if (!this.landmarker || v.readyState < 2 || v.currentTime === this.lastTime) return false;
    this.lastTime = v.currentTime;
    const res = this.landmarker.detectForVideo(this.src || v, now);
    const list = (res.landmarks || []).map((lm, i) => ({
      lm, world: res.worldLandmarks?.[i], size: dist(lm[0], lm[9]),
      side: res.handedness?.[i]?.[0]?.categoryName || 'Hand' + i,
    }));
    for (const h of list) { const held = this.slots[h.side]?.gesture === 'ok'; h.raw = this.crossing ? Hands.classifyCross(h.lm, h.world, held) : Hands.classify(h.lm, h.world, held); }
    // SPHERE: two open hands = holding a big ball between them. Wins over the one-hand signs, unless exactly one hand keeps making a sign:
    // 👌 and 🤘 for 0.2 s; ✌ for 0.5 s, because a hand on the ball seen from the side is often read as ✌ for a moment (tools/test_sign_ball.mjs).
    const signs = list.length === 2 ? list.filter((h) => h.raw === 'ok' || h.raw === 'rock' || h.raw === 'victory') : [], one = signs.length === 1 ? signs[0] : null;
    if (one) { if (this.lone !== one.raw || now - this.loneSeen > 150) { this.lone = one.raw; this.loneAt = now; } this.loneSeen = now; }
    if (one && now - this.loneAt >= (one.raw === 'victory' ? 500 : 200)) { for (const h of list) if (h !== one) h.raw = 'other'; }
    else if (list.length === 2 && list.every((h) => Hands.open(h.world, this.slots[h.side]?.gesture === 'sphere'))) { for (const h of list) h.raw = 'sphere'; this.ballAt = now; }
    else if (now - (this.ballAt ?? -1e9) < 700) for (const h of list) if (h.raw === 'palm') h.raw = 'other';      // one hand lost or leaving: not a sign
    // two hands can come back with the same label: keep the labels unique
    if (list.length === 2 && list[0].side === list[1].side) list[1].side = list[0].side === 'Left' ? 'Right' : 'Left';
    // each hand keeps its own stable gesture and hold timer, keyed by its side
    for (const h of list) {
      const st = this.slots[h.side] || (this.slots[h.side] = { gesture: 'none', cand: 'none', candSince: now, since: now, fired: false });
      if (this.crossing && h.world && (h.raw === 'spray' || h.raw === 'point')) h.raw = Hands.can(st, h.world, now);
      const wait = h.raw === 'spray' || (h.raw === 'point' && st.gesture === 'spray') ? 25 : 120;      // the cap answers at once
      if (h.raw !== st.cand) { st.cand = h.raw; st.candSince = now; }
      if (h.raw !== st.gesture && now - st.candSince >= wait) { st.gesture = h.raw; st.since = now; st.fired = false; }
      st.seen = now;
      h.st = st; h.gesture = st.gesture;
    }
    for (const k in this.slots) if (now - this.slots[k].seen > 400) delete this.slots[k];
    // screen-left hand first (the camera is mirrored), so the order stays steady
    list.sort((a, b) => b.lm[0].x - a.lm[0].x);
    this.hands = list;
    this.gesture = list.map((h) => h.gesture).join(' + ') || 'none';
    this.drawPreview();
    return true;
  }

  drawPreview() {
    const c = this.pctx, W = this.pc.width, H = this.pc.height;
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    c.save(); c.translate(W, 0); c.scale(-1, 1);
    c.globalAlpha = 0.5; c.drawImage(this.src || this.video, 0, 0, W, H); c.globalAlpha = 1;
    const col = getComputedStyle(document.documentElement).getPropertyValue('--acc') || '#8dffb0';
    for (const h of this.hands) {
      c.strokeStyle = col; c.lineWidth = 1.2;
      c.beginPath();
      for (const [a, b] of LINKS) { c.moveTo(h.lm[a].x * W, h.lm[a].y * H); c.lineTo(h.lm[b].x * W, h.lm[b].y * H); }
      c.stroke();
      c.fillStyle = '#fff';
      for (const p of h.lm) c.fillRect(p.x * W - 1, p.y * H - 1, 2, 2);
    }
    c.restore();
  }
}

// map a normalised landmark to screen pixels, matching the mirrored object-fit:cover video
// zone: the middle part of the camera picture that maps to the whole screen (for aiming the can)
export function toCursor(p, zone = 0.18) {
  const k = (v) => Math.min(1, Math.max(0, (v - zone) / (1 - 2 * zone)));
  return { x: (1 - k(p.x)) * innerWidth, y: k(p.y) * innerHeight };
}

export function toScreen(p, video) {
  const W = innerWidth, H = innerHeight;
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  const s = Math.max(W / vw, H / vh);
  const dw = vw * s, dh = vh * s;
  return { x: (W - dw) / 2 + (1 - p.x) * dw, y: (H - dh) / 2 + p.y * dh };
}
