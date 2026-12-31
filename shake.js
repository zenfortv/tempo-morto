// The hidden can: shake a hand, the mouse or the phone like a spray can. Every turn of the movement is a rattle; enough of them in a short time = found.
const TIME = 2400, NEED = 6;
export class Shake {
  constructor(onTurn, onFound) { this.onTurn = onTurn; this.onFound = onFound; this.turns = []; this.at = {}; }
  turn(now, n = 1) {      // one rattle; onTurn gets 0..1
    this.turns = this.turns.filter((t) => now - t < TIME); for (let i = 0; i < n; i++) this.turns.push(now);
    this.onTurn(Math.min(1, this.turns.length / NEED));
    if (this.turns.length >= NEED) { this.turns = []; this.at = {}; this.onFound(); }
  }
  // a moving thing: x, y in any unit, min = how far it must go back to count as a turn
  feed(id, x, y, min, now) {
    const a = this.at[id]; if (!a || now - a.now > 400) { this.at[id] = { now, last: 0, x: { lo: x, hi: x, d: 0 }, y: { lo: y, hi: y, d: 0 } }; return; }
    a.now = now; let hit = false;
    for (const [q, v] of [[a.x, x], [a.y, y]]) {
      if (q.d === 0) { q.lo = Math.min(q.lo, v); q.hi = Math.max(q.hi, v); if (q.hi - q.lo > min) { q.d = v === q.hi ? 1 : -1; q.e = v; } }      // first direction: from the lowest / highest so far, not from where it began
      else if ((v - q.e) * q.d > 0) q.e = v;
      else if ((q.e - v) * q.d > min) { q.d *= -1; q.e = v; hit = true; }
    }
    if (hit && now - a.last > 90) { a.last = now; this.turn(now); }      // a slanted shake turns on both axes: one rattle
  }
  // the phone itself: strong pushes, not nearer than a tenth of a second
  push(force, now) { if (force > 13 && now - (this.pushed || 0) > 110) { this.pushed = now; this.turn(now); } }
}
