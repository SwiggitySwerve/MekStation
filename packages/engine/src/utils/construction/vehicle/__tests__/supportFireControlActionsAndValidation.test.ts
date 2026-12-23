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

import { exportVehicleUnit } from '@/services/conversion/BlkExportVehicle';
import {
  mapVehicleTurretContext,
  serializeVehicleTurretContext,
} from '@/services/conversion/vehicleTurretContext';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { clearAllVehicleStores } from '@/stores/vehicleStoreRegistry';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { Era } from '@/types/temporal/Era';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { pickPersistedVehicleState } from '@/unit-editor/unitDraftPersistence';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import smallSupportSources from '@/utils/construction/vehicle/__tests__/supportSmallVehicle.pinned.json';
import {
  computeVehicleMountedWeightFigures,
  evaluateSupportFireControlAllowance,
  getSupportFireControlFactsFromMounts,
} from '@/utils/construction/vehicle/mountedWeight';
import { VehicleStructureType } from '@/utils/construction/vehicle/structure';
import {
  VEHICLE_VALIDATION_RULE_IDS,
  validateVehicleConstruction,
  type VehicleValidationInput,
} from '@/utils/construction/vehicle/vehicleValidation';
import { computeVehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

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

function readCanonicalVehicle(fileName: string): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', fileName),
      'utf8',
    ),
  ) as Record<string, unknown>;
}

function resolveCatalog(id: string, isAmmo?: boolean) {
  return getEquipmentLookupService().getMountedById(id, isAmmo === true);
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

function makeSupportValidationInput(
  overrides: Partial<VehicleValidationInput> = {},
): VehicleValidationInput {
  return {
    unitType: UnitType.SUPPORT_VEHICLE,
    tonnage: 50,
    motionType: GroundMotionType.TRACKED,
    engineType: EngineType.ICE,
    engineTechRating: 3,
    cruiseMP: 4,
    turretType: TurretType.NONE,
    turretEquipmentWeight: 0,
    turretStructureWeight: 0,
    secondaryTurretType: TurretType.NONE,
    secondaryTurretEquipmentWeight: 0,
    secondaryTurretStructureWeight: 0,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: { Front: 4, Left: 4, Right: 4, Rear: 4 },
    energyWeaponWeight: 0,
    powerAmpWeight: 0,
    structureType: VehicleStructureType.STANDARD,
    totalWeight: 20,
    ...overrides,
  };
}

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

afterEach(() => {
  clearAllVehicleStores(true);
  localStorage.clear();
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

describe('Handoff 2: vehicle store setBaseChassisFireConWeight and setIsOmni clearing', () => {
  it('sets exact precision, distinguishes explicit zero from omission, rejects invalid inputs, and ignores combat vehicles', () => {
    const boreasState = mapToVehicleState(
      readCanonicalVehicle('Boreas Cavalry Hovercraft A.json'),
    );
    const store = createVehicleStore({ ...boreasState, isModified: false });
    const baseExact = computeVehicleWeightBreakdown(
      store.getState(),
      resolveCatalog,
    ).exact!;

    // Exact fractional precision updates mounted weight cleanly.
    store.getState().setBaseChassisFireConWeight(0.025);
    expect(store.getState().baseChassisFireConWeight).toBe(0.025);
    expect(store.getState().isModified).toBe(true);
    const updatedExact = computeVehicleWeightBreakdown(
      store.getState(),
      resolveCatalog,
    ).exact!;
    expect(updatedExact - baseExact).toBeCloseTo(0.015, 9);

    // Invalid inputs are rejected without mutating existing value or marking modified.
    store.setState({ isModified: false });
    for (const invalid of [
      -0.001,
      -5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      store.getState().setBaseChassisFireConWeight(invalid);
      expect(store.getState().baseChassisFireConWeight).toBe(0.025);
      expect(store.getState().isModified).toBe(false);
    }

    // Explicit zero (including -0 normalized to +0) stays distinct from omission across seams.
    store.getState().setBaseChassisFireConWeight(-0);
    expect(Object.is(store.getState().baseChassisFireConWeight, 0)).toBe(true);
    expect(store.getState().isModified).toBe(true);
    expect(
      Object.hasOwn(
        pickPersistedVehicleState(store.getState()),
        'baseChassisFireConWeight',
      ),
    ).toBe(true);
    expect(
      pickPersistedVehicleState(store.getState()).baseChassisFireConWeight,
    ).toBe(0);
    const savedZero = serializeCustomVehicleState(store.getState(), {
      id: 'sv-zero',
      chassis: 'Boreas',
      variant: 'Zero',
      era: Era.LATE_SUCCESSION_WARS,
    });
    expect(Object.hasOwn(savedZero, 'baseChassisFireConWeight')).toBe(true);
    expect(savedZero.baseChassisFireConWeight).toBe(0);
    const exportedZero = exportVehicleUnit(store.getState());
    expect(exportedZero.success).toBe(true);
    expect(exportedZero.content).toContain(
      '<baseChassisFireConWeight>\n0\n</baseChassisFireConWeight>',
    );

    // Omission (undefined) removes the field from persistence, custom save, and BLK export.
    store.getState().setBaseChassisFireConWeight(undefined);
    expect(store.getState().baseChassisFireConWeight).toBeUndefined();
    expect(
      Object.hasOwn(
        pickPersistedVehicleState(store.getState()),
        'baseChassisFireConWeight',
      ),
    ).toBe(false);
    const savedOmitted = serializeCustomVehicleState(store.getState(), {
      id: 'sv-omitted',
      chassis: 'Boreas',
      variant: 'Omitted',
      era: Era.LATE_SUCCESSION_WARS,
    });
    expect(Object.hasOwn(savedOmitted, 'baseChassisFireConWeight')).toBe(false);
    const exportedOmitted = exportVehicleUnit(store.getState());
    expect(exportedOmitted.success).toBe(true);
    expect(exportedOmitted.content).not.toContain('<baseChassisFireConWeight>');

    // Combat vehicles ignore setBaseChassisFireConWeight completely.
    const combatStore = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Combat Tank',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        unitType: UnitType.VEHICLE,
        isOmni: true,
      }),
      isModified: false,
    });
    combatStore.getState().setBaseChassisFireConWeight(1.5);
    expect(combatStore.getState().baseChassisFireConWeight).toBeUndefined();
    expect(
      Object.hasOwn(combatStore.getState(), 'baseChassisFireConWeight'),
    ).toBe(false);
    expect(combatStore.getState().isModified).toBe(false);
  });

  it('clears baseChassisFireConWeight (both positive and explicit zero) when disabling Omni', () => {
    const boreasState = mapToVehicleState(
      readCanonicalVehicle('Boreas Cavalry Hovercraft A.json'),
    );
    const store = createVehicleStore(boreasState);
    expect(store.getState().isOmni).toBe(true);
    expect(store.getState().baseChassisFireConWeight).toBe(0.01);

    // Toggling isOmni(true) preserves the existing value.
    store.getState().setIsOmni(true);
    expect(store.getState().baseChassisFireConWeight).toBe(0.01);

    // Disabling Omni clears positive baseChassisFireConWeight and falls back in live mass.
    store.getState().setIsOmni(false);
    expect(store.getState().isOmni).toBe(false);
    expect(store.getState().baseChassisFireConWeight).toBeUndefined();
    const fallbackMount = computeVehicleMountedWeightFigures(
      store.getState(),
      resolveCatalog,
    ).mounts.find((m) => m.id === 'advanced-fire-control');
    expect(fallbackMount?.weight).toBe(0.004);

    // Also clears explicit zero when disabling Omni.
    store.getState().setIsOmni(true);
    store.getState().setBaseChassisFireConWeight(0);
    expect(store.getState().baseChassisFireConWeight).toBe(0);
    store.getState().setIsOmni(false);
    expect(store.getState().baseChassisFireConWeight).toBeUndefined();

    // Disabling Omni on a combat vehicle does not add baseChassisFireConWeight.
    const combatStore = createVehicleStore(
      createDefaultVehicleState({
        name: 'Combat Omni',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        unitType: UnitType.VEHICLE,
        isOmni: true,
      }),
    );
    combatStore.getState().setIsOmni(false);
    expect(combatStore.getState().isOmni).toBe(false);
    expect(
      Object.hasOwn(combatStore.getState(), 'baseChassisFireConWeight'),
    ).toBe(false);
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
  it('registers VAL-VEHICLE-FIRE-CONTROL and validates pinned Boreas A/Prime and live edits', () => {
    expect(VEHICLE_VALIDATION_RULE_IDS).toContain('VAL-VEHICLE-FIRE-CONTROL');

    for (const file of [
      'Boreas Cavalry Hovercraft A.json',
      'Boreas Cavalry Hovercraft (Prime).json',
    ]) {
      const state = mapToVehicleState(readCanonicalVehicle(file));
      const figures = computeVehicleMountedWeightFigures(state, resolveCatalog);
      const facts = getSupportFireControlFactsFromMounts(figures.mounts);
      expect(facts.hasFireControl).toBe(true);
      expect(facts.weaponWeight).not.toBeNull();
      expect(figures.fireControlAllowanceOverloaded).toBe(false);

      const validation = validateVehicleConstruction(
        makeSupportValidationInput({
          tonnage: state.tonnage,
          motionType: state.motionType,
          engineType: state.engineType,
          engineTechRating: state.engineTechRating,
          cruiseMP: state.cruiseMP,
          isOmni: state.isOmni,
          baseChassisFireConWeight: state.baseChassisFireConWeight,
          hasFireControl: facts.hasFireControl,
          weaponWeight: facts.weaponWeight,
          totalWeight: 0.65,
        }),
      );
      expect(
        validation.errors.filter(
          (e) => e.ruleId === 'VAL-VEHICLE-FIRE-CONTROL',
        ),
      ).toEqual([]);
      expect(validation.isComplete).toBe(true);
    }

    // Reducing Boreas A baseChassisFireConWeight below weaponWeight / 10 (0.04 / 10 = 0.004)
    // triggers VAL-VEHICLE-FIRE-CONTROL on both mountedWeight and validateVehicleConstruction.
    const boreasA = mapToVehicleState(
      readCanonicalVehicle('Boreas Cavalry Hovercraft A.json'),
    );
    const store = createVehicleStore(boreasA);
    for (const lowAllowance of [0.003, 0, undefined] as const) {
      store.getState().setBaseChassisFireConWeight(lowAllowance);
      const figures = computeVehicleMountedWeightFigures(
        store.getState(),
        resolveCatalog,
      );
      const facts = getSupportFireControlFactsFromMounts(figures.mounts);
      expect(figures.fireControlAllowanceOverloaded).toBe(true);

      const validation = validateVehicleConstruction(
        makeSupportValidationInput({
          tonnage: boreasA.tonnage,
          motionType: boreasA.motionType,
          engineType: boreasA.engineType,
          engineTechRating: boreasA.engineTechRating,
          cruiseMP: boreasA.cruiseMP,
          isOmni: store.getState().isOmni,
          baseChassisFireConWeight: store.getState().baseChassisFireConWeight,
          hasFireControl: facts.hasFireControl,
          weaponWeight: facts.weaponWeight,
          totalWeight: 0.65,
        }),
      );
      expect(
        validation.errors.filter(
          (e) => e.ruleId === 'VAL-VEHICLE-FIRE-CONTROL',
        ),
      ).toEqual([
        {
          ruleId: 'VAL-VEHICLE-FIRE-CONTROL',
          message:
            'Omni configuration exceeds weapon capacity of base chassis fire control system.',
        },
      ]);
      expect(validation.isValid).toBe(false);
    }

    // Disabling Omni clears the allowance and removes the Omni fire-control capacity violation.
    store.getState().setIsOmni(false);
    const nonOmniFigures = computeVehicleMountedWeightFigures(
      store.getState(),
      resolveCatalog,
    );
    const nonOmniFacts = getSupportFireControlFactsFromMounts(
      nonOmniFigures.mounts,
    );
    const nonOmniValidation = validateVehicleConstruction(
      makeSupportValidationInput({
        tonnage: boreasA.tonnage,
        motionType: boreasA.motionType,
        engineType: boreasA.engineType,
        engineTechRating: boreasA.engineTechRating,
        cruiseMP: boreasA.cruiseMP,
        isOmni: false,
        baseChassisFireConWeight: store.getState().baseChassisFireConWeight,
        hasFireControl: nonOmniFacts.hasFireControl,
        weaponWeight: nonOmniFacts.weaponWeight,
        totalWeight: 0.65,
      }),
    );
    expect(
      nonOmniValidation.errors.filter(
        (e) => e.ruleId === 'VAL-VEHICLE-FIRE-CONTROL',
      ),
    ).toEqual([]);
  });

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
