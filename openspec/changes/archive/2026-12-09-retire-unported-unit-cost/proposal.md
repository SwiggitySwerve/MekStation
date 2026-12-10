# Proposal: Retire Unported Unit C-Bill Cost

## Intent

Retire the unported unit C-Bill cost calculators, dead per-family handler copies,
record-sheet cost projection, and empty compendium Price column so MekStation
never emits inaccurate unit costs (BattleMechs computed ~4x below MegaMek;
all other unit families were unported placeholders or absent).

Settled by program decision D-g15 (2026-12-09): retire the unported cost now;
port MegaMek's unit cost calculators (starting with BattleMechs and vehicles)
as a separate Phase 4 work item.

## Scope

- Remove `CalculationService.calculateCost`, `src/utils/construction/costCalculations.ts`,
  `calculateArmorCost`, and all 13 dead `calculateTypeSpecificCost` methods on unit handlers.
- Stop projecting C-Bill cost into BattleMech record-sheet previews (`recordSheetPreview.logic.ts`,
  `PreviewTab.builders.ts`) and stop coercing absent cost to `0` on record-sheet headers
  (`dataExtractors.ts`, `dataExtractors.capital.ts`, `RecordSheetTypes.ts`, `RecordSheetSchemas.ts`).
- Remove the always-empty "Price" column from the Compendium Units table (`UnitsTable.tsx`,
  `units.helpers.ts`).
- Update `docs/overview.md`, `README.md`, and canonical OpenSpec specs (`construction-services`,
  `vehicle-unit-system`, `battle-armor-unit-system`, `infantry-unit-system`,
  `protomech-unit-system`, `aerospace-unit-system`, `compendium-browser`) to state that unit
  C-Bill cost is not computed until the MegaMek cost calculators are ported.
- Mark the 10 hard-coded campaign market prices in `src/lib/campaign/markets/unitMarket.ts`
  as temporary placeholders without breaking campaign flows.

## Non-goals

- Porting MegaMek's `common/cost/*CostCalculator.java` classes (scheduled separately before Phase 4).
- Removing official MegaMek equipment catalog `costCBills` values (`public/data/equipment/official/`).
- Modifying campaign finance, ledger, salary, maintenance, or market transaction flows.
