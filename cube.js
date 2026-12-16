'use strict';
const COLORS = { U: '#ffd500', D: '#ffffff', F: '#ff7a00', B: '#c41e3a', R: '#0051ba', L: '#009e60' };
const FACE_NORMALS = { U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] };
const TURN = { U: [1, 1, -1], D: [1, -1, 1], R: [0, 1, -1], L: [0, -1, 1], F: [2, 1, -1], B: [2, -1, 1] };
const D_EDGES = [[0, -1, 1], [1, -1, 0], [0, -1, -1], [-1, -1, 0]];
const SLOTS = {
  FR: { corner: [1, -1, 1], edge: [1, 0, 1] },
  FL: { corner: [-1, -1, 1], edge: [-1, 0, 1] },
  BL: { corner: [-1, -1, -1], edge: [-1, 0, -1] },
  BR: { corner: [1, -1, -1], edge: [1, 0, -1] },
};
function faceOfNormal(n) {
  for (const f in FACE_NORMALS) { const m = FACE_NORMALS[f]; if (m[0] === n[0] && m[1] === n[1] && m[2] === n[2]) return f; }
  throw new Error('bad normal ' + n);
}
function solvedStickers() {
  const st = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    const p = [x, y, z];
    for (const f in FACE_NORMALS) {
      const n = FACE_NORMALS[f];
      const ax = n.findIndex(v => v !== 0);
      if (p[ax] === n[ax]) st.push({ pos: p.slice(), n: n.slice(), color: f, home: p.join(',') });
    }
  }
  return st;
}
function rotVec(v, axis, q) {
  let [x, y, z] = v;
  const k = ((q % 4) + 4) % 4;
  for (let i = 0; i < k; i++) {
    if (axis === 0) [y, z] = [-z, y];
    else if (axis === 1) [z, x] = [-x, z];
    else [x, y] = [-y, x];
  }
  return [x, y, z];
}
function parseMove(t) {
  const f = t[0];
  if (!TURN[f]) throw new Error('unknown move ' + t);
  const turns = t.length === 1 ? 1 : t[1] === '2' ? 2 : t[1] === "'" ? 3 : NaN;
  if (Number.isNaN(turns)) throw new Error('unknown move ' + t);
  const [axis, layer, sign] = TURN[f];
  return { face: f, axis, layer, q: sign * turns, name: t };
}
function applyMove(st, mv) {
  for (const s of st) if (s.pos[mv.axis] === mv.layer) { s.pos = rotVec(s.pos, mv.axis, mv.q); s.n = rotVec(s.n, mv.axis, mv.q); }
}
function applySeq(st, seq) { for (const t of seq.trim().split(/\s+/).filter(Boolean)) applyMove(st, parseMove(t)); }
function pieceSolved(st, home) {
  return st.filter(s => s.home === home).every(s => s.pos.join(',') === home && s.color === faceOfNormal(s.n));
}
function targetHomes(slots) {
  const homes = D_EDGES.map(p => p.join(','));
  for (const s of slots) { homes.push(SLOTS[s].corner.join(',')); homes.push(SLOTS[s].edge.join(',')); }
  return homes;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { COLORS, SLOTS, D_EDGES, solvedStickers, applySeq, applyMove, parseMove, pieceSolved, targetHomes, rotVec };
}
