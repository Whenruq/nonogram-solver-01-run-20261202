// Nonogram solver for make.fun bounty nonogram-solver-01-run-20261202.
//
// Reads every instance under MAKEFUN_INPUT_DIR (default /input): <id>/puzzle.txt holds
// "<width> <height>", then one line of block lengths per row (top to bottom), then one per
// column (left to right); an empty line's clue is "0". Writes <id>/solution.txt under
// MAKEFUN_OUTPUT_DIR (default /output): one line per row, '#' filled, '.' empty.
//
// Method: an exact dynamic-programming line solver (every arrangement of a line's blocks
// weighed against the known cells) run to a fixed point, then probing (each unknown cell
// tried both ways; a value that contradicts is ruled out and cells both trials agree on are
// set), then depth-first search branching on a cell of the line with fewest unknowns, with
// probing at every node. All budgets count line solves (work), never the clock, and every
// choice is made in a fixed order, so two executions write the same bytes.
//
// The whole set shares one work budget (TOTAL_WORK_BUDGET line solves), split across the
// puzzles in proportion to the square root of their areas, with the largest puzzles
// down-weighted and capped: small and medium puzzles get enough to finish, and the set
// stays well inside the 60-second wall instead of timing out and scoring nothing.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

type Puzzle = { width: number; height: number; rows: number[][]; cols: number[][] };

function readPuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0]!.split(' ').map(Number);
  const clue = (l: string) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  return {
    width: width!,
    height: height!,
    rows: lines.slice(1, 1 + height!).map(clue),
    cols: lines.slice(1 + height!, 1 + height! + width!).map(clue),
  };
}

function lineClue(cells: ArrayLike<number>): number[] {
  const out: number[] = [];
  let run = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

function verify(p: Puzzle, grid: Int8Array): boolean {
  const { width: W, height: H, rows, cols } = p;
  const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y]!)) return false;
  for (let x = 0; x < W; x++) {
    const col: number[] = [];
    for (let y = 0; y < H; y++) col.push(grid[y * W + x]!);
    if (!same(lineClue(col), cols[x]!)) return false;
  }
  return true;
}

// One line solved exactly: writes into `out` the cells every consistent arrangement agrees
// on; false when no arrangement fits (contradiction).
function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  const emptyBefore = new Int32Array(L + 1);
  const filledBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i]! + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i]! + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number) => emptyBefore[b]! - emptyBefore[a]! === 0;
  const noFilled = (a: number, b: number) => filledBefore[b]! - filledBefore[a]! === 0;
  // fwd[j*(L+1)+i]: blocks 0..j-1 fit in [0,i). bwd[j*(L+2)+i]: blocks j..k-1 fit in [i,L).
  const W1 = L + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  const canEmpty = new Uint8Array(L);
  const fillMark = new Int32Array(L + 1);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]!++;
      fillMark[e]!--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c]!;
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

type Status = 'solved' | 'stuck' | 'contradiction';

// Line solving to a fixed point on `grid` (changed in place). Work counts line solves; stops
// with 'stuck' once work passes `budget`.
function lineSolve(
  p: Puzzle,
  grid: Int8Array,
  budget: number,
  dirtyRows: Uint8Array | null = null,
  dirtyCols: Uint8Array | null = null,
): { status: Status; work: number } {
  const { width: W, height: H, rows, cols } = p;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  let work = 0;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x]!;
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(rowBuf, rows[y]!, rowOut)) return { status: 'contradiction', work };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x]!;
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x]!;
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(colBuf, cols[x]!, colOut)) return { status: 'contradiction', work };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y]!;
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck', work };
  return { status: verify(p, grid) ? 'solved' : 'contradiction', work };
}

// Line solving with one cell set, on a copy: the copy, its status, and the work spent.
function trial(
  p: Puzzle,
  grid: Int8Array,
  cell: number,
  value: number,
  budget: number,
): { grid: Int8Array; status: Status; work: number } {
  const g = grid.slice();
  g[cell] = value;
  const dr = new Uint8Array(p.height);
  const dc = new Uint8Array(p.width);
  dr[(cell / p.width) | 0] = 1;
  dc[cell % p.width] = 1;
  const r = lineSolve(p, g, budget, dr, dc);
  return { grid: g, status: r.status, work: r.work };
}

// Probing on `grid` (changed in place): line solving, then each unknown cell tried filled and
// empty; a value that contradicts is ruled out (the other set), the cells both trials agree on
// are set, and it goes on until a full pass moves nothing or the work budget runs out.
function probe(p: Puzzle, grid: Int8Array, budget: number): { status: Status; work: number } {
  let work = 0;
  let r = lineSolve(p, grid, budget);
  work += r.work;
  if (r.status !== 'stuck' || work > budget) return { status: r.status, work };
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(p, grid, cell, FILLED, budget - work);
      work += a.work;
      if (a.status === 'solved') {
        grid.set(a.grid);
        return { status: 'solved', work };
      }
      const b = trial(p, grid, cell, EMPTY, budget - work);
      work += b.work;
      if (work > budget) return { status: 'stuck', work };
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return { status: 'solved', work };
      }
      if (a.status === 'contradiction' && b.status === 'contradiction') return { status: 'contradiction', work };
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i]!;
            changed = true;
          }
        }
        if (changed) {
          r = lineSolve(p, grid, budget - work);
          work += r.work;
          if (r.status !== 'stuck') return { status: r.status, work };
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck', work };
}

// The unknown cell to branch on: the first unknown cell of the line with the fewest unknowns.
function branchCell(p: Puzzle, grid: Int8Array): number {
  const { width: W, height: H } = p;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++)
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++)
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

// Depth-first search for one solution within `budget` line solves, settling each node with
// line solving (and probing, when `probing`). Returns the solution grid or null, plus work.
function search(
  p: Puzzle,
  budget: number,
  probing: boolean,
  start: Int8Array | null = null,
): { solution: Int8Array | null; work: number } {
  let work = 0;
  let out = false;
  let solution: Int8Array | null = null;
  const settle = (grid: Int8Array): Status => {
    const r = probing ? probe(p, grid, budget - work) : lineSolve(p, grid, budget - work);
    work += r.work;
    if (work > budget) out = true;
    return r.status;
  };
  const visit = (grid: Int8Array): void => {
    if (out || solution) return;
    const status = settle(grid);
    if (out || status === 'contradiction') return;
    if (status === 'solved') {
      solution = grid;
      return;
    }
    const cell = branchCell(p, grid);
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      visit(g);
      if (out || solution) return;
    }
  };
  visit(start ? start.slice() : new Int8Array(p.width * p.height));
  return { solution, work };
}

function gridText(p: Puzzle, grid: Int8Array): string {
  const out: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// One work budget for the whole set, in line solves. Calibrated on the practice set: the six
// small and medium puzzles finish on about 170,000 work in total, while the four 60-70-side
// puzzles do not finish even at 2,000,000 work each. So the set is capped at 600,000, the
// large puzzles are down-weighted and capped hard, and the whole set runs in about 15
// seconds locally, a quarter of the 60-second wall, leaving room for a harder final set on a
// slower machine.
const TOTAL_WORK_BUDGET = 600_000;

function settledCount(grid: Int8Array): number {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] !== UNKNOWN) n++;
  return n;
}

// Solve one puzzle within `budget` line solves. Passes draw from the same budget: plain
// depth-first search first, then probing at the root, then search with probing at every node.
// Returns the best grid found (a full solution when one is reached) and the work spent.
function solve(p: Puzzle, budget: number): { grid: Int8Array; work: number } {
  const area = p.width * p.height;
  let work = 0;
  // Pass 1: plain depth-first search over line solving, up to 20% of the budget. It settles
  // the easy puzzles quickly; where it stalls, probing below is what finishes the job.
  const first = search(p, Math.floor(budget * 0.2), false);
  work += first.work;
  if (first.solution) return { grid: first.solution, work };
  // Pass 2: probing at the root, up to 70% of the budget in total.
  const probed = new Int8Array(area);
  const pr = probe(p, probed, Math.floor(budget * 0.7) - work);
  work += pr.work;
  if (pr.status === 'solved') return { grid: probed, work };
  if (pr.status === 'stuck') {
    // Pass 3: search with probing at every node, the strongest and dearest mode, on the rest.
    const third = search(p, budget - work, true, probed);
    work += third.work;
    if (third.solution) return { grid: third.solution, work };
  }
  // Unsolved within budget: answer with the most-settled grid we have (unknown cells empty).
  const fallback = new Int8Array(area);
  const fb = lineSolve(p, fallback, Math.max(0, budget - work));
  work += fb.work;
  return { grid: settledCount(probed) > settledCount(fallback) ? probed : fallback, work };
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(I).sort();
const puzzles = ids.map((id) => ({ id, puzzle: readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8')) }));
// Split the set budget by square root of area, so small puzzles are not starved and the
// largest ones cannot eat the whole wall.
const weights = puzzles.map(({ puzzle }) => {
  const w = Math.sqrt(puzzle.width * puzzle.height);
  // The 60-70-side puzzles do not finish at any budget this set can afford, so they are
  // down-weighted and capped hard; the small and medium puzzles get the room.
  return Math.max(puzzle.width, puzzle.height) > 50 ? w * 0.35 : w;
});
const totalWeight = weights.reduce((a, b) => a + b, 0);
let remaining = TOTAL_WORK_BUDGET;
let carry = 0;
puzzles.forEach(({ id, puzzle }, i) => {
  const share = Math.floor((TOTAL_WORK_BUDGET * weights[i]!) / totalWeight);
  const cap = Math.max(puzzle.width, puzzle.height) > 50 ? 120_000 : 300_000;
  // Unused budget from puzzles that finished early rolls forward to the later ones.
  const budget = Math.max(0, Math.min(share + carry, cap, remaining));
  const { grid, work } = solve(puzzle, budget);
  remaining -= work;
  carry = Math.max(0, budget - work);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
});
