# MekStation Agent Instructions

Next.js 16 Pages Router app (React 19, strict TypeScript with `@/*` -> `src/`, Zustand, SQLite, custom authoritative WebSocket `server.js` on port 3600, separate Electron shell in `desktop/`). OpenSpec (`openspec/specs/`) is the domain-rules workflow; executable code and fresh validation remain runtime authority.

## Key conventions and seams

- Formatting/linting is `oxfmt` + `oxlint` (not ESLint); use concrete enums, type guards, and `I`-prefixed domain interfaces.
- Architecture boundaries (Pages Router only, browser/server import separation, validation `types -> utils -> services`, no ambient `Math.random()` in `src/engine/`, no `e2e/` app imports, no root browser imports in `desktop/`) are enforced by `npm run qc:agent-invariants`.
- Shared API method/query/error/DB helpers live in `src/pages-modules/api/routeHelpers.ts`.
- Zustand unit stores split pure `xxxState.ts` from `useXxxStore.ts`; preserve facade exports and registry/reset seams.
- Split runtime modules by responsibility while preserving facade exports; tests and generated catalogs are exempt from size targets.
- Use `@spec` annotations to link rule code/tests to live `openspec/specs/` paths (verify live paths first).
- Use `src/utils/logger.ts` for runtime diagnostics; avoid new raw `console` calls in product code.
- Put audit deliverables in `docs/audits/<date>-<topic>.md`, never in planning scratch.
- Root `build` moves the previous build aside (`scripts/next/set-aside-previous-build.mjs`), runs `scripts/next/run-next.mjs`, and hydrates `.next/standalone` with multiplayer runtime files.
- Jest root projects are `unit` and `a11y` (excluding `e2e/` and `desktop/`). `desktop/` has its own `package.json`, lockfile, TS config, Jest, and ABI rebuild (`npm --prefix desktop ...`); `rebuild:next-standalone` consumes a fresh root standalone build.
- `e2e/` runs via `scripts/playwright/run-playwright.mjs`; keep `@mobile-touch` off contract/parity specs, run `flow-audit` only via `npm run qc:flow` (`MEKSTATION_FLOW_ID`), and run `scenario-pack-mint` only via `scripts/qc/mint-scenario-pack.mjs` (`MEKSTATION_MINT_PACK_ID`).
- `postinstall` asset checks are intentionally non-blocking; CI-grade asset proof is `npm run validate:assets:strict`.
- This repository is often used through linked worktrees; inspect live branch/status before changing Git state and preserve unrelated worktree edits.

## Working invariants

1. **One owner per rule or table:** copied rules, tables, predicates and rule projections drift silently, so duplication blocks review; extract to one owner without changing behavior, switch all callers, then keep the behavior change separately verifiable.
2. **Test-first:** passing-only tests may miss the defect, so record red before the fix and green afterward, and kill a mutant that a weaker test would miss.
3. **Pinned-Java citations:** upstream rules change, so cite every parity value or rule as `file:line` at the pinned MegaMek, MegaMekLab, MekHQ or mm-data SHA, reading the pins from `goalPins` in `config/reference-policy/derivation.json`.
4. **Splice-only data applies:** whole-file postimages can revert later fixes, so splice approved catalog or data fields into current main's files and assert per file that only the approved fields changed.
5. **Merge, then post-merge:** trial results do not prove the merged tree, so require a passing trial and a recorded interval path audit of the PR's paths and suite inputs, then immediately run the same suites labelled `POST-MERGE` on the exact merge commit and report failures; schema, generated Zod, unit data, catalog and loader changes in the interval count as triggers requiring another trial before merge, which may be the targeted delta re-trial in 5a when the interval reaches the PR only through data or loader inputs.

5a. **Targeted delta re-trial:** a full re-trial for every data or loader change starves the queue, so when a full trial passed and the interval since reaches the PR only through data or loader inputs, re-trial only the suites that consume the changed inputs on current main plus the PR head, merge on pass, then run the full `POST-MERGE` on the exact merge commit, and revert within the hour if it is red. Code changes in the PR's own trigger area still require a full re-trial.

6. **No size or memory gates:** arbitrary size and memory thresholds are not acceptance criteria, so byte, heap and RSS measurements remain advisory trends and never fail CI or block merging; separate count limits for jobs, unkeyable tests, repo-wide keys, lint warnings and dependencies still apply.
7. **Exact replay state:** misleading replay state undermines gameplay review and recovery, so rebuild exact state at every event boundary, exact seeded continuation for server and multiplayer recovery, and review-exact replay elsewhere; any replay, digest or golden change is a STOP requiring attribution and an explicit decision before proceeding.
8. **Preserve committed evidence:** regeneration can erase regression evidence or introduce unapproved data changes, so never regenerate committed fixtures, digests or catalogs without an explicit decision.
9. **Never skip hooks:** temporary commits must pass required checks too, so never use `--no-verify` or otherwise bypass hooks.
10. **Fetch and merge moving main:** resets can stage reversions of merged work, so update an existing branch with `git fetch origin` followed by `git merge origin/main`, never by resetting onto a moving main.
11. **No result line is not a pass:** a suite that executes zero tests proves nothing, so a trial or gate must fail when a named suite runs zero tests or prints no result line; use `npm run test:roadmap` or `npm run test:corpus`, which set `JEST_SPLIT_CORPUS=true` and select `--selectProjects roadmap` or `--selectProjects corpus` respectively; with splitting unset these suites stay in `unit`, while split mode excludes them from `unit`.
12. **Audit for duplicates after a restart:** a job interrupted by a session or provider restart can keep running while the resumed session starts it again, doubling load and memory (two orphaned Jest trees once held 8.6 GB), so after any restart list the running process trees for your own worktree and job, stop only your own pre-restart duplicates, and then resume.
13. **Share the machine:** the shared machine (61 GB, 16 CPUs) runs out of memory when lanes stack heavy jobs, and OOM kills look like test failures, so run at most one heavy job per coordinator at a time, counting its workers (a full or directory-wide Jest run, a post-merge suite, a census, a production build, a Playwright run); cap local Jest at `--maxWorkers=3`; allow at most two censuses or guarded proofs machine-wide; on the shared machine, never run `npm ci` or `npm install` in a worktree; use the node_modules junction. A worktree that really needs its own install asks its coordinator, who grants it as that coordinator's one heavy job. Clean up your own finished or cancelled runs' processes and never kill one you didn't start; and prefer hosted CI evidence, running only targeted delta suites locally. Before starting a production build, a directory-wide Jest run or a census, measure free memory; under 8 GB, wait and say so in the report instead of starting (committed memory has exceeded physical RAM, so the machine pages); this is a local scheduling check only and never a PR or merge gate.
14. **Splices travel with their converter:** a committed data splice that the converters cannot reproduce is silently dropped by the next regeneration (for example #3287's `componentTechBases.chassis`, present in 83 committed non-mech files but not emitted by any converter), so a data splice lands in the same PR as, or immediately behind, the converter change that reproduces it, with a fresh-equals-committed test covering the spliced fields.
15. **No mutating git command depends on a prior `cd`:** a failed `cd` silently leaves the shell in the primary checkout (on 2026-11-10 a trial checkout and merge ran in `E:/Projects/Personal/MekStation` for 50 seconds), so run every state-changing git command as `git -C <absolute path> …`, or assert in the same command that `git rev-parse --show-toplevel` equals the expected path before it runs; the primary checkout `E:/Projects/Personal/MekStation` is never a trial location.

## Anti-patterns

- Do not use Open Brain, Jira, Outline, or AstraBit workflow infrastructure for MekStation; keep work in this repository, OpenSpec, and local audit/draft surfaces.
- Do not hand-edit `src/types/contracts/generated/*.zod.ts`, `.next/standalone/**`, fetched `public/record-sheets/`, or generated QC/data indexes; use their generators and check modes.
- Do not introduce ambient `Math.random()` into seeded simulation/gameplay paths or broaden the CI allowlist without an explicit compatibility reason.
- Do not let multiplayer clients resolve canonical actions or expose fogged events; clients submit intents and mirror server broadcasts.
- Do not treat dated audits, validation summaries, screenshots, or catalog presence as proof of current runtime behavior.
- Do not run destructive helpers (`npm run docker:clean`, asset fetches, `desktop/scripts/release/` publishers, or scenario-pack minting) as routine verification.

## Commands

```bash
npm run dev
npm run typecheck
npm run lint
npm run format:check
npm run test:stable
npm run verify
npm run verify:full   # adds perf-sensitive tests, strict rules, and production build
npm run test:e2e
npm run electron:test
npm run openspec:validate
```
