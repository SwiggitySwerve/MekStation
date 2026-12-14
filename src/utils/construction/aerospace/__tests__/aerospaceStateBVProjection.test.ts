/**
 * Unit and real-fixture parity tests for the single aerospace state->BV
 * projection owner (`aerospaceStateBVProjection.ts`) and its composed
 * record-sheet selector (`useAerospaceRecordSheetUnit.ts`).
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

import fs from 'node:fs';
import path from 'node:path';

import { buildAerospaceUnitObject } from '@/components/customizer/aerospace/buildAerospaceUnitObject';
import {
  AEROSPACE_RECORD_SHEET_FIELDS,
  selectAerospaceRecordSheetUnitInput,
} from '@/components/customizer/aerospace/useAerospaceRecordSheetUnit';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { UnitContract } from '@/types/contracts';
import { AerospaceCockpitType } from '@/types/unit/AerospaceInterfaces';
import { getPilotSkillModifier } from '@/types/validation/BattleValue';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import {
  AEROSPACE_BV_STATE_FIELDS,
  computeAerospaceBVFromState,
  selectAerospaceBVInput,
} from '../aerospaceStateBVProjection';

const AEROSPACE_DATA_DIR = path.join(
  process.cwd(),
  'public/data/units/aerospace',
);

function loadFixture(fileName: string) {
  const raw = JSON.parse(
    fs.readFileSync(path.join(AEROSPACE_DATA_DIR, fileName), 'utf8'),
  );
  const parsed = UnitContract.parse(raw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition: ${fileName}`);
  }
  return {
    raw,
    canonicalBV: calculateUnitBV(raw),
    state: mapAerospaceDefinitionToState(parsed),
  };
}

describe('aerospaceStateBVProjection — single owner for editor BV & record-sheet projection', () => {
  it('composes record-sheet keys as a strict superset of BV keys and drops non-projection fields', () => {
    for (const key of Object.keys(AEROSPACE_BV_STATE_FIELDS)) {
      expect(AEROSPACE_RECORD_SHEET_FIELDS).toHaveProperty(key, true);
    }

    const { state } = loadFixture('Striga S-STR-O Invictus.json');
    const bvSlice = selectAerospaceBVInput(state);
    expect(bvSlice).toHaveProperty('cockpitType', AerospaceCockpitType.SMALL);
    expect(bvSlice).not.toHaveProperty('name');
    expect(bvSlice).not.toHaveProperty('isModified');
    expect(bvSlice).not.toHaveProperty('barRating');

    const sheetSlice = selectAerospaceRecordSheetUnitInput(state);
    expect(sheetSlice).toHaveProperty(
      'cockpitType',
      AerospaceCockpitType.SMALL,
    );
    expect(sheetSlice).toHaveProperty('name', state.name);
    expect(sheetSlice).not.toHaveProperty('isModified');
  });

  it('agrees with canonical calculateUnitBV across all 25 real SMALL and COMMAND_CONSOLE aerospace fixtures', () => {
    const files = fs
      .readdirSync(AEROSPACE_DATA_DIR)
      .filter((f) => f.endsWith('.json') && f !== 'index.json');

    const cockpitFixtures: Array<{
      file: string;
      cockpit: string;
      canonicalBV: number;
      statusBarBV: number;
      recordSheetBV: number | undefined;
    }> = [];

    for (const file of files) {
      const raw = JSON.parse(
        fs.readFileSync(path.join(AEROSPACE_DATA_DIR, file), 'utf8'),
      );
      if (raw.cockpit !== 'SMALL' && raw.cockpit !== 'COMMAND_CONSOLE') {
        continue;
      }
      const parsed = UnitContract.parse(raw);
      if (!isDefinitionForFamily('aerospace', parsed)) continue;
      const state = mapAerospaceDefinitionToState(parsed);
      const canonicalBV = calculateUnitBV(raw);
      const statusBarBV = computeAerospaceBVFromState(state).final;
      const recordSheetBV = buildAerospaceUnitObject(
        selectAerospaceRecordSheetUnitInput(state),
      ).battleValue;
      cockpitFixtures.push({
        file,
        cockpit: raw.cockpit,
        canonicalBV,
        statusBarBV,
        recordSheetBV,
      });
    }

    expect(cockpitFixtures).toHaveLength(25);
    const mismatches = cockpitFixtures.filter(
      (row) =>
        row.statusBarBV !== row.canonicalBV ||
        row.recordSheetBV !== row.canonicalBV,
    );
    expect(mismatches).toEqual([]);
  });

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

  it('propagates live store setCockpitType edits into both base BV and pilot-adjusted BV', () => {
    const { state } = loadFixture('Ahab AHB-443.json');
    const store = createAerospaceStore(state);
    const standardBase = computeAerospaceBVFromState(store.getState()).final;
    expect(standardBase).toBe(1738);

    // Edit live store to SMALL cockpit -> 0.95x applied before pilot factor
    store.getState().setCockpitType(AerospaceCockpitType.SMALL);
    const smallBase = computeAerospaceBVFromState(store.getState()).final;
    expect(smallBase).toBe(1651);
    const smallElite = computeAerospaceBVFromState(store.getState(), {
      gunnery: 3,
      piloting: 4,
    });
    expect(smallElite.pilotMultiplier).toBe(1.32);
    expect(smallElite.final).toBe(Math.round(1651 * 1.32));

    // Edit live store to COMMAND_CONSOLE -> 0.95x applied before pilot factor
    store.getState().setCockpitType(AerospaceCockpitType.COMMAND_CONSOLE);
    const cmdBase = computeAerospaceBVFromState(store.getState()).final;
    expect(cmdBase).toBe(1651);
    const cmdGreen = computeAerospaceBVFromState(store.getState(), {
      gunnery: 5,
      piloting: 6,
    });
    expect(cmdGreen.pilotMultiplier).toBe(0.86);
    expect(cmdGreen.final).toBe(Math.round(1651 * 0.86));

    // Edit live store back to STANDARD -> 1.00x applied before pilot factor
    store.getState().setCockpitType(AerospaceCockpitType.STANDARD);
    expect(computeAerospaceBVFromState(store.getState()).final).toBe(1738);
    expect(
      computeAerospaceBVFromState(store.getState(), {
        gunnery: 3,
        piloting: 4,
      }).final,
    ).toBe(Math.round(1738 * 1.32));
  });
});
