/**
 * Targeted tests for `VehicleWeightBreakdown.verifierRounded`.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TestEntity.java:147-150`: `isSupportVehicle()` routes to `TestSupportVehicle`;
 *   combat tanks (`Tank.java:3122-3123`) and combat VTOLs (`VTOL.java:75,739-740`)
 *   route to `TestTank`.
 * - `TestEntity.java:339-341,355-357,993-1003,2069-2078`: `TestTank` inherits
 *   `calculateWeight()` without kg-standard (`round(KILO)` then `ceil(HALF_TON)`).
 * - `TestSupportVehicle.java:756-775`: support vehicles use a distinct final
 *   rounding rule (gram-to-kg ceiling under 5 t; direct half-ton ceiling >= 5 t),
 *   so `verifierRounded` remains `null` for support vehicles.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IEquipmentItem } from '@/types/equipment';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  computeNativeTankWeight,
  computeNativeVTOLWeight,
} from '@/services/units/handlers/vehicleHandlerWeight';
import { VehicleUnitHandler } from '@/services/units/handlers/VehicleUnitHandler';
import { VTOLUnitHandler } from '@/services/units/handlers/VTOLUnitHandler';
import { createDefaultVehicleState } from '@/stores/vehicleState';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  EngineType,
  VehicleOnlyEngineType,
} from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { roundStandardConstructionMass } from '@/utils/construction/roundedMass';

import { validateVehicleConstruction } from '../vehicleValidation';
import {
  computeVehicleWeightBreakdown,
  computeVehicleWeightFigures,
  resolveVehicleChargedWeight,
  type VehicleWeightState,
} from '../weightComposition';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

function makeEquipmentItem(id: string, weight: number): IEquipmentItem {
  return {
    id,
    name: id,
    weight,
    heat: 0,
    category: EquipmentCategory.MISC_EQUIPMENT,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    introductionYear: 3025,
    criticalSlots: 1,
    costCBills: 0,
    battleValue: 0,
  };
}

function makeCombatState(
  tonnage: number,
  weights: readonly number[],
  overrides: Partial<VehicleWeightState> = {},
): { state: VehicleWeightState; resolve: (id: string) => IEquipmentItem } {
  const unitType = overrides.unitType ?? UnitType.VEHICLE;
  const motionType =
    overrides.motionType ??
    (unitType === UnitType.VTOL
      ? GroundMotionType.VTOL
      : GroundMotionType.TRACKED);
  const base = createDefaultVehicleState({
    name: 'Verifier Rounded Probe',
    tonnage,
    techBase: TechBase.INNER_SPHERE,
    motionType,
    unitType,
  });
  const state: VehicleWeightState = {
    ...base,
    engineRating: 100,
    engineType: EngineType.STANDARD,
    cruiseMP: 2,
    armorTonnage: 0,
    armorType: ArmorTypeEnum.STANDARD,
    turret: null,
    secondaryTurret: null,
    powerAmpWeight: 0,
    equipment: weights.map((_, i) => ({
      id: `eq-${i}`,
      equipmentId: `eq-${i}`,
      name: `eq-${i}`,
      location: VehicleLocation.BODY,
      isRearMounted: false,
      isTurretMounted: false,
      isSponsonMounted: false,
    })),
    ...overrides,
  };
  return {
    state,
    resolve: (id: string) => {
      const idx = Number(id.replace('eq-', ''));
      return makeEquipmentItem(id, weights[idx]);
    },
  };
}

describe('VehicleWeightBreakdown.verifierRounded', () => {
  it.each([
    // 50 t tracked fusion 100: engine 4.5 + controls 2.5 + structure 5 = 12 t fixed.
    // SM1A example (design.md): 49.75 t exact -> 0.25 t free locally, 50 t verifier.
    [37.75, 49.75, 50, 0.25, true],
    // Exact half-ton boundary: local and verifier agree at 50 t.
    [38, 50, 50, 0, true],
    // Sub-500g noise (50.0004 t): nearest-kg rounds to 50.000 before half-ton ceil -> 50 t.
    [38.0004, 50.0004, 50, 0, true],
    // 500g (50.0005 t): nearest-kg rounds to 50.001 -> half-ton ceil 50.5 t; local stays 0 t free.
    [38.0005, 50.0005, 50.5, 0, true],
    // design.md strict 50 t example: 50.004 t reads 50.00 locally (0 free), 50.5 t in verifier.
    [38.004, 50.004, 50.5, 0, true],
    // design.md 50.005 t: local charges 50.01 (-0.01 free), verifier returns 50.5 t.
    [38.005, 50.005, 50.5, -0.01, false],
    // Clearly overweight fractional load: 50.25 t -> -0.25 free locally, 50.5 t verifier.
    [38.25, 50.25, 50.5, -0.25, false],
  ])(
    'reports shared roundStandardConstructionMass(%s + 12 = %s t) as %s t while keeping local remaining %s t and validity %s unchanged',
    (
      payload,
      expectedExact,
      expectedVerifier,
      expectedRemaining,
      expectedValid,
    ) => {
      const { state, resolve } = makeCombatState(50, [payload]);
      const breakdown = computeVehicleWeightBreakdown(state, resolve);
      const figures = computeVehicleWeightFigures(state, resolve);

      expect(breakdown.exact).toBeCloseTo(expectedExact, 12);
      expect(breakdown.verifierRounded).toBe(expectedVerifier);
      expect(breakdown.verifierRounded).toBe(
        roundStandardConstructionMass(breakdown.exact!),
      );
      expect(figures.verifierRounded).toBe(expectedVerifier);

      // Local charged mass, remaining space, and construction validity stay untouched.
      expect(
        resolveVehicleChargedWeight(
          breakdown.exact!,
          state.tonnage,
          state.unitType,
        ),
      ).toBe(breakdown.exact);
      expect(breakdown.remaining).toBe(expectedRemaining);
      expect(breakdown.isComplete).toBe(true);

      const validation = validateVehicleConstruction({
        unitType: UnitType.VEHICLE,
        tonnage: state.tonnage,
        motionType: state.motionType,
        engineType: state.engineType,
        cruiseMP: state.cruiseMP,
        turretType: TurretType.NONE,
        turretEquipmentWeight: 0,
        turretStructureWeight: 0,
        secondaryTurretEquipmentWeight: 0,
        secondaryTurretStructureWeight: 0,
        armorType: ArmorTypeEnum.STANDARD,
        armorAllocation: {},
        energyWeaponWeight: 0,
        powerAmpWeight: 0,
        structureType: state.structureType,
        totalWeight: breakdown.exact,
        weightCalculationComplete: breakdown.isComplete,
      });
      const hasWeightError = validation.errors.some(
        (e) => e.ruleId === 'VAL-VEHICLE-WEIGHT',
      );
      expect(hasWeightError).toBe(!expectedValid);
    },
  );

  it('reports verifierRounded for combat VTOLs and legacy omitted combat unitType', () => {
    // 20 t VTOL fusion 100: engine 4.5 + controls 1 + lift 2 + structure 2 = 9.5 t fixed.
    // + 10.25 t equipment -> exact 19.75 t, remaining 0.25 t, verifierRounded 20 t.
    const vtol = makeCombatState(20, [10.25], {
      unitType: UnitType.VTOL,
      motionType: GroundMotionType.VTOL,
    });
    const vtolResult = computeVehicleWeightBreakdown(vtol.state, vtol.resolve);
    expect(vtolResult.exact).toBe(19.75);
    expect(vtolResult.remaining).toBe(0.25);
    expect(vtolResult.verifierRounded).toBe(20);

    // Omitted unitType retains legacy combat TestTank semantics.
    const { state: combatState, resolve: combatResolve } = makeCombatState(
      50,
      [37.75],
    );
    const { unitType: _omitted, ...legacyCombatState } = combatState;
    const legacyResult = computeVehicleWeightBreakdown(
      legacyCombatState,
      combatResolve,
    );
    expect(legacyResult.exact).toBe(49.75);
    expect(legacyResult.verifierRounded).toBe(50);
  });

  it('keeps verifierRounded null for support vehicles (small and >= 5 t) and other unsupported unit types', () => {
    // >= 5 t support vehicle (TestSupportVehicle uses direct half-ton ceil, not TestTank).
    const mediumSupport = makeCombatState(50, [10.25], {
      unitType: UnitType.SUPPORT_VEHICLE,
      motionType: GroundMotionType.TRACKED,
      structuralTechRating: 3,
      engineTechRating: 3,
    });
    const mediumResult = computeVehicleWeightBreakdown(
      mediumSupport.state,
      mediumSupport.resolve,
    );
    expect(mediumResult.isComplete).toBe(true);
    expect(mediumResult.exact).not.toBeNull();
    expect(mediumResult.verifierRounded).toBeNull();

    // < 5 t small support vehicle (TestSupportVehicle uses gram-to-kg ceil).
    const smallSupport = makeCombatState(4.999, [], {
      unitType: UnitType.SUPPORT_VEHICLE,
      motionType: GroundMotionType.WHEELED,
      engineType: VehicleOnlyEngineType.NONE,
      cruiseMP: 0,
      structuralTechRating: 3,
      engineTechRating: 3,
      fuelTonnage: 1.5,
    });
    const smallResult = computeVehicleWeightBreakdown(
      smallSupport.state,
      smallSupport.resolve,
    );
    expect(smallResult.isComplete).toBe(true);
    expect(smallResult.exact).toBeCloseTo(2.1, 10);
    expect(smallResult.verifierRounded).toBeNull();

    // Defensive guard against unsupported runtime unitType values.
    const nonTank = makeCombatState(50, [10], {
      unitType:
        UnitType.BATTLE_ARMOR as unknown as VehicleWeightState['unitType'],
    });
    const nonTankResult = computeVehicleWeightBreakdown(
      nonTank.state,
      nonTank.resolve,
    );
    expect(nonTankResult.exact).not.toBeNull();
    expect(nonTankResult.verifierRounded).toBeNull();
  });

  it('keeps verifierRounded null when exact mass is missing, negative, or overflows finite rounding', () => {
    // Missing exact mass due to unresolved equipment mount.
    const unresolved = makeCombatState(50, [1]);
    const unresolvedResult = computeVehicleWeightBreakdown(
      unresolved.state,
      () => undefined,
    );
    expect(unresolvedResult.exact).toBeNull();
    expect(unresolvedResult.verifierRounded).toBeNull();

    // Missing exact mass due to NaN armor.
    const nanArmor = makeCombatState(50, [], { armorTonnage: Number.NaN });
    const nanResult = computeVehicleWeightBreakdown(
      nanArmor.state,
      nanArmor.resolve,
    );
    expect(nanResult.exact).toBeNull();
    expect(nanResult.verifierRounded).toBeNull();

    // Negative exact mass fails closed instead of certifying zero or NaN.
    const negativeArmor = makeCombatState(50, [], { armorTonnage: -100 });
    const negativeResult = computeVehicleWeightBreakdown(
      negativeArmor.state,
      negativeArmor.resolve,
    );
    expect(negativeResult.exact).toBeLessThan(0);
    expect(negativeResult.verifierRounded).toBeNull();

    // Overflowing exact mass fails closed instead of returning Infinity or NaN.
    const overflowArmor = makeCombatState(50, [], {
      armorTonnage: Number.MAX_VALUE,
    });
    const overflowResult = computeVehicleWeightBreakdown(
      overflowArmor.state,
      overflowArmor.resolve,
    );
    expect(overflowResult.verifierRounded).toBeNull();
  });

  it('automatically populates verifierRounded on computeNativeTankWeight and computeNativeVTOLWeight', async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();

    const parser = new BlkParserService();

    // Combat Tank BLK with 49.75 t exact (0.25 t cargo -> 49.75 t exact, 50 t verifier).
    // 50 t tracked ICE rating 100: engine 6 + structure 5 + controls 2.5 + armor 36 (576 pts standard) + cargo 0.25 = 49.75 t.
    const tankBlk = [
      '<UnitType>',
      'Tank',
      '</UnitType>',
      '<Name>',
      'Verifier Probe Tank',
      '</Name>',
      '<Model>',
      'VP-1',
      '</Model>',
      '<year>',
      '3050',
      '</year>',
      '<type>',
      'IS Level 2',
      '</type>',
      '<motion_type>',
      'Tracked',
      '</motion_type>',
      '<cruiseMP>',
      '2',
      '</cruiseMP>',
      '<engine_type>',
      '1',
      '</engine_type>',
      '<armor_type>',
      '0',
      '</armor_type>',
      '<armor>',
      '150',
      '142',
      '142',
      '142',
      '</armor>',
      '<Body Equipment>',
      '</Body Equipment>',
      '<Front Equipment>',
      '</Front Equipment>',
      '<Right Equipment>',
      '</Right Equipment>',
      '<Left Equipment>',
      '</Left Equipment>',
      '<Rear Equipment>',
      '</Rear Equipment>',
      '<tonnage>',
      '50.0',
      '</tonnage>',
      '<transporters>',
      'cargobay:0.25:0:1',
      '</transporters>',
    ].join('\n');

    const parsedTankDoc = parser.parse(tankBlk);
    expect(parsedTankDoc.success).toBe(true);
    if (!parsedTankDoc.success) throw new Error('tank BLK parse failed');
    const tankUnitResult = new VehicleUnitHandler().parse(
      parsedTankDoc.data.document,
    );
    expect(tankUnitResult.success).toBe(true);
    if (!tankUnitResult.success) throw new Error('tank handler parse failed');

    const tankWeights = computeNativeTankWeight(
      parsedTankDoc.data.document,
      tankUnitResult.data.unit,
    );
    expect(tankWeights).toBeDefined();
    expect(tankWeights?.exact).toBe(49.75);
    expect(tankWeights?.remaining).toBe(0.25);
    expect(tankWeights?.verifierRounded).toBe(50);

    // Combat VTOL BLK with fractional cargo (19.75 t exact, 20 t verifier).
    // 20 t VTOL fusion (cruise 8 -> rating 160 - 0? wait: VTOL suspension 20 t = 65 -> 20*8 - 65 = 95 -> rating 95).
    // Verify via exact and roundStandardConstructionMass(exact) with 0.25 t cargo ensuring exact ends in .25 or .75.
    const vtolBlk = [
      '<UnitType>',
      'VTOL',
      '</UnitType>',
      '<Name>',
      'Verifier Probe VTOL',
      '</Name>',
      '<Model>',
      'VP-V1',
      '</Model>',
      '<year>',
      '3050',
      '</year>',
      '<type>',
      'IS Level 2',
      '</type>',
      '<motion_type>',
      'VTOL',
      '</motion_type>',
      '<cruiseMP>',
      '8',
      '</cruiseMP>',
      '<engine_type>',
      '0',
      '</engine_type>',
      '<armor_type>',
      '0',
      '</armor_type>',
      '<armor>',
      '16',
      '16',
      '16',
      '16',
      '2',
      '</armor>',
      '<Body Equipment>',
      '</Body Equipment>',
      '<Front Equipment>',
      '</Front Equipment>',
      '<Right Equipment>',
      '</Right Equipment>',
      '<Left Equipment>',
      '</Left Equipment>',
      '<Rear Equipment>',
      '</Rear Equipment>',
      '<Rotor Equipment>',
      '</Rotor Equipment>',
      '<tonnage>',
      '20.0',
      '</tonnage>',
      '<transporters>',
      'cargobay:0.25:0:1',
      '</transporters>',
    ].join('\n');

    const parsedVtolDoc = parser.parse(vtolBlk);
    expect(parsedVtolDoc.success).toBe(true);
    if (!parsedVtolDoc.success) throw new Error('vtol BLK parse failed');
    const vtolUnitResult = new VTOLUnitHandler().parse(
      parsedVtolDoc.data.document,
    );
    expect(vtolUnitResult.success).toBe(true);
    if (!vtolUnitResult.success) throw new Error('vtol handler parse failed');

    const vtolWeights = computeNativeVTOLWeight(
      parsedVtolDoc.data.document,
      vtolUnitResult.data.unit,
    );
    expect(vtolWeights).toBeDefined();
    expect(vtolWeights?.exact).not.toBeNull();
    // 0.25 t cargo makes exact end in .25 or .75, so verifierRounded must be strictly greater than exact.
    expect(vtolWeights?.verifierRounded).toBe(
      roundStandardConstructionMass(vtolWeights!.exact!),
    );
    expect(vtolWeights!.verifierRounded!).toBeGreaterThan(vtolWeights!.exact!);
  });
});
