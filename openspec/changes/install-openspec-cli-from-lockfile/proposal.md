# Install the OpenSpec CLI from a lockfile

## Why

`openspec:validate`, the strict-modal regression test and the combat suite ran
`npx --yes @fission-ai/openspec@<version>`. npx resolves the CLI's transitive
dependencies from the npm registry on every run. On 2026-12-10 at 10:55Z
`@posthog/core` 1.72.2 was published as latest and its tarball returned 404,
which turned PR #3542's Static Checks red (run 48529650026). Any publish race
can do the same to every pull request at once.

## What Changes

- Add `tools/openspec/package.json` and `package-lock.json`, pinning
  `@fission-ai/openspec` 1.5.0 and 1.14.0 (the combat suite's version) and all
  their dependencies. The root manifest, root lockfile and shared
  `node_modules` stay unchanged.
- Add `tools/openspec/run.mjs <version> <args>`, which runs the installed CLI
  with node and fails with the install command when it is missing.
- PR static checks and the combat suite shard restore `tools/openspec` from a
  cache keyed on its lockfile, run `npm ci --prefix tools/openspec` only on a
  miss, and run the strict validation steps with npm offline.
- Repoint `openspec:validate`, its exact-string contracts, the strict-modal
  test and `scripts/validate-combat-suite.mjs` to the script.

## Impact

Affected capability: `e2e-testing`. No gameplay, schema, persistence or catalog
changes. Validation results are unchanged: same CLI versions, same arguments.
