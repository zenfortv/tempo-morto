// ARCADE: levels of 20 seconds on the wall, each with its own mission. Reach the goal and the next level starts, miss it and the round is over.
// 1 RINGS fill them before they close · 2 CHASE stay on the one that runs · 3 PATROL rings, but hands off while the light is on · 4+ all together, faster every time
// Knows nothing about the page: it gets the cans' places on the wall, gives back events; main.js draws the rings.
export const ROUND = 20;
const CARD = 3.2, FILL = 0.42, SIREN = 0.22, STAY = 0.9, GRACE = 0.35, BUST = 2;      // seconds: mission card, paint to fill a ring / to get caught, on the runner for a point, time to let go when the light comes, lost when caught
export const MISSIONS = ['RINGS', 'CHASE', 'PATROL', 'ALL'];
const GOAL = [5, 8, 5, 7];

export class Arcade {
  constructor(place, on) { this.place = place; this.on = on; this.run = false; this.rings = []; this.light = ''; }      // place() -> free { u, v } on the visible wall
  start() { Object.assign(this, { run: true, score: 0, combo: 0, top: 0, hits: 0, miss: 0, id: 0 }); this.enter(1); }
  enter(lv) {
    const m = Math.min(lv, 4) - 1, up = Math.max(0, lv - 4);
    Object.assign(this, { lv, mission: MISSIONS[m], goal: GOAL[m] + up, fast: 1 + up * 0.3, got: 0, t: -CARD, rings: [], wait: 0, n: 0, beep: 9, light: '', lightT: 2.2, caught: 0, off: 0 });
    this.on('level', this);
  }
  stop() { this.run = false; this.rings = []; this.light = ''; }
  get left() { return Math.max(0, ROUND - Math.max(0, this.t)); }
  get level() { return Math.min(3, Math.max(this.combo / 4 | 0, this.lv - 1)); }      // music layers
  point(g, pts) { this.combo++; this.hits++; this.got++; this.top = Math.max(this.top, this.combo); g.pts = Math.round(pts * (1 + Math.min(3, this.combo / 4 | 0)) * (1 + (this.lv - 1) * 0.25)); this.score += g.pts; this.on('hit', g); if (this.got === this.goal) this.on('goal', this); }
  bust(g) { this.combo = 0; this.t = Math.min(ROUND, this.t + BUST); this.on('siren', g); }
  // cans = [{ x, y, u, v }] in wall units, only the ones spraying; toWall(u, v) -> { x, y }; r = ring size in wall units
  tick(dt, cans, toWall, r) {
    if (!this.run) return;
    this.t += dt;
    if (this.t < 0) { const b = Math.ceil(-this.t / 0.7); if (b <= 3 && b !== this.beep) { this.beep = b; this.on('count', b); } return; }
    if (this.beep) { this.beep = 0; this.on('go', this); }
    if (this.t >= ROUND) {
      if (this.got >= this.goal) return this.enter(this.lv + 1);
      const res = this.result(); this.stop(); this.on('end', res); return;
    }
    const p = this.t / ROUND, all = this.mission === 'ALL', dark = this.light !== 'on';      // p 0 -> 1: rings come faster and close sooner
    if (this.mission === 'PATROL' || all) this.patrol(dt, cans);
    if (this.mission === 'CHASE') { if (!this.rings.length) { const at = this.place([]); if (at) this.rings.push({ ...at, id: ++this.id, run: true, life: 0.35, fill: 0 }); } }
    else {
      this.wait -= dt;
      if (dark && this.wait <= 0 && this.rings.length < 2 + Math.round(p * (all ? 2 : 1))) {
        const at = this.place(this.rings);
        if (at) { const siren = all && this.n % 5 === 3; this.n++; this.rings.push({ ...at, id: ++this.id, siren, run: all && !siren && this.n % 3 === 0, life: 1, dur: (siren ? 2.4 : 3.8 - p * 1.2) / this.fast, fill: 0 }); }
        this.wait = (0.95 - p * 0.35) / this.fast;
      }
    }
    for (const g of [...this.rings]) {
      if (g.run && dark) this.move(g, dt, toWall, r * (all ? 1.6 : 2.6 + p * 1.6) * this.fast);
      const w = toWall(g.u, g.v), inside = dark && cans.some((c) => Math.hypot(c.x - w.x, c.y - w.y) < r);
      if (this.mission === 'CHASE') {
        this.off = inside ? 0 : this.off + dt; if (this.off > 1) this.combo = 0;
        if (inside && (g.fill += dt / STAY) >= 1) { g.fill = 0; this.point(g, 80); }
        continue;
      }
      if (dark) g.life -= dt / g.dur;      // the light stops the clock of the rings too
      if (inside) g.fill += dt / (g.siren ? SIREN : FILL);
      if (g.fill >= 1) { this.drop(g); if (g.siren) this.bust(g); else this.point(g, 50 + 50 * g.life); }
      else if (g.life <= 0) { this.drop(g); if (!g.siren) { this.miss++; this.combo = 0; this.on('miss', g); } }
    }
  }
  // the runner goes from place to place in soft curves
  move(g, dt, toWall, speed) {
    const w = toWall(g.u, g.v); if (!g.to || Math.hypot(toWall(g.to.u, g.to.v).x - w.x, toWall(g.to.u, g.to.v).y - w.y) < speed * 0.25) g.to = this.place([]) || g.to; if (!g.to) return;
    const q = toWall(g.to.u, g.to.v), a = Math.atan2(q.y - w.y, q.x - w.x); g.a ??= a; g.a += Math.atan2(Math.sin(a - g.a), Math.cos(a - g.a)) * Math.min(1, dt * 4);
    const o = toWall(0, 0), e = toWall(1, 1); g.u = Math.min(0.98, Math.max(0.02, g.u + Math.cos(g.a) * speed * dt / (e.x - o.x))); g.v = Math.min(0.98, Math.max(0.02, g.v + Math.sin(g.a) * speed * dt / (e.y - o.y)));
  }
  // dark -> warn (they are coming) -> on (whoever sprays is caught, once per light) -> dark
  patrol(dt, cans) {
    if ((this.lightT -= dt) <= 0) {
      this.light = this.light === '' ? 'warn' : this.light === 'warn' ? 'on' : '';
      this.lightT = { '': 2.6 + Math.random() * 1.4, warn: 0.9 / this.fast, on: 1.5 }[this.light]; this.caught = this.light === 'on' ? -GRACE : 0; this.on('light', this.light);
    }
    if (this.light !== 'on' || this.caught > 0) return;
    this.caught += this.caught < -1e-6 ? Math.min(dt, -this.caught) : 0;
    if (this.caught >= -1e-6 && cans.length) { this.caught = 1; this.bust({ u: cans[0].u, v: cans[0].v }); }
  }
  drop(g) { this.rings = this.rings.filter((x) => x !== g); }
  result() { return { score: this.score, hits: this.hits, got: this.got, goal: this.goal, lv: this.lv, top: this.top, rank: this.lv > 3 ? 'KING' : this.lv > 1 ? 'WRITER' : 'TOY' }; }
}
