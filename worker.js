'use strict';
const NAMES = [];
for (const f of 'URFDLB') for (const s of ['', '2', "'"]) NAMES.push(f + s);
const SL = ['FR', 'FL', 'BL', 'BR'];
let w = null;
async function load() {
  const t0 = performance.now();
  const res = await fetch('xxcross.wasm?v=1797398732');
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer());
  w = instance.exports;
  postMessage({ type: 'progress', done: 0, total: 4 });
  for (let i = 0; i < 4; i++) { w.init_part(i); postMessage({ type: 'progress', done: i + 1, total: 4 }); }
  postMessage({ type: 'ready', ms: Math.round(performance.now() - t0) });
}
function solve(scr) {
  const mv = scr.trim().split(/\s+/).filter(Boolean).map(t => NAMES.indexOf(t));
  if (mv.some(i => i < 0) || mv.length > 256) throw new Error('Invalid scramble');
  new Uint8Array(w.memory.buffer, w.scr_ptr(), 256).set(mv);
  const one = (mask, slots) => {
    const n = w.solve(mv.length, mask);
    if (n < 0) throw new Error('solver error');
    const sol = Array.from(new Uint8Array(w.memory.buffer, w.out_ptr(), n)).map(i => NAMES[i]).join(' ');
    return { slots, len: n, sol };
  };
  const stage = (mode, arg, slots) => {
    const n = w.solve_stage(mv.length, mode, arg);
    if (n < 0) throw new Error('solver error');
    const sol = Array.from(new Uint8Array(w.memory.buffer, w.out_ptr(), n)).map(i => NAMES[i]).join(' ');
    return { slots, len: n, sol };
  };
  const cross = [stage(0, 0, [])];
  const block = SL.map((s, i) => stage(1, i, [s]));
  const x = SL.map((s, i) => one(1 << i, [s]));
  const xx = [];
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) xx.push(one((1 << i) | (1 << j), [SL[i], SL[j]]));
  return { cross, block, x, xx };
}
onmessage = (ev) => {
  const t0 = performance.now();
  try {
    const r = solve(ev.data.scr);
    postMessage({ type: 'solved', id: ev.data.id, scr: ev.data.scr, ...r, ms: Math.round(performance.now() - t0) });
  } catch (e) {
    postMessage({ type: 'error', id: ev.data.id, message: String(e.message || e) });
  }
};
load().catch(e => postMessage({ type: 'fatal', message: String(e.message || e) }));
