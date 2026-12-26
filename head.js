// Head tracking (MediaPipe face detector, on-device): where the viewer's eyes are, so the camera can look from there.
// x, y = eye offset as a slope (sideways / distance), 0 = where the person was when tracking started; d = distance ratio (1 = same, <1 = closer)
import { FilesetResolver, FaceDetector } from './vendor/mediapipe/vision_bundle.mjs';

const LENS = 1.27;                      // width of the picture / distance for a normal webcam (about 65 degrees)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Head {
  constructor(video) { this.video = video; this.det = null; this.lastTime = -1; this.x = this.y = 0; this.d = 1; this.tile = 0;
    this.c = document.createElement('canvas'); this.c.width = this.c.height = 256; this.cx = this.c.getContext('2d'); this.recentre(); }
  recentre() { this.zero = null; this.first = []; this.goal = { x: 0, y: 0, d: 1 }; this.at = null; this.seen = -1e9; }
  get tracking() { return this.zero !== null && this.fresh; }

  async init() {
    const fs = await FilesetResolver.forVisionTasks(new URL('./vendor/mediapipe/wasm', import.meta.url).href);
    const opts = (delegate) => ({ baseOptions: { modelAssetPath: new URL('./vendor/blaze_face_short_range.tflite', import.meta.url).href, delegate },
      runningMode: 'VIDEO', minDetectionConfidence: 0.5 });
    try { this.det = await FaceDetector.createFromOptions(fs, opts('GPU')); }
    catch (e) { console.warn('GPU delegate failed, using CPU', e); this.det = await FaceDetector.createFromOptions(fs, opts('CPU')); }
  }

  // one detection -> goal
  feed(faces, now) {
    if (!faces.length) return;
    // stay with the same person: nearest to the last place, or the biggest face when starting / after a loss
    const pick = this.at && now - this.seen < 1000 ? (f) => -Math.hypot(f.x - this.at.x, f.y - this.at.y) : (f) => f.s;
    const f = faces.reduce((a, b) => (pick(b) > pick(a) ? b : a));
    this.at = f; this.seen = now;
    if (!this.zero) {                    // the first half second sets the centre: webcams sit above, beside or below the screen
      this.first.push(f); if (this.first.length < 8) return;
      const med = (k) => this.first.map((q) => q[k]).sort((a, b) => a - b)[4];
      this.zero = { x: med('x'), y: med('y'), s: med('s') };
    }
    const z = this.zero, a = (this.video.videoHeight || 9) / (this.video.videoWidth || 16);
    this.goal = { x: (z.x - f.x) * LENS, y: (z.y - f.y) * LENS * a, d: clamp(z.s / f.s, 0.6, 1.6) };   // camera picture is not mirrored: x flips
  }

  // the model sees only 128 x 128 pixels, so people a few steps back get lost in the whole picture: look at square crops instead.
  // Following: a crop around the last face. Searching: whole picture, then the left, middle and right squares, one per frame.
  detect(now) {
    const v = this.video, W = v.videoWidth, H = v.videoHeight, q = Math.min(W, H);
    let S, X, Y;
    if (this.at && now - this.seen < 400) { S = clamp(this.at.s * W * 3.2, 90, Math.max(W, H)); X = this.at.x * W - S / 2; Y = this.at.y * H - S / 2; }
    else {
      const t = this.tile++ % 4;
      if (t === 0) { S = Math.max(W, H); X = (W - S) / 2; Y = (H - S) / 2; }
      else { S = q; X = (W - q) * (t - 1) / 2; Y = (H - q) * (t - 1) / 2; }
    }
    this.cx.fillStyle = '#000'; this.cx.fillRect(0, 0, 256, 256); const e = this.src || v, f = (e.videoWidth || e.width) / W;      // the repaired picture is smaller than the video
    this.cx.drawImage(e, X * f, Y * f, S * f, S * f, 0, 0, 256, 256);
    return this.det.detectForVideo(this.c, now).detections.map(({ keypoints: k, boundingBox: b }) =>
      ({ x: (X + (k[0].x + k[1].x) / 2 * S) / W, y: (Y + (k[0].y + k[1].y) / 2 * S) / H, s: b.width / 256 * S / W }));
  }

  update(now, dt) {
    const v = this.video;
    if (this.det && v.readyState >= 2 && v.currentTime !== this.lastTime) {
      this.lastTime = v.currentTime;
      this.feed(this.detect(now), now);
    }
    this.fresh = now - this.seen < 700;
    const g = this.fresh ? this.goal : { x: 0, y: 0, d: 1 };      // nobody there: glide back to the middle
    const far = Math.hypot(g.x - this.x, g.y - this.y);
    const k = Math.min(1, dt * (this.fresh ? 5 + far * 60 : 1.5));   // calm when still, quick when the head really moves
    this.x += (g.x - this.x) * k; this.y += (g.y - this.y) * k; this.d += (g.d - this.d) * Math.min(1, dt * 4);
  }
}
