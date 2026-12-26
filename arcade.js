// ARCADE: 60 seconds on the wall. Fill the rings before they close, keep the combo, don't touch the siren.
// Knows nothing about the page: it gets the cans' places on the wall, gives back events; main.js draws the rings.
export const ROUND = 60;
const FILL = 0.42, SIREN = 0.22;      // seconds of paint: to fill a ring / to get caught

export class Arcade {
  constructor(place, on) { this.place = place; this.on = on; this.run = false; }      // place() -> free { u, v } on the visible wall
  start() { Object.assign(this, { run: true, t: -2.4, score: 0, combo: 0, top: 0, hits: 0, miss: 0, rings: [], wait: 0, n: 0, beep: 9 }); }
  stop() { this.run = false; this.rings = []; }
  get left() { return Math.max(0, ROUND - Math.max(0, this.t)); }
  get level() { return Math.min(3, this.combo / 4 | 0); }      // music layers
  // cans = [{ x, y }] in wall units, only the ones spraying; toWall(u, v) -> { x, y }; r = ring size in wall units
  tick(dt, cans, toWall, r) {
    if (!this.run) return;
    this.t += dt;
    if (this.t < 0) { const b = Math.ceil(-this.t / 0.8); if (b !== this.beep) { this.beep = b; this.on('count', b); } return; }
    if (this.beep) { this.beep = 0; this.on('go'); }
    if (this.t >= ROUND) { const res = this.result(); this.stop(); this.on('end', res); return; }
    const p = this.t / ROUND;      // 0 -> 1: rings come faster and close sooner
    this.wait -= dt;
    if (this.wait <= 0 && this.rings.length < 2 + Math.round(p * 2)) {
      const at = this.place(this.rings);
      if (at) { const siren = this.t > 14 && this.n % 6 === 5; this.n++; this.rings.push({ ...at, id: this.n, siren, life: 1, dur: siren ? 2.4 : 4 - p * 1.7, fill: 0 }); }
      this.wait = 1.05 - p * 0.45;
    }
    for (const g of [...this.rings]) {
      const w = toWall(g.u, g.v), inside = cans.some((c) => Math.hypot(c.x - w.x, c.y - w.y) < r);
      g.life -= dt / g.dur;
      if (inside) g.fill += dt / (g.siren ? SIREN : FILL);
      if (g.fill >= 1) {
        this.drop(g);
        if (g.siren) { this.combo = 0; this.t = Math.min(ROUND, this.t + 3); this.on('siren', g); }
        else { this.combo++; this.hits++; this.top = Math.max(this.top, this.combo); g.pts = Math.round((50 + 50 * g.life) * (1 + this.level)); this.score += g.pts; this.on('hit', g); }
      } else if (g.life <= 0) { this.drop(g); if (!g.siren) { this.miss++; this.combo = 0; this.on('miss', g); } }
    }
  }
  drop(g) { this.rings = this.rings.filter((x) => x !== g); }
  result() {
    const all = this.hits + this.miss, q = all ? this.hits / all : 0;
    return { score: this.score, hits: this.hits, all, top: this.top, rank: q >= 0.85 && this.hits >= 25 ? 'KING' : q >= 0.5 && this.hits >= 10 ? 'WRITER' : 'TOY' };
  }
}
