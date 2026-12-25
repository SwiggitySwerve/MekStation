# MekStation

Use the Next.js Pages Router and existing React, Zustand and TypeScript conventions. The app runs through `server.js` on port 3600. The code and its RULES.md files are the documentation: write a rule at the code it governs. Unbuilt work is in `docs/OPEN-WORK.md`; add a line there when you leave something undone, and take it off when it is built. Put dated audits in `docs/audits/`.

- Inspect the branch and worktree before editing. Preserve unrelated changes.
- Keep routing in `src/pages/` and substantial orchestration in `src/pages-modules/`. Reuse `packages/server/src/api-routes/routeHelpers.ts`. Keep server dependencies out of client bundles. Audit links, callers and tests before changing dynamic routes or response shapes.
- Code lives in `packages/engine`, `packages/play`, `packages/server` and the web app in `src/`. `packages/README.md` says what each holds and may import.
- Separate validation types, pure rules and service orchestration. Split by responsibility and preserve public exports. Keep pure Zustand state separate from hooks and preserve store registration and reset behavior.
- Use concrete enums, type guards and I-prefixed interfaces. Route diagnostics through `packages/engine/src/utils/logger.ts`.
- In every log, use icons instead of English words wherever an icon says the same thing. `src/components/ui/Log.RULES.md` has the rules and `src/components/ui/Log.tsx` the shared rows.
- A changed screen is scored before it is merged: say what it is for, keep the rules, run `npm run qc:ui-score`, and have it judged as `src/components/ui/UI-SCORE.md` says.
- Use npm scripts, oxfmt and oxlint. `npm run check:static` runs CI's whole static check list, and `-- --only "<name>"` runs one check. Run `npm run qc:agent-invariants` for architecture checks and `npm run qc:boundaries` for imports between engine, play, server and web. `npm run test:changed` runs only the tests that cover your change: use it, or name files, and leave whole packages (`-- --all`) to the coordinator (`docs/ci/tests.md`). Root Jest excludes browser and desktop tests. Follow `e2e/TESTING_CHECKLIST.md` for browser runs and special projects.
- Electron has its own lockfile and tests. Use `npm --prefix desktop`. Keep preload access narrow, validate IPC inputs and paths in the main process, and preserve sandboxing, context isolation, navigation and external-link restrictions. Keep credentials and signing keys out of commits. Check native ABI rebuilds and hydrate a fresh standalone build before packaging.
- Use `npm run validate:assets:strict` for release evidence. The postinstall check allows missing optional assets.

## Working invariants

1. **One owner per rule or table:** copied rules, tables, predicates and rule projections drift silently, so duplication blocks review; extract to one owner without changing behavior, switch all callers, then keep the behavior change separately verifiable.
2. **Test-first:** passing-only tests may miss the defect, so record red before the fix and green afterward, and kill a mutant that a weaker test would miss.
3. **Pinned-Java citations:** upstream rules change, so cite every parity value or rule as `file:line` at the pinned MegaMek, MegaMekLab, MekHQ or mm-data SHA, reading the pins from `goalPins` in `config/reference-policy/derivation.json`.
4. **Splice-only data applies:** whole-file postimages can revert later fixes, so splice approved catalog or data fields into current main's files and assert per file that only the approved fields changed.
5. **Check the merged result:** a branch that passes on its own does not prove the merged tree, so the coordinator merges current main into the branch, runs the suites of the changed paths there and merges on a pass. If main changed a schema, generated Zod, unit data, a catalog or a loader in between, run the suites that read it again before merging. Several branches may share one wide check. When main turns red, fix or revert it at once.
6. **No size or memory gates:** arbitrary size and memory thresholds are not acceptance criteria, so byte, heap and RSS measurements remain advisory trends and never fail CI or block merging; separate count limits for jobs, unkeyable tests, repo-wide keys, lint warnings and dependencies still apply.
7. **Exact replay state:** misleading replay state undermines gameplay review and recovery, so rebuild exact state at every event boundary, exact seeded continuation for server and multiplayer recovery, and review-exact replay elsewhere; any replay, digest or golden change is a STOP requiring attribution and an explicit decision before proceeding.
8. **Preserve committed evidence:** regeneration can erase regression evidence or introduce unapproved data changes, so never regenerate committed fixtures, digests or catalogs without an explicit decision.
9. **Never skip hooks:** temporary commits must pass required checks too, so never use `--no-verify` or otherwise bypass hooks.
10. **Fetch and merge moving main:** resets can stage reversions of merged work, so update an existing branch with `git fetch origin` followed by `git merge origin/main`, never by resetting onto a moving main.
11. **No result line is not a pass:** a suite that executes zero tests proves nothing, so a trial or gate must fail when a named suite runs zero tests or prints no result line; use `npm run test:corpus`, which sets `JEST_SPLIT_CORPUS=true` and selects `--selectProjects corpus`; with splitting unset these suites stay in `unit`, while split mode excludes them from `unit`.
12. **No duplicates after a restart:** a job can keep running after a session restarts, so list the processes of your own worktree first and stop only your own leftovers.
13. **Share the machine:** one coordinator and several leads work on one computer (32 threads, about 117 GiB of memory), and running out of memory looks like a failing test. Look at `uptime` and free memory before a production build, a directory-wide Jest run or a census, and wait while the load is above 40 or less than 8 GB is free. Run one heavy job per lead at a time, and test with `npm run test:changed` or one section; the coordinator runs the wide check. A new worktree gets its own packages with `node scripts/maintenance/install-packages.mjs`: it takes a btrfs snapshot of an earlier install of the same lock file, or runs `npm ci`. Stop your own finished processes and never one you did not start. This is local scheduling, never a merge gate.
14. **Splices travel with their converter:** a committed data splice that the converters cannot reproduce is silently dropped by the next regeneration (for example, #3287's `componentTechBases.chassis` splice stays reproducible only because `scripts/unit-conversion/blk-fields.ts` emits it), so a data splice lands in the same PR as, or immediately behind, the converter change that reproduces it, with a fresh-equals-committed test covering the spliced fields.
15. **No mutating git command depends on a prior `cd`:** a failed `cd` silently leaves the shell in the primary checkout, so run every state-changing git command as `git -C <absolute path> …`, or assert in the same command that `git rev-parse --show-toplevel` is the expected path. Never try out a merge in the primary checkout.

## Boundaries

- Keep MekStation work in this repository and local audit or draft files. Do not use Open Brain, Jira, Outline or AstraBit workflows.
- Use generators and their check modes for Zod contracts, standalone output, fetched record sheets and generated indexes.
- Keep seeded simulation and gameplay deterministic. Do not add ambient `Math.random()` calls or expand CI exceptions without an explicit compatibility reason.
- Multiplayer clients submit intents and mirror server broadcasts. Keep canonical resolution and hidden events on the server.
- Treat older audits and screenshots as historical evidence. Avoid destructive cleanup, asset fetching, publishing and scenario-pack minting during routine verification.
