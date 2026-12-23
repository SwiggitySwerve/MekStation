/**
 * The `baseChassisFireConWeight` cases of the engine's
 * `supportFireControlActionsAndValidation.test.ts` that drive a real vehicle
 * store; its header lists the pinned MegaMek rules.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { exportVehicleUnit } from '@/services/conversion/BlkExportVehicle';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { clearAllVehicleStores } from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { pickPersistedVehicleState } from '@/unit-editor/unitDraftPersistence';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import {
  makeSupportValidationInput,
  readCanonicalVehicle,
  resolveCatalog,
} from '@/utils/construction/vehicle/__tests__/supportFireControlActionsAndValidation.test-helpers';
import {
  computeVehicleMountedWeightFigures,
  getSupportFireControlFactsFromMounts,
} from '@/utils/construction/vehicle/mountedWeight';
import {
  VEHICLE_VALIDATION_RULE_IDS,
  validateVehicleConstruction,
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

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

afterEach(() => {
  clearAllVehicleStores(true);
  localStorage.clear();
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
});
