# D3 Settings Acceptance Amendments

This note records explicit post-ruling amendments applied on top of the
preserved 2026-11-09 D3 historical acceptance receipt.

## Preserved Historical Receipt

- File: `scripts/unit-parity/unit-construction-settings-acceptance.json` (immutable, 157 cells, ruling date `2026-11-09`)
- Exact SHA-256: `9bd6674a8cf52afaf4cf030991ec265ad32324f23ca49ba70e68725a31711d1e`
- Historical derivation check (`scripts/unit-parity/derive-construction-settings-acceptance.mjs --check`) remains unchanged and verifies the exact 157-cell historical receipt.
- Reference identity bound to both historical receipt and amendments:
  - `megamekCommit`: `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`config/reference-policy/derivation.json` `goalPins.megamek`)
  - `verifierConfigSha256`: `6da4950889506c309776d933b4af757e582f97a6accd5f2095596d2f3cf76533`

## Amendment `D3-amend-2026-12-13` (2026-12-13)

- **Decision:** `"Require all three year checks and preserve the original record"`
- **Record:** `scripts/unit-parity/unit-construction-settings-acceptance-amendments.json`
- **Resolver:** `scripts/unit-parity/unit-construction-settings-acceptance.ts` (`resolveD3Acceptance`, `D3_ACCEPTANCE`)
- **Action:** `revoke-inapplicable-exclusion` (revocation only; amendments can never add exclusions or waive settings)
- **Revoked cells promoted to mandatory measured comparisons (3):**
  1. `aerospace/TestSmallCraft` `gameYear` — `TestSmallCraft.java:579 -> TestEntity.java:1251,1612-1622`
  2. `capital/TestAdvancedAerospace` `gameYear` — `TestAdvancedAerospace.java:680 -> TestEntity.java:1251,1612-1622`
  3. `capital/TestSmallCraft` `gameYear` — `TestSmallCraft.java:579 -> TestEntity.java:1251,1612-1622`
- **Effective counts after amendment:** 157 historical − 3 revoked = **154** effective `accepted-inapplicable` cells.

## Pinned MegaMek Evidence (`48fcb2f64a1b3f2d575707ce5653dad64927b587`)

- `TestEntity.java:90,301-314`: `private int gameYear = -1;` (`getGameYear` / `setGameYear`).
- `TestEntity.java:1248-1253`: `hasIllegalTechLevels` early-return gate calls `isIntroducedByValidationYear(getEntity().getEarliestTechDate(), 0)` (hardcoded margin `0`, not `getIntroYearMargin`).
- `TestEntity.java:1612-1622`: `getIntroYearValidationYears()` / `isIntroducedByValidationYear(introDate, margin)` reads `gameYear > 0 ? gameYear : getEntity().getTechLevelYear()` and checks `originalBuildYear` via `anyMatch`.
- `TestSmallCraft.java:579` and `TestAdvancedAerospace.java:680`: `correctEntity` calls `hasIllegalTechLevels(buff, ammoTechLvl)` while never calling `showIncorrectIntroYear()` or `hasIncorrectIntroYear()`.
- `TestInfantry.java:176-265`: `correctEntity` never calls `hasIllegalTechLevels()`, `hasIncorrectIntroYear()`, or `getGameYear()`.

## Fail-Closed Guarantees & Non-Waiver Boundaries

- Modifying `scripts/unit-parity/unit-construction-settings-acceptance.json` fails `resolveD3Acceptance` immediately on SHA-256 verification.
- Reference identity mismatch (`megamekCommit` or `verifierConfigSha256`) still excludes zero cells (all 154 inapplicable cells become failing `inapplicable-candidate` entries).
- Each of the 3 amended spacecraft `gameYear` cells fails closed when:
  - **Missing local observation:** `status: 'missing-local'`, `settings-missing-local: <cell> gameYear`.
  - **Wrong local or reference value:** `status: 'different'`, `settings-different: <cell> gameYear`.
  - **Classified as inapplicable (consumer removed or gated off):** `status: 'inapplicable-candidate'` (never `accepted-inapplicable`), `settings-inapplicable-candidate: <cell> gameYear`, and `amended-mandatory-inapplicable-drift: <cell> gameYear`.
- Unapproved changes to any remaining accepted-inapplicable consumer (including `infantry/TestInfantry gameYear` and `showIncorrectIntroYear` / `getIntroYearMargin` on `TestSmallCraft` or `TestAdvancedAerospace`) still fail closed with `accepted-inapplicable-consumer-drift`.
- Unrelated open gaps — including `aerospace/TestSupportVehicle getWeightCeilingArmor` and `battlemechs/TestMek getWeightCeilingGyro` — remain unwaived `missing-local` findings.
