# tsrs typecheck and its side-check

`npm run typecheck` runs [`tsrs`](https://github.com/oxc-project/tsrs), a Rust
build of the TypeScript 7 compiler, for every project listed in
`scripts/qc/typecheck.mjs`: `root` first, then the others together. The
pre-commit hook and the pull-request `Type Check` step run the same script.
Microsoft's compiler stays installed as `typescript7`, and a CI step
compares the two.

## Why tsrs

Measured on Windows (Ryzen 9800X3D) on 2026-12-22 against this repository, cold,
medians of three rounds, except TypeScript 7.1.2, which ran once:

| Compiler                     | Root project | CPU time | Peak memory |
| ---------------------------- | ------------ | -------- | ----------- |
| Microsoft 7.0.2 (old gate)   | 17.0 s       | 55 s     | 6.7 GB      |
| Microsoft 7.1.2              | 12.1 s       | 35 s     | 3.4 GB      |
| tsrs 7.1.0                   | 4.7 s        | 13 s     | 2.7 GB      |
| tsrs 7.1.0 `--fast` (unused) | 2.3 s        | 14 s     | 3.4 GB      |

Agreement with Microsoft 7.1.2 on the same tree:

- clean code: no errors from either compiler;
- extra strict flags switched on: the same 60,158 errors, same text and order;
- cached runs after renaming a widely used type (680 errors), adding a file with
  an error, deleting a used file (263 errors), and undoing each one: same errors
  and exit codes every time.

The gate uses the default mode, which promises the same errors as Microsoft's
compiler. `--fast` does not promise that for every program, so the gate must not
use it.

## The side-check

`scripts/qc/tsrs-side-check.mjs` runs beside Linux packaging in the Ubuntu
`Simulation Checks and Linux Pack` job in `pr-checks.yml`, and the job's last
step reports it. It runs on main pushes that run the tests, on the daily
schedule, and on pull requests that change
`package.json`, `package-lock.json`, a `tsconfig*.json` or the script itself (the
`compilers` gate in `scripts/ci/ci-changes.mjs`). Draft pull requests run it once they are marked
ready. A failure fails that job, and so `Lint and Test`.

It runs every typecheck project cold with both compilers and compares every
diagnostic: location, code, full message and count. Order, colors and path
separators are ignored. The step summary shows `MATCH`, `MISMATCH`, `TIMEOUT` or
`ERROR` for each project, with any difference.

| Result                                                         | Step                        |
| -------------------------------------------------------------- | --------------------------- |
| `MATCH`                                                        | passes                      |
| `MISMATCH`, in any project                                     | fails                       |
| `TIMEOUT` or `ERROR` (crash, unusable output), after one retry | passes with a `::warning::` |
| Wrong `tsrs` version, or a compiler missing or unable to start | fails                       |

Each compiler run has a one-minute timeout, and the whole check has two minutes.
When that is used up, no further run starts. A warning means that project was not
compared, so read the log before relying on the run.

A `MISMATCH` means `tsrs` may be missing or inventing an error. Read the
difference, and go back to Microsoft's compiler (below) if `tsrs` is wrong.

Run it locally with `node scripts/qc/tsrs-side-check.mjs`.

## Updating

`tsrs` is pinned to one exact version, and `typescript7` must be the same
TypeScript version that `tsrs --version` prints;
`scripts/__tests__/typescript-toolchain.test.ts` checks both. Bump them together
and run the side-check before merging.

## Going back

In `scripts/qc/typecheck.mjs`, change `COMPILER` from `node_modules/tsrs/bin/tsrs`
to `node_modules/typescript7/bin/tsc`. Nothing else in the build uses `tsrs`.
The two toolchain tests name the path, so update them in the same change.
