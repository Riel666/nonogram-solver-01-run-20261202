# Nonogram Solver

A nonogram (paint-by-numbers) solver in a single `main.ts` (Node 22, no
dependencies). Reads every instance of a set from `/input/<id>/puzzle.txt`
and writes `/output/<id>/solution.txt` (`#` filled, `.` empty, one line per
row).

## Method

- **Exact line solving.** Each row/column is solved exactly by dynamic
  programming over block placements (forward/backward feasibility tables),
  which yields every cell forced by that line alone. Verified against
  brute-force enumeration on 5,000 random lines.
- **Constraint propagation.** A work queue re-solves only the lines crossed
  by a newly forced cell, to a fixed point.
- **Depth-first search.** When propagation stalls, the solver branches on
  the most constrained line: its whole placements when few enough, else a
  single cell. The search budget is counted in line solves (deterministic,
  never the wall clock), so two runs produce byte-identical output.

On the practice set this scores 400,000 (4 of 10 puzzles solved; the house
baseline scores 200,000), in about 15 seconds of the 60-second wall budget.

## Run locally

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see `LICENSE`.
