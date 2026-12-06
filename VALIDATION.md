# Validation — Rubik's Cube solver (rubiks-cube-solver-01-run-20261206)

Entry: `main.ts` at the repository root (Node 22, no dependencies).
Competition: "Build the best Rubik's Cube solver, 6 December 2026"
($150, free entry, entries close 2026-12-08T00:00:00Z).
Kit: `rubiks-cube-solver-01-run-20261206-kit` (downloaded fresh 2026-12-06).

## Local runs (practice set, kit scorer)

Command:

```sh
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node repo/main.ts
MAKEFUN_OUTPUT_DIR=out MAKEFUN_REFERENCE_DIR=<kit>/practice/reference \
  MAKEFUN_SCORES_DIR=scores node <kit>/program/scorer/score.ts
```

Result: **score 640,600, passed 1, answered 10/10**.
Lengths: 21/20/20/21/19/21/21/19/20/21 (avg 20.4).
Per-instance points: 664399 / 592000 / 650000 / 555556 / 767313 /
555556 / 664399 / 698615 / 650000 / 608163.

House baseline (two-phase 1.0.0) on the same practice set, same commands:
**score 585,405** (lengths 22/22/22/22/20/22/22/22/22/21).
Margin: **+55,195 (+9.4%)**.

## Determinism

- Ran the entry twice on the practice set: `diff -r` clean (byte-identical).
- `grade-local --driver process` reproduced the same score and reported
  "L1 regrade reproduced byte for byte"; eligible ranked yes, prize yes.
- All budgets are counted search nodes; the program reads no clock.

## Runtime

- Whole set ~4.3 s locally (wall budget 60 s). Pruning-table build ~2 s,
  search ~2.3 s. Worst-case node caps bound any single cube well inside
  the budget.
- Repo size 23,633 bytes (cap 1,048,576).

## Bugs found during validation

- Slice coordinate bug: the solved cube ranked 494, not 0, in the
  combination index, so phase 1 drove the cube to a non-G1 state and
  phase-2 answers did not solve it. Fixed by mirroring the ranked
  positions so the solved cube ranks 0; re-verified with coordinate
  round-trips, move-table checks against the kit's `cube.mjs`, and the
  kit scorer (10/10 solved).
- A first-move diversification experiment (six passes, one per face)
  scored worse (632,291) and was reverted.
