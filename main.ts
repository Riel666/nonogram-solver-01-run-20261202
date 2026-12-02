// Nonogram solver: exact line solving (DP over block placements) +
// constraint propagation to a fixed point. Deterministic: no clock,
// no randomness, no environment reads except the input/output dirs.
// Writes /output/<id>/solution.txt for every instance in /input.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const UNKNOWN = -1;
const EMPTY = 0;
const FILLED = 1;

type Line = { clues: number[]; cells: Int8Array };

function parsePuzzle(text: string): { width: number; height: number; rows: number[][]; cols: number[][] } {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0]!.split(' ').map(Number);
  const clue = (l: string): number[] => (l.trim() === '0' || l.trim() === '' ? [] : l.trim().split(/\s+/).map(Number));
  return {
    width: width!,
    height: height!,
    rows: lines.slice(1, 1 + height!).map(clue),
    cols: lines.slice(1 + height!, 1 + height! + width!).map(clue),
  };
}

// Solve one line exactly: return forced assignments [[index, value], ...],
// or null when the line contradicts its clues. O(k*n) via forward/backward DP.
function solveLine(clues: number[], cells: Int8Array): [number, number][] | null {
  lineSolves++;
  const n = cells.length;
  const k = clues.length;
  if (k === 0) {
    const out: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      if (cells[i] === FILLED) return null;
      if (cells[i] === UNKNOWN) out.push([i, EMPTY]);
    }
    return out;
  }
  // filledPrefix[i] = filled cells in [0, i); emptyPrefix likewise.
  const fp = new Int32Array(n + 1);
  const ep = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    fp[i + 1] = fp[i] + (cells[i] === FILLED ? 1 : 0);
    ep[i + 1] = ep[i] + (cells[i] === EMPTY ? 1 : 0);
  }
  const noFilled = (a: number, b: number): boolean => fp[b] - fp[a] === 0;
  const noEmpty = (a: number, b: number): boolean => ep[b] - ep[a] === 0;
  const fits = (b: number, s: number): boolean => {
    const e = s + clues[b]!;
    if (e > n) return false;
    if (!noEmpty(s, e)) return false;
    if (s > 0 && cells[s - 1] === FILLED) return false;
    if (e < n && cells[e] === FILLED) return false;
    return true;
  };
  // F[b][s]: first b blocks fit in [0, s) with cells after the last block up to s not filled.
  // G[b][s]: first b blocks fit in [0, s) with cell s-1 empty (s >= 1), or s == 0 and b == 0.
  // G is what a block's leading separator needs: F alone lets the previous block end exactly
  // at s, occupying s-1, which would merge two blocks. Computed interleaved by b, since
  // F[b] needs G[b-1] and G[b] needs F[b]. Flat Uint8Arrays: one allocation per table.
  const W = n + 1;
  const F = new Uint8Array((k + 1) * W);
  const G = new Uint8Array((k + 1) * W);
  for (let s = 0; s <= n; s++) F[s] = noFilled(0, s) ? 1 : 0;
  G[0] = 1;
  for (let s = 1; s <= n; s++) G[s] = F[s - 1] && cells[s - 1] !== FILLED ? 1 : 0;
  for (let b = 1; b <= k; b++) {
    const bW = b * W;
    const bmW = (b - 1) * W;
    for (let s = 1; s <= n; s++) {
      let ok = F[bW + s - 1] === 1 && cells[s - 1] !== FILLED;
      if (!ok) {
        const t = s - clues[b - 1]!;
        if (t >= 0 && G[bmW + t] === 1 && fits(b - 1, t)) ok = true;
      }
      F[bW + s] = ok ? 1 : 0;
    }
    for (let s = 1; s <= n; s++) G[bW + s] = F[bW + s - 1] === 1 && cells[s - 1] !== FILLED ? 1 : 0;
  }
  if (F[k * W + n] !== 1) return null;
  // B[b][s]: blocks b..k-1 fit in [s, n) with cells [s, first block start) not filled.
  const B = new Uint8Array((k + 1) * W);
  for (let s = 0; s <= n; s++) B[k * W + s] = noFilled(s, n) ? 1 : 0;
  for (let b = k - 1; b >= 0; b--) {
    const bW = b * W;
    const bpW = (b + 1) * W;
    for (let s = n - 1; s >= 0; s--) {
      let ok = B[bW + s + 1] === 1 && cells[s] !== FILLED;
      if (!ok) {
        const e = s + clues[b]!;
        if (fits(b, s) && B[bpW + Math.min(e + 1, n)] === 1) ok = true;
      }
      B[bW + s] = ok ? 1 : 0;
    }
  }
  // canFill[i]: some valid placement fills cell i.
  const canFill = new Uint8Array(n);
  for (let b = 0; b < k; b++) {
    const bW = b * W;
    const bpW = (b + 1) * W;
    for (let s = 0; s < n; s++) {
      const e = s + clues[b]!;
      if (e > n) break;
      if (!fits(b, s)) continue;
      if (G[bW + s] !== 1) continue;
      if (B[bpW + Math.min(e + 1, n)] !== 1) continue;
      for (let i = s; i < e; i++) canFill[i] = 1;
    }
  }
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (cells[i] !== UNKNOWN) continue;
    let canEmpty = false;
    for (let b = 0; b <= k; b++) {
      if (F[b * W + i] === 1 && B[b * W + i + 1] === 1) { canEmpty = true; break; }
    }
    if (canFill[i] !== 1 && !canEmpty) return null;
    if (canFill[i] === 1 && !canEmpty) out.push([i, FILLED]);
    else if (canFill[i] !== 1 && canEmpty) out.push([i, EMPTY]);
  }
  return out;
}

function propagate(width: number, height: number, rows: number[][], cols: number[][], grid: Int8Array, seed: number[] | null): boolean {
  // Returns false on contradiction. Mutates grid to the fixed point.
  // Work-queue: only lines crossed by a newly forced cell are re-solved.
  // seed lists the lines to start from (null = all lines, for a fresh grid);
  // a branch that changed one cell seeds just its row and column, so a
  // search node costs a handful of line solves instead of a full sweep.
  const total = height + width;
  const inQueue = new Uint8Array(total);
  const queue: number[] = [];
  let head = 0;
  const enqueue = (id: number): void => {
    if (inQueue[id] !== 1) { inQueue[id] = 1; queue.push(id); }
  };
  if (seed === null) {
    for (let i = 0; i < total; i++) enqueue(i);
  } else {
    for (const id of seed) enqueue(id);
  }
  const colBuf = new Int8Array(height);
  while (head < queue.length) {
    const id = queue[head++]!;
    inQueue[id] = 0;
    if (id < height) {
      const y = id;
      const forced = solveLine(rows[y]!, grid.subarray(y * width, (y + 1) * width));
      if (forced === null) return false;
      for (const [i, v] of forced) {
        if (grid[y * width + i] === UNKNOWN) {
          grid[y * width + i] = v;
          enqueue(height + i);
        }
      }
    } else {
      const x = id - height;
      for (let y = 0; y < height; y++) colBuf[y] = grid[y * width + x]!;
      const forced = solveLine(cols[x]!, colBuf);
      if (forced === null) return false;
      for (const [i, v] of forced) {
        if (grid[i * width + x] === UNKNOWN) {
          grid[i * width + x] = v;
          enqueue(i);
        }
      }
    }
  }
  return true;
}

// Enumerate every placement of a line's blocks consistent with its known
// cells, up to cap placements; null when more than cap exist.
function enumerateLine(clues: number[], cells: Int8Array, cap: number): Int8Array[] | null {
  const n = cells.length;
  const k = clues.length;
  const out: Int8Array[] = [];
  const cur = new Int8Array(n);
  const rec = (b: number, pos: number): boolean => {
    if (out.length > cap) return false;
    if (b === k) {
      for (let i = pos; i < n; i++) if (cells[i] === FILLED) return true;
      out.push(Int8Array.from(cur));
      return true;
    }
    let minRest = k - b - 1;
    for (let j = b; j < k; j++) minRest += clues[j]!;
    for (let s = pos; s + minRest <= n; s++) {
      const e = s + clues[b]!;
      let ok = true;
      for (let i = pos; i < s; i++) {
        if (cells[i] === FILLED) { ok = false; break; }
      }
      if (!ok) break;
      for (let i = s; i < e; i++) {
        if (cells[i] === EMPTY) { ok = false; break; }
      }
      if (!ok) continue;
      if (e < n && cells[e] === FILLED) continue;
      for (let i = s; i < e; i++) cur[i] = FILLED;
      if (!rec(b + 1, e + 1)) return false;
      for (let i = s; i < e; i++) cur[i] = EMPTY;
    }
    return true;
  };
  rec(0, 0);
  if (out.length > cap) return null;
  return out;
}
// One solveLine call is O(k*n); the budget below keeps the whole set
// far inside the 60 s wall even on a slower grader machine.
let lineSolves = 0;
const LINE_SOLVE_BUDGET = 600000;

function solvePuzzle(width: number, height: number, rows: number[][], cols: number[][]): Int8Array {
  const grid = new Int8Array(width * height).fill(UNKNOWN);
  if (!dfs(width, height, rows, cols, grid, null)) {
    // Budget exhausted or contradiction at the root: leave unknowns empty.
    // The grid is still a valid-format answer (0 points for this puzzle).
  }
  return grid;
}

// Depth-first search with propagation at every node. Returns true when the
// grid is fully assigned and consistent; false when the budget ran out
// (caller keeps the partial grid) or the branch contradicts.
function dfs(width: number, height: number, rows: number[][], cols: number[][], grid: Int8Array, seed: number[] | null): boolean {
  if (lineSolves > LINE_SOLVE_BUDGET) return false;
  if (!propagate(width, height, rows, cols, grid, seed)) return false;
  // Find the most constrained line (fewest unknowns) and branch on its
  // first unknown cell.
  let best: { isRow: boolean; idx: number; cell: number; unknowns: number } | null = null;
  const consider = (isRow: boolean, idx: number, get: (i: number) => number, len: number): void => {
    let unknowns = 0;
    let first = -1;
    for (let i = 0; i < len; i++) {
      if (get(i) === UNKNOWN) { unknowns++; if (first < 0) first = i; }
    }
    if (unknowns > 0 && (best === null || unknowns < best.unknowns)) {
      best = { isRow, idx, cell: first, unknowns };
    }
  };
  for (let y = 0; y < height; y++) consider(true, y, (i) => grid[y * width + i]!, width);
  for (let x = 0; x < width; x++) consider(false, x, (i) => grid[i * width + x]!, height);
  if (best === null) return true; // fully assigned and consistent
  const b = best;
  // Branch over the whole line's placements when few enough: one placement
  // fixes the entire line at once, which prunes far harder than one cell.
  const lineBuf = new Int8Array(b.isRow ? width : height);
  if (b.isRow) {
    for (let i = 0; i < width; i++) lineBuf[i] = grid[b.idx * width + i]!;
  } else {
    for (let i = 0; i < height; i++) lineBuf[i] = grid[i * width + b.idx]!;
  }
  const placements = enumerateLine(b.isRow ? rows[b.idx]! : cols[b.idx]!, lineBuf, 64);
  if (placements !== null && placements.length > 1) {
    for (const p of placements) {
      const next = Int8Array.from(grid);
      const seed: number[] = [];
      if (b.isRow) {
        for (let i = 0; i < width; i++) {
          next[b.idx * width + i] = p[i]!;
          if (p[i] !== lineBuf[i]) seed.push(height + i);
        }
        seed.push(b.idx);
      } else {
        for (let i = 0; i < height; i++) {
          next[i * width + b.idx] = p[i]!;
          if (p[i] !== lineBuf[i]) seed.push(i);
        }
        seed.push(height + b.idx);
      }
      if (dfs(width, height, rows, cols, next, seed)) {
        grid.set(next);
        return true;
      }
      if (lineSolves > LINE_SOLVE_BUDGET) return false;
    }
    return false;
  }
  const pos = b.isRow ? b.idx * width + b.cell : b.cell * width + b.idx;
  for (const v of [FILLED, EMPTY]) {
    const next = Int8Array.from(grid);
    next[pos] = v;
    if (dfs(width, height, rows, cols, next, [Math.floor(pos / width), height + (pos % width)])) {
      grid.set(next);
      return true;
    }
    if (lineSolves > LINE_SOLVE_BUDGET) return false;
  }
  return false;
}

for (const id of readdirSync(I).sort()) {
  const p = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const grid = solvePuzzle(p.width, p.height, p.rows, p.cols);
  const out: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let line = '';
    for (let x = 0; x < p.width; x++) line += grid[y * p.width + x] === FILLED ? '#' : '.';
    out.push(line);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), out.join('\n') + '\n');
}
