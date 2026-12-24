# Script Surface Guide

[`README.md`](./README.md) says what each folder is for. A new script goes in the folder for its purpose.

- Keep executable contracts deterministic and compatible with `../package.json` and `../.github/workflows/`.
- `qc/`: checks of code and product data only, never of whether a document or script name exists; never replace real API/engine proof with synthetic projections or mocks. Flow audits and UX walkthroughs are review evidence only, never merge authority; target one project/flow (`npm run qc:flow`), never all flows unfiltered. Scenario-pack recapture is generator-mined only; never hand-author packs or broaden comparators.
- `next/run-next.mjs`: preserve build memory settings and known-output filtering.
- `next/build-reuse.mjs`: local `npm run build` keeps the finished build when no input changed; hosted jobs always build. A new input outside the folders it reads must be added there. An environment variable counts unless it is listed as withheld from the build.
- `playwright/run-playwright.mjs`: `--prod-evidence` builds and serves the standalone app on port 3600; do not kill unrelated browser sessions or treat production-evidence output as dev output.
- `mm-data/check-assets.mjs` runs in `postinstall` and must remain fast and non-blocking when optional assets are absent; `npm run validate:assets:strict` is the failing gate. Run `npm run fetch:assets` only with explicit intent (prefer `npm run fetch:assets:local` when local archives satisfy it).
- `unit-conversion/`: every converted unit is checked against `public/data/equipment/_schema/` before anything is written; do not bypass the check. Never hand-edit `packages/engine/src/types/contracts/generated/*.zod.ts` — use `npm run schema:gen` and `npm run schema:gen-check`.
- Preserve manifests, baselines, and report schemas; do not commit fresh run output or regenerate reports merely to make a validator green.
- Prefer one focused check (`npm run check:static -- --only "<name>"`) before `npm run verify:qc` or `npm run verify:full`.
