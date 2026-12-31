// Loading screen: the first piece as a thin cloud of points; the scan line makes it dense from left to right while things really load.
// Only transforms move, so it keeps running while the hand tracking keeps the page busy. The pictures come from tools/make_load_ghost.mjs
import { t as tr } from './lang.js';
const $ = (id) => document.getElementById(id), box = $('load'), fill = $('loadFill'), pic = fill.firstElementChild, beam = $('loadBeam');
let at = 0, token = 0;

// go to p (0..1) in ms; never backwards inside one loading
function progress(p, ms = 300) {
  at = Math.max(at, Math.min(1, p)); const off = (1 - at) * 100;
  for (const e of [fill, pic, beam]) e.style.transitionDuration = ms + 'ms';
  fill.style.transform = beam.style.transform = `translateX(${-off}%)`; pic.style.transform = `translateX(${off}%)`;
  box.setAttribute('aria-valuenow', Math.round(at * 100));
}
export const loading = {
  progress,
  say(t) { $('loadText').textContent = tr(t); },
  show(t) { token++; at = 0; progress(0, 0); void box.offsetWidth; this.say(t); box.classList.remove('off'); document.body.classList.add('loading'); },
  hide() { token++; box.classList.add('off'); document.body.classList.remove('loading'); },
  async done() { const my = ++token; progress(1, 350); await new Promise((r) => setTimeout(r, 420)); if (my === token) this.hide(); },
};

// download with progress -> a local address for the same file. bytes = its real size (the server may send it compressed)
export async function grab(url, bytes, type, onBytes) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
  const parts = [], rd = r.body.getReader(); let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onBytes(Math.min(1, n / bytes)); }
  return URL.createObjectURL(new Blob(parts, { type }));
}
