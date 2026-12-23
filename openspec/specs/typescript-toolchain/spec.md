# typescript-toolchain Specification

## Purpose

Define compiler selection for repository type-check gates, isolate the TypeScript 6 compiler API, and preserve valid configurations and desktop JavaScript output during the TypeScript 7 migration.

## Requirements

### Requirement: Type-check gates run the TypeScript 7 compiler

Every type-check gate SHALL run a TypeScript compiler whose major version is 7:

- the root `typecheck` package script;
- the lint-staged pre-commit type check;
- the pull-request workflow `Type Check` job;
- the roadmap main-proof `tsc` step;
- the desktop `type-check` and `build` scripts.

A root gate SHALL invoke the TypeScript 7 entry point by explicit path, or through the root `typecheck` script. It SHALL NOT invoke a bare `tsc`, `npx tsc`, or `node_modules/typescript/bin/tsc`, because in the root package those resolve to the TypeScript 6 compatibility package.

The root `typecheck` script SHALL run `tsrs`, pinned to one exact version, in its default mode. It SHALL NOT use `--fast`, which does not promise the same errors as Microsoft's compiler for every program. Microsoft's TypeScript 7 SHALL stay installed as `typescript7`, at the TypeScript version `tsrs` reports, and a blocking CI check SHALL compare the two compilers' diagnostics.

The comparison SHALL run on pushes to main, on the nightly schedule, and on pull requests that change the root `package.json`, `package-lock.json`, any `tsconfig*.json` or `scripts/qc/tsrs-side-check.mjs`. Other pull requests SHALL NOT run it. It SHALL fail its job when both compilers run properly on a project and their diagnostics differ, when the installed `tsrs` is not the pinned version, or when a compiler is missing or cannot start. A run that times out, crashes or prints unusable output SHALL be retried once; all runs SHALL share one two-minute limit, after which none starts. If a project still could not be compared, the check SHALL emit a warning annotation naming the project and SHALL NOT fail for that project.

A repository test SHALL fail when any of these gates resolves a compiler whose major version is not 7.

The root `typecheck` script SHALL check three projects: the root, scripts and script-test configurations. Every tracked TypeScript file outside `desktop/` and `scripts/miniatures/__tests__/` SHALL belong to at least one of them, and a repository test SHALL fail when one does not.

#### Scenario: Root type check resolves TypeScript 7

- **GIVEN** the root package installs the TypeScript 6 compatibility package under the `typescript` name and TypeScript 7 as `tsrs`
- **WHEN** `npm run typecheck` runs
- **THEN** the compiler that executes SHALL report a 7.x version
- **AND** the pull-request `Type Check` job and the pre-commit type check SHALL run that same script.

#### Scenario: A gate pointed at the compatibility compiler is rejected

- **GIVEN** a change points a root type-check gate at bare `tsc`, `npx tsc`, or `node_modules/typescript/bin/tsc`
- **WHEN** the repository test suite runs
- **THEN** the toolchain guard test SHALL fail and name the offending gate.

#### Scenario: The two TypeScript 7 compilers disagree

- **GIVEN** `tsrs` and Microsoft's compiler report different diagnostics for the same project
- **WHEN** the comparison runs
- **THEN** its summary SHALL report `MISMATCH` and list each differing diagnostic
- **AND** the job SHALL fail, even when another project could not be compared.

#### Scenario: A compiler run fails once

- **GIVEN** a compiler times out, crashes or prints unusable output on its first run
- **WHEN** the retry produces comparable output
- **THEN** the check SHALL compare the retry and report no warning.

#### Scenario: A compiler run keeps failing

- **GIVEN** a compiler times out, crashes or prints unusable output on both runs
- **AND** no project has a mismatch
- **WHEN** the comparison finishes
- **THEN** it SHALL emit a `::warning::` annotation naming the project
- **AND** the job SHALL NOT fail.

#### Scenario: The installed compiler is not the pinned one

- **GIVEN** the installed `tsrs` differs from the version `package.json` pins, or a compiler is missing
- **WHEN** the comparison starts
- **THEN** the job SHALL fail without comparing.

#### Scenario: A pull request that cannot change the compilers

- **GIVEN** a pull request that changes none of the root `package.json`, `package-lock.json`, a `tsconfig*.json` or the comparison script
- **WHEN** PR Checks runs
- **THEN** the comparison SHALL NOT run.

### Requirement: Compiler API consumers are isolated on the TypeScript 6 compatibility package

Until TypeScript 7 ships a supported JavaScript compiler API, the root `typescript` dependency SHALL resolve to the TypeScript 6 compatibility package. Only tools that load the compiler API SHALL use it, and no type-check gate SHALL depend on its diagnostics.

The desktop package SHALL NOT depend on the compiler API, so that its `typescript` dependency can be TypeScript 7 directly.

#### Scenario: Parser-only tooling keeps working

- **GIVEN** the migration is complete
- **WHEN** a repository script that calls `createSourceFile` or the `ts.is*` node guards runs
- **THEN** `require('typescript').version` SHALL report a 6.x version
- **AND** the script SHALL produce the same result it produced before the migration.

#### Scenario: Desktop tests do not load the compiler API

- **GIVEN** the desktop package depends on TypeScript 7
- **WHEN** the desktop Jest suite runs
- **THEN** its transform SHALL NOT require the TypeScript compiler API
- **AND** the desktop `type-check` script SHALL type-check the test sources with the TypeScript 7 compiler.

### Requirement: TypeScript configurations carry no removed or deprecated options

No `tsconfig*.json` file maintained in this repository SHALL use the following options, which TypeScript 6 deprecates and TypeScript 7 removes:

- `target: "es5"`;
- `baseUrl`;
- `moduleResolution: "node"` / `"node10"`.

No such file SHALL set `ignoreDeprecations`.

Path aliases SHALL be expressed as `paths` entries relative to the declaring configuration file.

#### Scenario: Configurations compile on TypeScript 6 without deprecation suppression

- **GIVEN** the root and desktop TypeScript configurations
- **WHEN** they are type-checked with TypeScript 6.0 and no `ignoreDeprecations`
- **THEN** no deprecation diagnostic SHALL be reported.

#### Scenario: The source alias resolves without baseUrl

- **GIVEN** the root configuration maps `@/*` to `./src/*` without `baseUrl`
- **WHEN** application code, Jest suites, Storybook and `tsx` scripts import through `@/`
- **THEN** each import SHALL resolve to the same module it resolved to before the change.

### Requirement: Desktop emit is unchanged by the compiler migration

At migration time, the desktop `build` output compiled by TypeScript 7 SHALL be byte-identical to the previous compiler's output for every emitted `.js` file. Source map and declaration differences are permitted and SHALL be listed in the migration pull request.

#### Scenario: Desktop JavaScript is byte-identical

- **GIVEN** desktop builds produced before and after the compiler change from the same source
- **WHEN** every emitted `.js` file is compared byte for byte
- **THEN** no `.js` file SHALL differ.
