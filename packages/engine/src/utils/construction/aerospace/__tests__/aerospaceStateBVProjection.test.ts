/**
 * Unit and real-fixture parity tests for the single aerospace state->BV
 * projection owner (`aerospaceStateBVProjection.ts`). The record-sheet
 * selector and live-store cases are in
 * `useAerospaceRecordSheetUnit.aerospaceStateBVProjection.test.ts`.
 *
 * Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/units/Aero.java:106-109`:
 *   cockpit constants (`STANDARD`, `SMALL`, `COMMAND_CONSOLE`, `PRIMITIVE`).
 * - `megamek/src/megamek/common/battleValue/AeroBVCalculator.java:162-181`:
 *   `0.95` cockpit modifier for `COCKPIT_SMALL` and `COCKPIT_COMMAND_CONSOLE`
 *   applied to `baseBV = defensiveValue + offensiveValue` (`BVCalculator.java:1159-1166`).
 * - `megamek/src/megamek/common/battleValue/BVCalculator.java:161-168,1252-1284`:
 *   rounds `baseBV` to integer before multiplying by `pilotFactor` and rounding.
 */

import { AerospaceCockpitType } from '@/types/unit/AerospaceInterfaces';
import { getPilotSkillModifier } from '@/types/validation/BattleValue';
import { loadFixture } from '@/utils/construction/aerospace/__tests__/aerospaceStateBVProjection.test-helpers';

import { computeAerospaceBVFromState } from '../aerospaceStateBVProjection';

describe('aerospaceStateBVProjection — single owner for editor BV & record-sheet projection', () => {
  it.each([
    [
      'SMALL cockpit fixture (Striga S-STR-O Invictus)',
      'Striga S-STR-O Invictus.json',
      AerospaceCockpitType.SMALL,
      2586,
      2722,
    ],
    [
      'COMMAND_CONSOLE fixture (Hellcat II HCT-213BC (Herman))',
      'Hellcat II HCT-213BC (Herman).json',
      AerospaceCockpitType.COMMAND_CONSOLE,
      1067,
      1123,
    ],
  ] as const)(
    'applies 0.95x cockpit modifier before pilot skill factor for %s',
    (_label, fileName, expectedCockpit, expectedBaseBV, expectedStandardBV) => {
      const { state } = loadFixture(fileName);
      expect(state.cockpitType).toBe(expectedCockpit);

      // Baseline G4/P5 (1.00x)
      const baseline = computeAerospaceBVFromState(state);
      expect(baseline.final).toBe(expectedBaseBV);
      expect(baseline.pilotMultiplier).toBe(1);

      // Verify cockpit 0.95x applied to baseBV BEFORE pilot factor (BVCalculator.java:1253-1282)
      for (const [gunnery, piloting] of [
        [2, 3],
        [3, 4],
        [4, 5],
        [5, 6],
      ] as const) {
        const pilotFactor = getPilotSkillModifier(gunnery, piloting);
        const adjusted = computeAerospaceBVFromState(state, {
          gunnery,
          piloting,
        });
        expect(adjusted.pilotMultiplier).toBe(pilotFactor);
        expect(adjusted.final).toBe(Math.round(expectedBaseBV * pilotFactor));
        expect(adjusted.final).not.toBe(
          Math.round(expectedStandardBV * pilotFactor),
        );
      }
    },
  );
});
