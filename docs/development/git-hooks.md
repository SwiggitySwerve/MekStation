# Git Hooks

One shared hook, [`.husky/pre-commit`](../../.husky/pre-commit), installed by `npm install`. Its comments give the reasons for each step.

| Step | What it does                                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Refuses when the local `lint-staged` install, or its `bin/lint-staged.js`, is missing. It calls that file directly, never `npx`, which can fetch another version              |
| 2    | `scripts/lib/check-partial-stage.mjs`: guards partially staged files in a worktree on another drive (below)                                                                   |
| 3    | `lint-staged --no-stash`: `oxlint --fix` on staged TypeScript and JavaScript files, and `oxfmt --write` on those and on staged `.json`, `.md` and `.css` files                |
| 4    | `scripts/lib/check-staged-parents.mjs`                                                                                                                                        |
| 5    | `scripts/qc/boundaries/check-boundaries.mjs`: the imports between engine, play, server and web                                                                                |
| 6    | `npm run typecheck`, once per commit, when a `.ts` or `.tsx` file is staged. It is not a `lint-staged` task, because `lint-staged` would run several full type checks at once |

A failed step fails the commit. The hook runs no production build; PR Checks does that. Do not bypass it with `--no-verify` unless you have an explicit reason.

## What to know

- **No repeated type check.** The hook skips the type check when `npm run typecheck` already passed for exactly the same files, installed packages included (`scripts/qc/typecheck-pass.mjs`). Any difference runs it, and a plain `npm run typecheck` always checks.
- **No stash.** Linked worktrees share one stash stack, so the hook runs `lint-staged --no-stash`. If a task fails, its edits stay in the working tree.
- **Partially staged files.** `lint-staged` still hides the unstaged part while it runs, so only the staged part is committed. The type check runs after that part is back, so it checks the working tree. Static Checks in CI checks the commit itself.
- **Worktree on another drive than its Git directory.** There the hiding step loses the unstaged edit, so the hook refuses a commit with a partially staged file: stage the whole file, or move the unstaged edit aside first. Plain `npx lint-staged` there loses the edit too.
- **A linked `git worktree` may run no hook**, because `.husky/_` exists only where `npm install` ran. Copy `.husky/_` into the worktree (do not run `husky init`, which rewrites the hook), or run `sh .husky/pre-commit` before you commit.

## Which ignore file the formatter reads

**oxfmt reads `.gitignore` and `.prettierignore`.** Nothing passes `--ignore-path` for this file.

- To keep a file unformatted, add it to `.prettierignore`. `npm run format:check` and the hook both skip it.
- `npm run format:check` skips files whose exact content already passed in any worktree of this clone; `-- --all` checks everything, as CI does. `scripts/ci/format-check.mjs` has the rules.
- To keep one file's line endings or other options, use an exact-path `overrides` entry in `.oxfmtrc.json`.
