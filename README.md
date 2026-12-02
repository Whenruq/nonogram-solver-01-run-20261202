# nonogram-solver-01-run-20261202 entry

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Whenruq/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Whenruq/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A nonogram solver in one TypeScript file (`main.ts`, Node 22, no dependencies). It reads each
instance's `puzzle.txt` from the input directory and writes `solution.txt` (`#` filled, `.`
empty) to the output directory.

How it solves: an exact dynamic-programming line solver weighs every arrangement of a line's
blocks against the cells already known and settles the cells all arrangements agree on. Lines
are re-solved to a fixed point. Then probing tries each unknown cell both ways: a value that
contradicts is ruled out, and cells both trials agree on are set. Whatever remains goes to a
depth-first search that branches on a cell of the line with the fewest unknowns, probing again
at every node.

The whole set of ten puzzles shares one budget of 600,000 line solves, split across the
puzzles in proportion to the square root of their areas, with unused budget rolling forward to
later puzzles. That cap was calibrated on the practice set: the six small and medium puzzles
finish on about 170,000 line solves in total, while the four 60-to-70-side puzzles do not
finish at any budget the set can afford, so they are down-weighted and capped hard instead of
eating the whole 60-second wall. The full practice set runs in about 15 seconds locally.
Budgets count line solves, never the clock, and every choice follows a fixed order, so two
runs write identical bytes.

Run locally against the kit's practice set:

```
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
