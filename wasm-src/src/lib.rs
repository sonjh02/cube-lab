#![allow(static_mut_refs)]
const FACES: [u8; 6] = *b"URFDLB";
const AX: [u8; 6] = [0, 1, 2, 0, 1, 2];
const CROSS: [usize; 4] = [4, 5, 6, 7];
const PAIRS: [(usize, usize); 4] = [(4, 8), (5, 9), (6, 10), (7, 11)];
const CP_SIZE: usize = 248_832 * 32;
struct Mv {
    face: u8,
    ed: [u8; 24],
    cd: [u8; 24],
}
struct State {
    moves: Vec<Mv>,
    cp: Vec<Vec<u8>>,
    pair: Vec<Vec<u8>>,
    cross4: Vec<u8>,
    block3: Vec<Vec<u8>>,
}
static mut ST: Option<State> = None;
static mut SCR: [u8; 256] = [0; 256];
static mut OUT: [u8; 64] = [0; 64];
fn face_def(f: u8) -> ([usize; 8], [usize; 8], [usize; 12], [usize; 12]) {
    match f {
        b'U' => ([3,0,1,2,4,5,6,7], [0;8], [3,0,1,2,4,5,6,7,8,9,10,11], [0;12]),
        b'R' => ([4,1,2,0,7,5,6,3], [2,0,0,1,1,0,0,2], [8,1,2,3,11,5,6,7,4,9,10,0], [0;12]),
        b'F' => ([1,5,2,3,0,4,6,7], [1,2,0,0,2,1,0,0], [0,9,2,3,4,8,6,7,1,5,10,11], [0,1,0,0,0,1,0,0,1,1,0,0]),
        b'D' => ([0,1,2,3,5,6,7,4], [0;8], [0,1,2,3,5,6,7,4,8,9,10,11], [0;12]),
        b'L' => ([0,2,6,3,4,1,5,7], [0,1,2,0,0,2,1,0], [0,1,10,3,4,5,9,7,8,2,6,11], [0;12]),
        _    => ([0,1,3,7,4,5,2,6], [0,0,1,2,0,0,2,1], [0,1,2,11,4,5,6,10,8,9,3,7], [0,0,0,1,0,0,0,1,0,0,1,1]),
    }
}
fn build_moves() -> Vec<Mv> {
    let mut v = Vec::with_capacity(18);
    for (fi, &f) in FACES.iter().enumerate() {
        let (mc, mo, me, mf) = face_def(f);
        let mut emap = [0u8; 24];
        let mut cmap = [0u8; 24];
        for i in 0..12 { for o in 0..2 { emap[me[i] * 2 + o] = (i * 2 + (o + mf[i]) % 2) as u8; } }
        for i in 0..8 { for o in 0..3 { cmap[mc[i] * 3 + o] = (i * 3 + (o + mo[i]) % 3) as u8; } }
        let mut ecur: [u8; 24] = core::array::from_fn(|i| i as u8);
        let mut ccur: [u8; 24] = core::array::from_fn(|i| i as u8);
        for _ in 0..3 {
            for x in ecur.iter_mut() { *x = emap[*x as usize]; }
            for x in ccur.iter_mut() { *x = cmap[*x as usize]; }
            v.push(Mv { face: fi as u8, ed: ecur, cd: ccur });
        }
    }
    v
}
#[inline]
fn key5(es: &[u8; 5]) -> usize {
    let mut a = 0usize;
    let mut o = 0usize;
    for &x in es { a = a * 12 + (x >> 1) as usize; o = o * 2 + (x & 1) as usize; }
    a * 32 + o
}
fn build_cp(moves: &[Mv], slot_edge: usize) -> Vec<u8> {
    let mut dist = vec![255u8; CP_SIZE];
    let mut queue: Vec<u32> = Vec::with_capacity(24 * 22 * 20 * 18 * 16);
    let start = key5(&[8, 10, 12, 14, (slot_edge * 2) as u8]);
    dist[start] = 0;
    queue.push(start as u32);
    let mut head = 0;
    while head < queue.len() {
        let idx = queue[head] as usize;
        head += 1;
        let d = dist[idx];
        let mut es = [0u8; 5];
        let mut o = idx & 31;
        let mut a = idx >> 5;
        for j in (0..5).rev() {
            es[j] = ((a % 12) * 2 + (o & 1)) as u8;
            a /= 12;
            o >>= 1;
        }
        for mv in moves {
            let ns: [u8; 5] = core::array::from_fn(|j| mv.ed[es[j] as usize]);
            let k = key5(&ns);
            if dist[k] == 255 { dist[k] = d + 1; queue.push(k as u32); }
        }
    }
    dist
}
fn build_pair(moves: &[Mv], corner: usize, edge: usize) -> Vec<u8> {
    let mut dist = vec![255u8; 576];
    let start = corner * 3 * 24 + edge * 2;
    dist[start] = 0;
    let mut frontier = vec![start];
    let mut d = 0u8;
    while !frontier.is_empty() {
        let mut next = Vec::new();
        for &s in &frontier {
            let (c, e) = (s / 24, s % 24);
            for mv in moves {
                let k = mv.cd[c] as usize * 24 + mv.ed[e] as usize;
                if dist[k] == 255 { dist[k] = d + 1; next.push(k); }
            }
        }
        frontier = next;
        d += 1;
    }
    dist
}
fn adj(s: usize) -> [usize; 2] { [4 + s, 4 + (s + 1) % 4] }
#[inline]
fn keyk(es: &[u8]) -> usize {
    let mut a = 0usize;
    let mut o = 0usize;
    for &x in es { a = a * 12 + (x >> 1) as usize; o = o * 2 + (x & 1) as usize; }
    (a << es.len()) | o
}
fn build_edges(moves: &[Mv], start: &[u8]) -> Vec<u8> {
    let k = start.len();
    let size = 12usize.pow(k as u32) << k;
    let mut dist = vec![255u8; size];
    let s0 = keyk(start);
    dist[s0] = 0;
    let mut queue: Vec<u32> = vec![s0 as u32];
    let mut head = 0;
    let mut es = [0u8; 4];
    while head < queue.len() {
        let idx = queue[head] as usize;
        head += 1;
        let d = dist[idx];
        let mut o = idx & ((1 << k) - 1);
        let mut a = idx >> k;
        for j in (0..k).rev() { es[j] = ((a % 12) * 2 + (o & 1)) as u8; a /= 12; o >>= 1; }
        for mv in moves {
            let ns: [u8; 4] = core::array::from_fn(|j| if j < k { mv.ed[es[j] as usize] } else { 0 });
            let n = keyk(&ns[..k]);
            if dist[n] == 255 { dist[n] = d + 1; queue.push(n as u32); }
        }
    }
    dist
}
static mut PART: Option<(Vec<Mv>, Vec<Vec<u8>>, Vec<Vec<u8>>)> = None;
#[no_mangle]
pub extern "C" fn init_part(i: u32) {
    unsafe {
        if ST.is_some() { return; }
        if PART.is_none() { PART = Some((build_moves(), Vec::new(), Vec::new())); }
        let (moves, cp, pair) = PART.as_mut().unwrap();
        let (c, e) = PAIRS[i as usize];
        cp.push(build_cp(moves, e));
        pair.push(build_pair(moves, c, e));
        if cp.len() == PAIRS.len() {
            let (moves, cp, pair) = PART.take().unwrap();
            let cross4 = build_edges(&moves, &[8, 10, 12, 14]);
            let block3 = (0..4).map(|s| {
                let [a, b] = adj(s);
                build_edges(&moves, &[(a * 2) as u8, (b * 2) as u8, (PAIRS[s].1 * 2) as u8])
            }).collect();
            ST = Some(State { moves, cp, pair, cross4, block3 });
        }
    }
}
#[no_mangle]
pub extern "C" fn init() {
    for i in 0..PAIRS.len() as u32 { init_part(i); }
}
#[no_mangle]
pub extern "C" fn scr_ptr() -> *mut u8 { unsafe { SCR.as_mut_ptr() } }
#[no_mangle]
pub extern "C" fn out_ptr() -> *const u8 { unsafe { OUT.as_ptr() } }
struct Search<'a> {
    st: &'a State,
    slots: Vec<usize>,
    path: Vec<u8>,
}
impl<'a> Search<'a> {
    fn h(&self, cr: &[u8; 4], es: &[u8; 2], cs: &[u8; 2]) -> u8 {
        let mut m = 0u8;
        for (j, &s) in self.slots.iter().enumerate() {
            let a = self.st.cp[s][key5(&[cr[0], cr[1], cr[2], cr[3], es[j]])];
            let b = self.st.pair[s][cs[j] as usize * 24 + es[j] as usize];
            m = m.max(a).max(b);
        }
        m
    }
    fn dfs(&mut self, cr: [u8; 4], es: [u8; 2], cs: [u8; 2], g: u8, bound: u8, last: i8) -> bool {
        let hv = self.h(&cr, &es, &cs);
        if g + hv > bound { return false; }
        if hv == 0 { return true; }
        let n = self.slots.len();
        for (i, mv) in self.st.moves.iter().enumerate() {
            if last >= 0 {
                let lf = last as u8;
                if mv.face == lf || (AX[mv.face as usize] == AX[lf as usize] && mv.face < lf) { continue; }
            }
            let ncr = [mv.ed[cr[0] as usize], mv.ed[cr[1] as usize], mv.ed[cr[2] as usize], mv.ed[cr[3] as usize]];
            let mut nes = es;
            let mut ncs = cs;
            for j in 0..n { nes[j] = mv.ed[es[j] as usize]; ncs[j] = mv.cd[cs[j] as usize]; }
            self.path.push(i as u8);
            if self.dfs(ncr, nes, ncs, g + 1, bound, mv.face as i8) { return true; }
            self.path.pop();
        }
        false
    }
}
#[no_mangle]
pub extern "C" fn solve(n_moves: u32, slot_mask: u32) -> i32 {
    let st = match unsafe { ST.as_ref() } { Some(s) => s, None => return -1 };
    let scr = unsafe { &SCR[..(n_moves as usize).min(256)] };
    let mut e: [u8; 12] = core::array::from_fn(|i| (i * 2) as u8);
    let mut c: [u8; 8] = core::array::from_fn(|i| (i * 3) as u8);
    for &m in scr {
        if m >= 18 { return -1; }
        let mv = &st.moves[m as usize];
        for x in e.iter_mut() { *x = mv.ed[*x as usize]; }
        for x in c.iter_mut() { *x = mv.cd[*x as usize]; }
    }
    let slots: Vec<usize> = (0..4).filter(|b| slot_mask & (1 << b) != 0).collect();
    if slots.is_empty() || slots.len() > 2 { return -1; }
    let cr = [e[CROSS[0]], e[CROSS[1]], e[CROSS[2]], e[CROSS[3]]];
    let mut es = [0u8; 2];
    let mut cs = [0u8; 2];
    for (j, &s) in slots.iter().enumerate() { es[j] = e[PAIRS[s].1]; cs[j] = c[PAIRS[s].0]; }
    let mut sr = Search { st, slots, path: Vec::with_capacity(32) };
    let mut bound = sr.h(&cr, &es, &cs);
    while !sr.dfs(cr, es, cs, 0, bound, -1) { bound += 1; }
    unsafe {
        for (i, &m) in sr.path.iter().enumerate() { OUT[i] = m; }
    }
    sr.path.len() as i32
}
struct Stage<'a> { st: &'a State, mode: u32, slot: usize, path: Vec<u8> }
impl<'a> Stage<'a> {
    fn h(&self, e: &[u8; 4], c: u8) -> u8 {
        if self.mode == 0 { return self.st.cross4[keyk(e)]; }
        let a = self.st.block3[self.slot][keyk(&e[..3])];
        let b = self.st.pair[self.slot][c as usize * 24 + e[2] as usize];
        a.max(b)
    }
    fn dfs(&mut self, e: [u8; 4], c: u8, g: u8, bound: u8, last: i8) -> bool {
        let hv = self.h(&e, c);
        if g + hv > bound { return false; }
        if hv == 0 { return true; }
        for (i, mv) in self.st.moves.iter().enumerate() {
            if last >= 0 {
                let lf = last as u8;
                if mv.face == lf || (AX[mv.face as usize] == AX[lf as usize] && mv.face < lf) { continue; }
            }
            let ne: [u8; 4] = core::array::from_fn(|j| mv.ed[e[j] as usize]);
            self.path.push(i as u8);
            if self.dfs(ne, mv.cd[c as usize], g + 1, bound, mv.face as i8) { return true; }
            self.path.pop();
        }
        false
    }
}
#[no_mangle]
pub extern "C" fn solve_stage(n_moves: u32, mode: u32, arg: u32) -> i32 {
    let st = match unsafe { ST.as_ref() } { Some(s) => s, None => return -1 };
    if mode > 1 || arg > 3 { return -1; }
    let scr = unsafe { &SCR[..(n_moves as usize).min(256)] };
    let mut e: [u8; 12] = core::array::from_fn(|i| (i * 2) as u8);
    let mut c: [u8; 8] = core::array::from_fn(|i| (i * 3) as u8);
    for &m in scr {
        if m >= 18 { return -1; }
        let mv = &st.moves[m as usize];
        for x in e.iter_mut() { *x = mv.ed[*x as usize]; }
        for x in c.iter_mut() { *x = mv.cd[*x as usize]; }
    }
    let slot = arg as usize;
    let (te, tc) = if mode == 0 {
        ([e[CROSS[0]], e[CROSS[1]], e[CROSS[2]], e[CROSS[3]]], 0u8)
    } else {
        let [a, b] = adj(slot);
        ([e[a], e[b], e[PAIRS[slot].1], 0], c[PAIRS[slot].0])
    };
    let mut sr = Stage { st, mode, slot, path: Vec::with_capacity(32) };
    let mut bound = sr.h(&te, tc);
    while !sr.dfs(te, tc, 0, bound, -1) { bound += 1; }
    unsafe { for (i, &m) in sr.path.iter().enumerate() { OUT[i] = m; } }
    sr.path.len() as i32
}
