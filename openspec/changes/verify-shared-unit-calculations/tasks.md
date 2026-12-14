## 2.1 Establish expected examples

- [x] Check construction legality, invalid designs, component weight and rounding.
- [x] Check defensive and offensive BV terms, movement modes and edits with equal totals.
- [x] Compare terrain, turns, distance and expenditure.
- [x] Check pilot modifiers, attacks, heat and damage using controlled rolls.

The first run on d5b4184e8 plus the Phase 1 changes executed 429 tests in 15 named suites. It passed 235 and failed 194. These checks establish the expected examples. Corrections belong to 2.2.

## 2.2 Consolidate and verify

- [x] Identify the first differing input in each example. Verify mechanical consolidation separately from behavior changes.
- [x] Correct sourced discrepancies and check every active caller and adjacent controls.
- [x] Measure all available designs by family, compare unchanged saves and report unsupported paths separately.
- [x] Account for every discrepancy, rerun the integrated checks and obtain fresh independent review.

The [original publication checks](../../../docs/audits/2026-12-12-mekstation-direction.md#phase-2-publication-checks) recorded unsupported quantities and four differing verifier settings. The [follow-up](../harden-unit-and-combat-rules/tasks.md) completed the stock measurements. Its [integrated verification](../../../docs/audits/2026-12-12-mekstation-direction.md#integrated-phase-2-verification) explains the two settings that still cause the comparison to exit with code 1.
