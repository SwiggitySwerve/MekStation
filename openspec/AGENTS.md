# OpenSpec

- `specs/<capability>/spec.md` is the canonical live capability set; `changes/<kebab-name>/` holds active deltas; `changes/archive/YYYY-MM-DD-<name>/` is dated historical evidence excluded from live terminology scope. `planning/` holds roadmaps, not apply-ready packages. Preserve `.sessions/`.
- Reconcile both ledger metadata and non-archive `changes/` directories before reporting active state. Dated audit reports are snapshots, not live authority.
- Keep capability and change names kebab-case; create new work with `openspec new change "<name>"` and preserve the generated package shape.
- New changes write only their own `changes/<name>/.ledger.json` (never append to legacy `active-change-ledger.json`): an object with `name` matching the directory, nonblank `status` and `reason`, and `lastReviewed` as a real `YYYY-MM-DD` date (`../scripts/qc/openspec-active-change-ledger.mjs` owns the format rules).
- During compatibility reads, identical entries across formats count once; conflicting metadata, duplicate legacy names, malformed metadata, and legacy entries for archived/missing changes fail. Keep dual-format entries identical or deliberately remove the legacy row; on archive, remove any legacy row (the colocated `.ledger.json` moves with the package and is excluded from active discovery). Preserve dated evidence references.
- Synchronize canonical specs after implementation lands; archive or check off tasks only with recorded runtime evidence. Do not create a second archive tree, hand-edit validation output, or bypass strict checks. Update `TERMINOLOGY_GLOSSARY.md` deliberately when terminology changes.

## Commands

- Pinned CLI (install once with `npm ci --prefix tools/openspec`):
  - `node tools/openspec/run.mjs 1.5.0 list --json`
  - `node tools/openspec/run.mjs 1.5.0 validate <name> --strict`
  - `npm run openspec:validate`
- Strict gates: `npm.cmd run spec:purpose:validate:strict`, `npm.cmd run terminology:validate:strict`, `npm.cmd run qc:openspec-ci:validate`.
