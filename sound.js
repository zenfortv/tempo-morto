// All the sound is made here, live: no audio files, no licences. Two tracks (CHILL = slow lo-fi bits, ARCADE = 152 bpm techno with chip leads)
// and the spray can. Works on any AudioContext, also an offline one (tools/render_music.mjs writes them to .wav to check levels).
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const rnd = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

const VOL = 1.15;
export const TRACKS = ['CHILL', 'ARCADE', 'OFF'];
const BPM = { CHILL: 76, ARCADE: 152 }, SWING = { CHILL: 0.16, ARCADE: 0 };
// one chord per bar
const CH = [[50, 65, 69, 72, 76], [43, 65, 69, 71, 76], [48, 64, 67, 71, 74], [45, 61, 67, 70, 76]];     // Dm9 G13 Cmaj9 A7b9
const AR = [[33, 57, 60, 64], [29, 53, 57, 60], [31, 55, 59, 62], [28, 52, 55, 59]];                      // Am F G Em
const PENTA = [74, 76, 79, 81, 84, 86], ACID = [0, 0, 12, 0, 3, 0, 0, 15, 0, 12, 0, 7, 0, 10, 0, 3];

export class Sound {
  constructor(ctx = new AudioContext()) {
    this.ctx = ctx; this.track = 'OFF'; this.level = 0; this.kick = 0; this.kicks = [];
    const g = (v, to) => { const n = ctx.createGain(); n.gain.value = v; n.connect(to); return n; };
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.16;
    this.out = g(VOL, ctx.destination); comp.connect(this.out);
    this.fx = g(0.9, comp);
    // the vinyl hiss and the spray share one second-long noise loop
    const n = this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = n.getChannelData(0), r = rnd(7);
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    this.bus = {};
    for (const [k, v] of [['CHILL', 0.95], ['ARCADE', 0.62]]) {
      const b = g(0, comp), dry = g(v, b), echo = ctx.createDelay(1), back = g(k === 'CHILL' ? 0.38 : 0.3, echo), wet = g(0.4, b);
      echo.delayTime.value = 60 / BPM[k] * 0.75; echo.connect(back); echo.connect(wet);
      this.bus[k] = { b, dry, echo };
    }
    const crackle = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), c = crackle.getChannelData(0);
    for (let i = 0; i < c.length; i++) c[i] = d[i % d.length] * 0.012 + (r() < 0.0002 ? (r() - 0.5) * 0.7 : 0);
    this.loop(crackle, 'lowpass', 5200, 0.7).connect(g(0.22, this.bus.CHILL.b));
    // the can: noise through a band, opened while spraying
    this.hiss = g(0, this.fx); this.hissF = this.loop(n, 'bandpass', 5200, 0.6); this.hissF.connect(this.hiss);
  }
  loop(buf, type, f, q) {
    const s = this.ctx.createBufferSource(), b = this.ctx.createBiquadFilter();
    s.buffer = buf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; s.connect(b); s.start(); return b;
  }
  // one note: wave, pitch (hz, or [from, to]), start, length, loudness, options
  tone(to, type, f, t, len, v, o = {}) {
    const x = this.ctx, s = x.createOscillator(), a = x.createGain(); s.type = type;
    if (Array.isArray(f)) { s.frequency.setValueAtTime(f[0], t); s.frequency.exponentialRampToValueAtTime(f[1], t + (o.fall || len)); } else s.frequency.value = f;
    if (o.detune) s.detune.value = o.detune;
    a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(v, t + (o.att || 0.004)); a.gain.exponentialRampToValueAtTime(0.0001, t + len);
    let end = a;
    if (o.lp) { const l = x.createBiquadFilter(); l.type = 'lowpass'; l.Q.value = o.q || 0.7; l.frequency.setValueAtTime(o.lp, t); if (o.lpTo) l.frequency.exponentialRampToValueAtTime(o.lpTo, t + len * 0.8); a.connect(l); end = l; }
    s.connect(a); end.connect(to); if (o.echo) end.connect(o.echo);
    s.start(t); s.stop(t + len + 0.02);
  }
  hit(to, type, f, t, len, v, q = 0.8) {      // noise: snare, clap, hats, splashes
    const x = this.ctx, s = x.createBufferSource(), b = x.createBiquadFilter(), a = x.createGain();
    s.buffer = this.noise; b.type = type; b.frequency.value = f; b.Q.value = q;
    a.gain.setValueAtTime(v, t); a.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(b); b.connect(a); a.connect(to); s.start(t, (t * 7.3) % 1.5, len + 0.02);
  }

  // ---- music: step = 1/16 since the start of the track
  CHILL(t, i, len) {
    const { dry, echo } = this.bus.CHILL, s = i % 16, bar = i / 16 | 0, c = CH[bar % 4], r = rnd(1000 + (bar % 16) * 97 + s * 13); r();
    if (s === 0 || s === 7 || (s === 10 && bar % 2)) this.beat(dry, t, 0.55, [120, 44], 0.26);
    if (s === 4 || s === 12) { this.hit(dry, 'bandpass', 1700, t + 0.012, 0.16, 0.3); this.tone(dry, 'triangle', [210, 150], t + 0.012, 0.1, 0.14); }
    if (s % 2 === 0) this.hit(dry, 'highpass', 7600, t, s % 4 === 2 ? 0.07 : 0.035, 0.05 + r() * 0.03);
    if (s === 0 || (s === 10 && bar % 4 !== 3)) c.slice(1).forEach((m, k) => {      // soft electric piano, a little out of tune like old tape
      const w = Math.sin(t * 0.9 + k) * 7, L = len * (s ? 5.5 : 9);
      this.tone(dry, 'triangle', hz(m), t + k * 0.014, L, 0.085, { lp: 1300, lpTo: 420, detune: w, att: 0.012 });
      this.tone(dry, 'sine', hz(m + 12), t + k * 0.014, L * 0.5, 0.022, { detune: -w });
    });
    if (s === 0 || s === 8 || s === 11) this.tone(dry, 'triangle', hz(c[0] - (c[0] > 47 ? 12 : 0)), t, len * (s ? 2.4 : 6), 0.3, { lp: 380, att: 0.01 });
    if (bar % 8 >= 2 && [2, 3, 6, 8, 11, 14].includes(s) && r() < 0.5)               // the game-boy melody comes and goes
      this.tone(dry, 'square', hz(PENTA[r() * PENTA.length | 0]), t, len * 2.2, 0.045, { lp: 2400, lpTo: 900, echo });
  }
  ARCADE(t, i, len) {
    const { dry, echo } = this.bus.ARCADE, s = i % 16, bar = i / 16 | 0, part = (bar % 32) / 8 | 0, c = AR[(bar / 2 | 0) % 4], root = c[0];
    const full = this.level, fill = bar % 8 === 7, on = (p) => part >= p || full >= p;      // level (0-3, from the combo) brings the layers in early
    if (s % 4 === 0 && !(fill && s >= 8)) this.beat(dry, t, 0.95, [210, 46], 0.2, true);
    if (fill && s >= 8) this.hit(dry, 'bandpass', 1900, t, 0.09, 0.18 + (s - 8) * 0.05);
    if (s === 4 || s === 12) for (const d of [0, 0.012, 0.024]) this.hit(dry, 'bandpass', 1500, t + d, 0.13, 0.3);
    if (s % 4 === 2) this.hit(dry, 'highpass', 8000, t, 0.12, 0.26); else this.hit(dry, 'highpass', 9500, t, 0.03, 0.1);
    if (s % 4) this.tone(dry, 'sawtooth', hz(root), t, len * 0.95, 0.42, { lp: 900, lpTo: 160, q: 5 });            // rolling bass between the kicks
    if (on(1)) this.tone(dry, 'square', hz(c[1 + (s * 5 + (s >> 2)) % 3] + 12 * (1 + ((s >> 1) % 2))), t, len * 0.8, 0.07, { echo });   // coin-op arpeggio
    if (on(2) && s % 2 === (bar % 2 && s > 8 ? 1 : 0)) this.tone(dry, 'sawtooth', hz(root + 24 + ACID[(s + bar * 3) % 16]), t, len * 1.4, 0.15, { lp: 700 + 2600 * (0.5 + 0.5 * Math.sin(i * 0.05)), lpTo: 260, q: 13 });
    if (on(3) && [0, 3, 6, 10].includes(s)) for (const m of c.slice(1)) this.tone(dry, 'sawtooth', hz(m + 12), t, len * 1.8, 0.06, { lp: 3800, lpTo: 900, detune: (m % 3 - 1) * 9, echo });
  }
  beat(to, t, v, f, len, hard) {
    this.tone(to, 'sine', f, t, len, v, { fall: 0.07, att: 0.002 }); if (hard) this.tone(to, 'square', [f[0] * 1.5, 50], t, 0.035, v * 0.18, { fall: 0.03 });
    this.kicks.push(t);
  }
  play(track, fade = 0.5) {
    if (track === this.track) return;
    const t = this.ctx.currentTime;
    for (const k in this.bus) { const g = this.bus[k].b.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(k === track ? 1 : 0, t + (k === track ? 0.08 : fade)); }
    this.track = track; this.i = 0; this.next = t + 0.09; this.kicks = [];
    this.out.gain.setTargetAtTime(track === 'OFF' ? 0 : VOL, t, 0.05);
  }
  // write the notes of the next moments; called every frame and by a slow timer. until = offline rendering
  tick(until = this.ctx.currentTime + 0.25) {
    const T = this.track, now = this.ctx.currentTime;
    if (T !== 'OFF') {
      if (this.next < now - 0.3) this.next = now + 0.05;      // the tab was asleep: carry on, don't play everything at once
      const len = 15 / BPM[T];
      while (this.next < until) { this[T](this.next + (this.i % 2 ? len * SWING[T] : 0), this.i++, len); this.next += len; }
    }
    while (this.kicks.length && this.kicks[0] <= now) { this.kick = 1; this.kicks.shift(); }
  }

  // ---- the can and the game
  spray(n, r) {      // n = cans open now, r = width of the cap: fat = lower and louder
    const t = this.ctx.currentTime, v = n ? Math.min(0.3, 0.16 + r * 0.6) : 0;
    if (v === this.sv) return; this.sv = v;
    this.hiss.gain.setTargetAtTime(v, t, n ? 0.015 : 0.04); this.hissF.frequency.setTargetAtTime(7600 - Math.min(0.2, r) * 24000, t, 0.03);
  }
  rattle() { let t = this.ctx.currentTime; for (const d of [0, 0.075, 0.09, 0.07, 0.1]) { t += d; this.hit(this.fx, 'bandpass', 3300, t, 0.035, 0.7, 6); this.tone(this.fx, 'triangle', 2100 + (t * 991 % 1) * 500, t, 0.03, 0.12); } }
  drip() { const t = this.ctx.currentTime; this.tone(this.fx, 'sine', [900, 1500], t, 0.06, 0.05); }
  good(k = 1) { const t = this.ctx.currentTime, m = 69 + Math.min(k, 12); [0, 4, 7, 12].forEach((d, i) => this.tone(this.fx, 'square', hz(m + d), t + i * 0.035, 0.09, 0.13)); this.hit(this.fx, 'lowpass', 1800, t, 0.18, 0.35); }
  bad() { const t = this.ctx.currentTime; this.tone(this.fx, 'sawtooth', [190, 60], t, 0.28, 0.2, { lp: 900 }); }
  siren() { const t = this.ctx.currentTime; [0, 1, 2, 3].forEach((i) => this.tone(this.fx, 'square', i % 2 ? 620 : 830, t + i * 0.13, 0.13, 0.13)); }
  count(last) { this.tone(this.fx, 'square', last ? 1320 : 660, this.ctx.currentTime, last ? 0.35 : 0.1, 0.16); }
  // a second way out, for REC
  tap() { const d = this.ctx.createMediaStreamDestination(); this.out.connect(d); return d.stream.getAudioTracks()[0]; }
}
