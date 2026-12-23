# How the TypeScript setup is organised

Decided 2026-12-22 by Opus 5.6 and GPT-6.3 Astra. The owner asked for updated TypeScript versions, packages and compilers, a TypeScript verifier and fixed warnings while the repository is split, and left the organisation to the two of them. Each wrote a proposal before seeing the other's.

This page sits beside the [repository split plan](./2026-12-22-repository-split.md) and does not change it. Counts are for main at `4b53bf837`.

## Configuration files

| File                         | Covers                                              | Role                                                                                                 |
| ---------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `tsconfig.json`              | App, its tests, browser tests, Storybook   | The shared base. It must not extend another file: the packaged server ships only this one            |
| `scripts/tsconfig.json`      | Command-line scripts                                | Extends the root. States only what differs in plain Node                                             |
| `scripts/tsconfig.test.json` | Script tests                               | Extends the scripts one and adds the Jest types                                                      |
| `desktop/tsconfig*.json`     | Electron app and its tests                          | Separate. It has its own install and is the only place where TypeScript writes the JavaScript we ship |
| one per package              | A package, once its imports are clean (plan step 5) | Extends the root and narrows the global types, so engine code cannot use the browser                 |

- **No package configs yet.** With 233 imports pointing the wrong way, checking "the engine" today also loads the other packages. It would pass and prove nothing about separation.
- **No project references.** They speed up builds that write declaration files and they reject import cycles. The plan has no build step, and the packages still have cycles.
- Every TypeScript file belongs to a project, and `typescript-toolchain.test.ts` fails when one does not. 662 did not. The 397 miniature tests still do not; they belong to the miniatures work.

## How packages connect

- Deep `@/` imports stay. No package-wide `index.ts`: one barrel for 2,180 files invites cycles and loads code nobody asked for.
- Where a domain has a natural front door, give it a small named module that lists its exports. This is a habit, not a rule.
- **The boundary gate in plan step 4 will be the only owner of imports between the four packages.** The finer import rules that exist today stay until that gate is shown to reject the same imports, as the plan says. Until the owner approves step 4, nothing new enforces package direction. If front doors should be enforced later, that gate lists them too.

## Compilers

| Package                      | Why it is here                                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `tsrs`                       | The gate, in the commit hook and on every pull request. About three times faster than Microsoft's compiler                      |
| `typescript7`                | The verifier. Microsoft's compiler, at the version `tsrs` claims to match                                                       |
| `typescript` (6)             | About 20 scripts and tests parse source code with its JavaScript API, which version 7 does not offer. It is not a typecheck gate        |
| `typescript` (7) in desktop  | Writes and checks the desktop app's JavaScript                                                                                  |

**To build next: the verifier fails only when the two compilers disagree about the code.** Today it is advisory and skips pull requests, and the `typescript-toolchain` spec says so. The change updates that spec with it. It will run on main, nightly, and on pull requests that change a compiler, the lockfile or a `tsconfig`. A timeout or a compiler crash is a warning on the run, because it says nothing about our code. Other pull requests do not pay for it.

Astra first wanted it advisory everywhere, because a crash would block unrelated work and the current spec says advisory. Opus wanted every failure to block, because nobody reads an advisory step. Splitting the two kinds of failure answers both.

## Stricter options

| Option                                                                        | Decision                                                                                                                                          |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `noFallthroughCasesInSwitch`                                                  | On. No errors                                                                                                                                     |
| `noImplicitOverride`                                                          | On. 51 missing keywords added                                                                                                                     |
| `noUncheckedSideEffectImports`                                                | Already on by default in version 7                                                                                                                |
| `noImplicitReturns`                                                           | Next, for the root. Some of its 42 errors are in miniature screens, which this work may not edit, so it waits for the miniatures work             |
| `verbatimModuleSyntax`                                                        | Per finished package, as the plan says                                                                                                            |
| `noUncheckedIndexedAccess`                                                    | Tried per finished package, engine first. 3,381 errors in product code                                                                            |
| `noUnusedLocals`, `noUnusedParameters`                                        | Off. Lint owns this                                                                                                                               |
| `erasableSyntaxOnly`                                                          | Off. It bans enums, which `AGENTS.md` asks for                                                                                                    |
| `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`            | Off. Thousands of edits for few likely bugs                                                                                                       |

## Package updates

Each group is its own pull request, apart from code clean-up.

1. Types and `desktop`'s compiler. The root's `@types/node` goes **down** from 24 to 22 and desktop's goes up from 20, so code cannot use Node features that the supported version lacks.
2. Test tools (Playwright, Testing Library, fake-indexeddb).
3. Runtime minor versions in small groups. `zod`, `yjs` and `zustand` touch saved data, so each goes alone.
4. Next, and React with its types, each alone.
5. `oxlint` alone, then `oxfmt` alone. New lint findings and reformatting are reviewed separately.
6. Jest 30 with its types and jsdom, alone.

**Waiting for their own project:** Storybook 11, better-sqlite3 13, three, uuid 14, svg-pathdata 9, esbuild, xmldom 0.9. Each changes rendering, saved data, native builds or bundling.

A changed replay, digest or golden file stops the update and goes to the owner.

## Long files

82 files are over the 400-line lint limit. The rule and its warnings stay. Split a file when feature work or a package step touches it and it has a natural seam, never just to lower the count.
