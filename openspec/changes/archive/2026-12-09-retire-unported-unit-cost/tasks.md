# Tasks: Retire Unported Unit C-Bill Cost

- [x] Remove unported C-Bill cost from record-sheet preview, extractors, and header schema (omit when absent; never coerce to `0`).
- [x] Remove the dead "Price" column from the Compendium Units table and sort state.
- [x] Delete `CalculationService.calculateCost`, `src/utils/construction/costCalculations.ts`, `calculateArmorCost`, and all 13 `calculateTypeSpecificCost` handler methods.
- [x] Mark the 10 hard-coded campaign unit market prices in `src/lib/campaign/markets/unitMarket.ts` as temporary placeholders.
- [x] Update `docs/overview.md`, `README.md`, and canonical OpenSpec specifications.
- [x] Verify with guarded typecheck, lint, format check, OpenSpec validators, unit tests, and production E2E tests.
