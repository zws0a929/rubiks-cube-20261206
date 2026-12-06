# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206&ref=81228bnq)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/zws0a929/rubiks-cube-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206&ref=81228bnq)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/zws0a929/rubiks-cube-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206&ref=81228bnq)

A Rubik's Cube solver written for make.fun's "Build the best Rubik's Cube
solver, 6 December 2026" bounty: Herbert Kociemba's two-phase algorithm,
implemented from scratch in a single dependency-free TypeScript file.

## How it works

- **Cubie model** (`cp/co/ep/eo`) with the 18 face turns, parsed from the
  54-letter facelet string (Kociemba order, faces U R F D L B).
- **Phase 1** drives the cube into the subgroup G1 (all corners and edges
  oriented, the four middle-slice edges in the slice) with an IDA\* search
  over the 18 moves, guided by two combined pruning tables built by
  breadth-first search at startup (twist x slice, flip x slice).
- **Phase 2** finishes the cube inside G1 with the ten G1 moves
  (U, U2, U', D, D2, D', R2, L2, F2, B2), guided by two more pruning
  tables (corner permutation x slice permutation, edge permutation x
  slice permutation).
- **Shortest wins:** for every phase-1 depth the search enumerates up to
  2,000 phase-1 solutions, ranks them by their phase-2 lower bound, and
  keeps the shortest total found — it does not stop at the first solution.
- **Deterministic:** every budget is a counted number of search nodes,
  never wall-clock time, so two runs write byte-identical output. The
  program never reads the clock, the network, or anything outside
  `/input`, `/output`, and its own source.

## Usage

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `/input/<id>/cube.txt` for `i001`..`i010` and writes each answer to
`/output/<id>/solution.txt` (space-separated moves, half-turn metric).

## Measured results (practice set, kit scorer)

| instance | moves | par | points |
|----------|------:|----:|-------:|
| i001 | 21 | 16 | 664 |
| i002 | 20 | 14 | 592 |
| i003 | 20 | 15 | 650 |
| i004 | 21 | 14 | 556 |
| i005 | 19 | 16 | 767 |
| i006 | 21 | 14 | 556 |
| i007 | 21 | 16 | 664 |
| i008 | 19 | 15 | 699 |
| i009 | 20 | 15 | 650 |
| i010 | 21 | 15 | 608 |

**Practice score 640,600** (10/10 answered), vs the house baseline
(two-phase 1.0.0) at **585,405** on the same set. Whole-set runtime
~4.3 s locally (budget 60 s); two runs byte-identical.

## Files

- `main.ts` — the whole solver (entrypoint, run as `node main.ts`)
- `VALIDATION.md` — local validation record
- `LICENSE` — MIT
