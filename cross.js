// CROSSING (easter egg): spray paint on the wall's point cloud, over Giga's drawing.
// One paint canvas per wall photo (kept while the page is open), sprayed in photo coordinates, read by the wall shader.
import * as THREE from 'three';

export const CANS = [
  { name: 'HOT PINK', hex: '#ff2e93' }, { name: 'ACID', hex: '#c6ff00' }, { name: 'CYAN', hex: '#00d9ff' },
  { name: 'ORANGE', hex: '#ff6a00' }, { name: 'RED', hex: '#e8112d' }, { name: 'VIOLET', hex: '#8b3dff' },
  { name: 'CHROME', hex: '#cfd6dc' }, { name: 'BLACK', hex: '#060606' },
  { name: 'RAINBOW', hex: '#ffd200', secret: true },      // only for who has seen every piece
];
// the walls stay on this device (IndexedDB): come back and your paint is still there. Nothing is uploaded
const db = new Promise((ok) => { try { const r = indexedDB.open('tempo-morto', 1); r.onupgradeneeded = () => r.result.createObjectStore('walls'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch { ok(null); } });
const store = async (mode, f) => { const d = await db; if (!d) return null; return new Promise((ok) => { const r = f(d.transaction('walls', mode).objectStore('walls')); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); };
export const CAPS = [{ name: 'SOFT', r: 0.085 }, { name: 'FAT', r: 0.17 }, { name: 'SKINNY', r: 0.035 }];

export class Cross {
  constructor(res) {
    this.res = res; this.walls = new Map(); this.cur = null; this.strokes = {}; this.drips = [];
    this.can = 0; this.cap = 0; this.at = {}; this.hue = 0; this.ondrip = null; this.stamps = new Map();
    this.ray = new THREE.Raycaster(); this.ndc = new THREE.Vector2(); this.p = new THREE.Vector3();
  }

  // the paint layer of a wall; aspect = photo width / height
  use(key, aspect) {
    if (this.cur?.key === key) return this.cur.tex;
    this.strokes = {}; this.drips = []; this.at = {};
    this.cur = this.wall(key, aspect);
    return this.cur.tex;
  }
  // the wall's canvas; .ready = the paint of last time has been put back
  wall(key, aspect) {
    if (!this.walls.has(key)) {
      const c = document.createElement('canvas'); c.width = this.res; c.height = Math.round(this.res / aspect);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
      const w = { key, c, x: c.getContext('2d'), tex, wet: new Map(), old: false };
      w.ready = store('readonly', (s) => s.get(key)).then(async (b) => {
        if (!b || w.cleaned) return;
        const i = await createImageBitmap(b);
        if (w.cleaned) return;
        w.x.globalCompositeOperation = 'destination-over'; w.x.drawImage(i, 0, 0, c.width, c.height); w.x.globalCompositeOperation = 'source-over';
        w.old = true; tex.needsUpdate = true;
      }).catch(() => {});
      this.walls.set(key, w);
    }
    return this.walls.get(key);
  }
  save(w = this.cur) {      // a moment after the last paint
    if (!w) return; clearTimeout(w.timer);
    w.timer = setTimeout(async () => { await w.ready; w.c.toBlob((b) => b && !w.empty && store('readwrite', (s) => s.put(b, w.key)).catch(() => {})); }, 900);
  }
  clean() { const w = this.cur; if (!w) return;
    if (!w.empty) { const c = document.createElement('canvas'); c.width = w.c.width; c.height = w.c.height; c.getContext('2d').drawImage(w.c, 0, 0); this.before = { w, c }; }
    w.x.clearRect(0, 0, w.c.width, w.c.height); w.wet.clear(); this.drips = []; w.tex.needsUpdate = true;
    w.cleaned = w.empty = true; w.old = false; clearTimeout(w.timer); store('readwrite', (s) => s.delete(w.key)).catch(() => {}); }

  undo() { const b = this.before; this.before = null; if (!b) return; b.w.x.drawImage(b.c, 0, 0); b.w.empty = false; b.w.tex.needsUpdate = true; this.save(b.w); }
  // every wall back to how Giga left it
  async cleanAll() {
    this.before = null; this.drips = [];
    for (const w of this.walls.values()) { clearTimeout(w.timer); w.x.clearRect(0, 0, w.c.width, w.c.height); w.wet.clear(); w.cleaned = w.empty = true; w.old = false; w.tex.needsUpdate = true; }
    await store('readwrite', (s) => s.clear());
  }
  async painted() { return [...this.walls.values()].some((w) => w.empty === false || w.old && !w.empty) || !!(await store('readonly', (s) => s.count())); }

  // screen point -> photo uv, walking the ray into the relief (the depth map moves the points off the plane)
  hit(sx, sy, camera, w) {
    this.ndc.set(sx / innerWidth * 2 - 1, 1 - sy / innerHeight * 2);
    this.ray.setFromCamera(this.ndc, camera);
    const { origin: o, direction: d } = this.ray.ray;
    if (d.z > -1e-3) return null;
    const at = (z) => {
      const t = (z - o.z) / d.z, u = (o.x + d.x * t - w.x) / w.w + 0.5, v = (o.y + d.y * t - w.y) / w.h + 0.5;
      let s = w.z;
      if (w.depth) { const D = w.depth, i = Math.min(D.w - 1, Math.max(0, u * D.w | 0)), j = Math.min(D.h - 1, Math.max(0, (1 - v) * D.h | 0));
        s += (D.a[j * D.w + i] / 255 - w.ref) * w.amount; }
      return { u, v, s };
    };
    let hi = Math.min(o.z - 0.05, w.z + (1 - w.ref) * w.amount), lo = w.z - w.ref * w.amount - 1e-3;
    const N = 90, step = (hi - lo) / N;
    for (let i = 0, z = hi; i <= N; i++, z -= step) if (at(z).s >= z) {
      let a = z + step, b = z;
      for (let k = 0; k < 6; k++) { const m = (a + b) / 2; if (at(m).s >= m) b = m; else a = m; }
      const r = at(b); return r.u < 0 || r.u > 1 || r.v < 0 || r.v > 1 ? null : r;
    }
    return null;
  }

  stamp(hex) {   // soft fog + speckle, 4 variants per colour so it doesn't look printed
    if (!this.stamps.has(hex)) this.stamps.set(hex, [0, 1, 2, 3].map(() => {
      const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
      const g = x.createRadialGradient(64, 64, 0, 64, 64, 46);
      g.addColorStop(0, hex + '66'); g.addColorStop(0.55, hex + '30'); g.addColorStop(1, hex + '00');
      x.fillStyle = g; x.fillRect(0, 0, 128, 128); x.fillStyle = hex;
      for (let i = 0; i < 90; i++) {
        const r = 63 * Math.sqrt(Math.random()), a = Math.random() * 6.283; x.globalAlpha = 0.15 + Math.random() * 0.4;
        x.beginPath(); x.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 0.4 + Math.random() * 1.1, 0, 7); x.fill();
      }
      return c;
    }));
    return this.stamps.get(hex)[Math.random() * 4 | 0];
  }

  // spray at a screen point; id = which can (mouse, Left, Right). r = radius in world units
  spray(id, sx, sy, r, camera, wall) {
    const w = this.cur, last = this.strokes[id] || { x: sx, y: sy };
    const pxr = Math.max(2, r / wall.w * w.c.width), can = CANS[this.can]; let hex = can.hex;
    const n = Math.min(40, Math.max(1, Math.ceil(Math.hypot(sx - last.x, sy - last.y) / 5)));
    for (let i = 1; i <= n; i++) {
      const h = this.hit(last.x + (sx - last.x) * i / n, last.y + (sy - last.y) * i / n, camera, wall);
      if (!h) { delete this.at[id]; continue; }
      this.at[id] = h; w.empty = false;
      if (can.secret) hex = this.rainbow();
      const x = h.u * w.c.width, y = (1 - h.v) * w.c.height, R = pxr * 1.4;
      w.x.drawImage(this.stamp(hex), x - R, y - R, R * 2, R * 2);
      // stay too long on one spot and it runs
      const k = (x / 14 | 0) + ',' + (y / 14 | 0), q = (w.wet.get(k) || 0) + 1; w.wet.set(k, q);
      if (q > 26 && Math.random() < 0.05 && this.drips.length < 24) {
        w.wet.set(k, 0); this.drips.push({ x: x + (Math.random() - 0.5) * pxr, y, left: 20 + Math.random() * 90, s: 1 + Math.random(), hex }); this.ondrip?.();
      }
    }
    this.strokes[id] = { x: sx, y: sy }; w.tex.needsUpdate = true;
  }
  stop(id) { if (this.strokes[id]) this.save(); delete this.strokes[id]; delete this.at[id]; }
  rainbow() { this.hue = (this.hue + 0.25) % 24; return '#' + new THREE.Color().setHSL((this.hue | 0) / 24, 0.95, 0.55).getHexString(); }
  // a full ring in ARCADE: a fat splash that runs
  splat(u, v, r, wall, hex) {
    const w = this.cur, x = u * w.c.width, y = (1 - v) * w.c.height, R = r / wall.w * w.c.width;
    for (let i = 0; i < 26; i++) { const a = Math.random() * 6.283, d = Math.random() * R * 0.45; w.x.drawImage(this.stamp(hex), x + Math.cos(a) * d - R, y + Math.sin(a) * d - R, R * 2, R * 2); }
    w.x.fillStyle = hex;
    for (let i = 0; i < 16; i++) { const a = Math.random() * 6.283, d = R * (0.7 + Math.random() * 0.7); w.x.beginPath(); w.x.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, R * (0.02 + Math.random() * 0.07), 0, 7); w.x.fill(); }
    for (let i = 0; i < 3 && this.drips.length < 30; i++) this.drips.push({ x: x + (Math.random() - 0.5) * R, y: y + R * 0.3, left: 30 + Math.random() * 90, s: 1.5 + Math.random(), hex });
    w.empty = false; w.tex.needsUpdate = true;
  }
  // place on the wall -> pixel on the screen, relief included
  toScreen(u, v, camera, w) {
    const D = w.depth; let z = w.z;
    if (D) z += (D.a[Math.min(D.h - 1, (1 - v) * D.h | 0) * D.w + Math.min(D.w - 1, u * D.w | 0)] / 255 - w.ref) * w.amount;
    this.p.set(w.x + (u - 0.5) * w.w, w.y + (v - 0.5) * w.h, z).project(camera);
    return { x: (this.p.x + 1) / 2 * innerWidth, y: (1 - this.p.y) / 2 * innerHeight };
  }

  tick(dt) {   // running paint
    if (!this.drips.length) return;
    const w = this.cur, x = w.x;
    for (const d of this.drips) {
      const dy = Math.min(d.left, 45 * dt * (0.3 + d.left / 70));
      x.fillStyle = d.hex; x.fillRect(d.x - d.s, d.y, d.s * 2, dy + 1); d.y += dy; d.left -= dy + 0.05;
      if (d.left <= 0) { x.beginPath(); x.arc(d.x, d.y, d.s * 1.5, 0, 7); x.fill(); }
    }
    this.drips = this.drips.filter((d) => d.left > 0); w.tex.needsUpdate = true;
  }
}
