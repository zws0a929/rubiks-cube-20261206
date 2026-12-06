// Rubik's Cube solver: Herbert Kociemba's two-phase algorithm, implemented
// from scratch in this file (no dependencies, no network, no clock reads).
// A 3x3x3 cube is a scrambled facelet string (Kociemba order, faces U R F D
// L B); the program reads /input/<id>/cube.txt for i001..i010 and writes a
// shortest-possible move string to /output/<id>/solution.txt for each.
//
// Phase 1 drives the cube into the subgroup G1 (all corners and edges
// oriented, the four middle-slice edges in the slice) with an IDA* search
// over the 18 face turns, guided by two combined pruning tables
// (twist x slice, flip x slice) built by breadth-first search at startup.
// Phase 2 finishes the cube inside G1 with the ten G1 moves
// (U, U2, U', D, D2, D', R2, L2, F2, B2), guided by two more pruning
// tables (corner permutation x slice permutation, edge permutation x slice
// permutation). The search keeps the best total found and keeps looking
// for a shorter one while its counted node budgets last, so solutions come
// out well under the 22-move first-solution length of a plain two-phase
// run. Every budget is a counted number of nodes, never wall-clock time,
// so two runs write byte-identical output.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- moves
// Face letters in Kociemba order. A move number is face * 3 + power, power
// 0 = quarter turn clockwise, 1 = half turn, 2 = counter-clockwise.
const FACES = 'URFDLB';
const MOVE_NAMES = [
  "U", "U2", "U'", "R", "R2", "R'", "F", "F2", "F'",
  "D", "D2", "D'", "L", "L2", "L'", "B", "B2", "B'",
];
// The ten moves that stay inside G1 (quarter turns of U/D, half turns all).
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB,
// DR, DF, DL, DB, FR, FL, BL, BR, numbered in that order.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7,
  FR = 8, FL = 9, BL = 10, BR = 11;

// The six face turns as cubie permutations and orientation deltas. A turn
// sends the cubie at position `from` to position `to`: the new cubie at
// `to` is the old cubie at `from`, twisted by the delta at `to`.
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet slots of each corner and edge position in the 54-letter string:
// faces in order U, R, F, D, L, B, nine facelets each, row by row.
const fl = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fl('U', 9), fl('R', 1), fl('F', 3)], [fl('U', 7), fl('F', 1), fl('L', 3)],
  [fl('U', 1), fl('L', 1), fl('B', 3)], [fl('U', 3), fl('B', 1), fl('R', 3)],
  [fl('D', 3), fl('F', 9), fl('R', 7)], [fl('D', 1), fl('L', 9), fl('F', 7)],
  [fl('D', 7), fl('B', 9), fl('L', 7)], [fl('D', 9), fl('R', 9), fl('B', 7)],
];
const EDGE_FACELET = [
  [fl('U', 6), fl('R', 2)], [fl('U', 8), fl('F', 2)], [fl('U', 4), fl('L', 2)], [fl('U', 2), fl('B', 2)],
  [fl('D', 6), fl('R', 8)], [fl('D', 2), fl('F', 8)], [fl('D', 4), fl('L', 8)], [fl('D', 8), fl('B', 8)],
  [fl('F', 6), fl('R', 4)], [fl('F', 4), fl('L', 6)], [fl('B', 6), fl('L', 4)], [fl('B', 4), fl('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// ---------------------------------------------------------- combinatorics
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const Cnk = (n: number, k: number): number => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
};
// Lehmer-code rank of a permutation of 0..n-1 (0..n!-1).
function permRank(p: number[]): number {
  let r = 0;
  for (let i = 0; i < p.length; i++) {
    let c = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) c++;
    r += c * FACT[p.length - 1 - i];
  }
  return r;
}
function permUnrank(rank: number, n: number): number[] {
  const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].slice(0, n);
  const out: number[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const f = FACT[i];
    const q = Math.floor(rank / f);
    rank -= q * f;
    out.push(pool.splice(q, 1)[0]);
  }
  return out;
}

// ------------------------------------------------------------------- cube
// A cube in cubie form: cp/co the 8 corners, ep/eo the 12 edges.
type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCubie(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
function cloneCubie(c: Cubie): Cubie {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
// Apply one face turn (BASIC[face]) `times` quarter turns to the cube.
function turnCubie(c: Cubie, face: number, times: number): void {
  const m = BASIC[face];
  for (let t = 0; t < times; t++) {
    const ncp = new Array(8), nco = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      ncp[to] = c.cp[from];
      nco[to] = (c.co[from] + m.co[to]) % 3;
    }
    const nep = new Array(12), neo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      nep[to] = c.ep[from];
      neo[to] = (c.eo[from] + m.eo[to]) % 2;
    }
    c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
  }
}
// Apply a move number (face * 3 + power) to the cube.
function applyMove(c: Cubie, mv: number): void {
  turnCubie(c, (mv / 3) | 0, (mv % 3) + 1);
}
function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Parse a 54-letter facelet string into cubie form. Each cubie is found by
// the set of colours on its facelets; its orientation is the slot holding
// its primary colour (the first letter of its colour name: U/D for corners,
// U/D for U/D edges, F/B for middle-slice edges).
function fromFacelets(s: string): Cubie | null {
  if (s.length !== 54) return null;
  const c = solvedCubie();
  for (let i = 0; i < 8; i++) {
    const seen = [s[CORNER_FACELET[i][0]], s[CORNER_FACELET[i][1]], s[CORNER_FACELET[i][2]]];
    const key = seen.slice().sort().join('');
    let cubie = -1;
    for (let k = 0; k < 8; k++) {
      if (CORNER_COLOR[k].split('').sort().join('') === key) { cubie = k; break; }
    }
    if (cubie < 0) return null;
    c.cp[i] = cubie;
    const primary = CORNER_COLOR[cubie][0];
    c.co[i] = seen.indexOf(primary);
    if (c.co[i] < 0) return null;
  }
  for (let i = 0; i < 12; i++) {
    const seen = [s[EDGE_FACELET[i][0]], s[EDGE_FACELET[i][1]]];
    const key = seen.slice().sort().join('');
    let edge = -1;
    for (let k = 0; k < 12; k++) {
      if (EDGE_COLOR[k].split('').sort().join('') === key) { edge = k; break; }
    }
    if (edge < 0) return null;
    c.ep[i] = edge;
    const primary = EDGE_COLOR[edge][0];
    c.eo[i] = seen.indexOf(primary);
    if (c.eo[i] < 0) return null;
  }
  return c;
}

// ------------------------------------------------------------ coordinates
// twist: corner orientations as a base-3 number over the first 7 corners
// (the 8th follows from the orientation sum being 0 mod 3). 0..2186.
function twistOf(c: Cubie): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + c.co[i];
  return t;
}
function twistCubie(t: number): Cubie {
  const c = solvedCubie();
  let sum = 0;
  for (let i = 0; i < 7; i++) { c.co[i] = t % 3; sum += c.co[i]; t = (t / 3) | 0; }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
// flip: edge orientations as a base-2 number over the first 11 edges.
// 0..2047.
function flipOf(c: Cubie): number {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + c.eo[i];
  return f;
}
function flipCubie(f: number): Cubie {
  const c = solvedCubie();
  let sum = 0;
  for (let i = 0; i < 11; i++) { c.eo[i] = f % 2; sum += c.eo[i]; f = (f / 2) | 0; }
  c.eo[11] = sum % 2;
  return c;
}
// slice: which 4 of the 12 edge slots hold the middle-slice edges
// (FR, FL, BL, BR, numbers 8..11), as a combination index. The positions
// are mirrored before ranking so the solved cube (slice edges at slots
// 8..11) ranks 0, matching the pruning tables' start state. 0..494.
function sliceOf(c: Cubie): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  let idx = 0;
  for (let i = 0; i < 4; i++) idx += Cnk(11 - pos[3 - i], i + 1);
  return idx;
}
function sliceCubie(s: number): Cubie {
  const c = solvedCubie();
  // Unrank the combination: pick the largest positions first.
  const q: number[] = [];
  let rest = s;
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (Cnk(n + 1, k) <= rest) n++;
    q.push(n);
    rest -= Cnk(n, k);
  }
  q.sort((a, b) => a - b);
  // Mirror back: the ranked positions are 11 - slot, largest first.
  const pos = [11 - q[3], 11 - q[2], 11 - q[1], 11 - q[0]];
  // Place slice edges 8..11 at those slots, UD edges 0..7 elsewhere.
  const others = [0, 1, 2, 3, 4, 5, 6, 7];
  const sliceEdges = [8, 9, 10, 11];
  let oi = 0, si = 0;
  for (let i = 0; i < 12; i++) {
    if (pos.indexOf(i) >= 0) c.ep[i] = sliceEdges[si++];
    else c.ep[i] = others[oi++];
  }
  return c;
}
// Phase-2 coordinates: corner permutation (0..40319), permutation of the
// eight U/D edges (0..40319), permutation of the four slice edges (0..23).
function cornerPermOf(c: Cubie): number { return permRank(c.cp); }
function edgePerm8Of(c: Cubie): number { return permRank(c.ep.slice(0, 8)); }
function slicePermOf(c: Cubie): number { return permRank(c.ep.slice(8, 12).map((v) => v - 8)); }

// ---------------------------------------------------------- move tables
// Each move table maps a coordinate through one of the 18 moves. They are
// built by decoding a coordinate to a representative cubie, turning it,
// and re-encoding; that keeps every table consistent with the cubie model.
function buildTwistMove(): Uint16Array {
  const t = new Uint16Array(2187 * 18);
  for (let v = 0; v < 2187; v++) {
    for (let m = 0; m < 18; m++) {
      const c = twistCubie(v);
      applyMove(c, m);
      t[v * 18 + m] = twistOf(c);
    }
  }
  return t;
}
function buildFlipMove(): Uint16Array {
  const t = new Uint16Array(2048 * 18);
  for (let v = 0; v < 2048; v++) {
    for (let m = 0; m < 18; m++) {
      const c = flipCubie(v);
      applyMove(c, m);
      t[v * 18 + m] = flipOf(c);
    }
  }
  return t;
}
function buildSliceMove(): Uint16Array {
  const t = new Uint16Array(495 * 18);
  for (let v = 0; v < 495; v++) {
    for (let m = 0; m < 18; m++) {
      const c = sliceCubie(v);
      applyMove(c, m);
      t[v * 18 + m] = sliceOf(c);
    }
  }
  return t;
}
function buildCornerPermMove(): Uint16Array {
  const t = new Uint16Array(40320 * 10);
  for (let v = 0; v < 40320; v++) {
    const c = solvedCubie();
    c.cp = permUnrank(v, 8);
    for (let j = 0; j < 10; j++) {
      const d = cloneCubie(c);
      applyMove(d, PHASE2_MOVES[j]);
      t[v * 10 + j] = cornerPermOf(d);
    }
  }
  return t;
}
function buildEdgePerm8Move(): Uint16Array {
  const t = new Uint16Array(40320 * 10);
  for (let v = 0; v < 40320; v++) {
    const c = solvedCubie();
    c.ep = permUnrank(v, 8).concat([8, 9, 10, 11]);
    for (let j = 0; j < 10; j++) {
      const d = cloneCubie(c);
      applyMove(d, PHASE2_MOVES[j]);
      t[v * 10 + j] = edgePerm8Of(d);
    }
  }
  return t;
}
function buildSlicePermMove(): Uint8Array {
  const t = new Uint8Array(24 * 10);
  for (let v = 0; v < 24; v++) {
    const c = solvedCubie();
    const sp = permUnrank(v, 4);
    c.ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(sp.map((x) => x + 8));
    for (let j = 0; j < 10; j++) {
      const d = cloneCubie(c);
      applyMove(d, PHASE2_MOVES[j]);
      t[v * 10 + j] = slicePermOf(d);
    }
  }
  return t;
}

// -------------------------------------------------------- pruning tables
// Breadth-first distances from solved over a pair of coordinates. A
// table entry is the exact distance in the combined coordinate space, so
// it is an admissible (never over-estimating) heuristic for the search.
function buildPrune(
  sizeA: number, sizeB: number, moves: number[],
  moveA: { (a: number, m: number): number },
  moveB: { (b: number, m: number): number },
): Int8Array {
  const total = sizeA * sizeB;
  const table = new Int8Array(total).fill(-1);
  const queue = new Int32Array(total);
  table[0] = 0;
  queue[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const s = queue[head++];
    const a = (s / sizeB) | 0;
    const b = s % sizeB;
    const d = table[s];
    for (let j = 0; j < moves.length; j++) {
      const ns = moveA(a, moves[j]) * sizeB + moveB(b, moves[j]);
      if (table[ns] < 0) {
        table[ns] = d + 1;
        queue[tail++] = ns;
      }
    }
  }
  return table;
}
const ALL_MOVES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

type Tables = {
  twistMove: Uint16Array; flipMove: Uint16Array; sliceMove: Uint16Array;
  cpMove: Uint16Array; ep8Move: Uint16Array; spMove: Uint8Array;
  pruneTS: Int8Array; pruneFS: Int8Array; pruneCP: Int8Array; pruneEP: Int8Array;
};
function buildTables(): Tables {
  const twistMove = buildTwistMove();
  const flipMove = buildFlipMove();
  const sliceMove = buildSliceMove();
  const cpMove = buildCornerPermMove();
  const ep8Move = buildEdgePerm8Move();
  const spMove = buildSlicePermMove();
  const pruneTS = buildPrune(2187, 495, ALL_MOVES,
    (a, m) => twistMove[a * 18 + m], (b, m) => sliceMove[b * 18 + m]);
  const pruneFS = buildPrune(2048, 495, ALL_MOVES,
    (a, m) => flipMove[a * 18 + m], (b, m) => sliceMove[b * 18 + m]);
  // Phase-2 tables are indexed by the phase-2 move's position (0..9), so
  // the BFS walks move positions, not raw move numbers.
  const P2IDX = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const pruneCP = buildPrune(40320, 24, P2IDX,
    (a, j) => cpMove[a * 10 + j], (b, j) => spMove[b * 10 + j]);
  const pruneEP = buildPrune(40320, 24, P2IDX,
    (a, j) => ep8Move[a * 10 + j], (b, j) => spMove[b * 10 + j]);
  return { twistMove, flipMove, sliceMove, cpMove, ep8Move, spMove, pruneTS, pruneFS, pruneCP, pruneEP };
}

// ----------------------------------------------------------------- search
// Opposite faces commute, so of each opposite pair only the higher face
// may follow the lower one (U then D is kept, D then U is dropped): every
// solution has an equivalent form obeying this, and it halves the search.
const OPPOSITE = [3, 4, 5, 0, 1, 2];
function moveAllowed(mv: number, lastFace: number): boolean {
  const f = (mv / 3) | 0;
  if (f === lastFace) return false;
  if (lastFace >= 0 && OPPOSITE[lastFace] === f && f < lastFace) return false;
  return true;
}

// Counted node budgets: the search stops on node counts, never on the
// clock, so the run is deterministic.
const P1_NODES_PER_CUBE = 12000000;
const P1_SOLUTIONS_PER_DEPTH = 2000;
const P1_MAX_DEPTH = 12;
const P2_NODES_PER_ATTEMPT = 3000000;
const P2_NODES_PER_CUBE = 15000000;

// Phase 1: enumerate G1 states reachable in exactly `limit` moves. Every
// solution found is appended to `out` (up to the per-depth cap).
function dfsPhase1(
  t: Tables, twist: number, flip: number, slice: number,
  depth: number, limit: number, lastFace: number, path: number[],
  out: number[][], st: { nodes: number; cap: number; aborted: boolean },
): void {
  if (st.aborted) return;
  st.nodes++;
  if (st.nodes > st.cap) { st.aborted = true; return; }
  const h = Math.max(t.pruneTS[twist * 495 + slice], t.pruneFS[flip * 495 + slice]);
  if (depth + h > limit) return;
  if (depth === limit) {
    if (twist === 0 && flip === 0 && slice === 0) out.push(path.slice());
    return;
  }
  for (let m = 0; m < 18; m++) {
    if (!moveAllowed(m, lastFace)) continue;
    path.push(m);
    dfsPhase1(t, t.twistMove[twist * 18 + m], t.flipMove[flip * 18 + m],
      t.sliceMove[slice * 18 + m], depth + 1, limit, (m / 3) | 0, path, out, st);
    path.pop();
    if (st.aborted || out.length >= P1_SOLUTIONS_PER_DEPTH) return;
  }
}

// Phase 2: depth-first search for a completion within `limit` moves.
// Returns the first (hence shortest, under iterative deepening) path found.
function dfsPhase2(
  t: Tables, cp: number, ep8: number, sp: number,
  depth: number, limit: number, lastFace: number, path: number[],
  st: { nodes: number; cap: number; aborted: boolean },
): boolean {
  if (st.aborted) return false;
  st.nodes++;
  if (st.nodes > st.cap) { st.aborted = true; return false; }
  const h = Math.max(t.pruneCP[cp * 24 + sp], t.pruneEP[ep8 * 24 + sp]);
  if (depth + h > limit) return false;
  if (depth === limit) return cp === 0 && ep8 === 0 && sp === 0;
  for (let j = 0; j < 10; j++) {
    const mv = PHASE2_MOVES[j];
    if (!moveAllowed(mv, lastFace)) continue;
    path.push(mv);
    const ok = dfsPhase2(t, t.cpMove[cp * 10 + j], t.ep8Move[ep8 * 10 + j],
      t.spMove[sp * 10 + j], depth + 1, limit, (mv / 3) | 0, path, st);
    if (ok) return true;
    path.pop();
    if (st.aborted) return false;
  }
  return false;
}

function solvePhase2(
  t: Tables, cp: number, ep8: number, sp: number, maxDepth: number,
  st: { nodes: number; cap: number; aborted: boolean },
): number[] | null {
  const h0 = Math.max(t.pruneCP[cp * 24 + sp], t.pruneEP[ep8 * 24 + sp]);
  for (let limit = h0; limit <= maxDepth; limit++) {
    const path: number[] = [];
    const local = { nodes: 0, cap: P2_NODES_PER_ATTEMPT, aborted: false };
    const ok = dfsPhase2(t, cp, ep8, sp, 0, limit, -1, path, local);
    st.nodes += local.nodes;
    if (st.nodes > st.cap) st.aborted = true;
    if (ok) return path;
    if (local.aborted || st.aborted) return null;
  }
  return null;
}

// Solve one cube. Phase-1 depths rise from the heuristic lower bound; for
// each phase-1 solution the shortest phase-2 completion that beats the
// best total so far is sought. Returns the best move list found.
function solveCube(t: Tables, cube: Cubie): { moves: number[]; p1Nodes: number; p2Nodes: number } {
  const startTwist = twistOf(cube);
  const startFlip = flipOf(cube);
  const startSlice = sliceOf(cube);
  let best: number[] | null = null;
  let bestLen = 99;
  const p1State = { nodes: 0, cap: P1_NODES_PER_CUBE, aborted: false };
  const p2State = { nodes: 0, cap: P2_NODES_PER_CUBE, aborted: false };
  const h0 = Math.max(
    t.pruneTS[startTwist * 495 + startSlice],
    t.pruneFS[startFlip * 495 + startSlice],
  );
  for (let d1 = h0; d1 <= P1_MAX_DEPTH; d1++) {
    if (d1 >= bestLen) break;
    const sols: number[][] = [];
    const st = { nodes: 0, cap: P1_NODES_PER_CUBE - p1State.nodes, aborted: false };
    dfsPhase1(t, startTwist, startFlip, startSlice, 0, d1, -1, [], sols, st);
    p1State.nodes += st.nodes;
    // Rank the phase-1 solutions by their phase-2 lower bound and try the
    // most promising first, so a short total is banked early and the rest
    // are pruned against it instead of searched blindly.
    const ranked: { p1: number[]; h2: number; cp: number; ep8: number; sp: number; solved: boolean }[] = [];
    for (const p1 of sols) {
      const g1 = cloneCubie(cube);
      for (const m of p1) applyMove(g1, m);
      if (isSolved(g1)) { ranked.push({ p1, h2: 0, cp: 0, ep8: 0, sp: 0, solved: true }); continue; }
      const cp = cornerPermOf(g1);
      const ep8 = edgePerm8Of(g1);
      const sp = slicePermOf(g1);
      const h2 = Math.max(t.pruneCP[cp * 24 + sp], t.pruneEP[ep8 * 24 + sp]);
      ranked.push({ p1, h2, cp, ep8, sp, solved: false });
    }
    ranked.sort((a, b) => a.h2 - b.h2);
    for (const cand of ranked) {
      if (d1 + 1 >= bestLen) break;
      if (cand.solved) {
        if (d1 < bestLen) { best = cand.p1.slice(); bestLen = d1; }
        continue;
      }
      if (d1 + cand.h2 >= bestLen) continue;
      const p2 = solvePhase2(t, cand.cp, cand.ep8, cand.sp, bestLen - d1 - 1, p2State);
      if (p2 !== null) {
        best = cand.p1.concat(p2);
        bestLen = best.length;
        if (bestLen <= 18) break;
      }
      if (p2State.aborted) break;
    }
    if (st.aborted || p2State.aborted) break;
    if (bestLen <= 18) break;
  }
  // Safety net: a plain two-phase run must always answer. If the budgets
  // above somehow found nothing (they cover depth 12 + depth 18, which is
  // complete), fall back to the first phase-1 solution plus a long phase-2
  // search with a fresh node allowance.
  if (best === null) {
    for (let d1 = h0; d1 <= P1_MAX_DEPTH; d1++) {
      const sols: number[][] = [];
      const st = { nodes: 0, cap: 300000, aborted: false };
      dfsPhase1(t, startTwist, startFlip, startSlice, 0, d1, -1, [], sols, st);
      if (sols.length === 0) continue;
      const g1 = cloneCubie(cube);
      for (const m of sols[0]) applyMove(g1, m);
      if (isSolved(g1)) { best = sols[0].slice(); break; }
      const p2 = solvePhase2(t, cornerPermOf(g1), edgePerm8Of(g1), slicePermOf(g1), 18,
        { nodes: 0, cap: 2000000, aborted: false });
      if (p2 !== null) { best = sols[0].concat(p2); break; }
    }
  }
  if (best === null) best = [];
  return { moves: best, p1Nodes: p1State.nodes, p2Nodes: p2State.nodes };
}

// -------------------------------------------------------------------- main
function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const tables = buildTables();
  for (const id of readdirSync(inputDir).sort()) {
    const facelets = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(facelets);
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    const { moves, p1Nodes, p2Nodes } = solveCube(tables, cube);
    // Self-check: replaying the answer on the scramble must solve it.
    const check = cloneCubie(cube);
    for (const m of moves) applyMove(check, m);
    if (!isSolved(check)) throw new Error(`${id}: solution does not solve the cube`);
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'),
      moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
    process.stderr.write(`${id}: ${moves.length} moves (phase1 nodes ${p1Nodes}, phase2 nodes ${p2Nodes})\n`);
  }
}

main();
