'use strict';
const S = 54;
const DIM = '#3a3d46';
const COLOR_KO = { U: '노랑', D: '흰', F: '주황', B: '빨강', R: '파랑', L: '초록' };
const SLOT_KO = { FR: '앞오른쪽', FL: '앞왼쪽', BL: '뒤왼쪽', BR: '뒤오른쪽' };
const $ = (id) => document.getElementById(id);
const worker = new Worker('worker.js?v=1797398732');
let ready = false, reqId = 0;
let current = null;
let chosen = null;
let step = 0, animating = false, playing = false, highlight = true;
let stickers = [], els = [];
let goToken = 0;
const STAGES = {
  cross: { key: 'cross', name: '크로스', list: '흰 크로스 · 최단' },
  '222': { key: 'block', name: '2x2x2', list: '2x2x2 블록 · 슬롯별 최단 (코너 + 엣지 + 옆 크로스 엣지 2개)' },
  x:     { key: 'x', name: 'X-Cross', list: 'X-Cross · 슬롯별 최단' },
  xx:    { key: 'xx', name: 'XX-Cross', list: 'XX-Cross · 조합별 최단' },
};
let stage = STAGES[location.hash.slice(1)] ? location.hash.slice(1) : 'cross';
function adjEdges(sl) { const e = SLOTS[sl].edge; return D_EDGES.filter(d => (d[0] !== 0 && d[0] === e[0]) || (d[2] !== 0 && d[2] === e[2])); }
const FACES = 'URFDLB', AXIS = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
function randomScramble(len = 20) {
  const seq = []; let last = null, prev = null;
  while (seq.length < len) {
    const f = FACES[Math.floor(Math.random() * 6)];
    if (f === last || (prev && AXIS[f] === AXIS[last] && f === prev)) continue;
    prev = last; last = f;
    seq.push(f + ['', '2', "'"][Math.floor(Math.random() * 3)]);
  }
  return seq.join(' ');
}
function mul(a, b) {
  const r = [[0,0,0],[0,0,0],[0,0,0]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i][j] += a[i][k] * b[k][j];
  return r;
}
function rot(axis, deg) {
  const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  if (axis === 0) return [[1,0,0],[0,c,-s],[0,s,c]];
  if (axis === 1) return [[c,0,s],[0,1,0],[-s,0,c]];
  return [[c,-s,0],[s,c,0],[0,0,1]];
}
const I3 = [[1,0,0],[0,1,0],[0,0,1]];
function orient(n) {
  if (n[2] === 1) return I3;
  if (n[2] === -1) return rot(1, 180);
  if (n[0] === 1) return rot(1, 90);
  if (n[0] === -1) return rot(1, -90);
  if (n[1] === 1) return rot(0, -90);
  return rot(0, 90);
}
function apply3(m, v) { return [0,1,2].map(i => m[i][0]*v[0] + m[i][1]*v[1] + m[i][2]*v[2]); }
function cssMatrix(R, t) {
  const F = [[1,0,0],[0,-1,0],[0,0,1]];
  const r = mul(mul(F, R), F);
  return `matrix3d(${r[0][0]},${r[1][0]},${r[2][0]},0,${r[0][1]},${r[1][1]},${r[2][1]},0,${r[0][2]},${r[1][2]},${r[2][2]},0,${t[0]},${-t[1]},${t[2]},1)`;
}
function stickerTransform(s, anim) {
  let R = orient(s.n);
  let t = [s.pos[0] * S + s.n[0] * S / 2, s.pos[1] * S + s.n[1] * S / 2, s.pos[2] * S + s.n[2] * S / 2];
  if (anim && s.pos[anim.axis] === anim.layer) { const A = rot(anim.axis, anim.deg); R = mul(A, R); t = apply3(A, t); }
  return cssMatrix(R, t);
}
function buildCubeDom() {
  const cube = $('cube');
  cube.innerHTML = '';
  els = [];
  for (let i = 0; i < 54; i++) {
    const d = document.createElement('div');
    d.className = 'st';
    d.appendChild(document.createElement('i'));
    cube.appendChild(d);
    els.push(d);
  }
}
function targets() {
  if (stage === '222' && chosen) {
    const sl = chosen.slots[0];
    return adjEdges(sl).map(d => d.join(',')).concat([SLOTS[sl].corner.join(','), SLOTS[sl].edge.join(',')]);
  }
  return targetHomes(stage === 'cross' || !chosen ? [] : chosen.slots);
}
function render(anim) {
  const tg = new Set(targets());
  const solved = new Set(targets().filter(h => pieceSolved(stickers, h)));
  const slotSet = new Set(chosen && stage !== 'cross' ? chosen.slots.flatMap(sl => [SLOTS[sl].corner.join(','), SLOTS[sl].edge.join(',')]) : []);
  if (chosen && stage !== 'cross') for (const sl of chosen.slots) {
    const e = SLOTS[sl].edge;
    for (const d of D_EDGES) if ((d[0] !== 0 && d[0] === e[0]) || (d[2] !== 0 && d[2] === e[2])) slotSet.add(d.join(','));
  }
  stickers.forEach((s, i) => {
    const el = els[i];
    el.style.transform = stickerTransform(s, anim);
    const center = s.home.split(',').filter(v => v !== '0').length === 1;
    const on = !highlight || center || tg.has(s.home);
    el.firstChild.style.background = on ? COLORS[s.color] : DIM;
    el.classList.toggle('done', highlight && solved.has(s.home));
    el.classList.toggle('slot', highlight && slotSet.has(s.home));
  });
}
let viewX = -28, viewY = -38;
function setView() { $('cube').style.transform = `rotateX(${viewX}deg) rotateY(${viewY}deg)`; }
(function dragSetup() {
  const stage = $('stage');
  let drag = null;
  stage.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; drag = [e.clientX, e.clientY]; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    viewY += (e.clientX - drag[0]) * 0.5;
    viewX -= (e.clientY - drag[1]) * 0.5;
    viewX = Math.max(-89, Math.min(89, viewX));
    drag = [e.clientX, e.clientY];
    setView();
  });
  const end = () => { drag = null; };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
})();
let gen = 0;
function animateMove(name, dur) {
  const myGen = gen;
  return new Promise(resolve => {
    const mv = parseMove(name);
    const q = ((mv.q % 4) + 4) % 4;
    const total = (q === 3 ? -1 : q) * 90;
    const t0 = performance.now();
    function frame(now) {
      if (myGen !== gen) { resolve(false); return; }
      const p = Math.min(1, (now - t0) / dur);
      const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      render({ axis: mv.axis, layer: mv.layer, deg: total * e });
      if (p < 1) requestAnimationFrame(frame);
      else { applyMove(stickers, mv); render(); resolve(true); }
    }
    requestAnimationFrame(frame);
  });
}
function inverse(name) { return name.length === 1 ? name + "'" : name[1] === '2' ? name : name[0]; }
function moves() { return chosen ? chosen.sol.split(' ').filter(Boolean) : []; }
function resetToStep(k) {
  gen++; animating = false;
  stickers = solvedStickers();
  applySeq(stickers, current.scr);
  const m = moves();
  for (let i = 0; i < k; i++) applyMove(stickers, parseMove(m[i]));
  step = k;
  render();
  updatePlayer();
}
async function stepFwd() {
  const m = moves();
  if (animating || step >= m.length) return false;
  animating = true;
  const done = await animateMove(m[step], moveMs());
  if (!done) return false;
  step++; animating = false; updatePlayer();
  return true;
}
async function stepBack() {
  if (animating || step <= 0) return false;
  animating = true;
  const done = await animateMove(inverse(moves()[step - 1]), moveMs());
  if (!done) return false;
  step--; animating = false; updatePlayer();
  return true;
}
async function play() {
  if (playing) { playing = false; updatePlayer(); return; }
  if (step >= moves().length) resetToStep(0);
  playing = true; updatePlayer();
  while (playing && await stepFwd()) await new Promise(r => setTimeout(r, 120));
  playing = false; updatePlayer();
}
function pieceLabel(home) {
  const p = home.split(',').map(Number);
  const faces = [];
  if (p[1] === -1) faces.push('D'); if (p[1] === 1) faces.push('U');
  if (p[2] === 1) faces.push('F'); if (p[2] === -1) faces.push('B');
  if (p[0] === 1) faces.push('R'); if (p[0] === -1) faces.push('L');
  return faces.map(f => COLOR_KO[f]).join('·');
}
function updatePlayer() {
  const m = moves();
  $('moves').innerHTML = (chosen ? `<span class="mv start${step === 0 ? ' next' : ''}" data-i="-1">시작</span>` : '') + m.map((t, i) => `<span class="mv${i < step - 1 ? ' past' : ''}${i === step - 1 ? ' next' : ''}" data-i="${i}">${t}</span>`).join('');
  $('stepinfo').textContent = chosen ? `${step} / ${m.length}수` : '';
  $('play').textContent = playing ? '⏸' : '▶';
  if (!chosen) { $('check').innerHTML = ''; return; }
  const rows = [];
  const cross = (stage === '222' ? adjEdges(chosen.slots[0]) : D_EDGES).map(p => p.join(','));
  const crossDone = cross.filter(h => pieceSolved(stickers, h)).length;
  rows.push(`<div class="ck${crossDone === cross.length ? ' ok' : ''}">${crossDone === cross.length ? '✓' : '○'} 크로스 엣지 ${crossDone}/${cross.length} <small>${cross.map(h => (pieceSolved(stickers, h) ? '✓' : '·') + pieceLabel(h)).join(' ')}</small></div>`);
  for (const s of (stage === 'cross' ? [] : chosen.slots)) {
    for (const kind of ['corner', 'edge']) {
      const h = SLOTS[s][kind].join(',');
      const ok = pieceSolved(stickers, h);
      rows.push(`<div class="ck${ok ? ' ok' : ''}">${ok ? '✓' : '○'} ${s} ${kind === 'corner' ? '코너' : '엣지'} <small>${pieceLabel(h)}</small></div>`);
    }
  }
  $('check').innerHTML = rows.join('');
}
function choose(sol) {
  chosen = sol; playing = false; goToken++;
  document.querySelectorAll('.sol').forEach(el => el.classList.toggle('sel', el.dataset.key === sol.slots.join('+')));
  $('ptitle').textContent = stage === 'cross' ? `크로스 · ${sol.len}수`
    : `${sol.slots.join('+')} ${STAGES[stage].name} · ${sol.len}수 (${sol.slots.map(s => SLOT_KO[s]).join(' + ')})`;
  resetToStep(0);
}
function solKey(s) { return s.slots.join('+') || 'cross'; }
function solRow(s, best) {
  return `<div class="sol${s.len === best ? ' best' : ''}" data-key="${solKey(s)}"><span class="nm">${s.slots.join('+') || '크로스'}</span><span class="ln">${s.len}</span><code>${s.sol || '(이미 완성)'}</code></div>`;
}
function showList() {
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.st === stage));
  $('ltitle').textContent = STAGES[stage].list;
  if (!current) return;
  const list = current[STAGES[stage].key].slice().sort((a, b) => a.len - b.len);
  $('list').innerHTML = list.map(s => solRow(s, list[0].len)).join('');
  document.querySelectorAll('.sol').forEach(el => el.addEventListener('click', () => {
    choose(list.find(s => solKey(s) === el.dataset.key));
    if (innerWidth < 800) $('stage').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
  choose(list[0]);
}
function showSolutions(r) {
  current = r;
  $('scr').textContent = r.scr;
  $('status').textContent = `풀이 ${r.ms}ms (WASM)`;
  showList();
}
window.addEventListener('hashchange', () => {
  const h = location.hash.slice(1);
  if (STAGES[h] && h !== stage) { stage = h; playing = false; goToken++; showList(); }
});
function request(scr) {
  if (!ready) return;
  $('status').textContent = '푸는 중…';
  worker.postMessage({ id: ++reqId, scr });
}
worker.onmessage = (ev) => {
  const d = ev.data;
  if (d.type === 'progress') { $('loadbar').style.width = (100 * d.done / d.total) + '%'; $('status').textContent = `솔버 준비 중… 표 생성 ${d.done}/${d.total}`; return; }
  if (d.type === 'ready') { $('loading').hidden = true; }
  if (d.type === 'fatal') $('loading').hidden = true;
  if (d.type === 'ready') { ready = true; $('status').textContent = `솔버 준비 완료 (${d.ms}ms)`; request(randomScramble()); }
  else if (d.type === 'solved' && d.id === reqId) showSolutions(d);
  else if (d.type === 'error') $('status').textContent = '오류: ' + d.message;
  else if (d.type === 'fatal') $('status').textContent = '솔버 로딩 실패: ' + d.message;
};
$('new').onclick = () => request(randomScramble());
$('custom').onsubmit = (e) => { e.preventDefault(); const v = $('cin').value.trim(); if (v) request(v); };
$('first').onclick = () => { playing = false; goToken++; resetToStep(0); };
$('last').onclick = () => { playing = false; goToken++; resetToStep(moves().length); };
$('prev').onclick = () => { playing = false; goToken++; stepBack(); };
$('next').onclick = () => { playing = false; goToken++; stepFwd(); };
$('play').onclick = play;
async function goTo(target) {
  playing = false;
  const me = ++goToken;
  while (step !== target && me === goToken) {
    if (animating) { await new Promise(r => setTimeout(r, 30)); continue; }
    const ok = step < target ? await stepFwd() : await stepBack();
    if (!ok) break;
  }
}
$('moves').addEventListener('click', (e) => {
  const chip = e.target.closest('.mv');
  if (chip) goTo(+chip.dataset.i + 1);
});
$('hl').onchange = (e) => { highlight = e.target.checked; render(); };
$('resetview').onclick = () => { viewX = -28; viewY = -38; setView(); };
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowRight') stepFwd(); else if (e.key === 'ArrowLeft') stepBack();
  else if (e.key === ' ') { e.preventDefault(); play(); } else if (e.key === 'n') request(randomScramble());
});
showList();
buildCubeDom();
stickers = solvedStickers();
setView();
render();
let fast = true;
function moveMs() { return +$('speed').value / (fast ? 2 : 1); }
$('fast').onclick = () => { fast = !fast; $('fast').textContent = fast ? '2배속' : '1배속'; $('fast').classList.toggle('primary', fast); };
