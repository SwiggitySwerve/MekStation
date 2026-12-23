# Script Surface Guide

- Keep executable contracts deterministic and compatible with `../package.json` and `../.github/workflows/`.
- `qc/`: domain-backed release proof only; never replace real API/engine proof with synthetic projections or mocks. Flow audits and UX walkthroughs are review evidence only, never merge authority; target one project/flow (`npm run qc:flow`), never all flows unfiltered. Scenario-pack recapture is generator-mined only; never hand-author packs or broaden comparators.
- `next/run-next.mjs`: preserve build memory settings and known-output filtering.
- `playwright/run-playwright.mjs`: `--prod-evidence` builds and serves the standalone app on port 3600; do not kill unrelated browser sessions or treat production-evidence output as dev output.
- `maintenance/scan-maintenance.mjs`: update maintenance baselines only with audit evidence.
- `mm-data/check-assets.mjs` runs in `postinstall` and must remain fast and non-blocking when optional assets are absent; `npm run validate:assets:strict` is the failing gate. Run `npm run fetch:assets` only with explicit intent (prefer `npm run fetch:assets:local` when local archives satisfy it).
- `unit-conversion/`: every converted unit is checked against `public/data/equipment/_schema/` before anything is written; do not bypass the check. Never hand-edit `src/types/contracts/generated/*.zod.ts` — use `npm run schema:gen` and `npm run schema:gen-check`.
- `monitor-file-sizes.sh` still searches a removed `mekstation-app/` tree; do not use it as modularity evidence.
- Preserve manifests, baselines, and report schemas; do not commit fresh run output or regenerate reports merely to make a validator green.
- Prefer focused validators (`npm run qc:validate`, `scripts/qc/* --validate`, `npm run maintain:scan:gate`) before `npm run verify:qc` or `npm run verify:full`.
