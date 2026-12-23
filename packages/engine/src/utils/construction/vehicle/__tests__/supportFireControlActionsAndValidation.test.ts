/**
 * Support vehicle `baseChassisFireConWeight` editor integration tests:
 * 1. Combat BLK guard (`importBLKDefinition.vehicles.ts`)
 * 2. Store actions (`setBaseChassisFireConWeight`, `setIsOmni(false)` clearing,
 *    explicit zero vs omission, invalid input rejection, combat no-op)
 * 3. Shared type consolidation (`IVehicleAllowanceSourceContext`)
 * 4. Omni support fire-control capacity validation (`VAL-VEHICLE-FIRE-CONTROL`)
 *    sharing the single owner (`evaluateSupportFireControlAllowance`) between
 *    `mountedWeight.ts` and `vehicleValidation.ts`.
 *
 * Item 2 and the live-edit case of item 4 drive a real vehicle store, in
 * `src/stores/__tests__/useVehicleStore.supportFireControlActionsAndValidation.test.ts`.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`) and `mm-data`
 * (`50f7efef0c9f775b0258f8283525ed4f906e1985`):
 * - `Entity.java:344,17897-17908`: default `0.0`, getter/setter.
 * - `BLKTankFile.java:240-255`, `BLKVTOLFile.java:175-196`: never load `baseChassisFireConWeight`.
 * - `BLKSupportTankFile.java:186-188`, `BLKSupportVTOLFile.java:193-195`,
 *   `BLKLargeSupportTankFile.java:192-194`: load `baseChassisFireConWeight`.
 * - `BLKFile.java:1285-1287`: writes `baseChassisFireConWeight` for `isSupportVehicle() && isOmni()`.
 * - `MiscType.java:706-724`: fire-control mass override vs 5%/10% fallback (excluding AMS / non-support infantry).
 * - `TestSupportVehicle.java:1144-1161`: Omni support with Basic or Advanced Fire Control checks
 *   `weaponWeight / 10.0 > baseChassisFireConWeight` across all `getWeaponList()` mounts.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import type { IEquipmentItem } from '@/types/equipment';
import type { IVehicleAllowanceSourceContext } from '@/types/unit/VehicleInterfaces';

import {
  mapVehicleTurretContext,
  serializeVehicleTurretContext,
} from '@/services/conversion/vehicleTurretContext';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import {
  makeSupportValidationInput,
  readCanonicalVehicle,
  resolveCatalog,
} from '@/utils/construction/vehicle/__tests__/supportFireControlActionsAndValidation.test-helpers';
import smallSupportSources from '@/utils/construction/vehicle/__tests__/supportSmallVehicle.pinned.json';
import {
  computeVehicleMountedWeightFigures,
  evaluateSupportFireControlAllowance,
  getSupportFireControlFactsFromMounts,
} from '@/utils/construction/vehicle/mountedWeight';
import { validateVehicleConstruction } from '@/utils/construction/vehicle/vehicleValidation';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

function findPinnedSmallSupport(suffix: string) {
  const row = smallSupportSources.find((entry) => entry.path.endsWith(suffix));
  if (!row) throw new Error(`Missing pinned small support fixture: ${suffix}`);
  return row;
}

function makeItem(
  id: string,
  weight: number,
  category: EquipmentCategory = EquipmentCategory.ENERGY_WEAPON,
  heat = 0,
): IEquipmentItem {
  return {
    id,
    name: id,
    category,
    weight,
    heat,
    criticalSlots: 1,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    introductionYear: 3025,
    costCBills: 1000,
    battleValue: 1,
  };
}

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

describe('Handoff 1: importBLKDefinition combat guard for <baseChassisFireConWeight>', () => {
  it('ignores stray <baseChassisFireConWeight> tags on combat Tank and combat VTOL BLKs', async () => {
    const combatTankBlk = [
      '<BlockVersion>\n1\n</BlockVersion>',
      '<Version>\nMAM0\n</Version>',
      '<UnitType>\nTank\n</UnitType>',
      '<Name>\nStray FireCon Tank\n</Name>',
      '<Model>\nPrime\n</Model>',
      '<year>\n3060\n</year>',
      '<type>\nIS Level 2\n</type>',
      '<motion_type>\nTracked\n</motion_type>',
      '<Tonnage>\n50\n</Tonnage>',
      '<cruiseMP>\n4\n</cruiseMP>',
      '<engine_type>\n0\n</engine_type>',
      '<armor_type>\n0\n</armor_type>',
      '<armor>\n20\n16\n16\n12\n</armor>',
      '<omni>\n1\n</omni>',
      '<baseChassisFireConWeight>\n2.5\n</baseChassisFireConWeight>',
    ].join('\n');

    const combatVtolBlk = [
      '<BlockVersion>\n1\n</BlockVersion>',
      '<Version>\nMAM0\n</Version>',
      '<UnitType>\nVTOL\n</UnitType>',
      '<Name>\nStray FireCon VTOL\n</Name>',
      '<Model>\nPrime\n</Model>',
      '<year>\n3060\n</year>',
      '<type>\nIS Level 2\n</type>',
      '<motion_type>\nVTOL\n</motion_type>',
      '<Tonnage>\n30\n</Tonnage>',
      '<cruiseMP>\n8\n</cruiseMP>',
      '<engine_type>\n0\n</engine_type>',
      '<armor_type>\n0\n</armor_type>',
      '<armor>\n16\n12\n12\n10\n2\n</armor>',
      '<omni>\n1\n</omni>',
      '<baseChassisFireConWeight>\n-9.9\n</baseChassisFireConWeight>',
    ].join('\n');

    const tankImported = await importBLKDefinition(combatTankBlk);
    expect(tankImported.success).toBe(true);
    if (!tankImported.success) throw new Error('Expected tank import success');
    expect(
      Object.hasOwn(tankImported.data.definition, 'baseChassisFireConWeight'),
    ).toBe(false);
    expect(
      tankImported.data.definition.baseChassisFireConWeight,
    ).toBeUndefined();

    // Combat VTOL ignores stray tag completely (BLKTankFile/BLKVTOLFile never read it).
    const vtolImported = await importBLKDefinition(combatVtolBlk);
    expect(vtolImported.success).toBe(true);
    if (!vtolImported.success) throw new Error('Expected VTOL import success');
    expect(
      Object.hasOwn(vtolImported.data.definition, 'baseChassisFireConWeight'),
    ).toBe(false);
    expect(
      vtolImported.data.definition.baseChassisFireConWeight,
    ).toBeUndefined();
  });

  it('still projects support vehicle <baseChassisFireConWeight> with precision and fails closed on invalid values', async () => {
    const boreasBlk = findPinnedSmallSupport(
      'Boreas Cavalry Hovercraft A.blk',
    ).content;
    const valid = await importBLKDefinition(boreasBlk);
    expect(valid.success).toBe(true);
    if (!valid.success) throw new Error('Expected support import success');
    expect(valid.data.definition.baseChassisFireConWeight).toBe(0.01);

    const bad = await importBLKDefinition(
      boreasBlk.replace(
        /<baseChassisFireConWeight>[\s\S]*?<\/baseChassisFireConWeight>/i,
        '<baseChassisFireConWeight>\n-0.01\n</baseChassisFireConWeight>',
      ),
    );
    expect(bad.success).toBe(false);
  });
});

describe('Handoff 3: consolidated IVehicleAllowanceSourceContext owner', () => {
  it('shares IVehicleAllowanceSourceContext from VehicleInterfaces across turret context helpers', () => {
    const allowanceContext: IVehicleAllowanceSourceContext = {
      isOmni: true,
      baseChassisTurretWeight: 1,
      baseChassisSecondaryTurretWeight: 0.5,
      baseChassisSponsonPintleWeight: 0.25,
      baseChassisFireConWeight: 0.01,
    };
    const mapped = mapVehicleTurretContext(
      allowanceContext.isOmni,
      false,
      (tag) =>
        tag === 'baseChassisFireConWeight'
          ? allowanceContext.baseChassisFireConWeight
          : tag === 'baseChassisTurretWeight'
            ? allowanceContext.baseChassisTurretWeight
            : tag === 'baseChassisTurret2Weight'
              ? allowanceContext.baseChassisSecondaryTurretWeight
              : allowanceContext.baseChassisSponsonPintleWeight,
      true,
    );
    expect(mapped).toEqual(allowanceContext);
    expect(serializeVehicleTurretContext(mapped, true)).toMatchObject({
      isOmni: true,
      baseChassisTurretWeight: 1,
      baseChassisTurret2Weight: 0.5,
      baseChassisSponsonPintleWeight: 0.25,
      baseChassisFireConWeight: 0.01,
    });
  });
});

describe('Handoff 4: VAL-VEHICLE-FIRE-CONTROL shared with mountedWeight owner (TestSupportVehicle.java:1144-1161)', () => {
  it('enforces exact /10.0 limit for Basic & Advanced Fire Control, all weapons, sub-cent precision, and IEEE-754 boundary', () => {
    // Sub-hundredth overload (+0.0001 t over 0.01 t) must fail; exact boundary passes.
    expect(
      evaluateSupportFireControlAllowance({
        isSupportVehicle: true,
        isOmni: true,
        hasFireControl: true,
        weaponWeight: 0.1,
        baseChassisFireConWeight: 0.01,
      }),
    ).toEqual({ overloaded: false, issues: [] });
    expect(
      evaluateSupportFireControlAllowance({
        isSupportVehicle: true,
        isOmni: true,
        hasFireControl: true,
        weaponWeight: 0.101,
        baseChassisFireConWeight: 0.01,
      }),
    ).toEqual({ overloaded: true, issues: [] });

    // IEEE-754 sum noise (0.1 + 0.2 = 0.30000000000000004) at exact 0.03 t boundary does not falsely overload.
    expect(
      evaluateSupportFireControlAllowance({
        isSupportVehicle: true,
        isOmni: true,
        hasFireControl: true,
        weaponWeight: 0.1 + 0.2,
        baseChassisFireConWeight: 0.03,
      }),
    ).toEqual({ overloaded: false, issues: [] });

    // TestSupportVehicle.java:1156-1158: Basic Fire Control ALSO checks weaponWeight / 10.0,
    // and TestSupportVehicle.java:1146-1153 sums ALL mounted weapons including AMS.
    const basicFc = makeItem(
      'basic-fire-control',
      0,
      EquipmentCategory.MISC_EQUIPMENT,
    );
    const largeLaser = makeItem(
      'large-laser',
      5,
      EquipmentCategory.ENERGY_WEAPON,
      8,
    );
    const ams = makeItem('ams', 0.5, EquipmentCategory.BALLISTIC_WEAPON, 1);
    const byId = new Map(
      [basicFc, largeLaser, ams].map((item) => [item.id, item]),
    );
    const resolve = (id: string) => byId.get(id);

    const basicFcState = {
      ...createDefaultVehicleState({
        name: 'Omni Basic FC',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        unitType: UnitType.SUPPORT_VEHICLE,
        isOmni: true,
        baseChassisFireConWeight: 0.5,
      }),
      equipment: [
        {
          id: 'fc-1',
          equipmentId: 'basic-fire-control',
          name: 'Basic Fire Control',
          location: VehicleLocation.BODY,
          isRearMounted: false,
          isTurretMounted: false,
          isSponsonMounted: false,
        },
        {
          id: 'w-1',
          equipmentId: 'large-laser',
          name: 'Large Laser',
          location: VehicleLocation.FRONT,
          isRearMounted: false,
          isTurretMounted: false,
          isSponsonMounted: false,
        },
      ],
    };

    // 5 t Large Laser -> 5 / 10 = 0.5 <= 0.5 (valid); lowering to 0.45 fails even for Basic Fire Control!
    const atLimit = computeVehicleMountedWeightFigures(basicFcState, resolve);
    expect(atLimit.fireControlAllowanceOverloaded).toBe(false);
    const underLimit = computeVehicleMountedWeightFigures(
      { ...basicFcState, baseChassisFireConWeight: 0.45 },
      resolve,
    );
    expect(underLimit.fireControlAllowanceOverloaded).toBe(true);

    // Adding 0.5 t AMS raises weaponWeight to 5.5 -> 5.5 / 10 = 0.55 > 0.5 (TestSupportVehicle.java:1146-1153).
    const withAms = computeVehicleMountedWeightFigures(
      {
        ...basicFcState,
        equipment: [
          ...basicFcState.equipment,
          {
            id: 'ams-1',
            equipmentId: 'ams',
            name: 'Anti-Missile System',
            location: VehicleLocation.FRONT,
            isRearMounted: false,
            isTurretMounted: false,
            isSponsonMounted: false,
          },
        ],
      },
      resolve,
    );
    const withAmsFacts = getSupportFireControlFactsFromMounts(withAms.mounts);
    expect(withAmsFacts.weaponWeight).toBeCloseTo(5.5, 9);
    expect(withAms.fireControlAllowanceOverloaded).toBe(true);

    // Precomputed fireControlAllowanceOverloaded also reports through validateVehicleConstruction.
    const precomputedValidation = validateVehicleConstruction(
      makeSupportValidationInput({
        isOmni: true,
        baseChassisFireConWeight: 0.5,
        fireControlAllowanceOverloaded: withAms.fireControlAllowanceOverloaded,
      }),
    );
    expect(
      precomputedValidation.errors.filter(
        (e) => e.ruleId === 'VAL-VEHICLE-FIRE-CONTROL',
      ),
    ).toHaveLength(1);
  });

  it('excludes non-fire-control Omni SV and combat vehicles, and fails closed on invalid or unresolved facts', () => {
    // Omni SV without fire control (e.g. Hesiod Cargo, baseChassisFireConWeight: 0) passes.
    const hesiod = mapToVehicleState(
      readCanonicalVehicle('Hesiod Utility Vehicle Prime (Cargo).json'),
    );
    const hesiodFigures = computeVehicleMountedWeightFigures(
      hesiod,
      resolveCatalog,
    );
    const hesiodFacts = getSupportFireControlFactsFromMounts(
      hesiodFigures.mounts,
    );
    expect(hesiodFacts.hasFireControl).toBe(false);
    expect(hesiodFigures.fireControlAllowanceOverloaded).toBe(false);
    expect(
      validateVehicleConstruction(
        makeSupportValidationInput({
          isOmni: true,
          baseChassisFireConWeight: 0,
          hasFireControl: false,
          weaponWeight: 10,
        }),
      ).errors.filter((e) => e.ruleId === 'VAL-VEHICLE-FIRE-CONTROL'),
    ).toEqual([]);

    // Zero weapons with 0 fire-control allowance is valid (0 / 10 > 0 is false).
    expect(
      validateVehicleConstruction(
        makeSupportValidationInput({
          isOmni: true,
          baseChassisFireConWeight: 0,
          hasFireControl: true,
          weaponWeight: 0,
        }),
      ).errors.filter((e) => e.ruleId === 'VAL-VEHICLE-FIRE-CONTROL'),
    ).toEqual([]);

    // Combat vehicles ignore fire-control allowance validation even if stray fields are passed.
    expect(
      validateVehicleConstruction(
        makeSupportValidationInput({
          unitType: UnitType.VEHICLE,
          engineType: EngineType.STANDARD,
          isOmni: true,
          baseChassisFireConWeight: Number.NaN,
          hasFireControl: true,
          weaponWeight: 20,
        }),
      ),
    ).toMatchObject({ isValid: true, isComplete: true, errors: [] });

    // Invalid baseChassisFireConWeight fails closed on support vehicles (even non-Omni / no fire control).
    for (const bad of [-0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const invalidRes = validateVehicleConstruction(
        makeSupportValidationInput({
          isOmni: false,
          baseChassisFireConWeight: bad,
        }),
      );
      expect(invalidRes.isComplete).toBe(false);
      expect(invalidRes.isValid).toBe(false);
      expect(
        invalidRes.errors.filter(
          (e) => e.ruleId === 'VAL-VEHICLE-FIRE-CONTROL',
        ),
      ).toHaveLength(1);
    }

    // Unresolved equipment keeps validation incomplete without fabricating an overload error.
    for (const unresolved of [
      { hasFireControl: null, weaponWeight: 1 },
      { hasFireControl: true, weaponWeight: null },
      { fireControlAllowanceOverloaded: null },
    ]) {
      const pending = validateVehicleConstruction(
        makeSupportValidationInput({
          isOmni: true,
          baseChassisFireConWeight: 0.5,
          ...unresolved,
        }),
      );
      expect(pending.isComplete).toBe(false);
      expect(pending.isValid).toBe(false);
      expect(
        pending.errors.filter((e) => e.ruleId === 'VAL-VEHICLE-FIRE-CONTROL'),
      ).toEqual([]);
    }
  });
});
