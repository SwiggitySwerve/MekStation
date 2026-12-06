# MekStation

- **Source of truth:** Executable TypeScript, strict types, and fresh tests/QC checks govern correctness (`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run qc:agent-invariants`, targeted `npx jest --runInBand`).
- **Tooling:** Format with `npx oxfmt --write` and lint with `npx oxlint` (no ESLint); preserve canonical specs in `openspec/specs/`.
- **One owner per rule or table:** Extract shared rules, predicates, tables, and projections to a single owner before changing behavior; never duplicate domain logic across layers.
- **Proof discipline:** Record failing (red) checks before fixing and passing (green) checks afterward with edge/mutant-killing tests; never treat dated reports as current proof.
- **Git hygiene:** Always run mutating git commands with `git -C <abs-path>`. Never use `git stash` or `--no-verify`. Never mutate a shared primary checkout from linked worktrees; preserve unrelated worktree edits. Update branches via `git fetch origin` + `git merge origin/main`.
- **Shared-machine safety:** Verify free RAM >= 8 GB before `typecheck` or Jest runs; run at most one heavy check at a time and cap Jest (`--maxWorkers=3` or `--runInBand`). Never run `npm ci` or `npm install` in a worktree using the `node_modules` junction.
