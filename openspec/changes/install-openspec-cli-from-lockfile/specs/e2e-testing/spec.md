## MODIFIED Requirements

### Requirement: Pinned OpenSpec validation entrypoint

The repository SHALL provide `openspec:validate` using
`node tools/openspec/run.mjs 1.5.0 validate --all --strict`. The script SHALL
run the `@fission-ai/openspec` CLI installed from
`tools/openspec/package-lock.json` and SHALL NOT resolve the CLI or its
dependencies from the npm registry at run time. The rules gate, roadmap main
proof, and executable QC catalogs SHALL invoke this script without adding a root
dependency or changing the root lockfile.

#### Scenario: Strict validation uses the approved scoped CLI

- **WHEN** the rules gate, roadmap main proof, or a QC catalog validates all
  OpenSpec items
- **THEN** it SHALL invoke `openspec:validate`
- **AND** the script SHALL run the lockfile-pinned scoped CLI at version 1.5.0

#### Scenario: CI validates without the registry

- **GIVEN** PR static checks restored or installed `tools/openspec` from its
  lockfile
- **WHEN** the strict validation step runs with npm offline
- **THEN** it SHALL validate without fetching any package

#### Scenario: The pinned CLI is not installed

- **WHEN** `tools/openspec/run.mjs` runs without `tools/openspec` installed
- **THEN** it SHALL exit nonzero and print the install command
- **AND** it SHALL NOT fetch the CLI
