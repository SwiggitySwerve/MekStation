/**
 * Vehicle Construction Unit Tests
 *
 * One scenario per VAL-VEHICLE-* rule plus happy-path tests for every
 * top-level calculator.  Uses named real-world vehicles as test data:
 *
 *   Manticore     — 50t tracked tank, standard fusion
 *   Savannah Master — 5t hover scout, ICE engine
 *   VTOL Warrior  — 4t VTOL gunship
 *
 * @spec openspec/changes/add-vehicle-construction/tasks.md §§ 3–9
 */

import { describe, it, expect } from '@jest/globals';

import { createDefaultVehicleState } from '@/stores/vehicleState';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  computeVehicleCrewFigures,
  type VehicleCrewState,
} from '@/utils/construction/vehicle/crew';
import { projectEditorVehicleSourceRuleInput } from '@/utils/construction/vehicle/editorSourceRules';
import {
  computeEngineRating,
  computeFlankMP,
} from '@/utils/construction/vehicle/engine';
import { computePowerAmplifierWeight } from '@/utils/construction/vehicle/powerAmplifier';
import { VehicleSourceField } from '@/utils/construction/vehicle/sourceRules';
import {
  computeVehicleStructurePoints,
  computeVehicleStructureWeight,
  VehicleStructureType,
} from '@/utils/construction/vehicle/structure';
import { computeTurretWeight } from '@/utils/construction/vehicle/turret';
import {
  validateVehicleConstruction,
  VehicleValidationInput,
} from '@/utils/construction/vehicle/vehicleValidation';

// =============================================================================
// Shared test-data builders
// =============================================================================

/** Minimal valid input for a 50t tracked Manticore */
function manticoreInput(
  overrides: Partial<VehicleValidationInput> = {},
): VehicleValidationInput {
  return {
    tonnage: 50,
    motionType: GroundMotionType.TRACKED,
    engineType: EngineType.STANDARD,
    cruiseMP: 4,
    turretType: TurretType.SINGLE,
    turretEquipmentWeight: 10, // guns in turret
    turretStructureWeight: 1, // 10% of 10t = 1t
    secondaryTurretEquipmentWeight: 0,
    secondaryTurretStructureWeight: 0,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: {
      Front: 20,
      Left: 16,
      Right: 16,
      Rear: 10,
      Turret: 10,
      Body: 0,
    },
    energyWeaponWeight: 0,
    powerAmpWeight: 0,
    structureType: VehicleStructureType.STANDARD,
    ...overrides,
  };
}

/** Minimal valid input for a 5t hover Savannah Master with ICE engine */
function savannahMasterInput(
  overrides: Partial<VehicleValidationInput> = {},
): VehicleValidationInput {
  return {
    tonnage: 5,
    motionType: GroundMotionType.HOVER,
    engineType: EngineType.STANDARD, // fusion — hover requires fusion
    cruiseMP: 8,
    turretType: TurretType.NONE,
    turretEquipmentWeight: 0,
    turretStructureWeight: 0,
    secondaryTurretEquipmentWeight: 0,
    secondaryTurretStructureWeight: 0,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: {
      Front: 2,
      Left: 1,
      Right: 1,
      Rear: 1,
      Turret: 0,
      Body: 0,
    },
    energyWeaponWeight: 0,
    powerAmpWeight: 0,
    structureType: VehicleStructureType.STANDARD,
    ...overrides,
  };
}

/** Minimal valid input for a 4t VTOL Warrior */
function vtolWarriorInput(
  overrides: Partial<VehicleValidationInput> = {},
): VehicleValidationInput {
  return {
    tonnage: 4,
    motionType: GroundMotionType.VTOL,
    engineType: EngineType.STANDARD,
    cruiseMP: 6,
    turretType: TurretType.CHIN,
    turretEquipmentWeight: 1,
    turretStructureWeight: 0.5, // 10% of 1t (chin) = 0.1 → ceil-to-half = 0.5
    secondaryTurretEquipmentWeight: 0,
    secondaryTurretStructureWeight: 0,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: {
      Front: 2,
      Left: 1,
      Right: 1,
      Rear: 1,
      Turret: 1,
      Body: 0,
    },
    energyWeaponWeight: 0,
    powerAmpWeight: 0,
    structureType: VehicleStructureType.STANDARD,
    ...overrides,
  };
}

/**
 * Crew derived from explicit combat facts (no mounts): Compute.getFullCrewSize's
 * ceil(weight / 15) + additionalNonGunner(0), MegaMek 48fcb2f64
 * Compute.java:7751-7766. A configured crew is a legacy input it ignores.
 */
function derivedCrew(
  tonnage: number,
  motionType: GroundMotionType,
  configuredCrew = 0,
): number | null {
  const state: VehicleCrewState & { crewSize: number } = {
    unitType:
      motionType === GroundMotionType.VTOL ? UnitType.VTOL : UnitType.VEHICLE,
    tonnage,
    motionType,
    engineType: EngineType.STANDARD,
    equipment: [],
    turret: null,
    secondaryTurret: null,
    isOmni: false,
    crewSize: configuredCrew,
  };
  return computeVehicleCrewFigures(state, () => undefined).requiredCrew;
}

/** The status bar's input: the shared source rules fed by the editor adapter. */
function withEditorSourceRules(
  input: VehicleValidationInput,
  armorAllocation: Record<string, number> = input.armorAllocation,
): VehicleValidationInput {
  const unitType = input.unitType ?? UnitType.VEHICLE;
  const state = createDefaultVehicleState({
    name: 'Probe',
    tonnage: input.tonnage,
    techBase: TechBase.INNER_SPHERE,
    motionType: input.motionType,
    unitType,
  });
  return {
    ...input,
    unitType: state.unitType,
    sourceRules: projectEditorVehicleSourceRuleInput({
      ...state,
      armorAllocation,
    }),
  };
}

// =============================================================================
// §3  Engine calculations
// =============================================================================

describe('computeEngineRating', () => {
  it('Manticore 50t × cruiseMP 4 = 200', () => {
    expect(computeEngineRating(50, 4)).toBe(200);
  });

  it('5t hover at cruise 8 uses minimum rating 10', () => {
    expect(computeEngineRating(5, 8, GroundMotionType.HOVER)).toBe(10);
  });

  it('4t VTOL at cruise 6 uses minimum rating 10', () => {
    expect(computeEngineRating(4, 6, GroundMotionType.VTOL)).toBe(10);
  });
});

describe('computeFlankMP', () => {
  it('cruiseMP 4 → flank 6', () => {
    expect(computeFlankMP(4)).toBe(6);
  });

  it('cruiseMP 5 → flank 8 (ceiling of 7.5)', () => {
    expect(computeFlankMP(5)).toBe(8);
  });

  it('cruiseMP 8 → flank 12', () => {
    expect(computeFlankMP(8)).toBe(12);
  });
});

// =============================================================================
// §4  Internal structure
// =============================================================================

describe('computeVehicleStructureWeight', () => {
  it('20t standard → 2t', () => {
    expect(
      computeVehicleStructureWeight(20, VehicleStructureType.STANDARD),
    ).toBe(2);
  });

  it('40t standard → 4t', () => {
    expect(
      computeVehicleStructureWeight(40, VehicleStructureType.STANDARD),
    ).toBe(4);
  });

  it('60t standard → 6t', () => {
    expect(
      computeVehicleStructureWeight(60, VehicleStructureType.STANDARD),
    ).toBe(6);
  });

  it('80t standard → 8t', () => {
    expect(
      computeVehicleStructureWeight(80, VehicleStructureType.STANDARD),
    ).toBe(8);
  });

  it('100t standard → 10t', () => {
    expect(
      computeVehicleStructureWeight(100, VehicleStructureType.STANDARD),
    ).toBe(10);
  });

  it('Endo-Steel halves weight: 50t → 2.5t', () => {
    expect(
      computeVehicleStructureWeight(50, VehicleStructureType.ENDO_STEEL),
    ).toBe(2.5);
  });
});

describe('computeVehicleStructurePoints — tonnage brackets', () => {
  it('20t: front 6, side 5, rear 3', () => {
    const pts = computeVehicleStructurePoints(20);
    expect(pts.front).toBe(6);
    expect(pts.left).toBe(5);
    expect(pts.right).toBe(5);
    expect(pts.rear).toBe(3);
  });

  it('50t: front 12, side 11, rear 6', () => {
    const pts = computeVehicleStructurePoints(50);
    expect(pts.front).toBe(12);
    expect(pts.left).toBe(11);
    expect(pts.rear).toBe(6);
  });

  it('100t: front 22, side 21, rear 11', () => {
    const pts = computeVehicleStructurePoints(100);
    expect(pts.front).toBe(22);
    expect(pts.left).toBe(21);
    expect(pts.rear).toBe(11);
  });
});

// =============================================================================
// §6  Turret weight
// =============================================================================

describe('computeTurretWeight', () => {
  it('Single turret: 10t equipment → 1t', () => {
    expect(computeTurretWeight(TurretType.SINGLE, 10)).toBe(1);
  });

  it('Single turret: 7t equipment → 1t (ceil to half-ton)', () => {
    // 7 × 0.10 = 0.7 → ceil-to-half = 1.0
    expect(computeTurretWeight(TurretType.SINGLE, 7)).toBe(1);
  });

  it('Chin turret (VTOL): 1t equipment → 0.5t (10% rule)', () => {
    // 1 × 0.1 = 0.1 → ceil-to-half = 0.5
    expect(computeTurretWeight(TurretType.CHIN, 1)).toBe(0.5);
  });

  it('Sponson: 4t equipment → 0.5t per sponson', () => {
    expect(computeTurretWeight(TurretType.SPONSON_LEFT, 4)).toBe(0.5);
  });

  it('No turret → 0', () => {
    expect(computeTurretWeight(TurretType.NONE, 10)).toBe(0);
  });
});

// =============================================================================
// §7  Crew calculation
// =============================================================================

describe('derived crew (computeVehicleCrewFigures)', () => {
  it('5t hover → 1 crew', () => {
    expect(derivedCrew(5, GroundMotionType.HOVER)).toBe(1);
  });

  it('20t tracked → 2 crew', () => {
    expect(derivedCrew(20, GroundMotionType.TRACKED)).toBe(2);
  });

  it('40t tracked → 3 crew', () => {
    expect(derivedCrew(40, GroundMotionType.TRACKED)).toBe(3);
  });

  it('50t tracked → 4 crew', () => {
    expect(derivedCrew(50, GroundMotionType.TRACKED)).toBe(4);
  });

  // VTOL extends Tank: ceil(4/15) = 1, ceil(30/15) = 2.
  it('VTOL crew follows tonnage', () => {
    expect(derivedCrew(4, GroundMotionType.VTOL)).toBe(1);
    expect(derivedCrew(30, GroundMotionType.VTOL)).toBe(2);
  });
});

// =============================================================================
// §8  Power amplifier weight
// =============================================================================

describe('computePowerAmplifierWeight', () => {
  it('10t of energy weapons → 1t power amp', () => {
    expect(computePowerAmplifierWeight(10)).toBe(1);
  });

  it('7t of energy weapons → 1t (ceil to half-ton)', () => {
    // 7 × 0.10 = 0.7 → ceil to 1.0
    expect(computePowerAmplifierWeight(7)).toBe(1);
  });

  it('3t of energy weapons → 0.5t', () => {
    // 3 × 0.10 = 0.3 → ceil to 0.5
    expect(computePowerAmplifierWeight(3)).toBe(0.5);
  });

  it('no energy weapons → 0', () => {
    expect(computePowerAmplifierWeight(0)).toBe(0);
  });
});

// =============================================================================
// §9  Validation rules — VAL-VEHICLE-*
// =============================================================================

// Tonnage range: the shared source rule (validateVehicleSourceRules) through
// the editor adapter, the one owner the handlers use (3.2-vd 4a-1). Combat
// maxima getTankMaxTonnage with SuperHeavy from isSuperHeavyTank
// (BLKTankFile.java:94-123; VTOL.java:729), support maxima
// getSupportVehicleMaxTonnage (TestSupportVehicle.java:87-107), and the
// handlers' positive-tonnage rule.
describe('tonnage range (shared source rule)', () => {
  const tonnageErrors = (input: VehicleValidationInput) =>
    validateVehicleConstruction(withEditorSourceRules(input))
      .errors.filter(
        (e) =>
          e.ruleId === 'VAL-VEHICLE-SOURCE' &&
          /tonnage|cannot exceed/i.test(e.message),
      )
      .map((e) => e.message);
  const combat = (motionType: GroundMotionType, tonnage: number) =>
    manticoreInput({ motionType, tonnage });
  const support = (motionType: GroundMotionType, tonnage: number) =>
    manticoreInput({
      motionType,
      tonnage,
      unitType: UnitType.SUPPORT_VEHICLE,
    });

  it.each([
    [GroundMotionType.TRACKED, 200],
    [GroundMotionType.WHEELED, 160],
    [GroundMotionType.HOVER, 100],
    [GroundMotionType.WIGE, 160],
    [GroundMotionType.NAVAL, 555],
    [GroundMotionType.SUBMARINE, 555],
    [GroundMotionType.HYDROFOIL, 100],
    [GroundMotionType.RAIL, 100],
    [GroundMotionType.MAGLEV, 100],
  ])('%s combat vehicle: 1 to %s tons', (motionType, max) => {
    expect(tonnageErrors(combat(motionType, 1))).toEqual([]);
    expect(tonnageErrors(combat(motionType, max))).toEqual([]);
    expect(tonnageErrors(combat(motionType, max + 1))).toEqual([
      `Vehicle tonnage cannot exceed ${max} tons`,
    ]);
    expect(tonnageErrors(combat(motionType, 0.5))).toEqual([
      'Vehicle tonnage must be at least 1 tons',
    ]);
  });

  it('VTOL: 1 to 60 tons (SuperHeavy over 30 t)', () => {
    expect(tonnageErrors(vtolWarriorInput({ tonnage: 1 }))).toEqual([]);
    expect(tonnageErrors(vtolWarriorInput({ tonnage: 45 }))).toEqual([]);
    expect(tonnageErrors(vtolWarriorInput({ tonnage: 60 }))).toEqual([]);
    expect(tonnageErrors(vtolWarriorInput({ tonnage: 61 }))).toEqual([
      'VTOL tonnage cannot exceed 60 tons',
    ]);
    expect(tonnageErrors(vtolWarriorInput({ tonnage: 0.5 }))).toEqual([
      'VTOL tonnage must be at least 1 tons',
    ]);
  });

  it.each([
    [GroundMotionType.TRACKED, 200],
    [GroundMotionType.WHEELED, 160],
    [GroundMotionType.HOVER, 100],
    [GroundMotionType.VTOL, 60],
    [GroundMotionType.WIGE, 240],
    [GroundMotionType.NAVAL, 300],
    [GroundMotionType.SUBMARINE, 300],
    [GroundMotionType.HYDROFOIL, 300],
    [GroundMotionType.RAIL, 600],
    [GroundMotionType.MAGLEV, 600],
  ])('%s support vehicle: above 0 to %s tons', (motionType, max) => {
    // Java has no 1 t support minimum (the 0.04 t HTE Micro-Copter is valid).
    expect(tonnageErrors(support(motionType, 0.001))).toEqual([]);
    expect(tonnageErrors(support(motionType, max))).toEqual([]);
    expect(tonnageErrors(support(motionType, max + 1))).toEqual([
      `${motionType} support vehicles cannot exceed ${max} tons`,
    ]);
    expect(tonnageErrors(support(motionType, 0))).toEqual([
      'Tonnage must be greater than 0',
    ]);
  });

  it('reads SuperHeavy from the tonnage, never a stale store flag', () => {
    const input = withEditorSourceRules(manticoreInput({ tonnage: 140 }));
    const sourceRules = input.sourceRules;
    if (sourceRules?.unitType !== UnitType.VEHICLE)
      throw new Error('expected combat vehicle source rules');
    expect(sourceRules.isSuperheavy).toBe(true);
    expect(
      validateVehicleConstruction({
        ...input,
        sourceRules: { ...sourceRules, isSuperheavy: false },
      }).errors.map((e) => e.message),
    ).toContain('Vehicle tonnage cannot exceed 100 tons');
    expect(tonnageErrors(manticoreInput({ tonnage: 140 }))).toEqual([]);
  });
});

describe('VAL-VEHICLE-ENGINE', () => {
  it('valid: Manticore fusion engine at rating 200 passes', () => {
    const result = validateVehicleConstruction(manticoreInput());
    const engineErrors = result.errors.filter(
      (e) => e.ruleId === 'VAL-VEHICLE-ENGINE',
    );
    expect(engineErrors).toHaveLength(0);
    expect(result.computedWeights.engine).toBe(13);
  });

  it('error: engine rating exceeds 400', () => {
    // 100t × cruiseMP 5 = 500 > 400
    const result = validateVehicleConstruction(
      manticoreInput({ tonnage: 100, cruiseMP: 5 }),
    );
    const engineErrors = result.errors.filter(
      (e) => e.ruleId === 'VAL-VEHICLE-ENGINE',
    );
    expect(engineErrors.length).toBeGreaterThan(0);
  });

  // Java has no motion-type engine rule: Engine.isValidEngine, TestTank and
  // MegaMekLab's CVChassisView.getAvailableEngines never read the movement
  // mode, and the corpus has 73 ICE combat hovers.
  it('valid: ICE engine on Hover vehicle', () => {
    const result = validateVehicleConstruction(
      savannahMasterInput({ engineType: EngineType.ICE }),
    );
    const engineErrors = result.errors.filter(
      (e) => e.ruleId === 'VAL-VEHICLE-ENGINE',
    );
    expect(engineErrors).toHaveLength(0);
  });
});

describe('VAL-VEHICLE-TURRET', () => {
  it('valid: Manticore single turret on 50t tracked', () => {
    const result = validateVehicleConstruction(manticoreInput());
    const turretErrors = result.errors.filter(
      (e) => e.ruleId === 'VAL-VEHICLE-TURRET',
    );
    expect(turretErrors).toHaveLength(0);
  });

  // BLKTankFile.java:174-193 installs dual turrets without a 50 t floor;
  // TestTank.java:209-227 weighs the secondary.
  it('valid: dual turret on a 40t vehicle (no tonnage floor)', () => {
    const result = validateVehicleConstruction(
      manticoreInput({ tonnage: 40, turretType: TurretType.DUAL }),
    );
    const turretErrors = result.errors.filter(
      (e) => e.ruleId === 'VAL-VEHICLE-TURRET',
    );
    expect(turretErrors).toHaveLength(0);
  });

  it('error: single turret on VTOL', () => {
    const result = validateVehicleConstruction(
      vtolWarriorInput({
        turretType: TurretType.SINGLE,
        turretStructureWeight: 0.5,
      }),
    );
    const turretErrors = result.errors.filter(
      (e) => e.ruleId === 'VAL-VEHICLE-TURRET',
    );
    expect(turretErrors.length).toBeGreaterThan(0);
  });

  it('error: dual turret on a 25t VTOL keeps its ineligibility reason (M04)', () => {
    const result = validateVehicleConstruction(
      vtolWarriorInput({ tonnage: 25, turretType: TurretType.DUAL }),
    );
    expect(
      result.errors
        .filter((e) => e.ruleId === 'VAL-VEHICLE-TURRET')
        .map((e) => e.message),
    ).toContain(
      'VTOLs may only use None or Chin turret configuration — Dual is not permitted',
    );
  });

  it('error: chin turret on non-VTOL vehicle', () => {
    const result = validateVehicleConstruction(
      manticoreInput({ turretType: TurretType.CHIN }),
    );
    const turretErrors = result.errors.filter(
      (e) => e.ruleId === 'VAL-VEHICLE-TURRET',
    );
    expect(turretErrors.length).toBeGreaterThan(0);
  });
});

// @spec openspec/specs/vehicle-unit-system/spec.md
// MML 62bf193 UnitUtil.java:900-916 has no independent hull/turret maximum.
// MegaMek 48fcb2f64 TestTank.java:338 limits a 50t Tank to 215 total points.
describe('pinned vehicle armor location and total diagnostics', () => {
  it('valid: Manticore armor within its class-total limit', () => {
    const result = validateVehicleConstruction(manticoreInput());
    const armorErrors = result.errors.filter(
      (e) => e.ruleId === 'VAL-VEHICLE-ARMOR-LOC',
    );
    expect(armorErrors).toHaveLength(0);
  });

  it('valid: Front 30 exceeds the former 24-point cap but stays within the class total', () => {
    const result = validateVehicleConstruction(
      manticoreInput({
        armorAllocation: {
          Front: 30,
          Left: 16,
          Right: 16,
          Rear: 10,
          Turret: 10,
          Body: 0,
        },
      }),
    );
    const armorErrors = result.errors.filter((e) =>
      e.ruleId.startsWith('VAL-VEHICLE-ARMOR-'),
    );
    expect(armorErrors).toHaveLength(0);
  });

  it('error: Front 216 exceeds the 215-point class total without a location error', () => {
    const result = validateVehicleConstruction(
      withEditorSourceRules(
        manticoreInput({ armorAllocation: { Front: 216 } }),
      ),
    );
    expect(
      result.errors.filter((e) => e.ruleId === 'VAL-VEHICLE-ARMOR-LOC'),
    ).toHaveLength(0);
    expect(result.errors).toContainEqual({
      ruleId: 'VAL-VEHICLE-SOURCE',
      sourceField: VehicleSourceField.ARMOR,
      armorExcess: { allocated: 216, limit: 215, excess: 1 },
      message: 'Total armor (216) exceeds maximum (215)',
    });
  });
});

// VAL-VEHICLE-CREW is retired: crew is derived from the design
// (Compute.java:7751-7766, 48fcb2f64); a configured crew is a legacy input.
describe('derived crew replaces VAL-VEHICLE-CREW', () => {
  it.each([
    ['Manticore 50t, configured 4', 50, GroundMotionType.TRACKED, 4, 4],
    ['Manticore 50t, configured 2', 50, GroundMotionType.TRACKED, 2, 4],
    ['VTOL Warrior 4t, configured 2', 4, GroundMotionType.VTOL, 2, 1],
    ['VTOL Warrior 4t, configured 1', 4, GroundMotionType.VTOL, 1, 1],
    ['VTOL Warrior 4t, configured 0', 4, GroundMotionType.VTOL, 0, 1],
  ])('%s derives %s', (_label, tonnage, motionType, configured, crew) => {
    expect(derivedCrew(tonnage, motionType, configured)).toBe(crew);
  });

  it('raises no crew rule', () => {
    for (const input of [manticoreInput(), vtolWarriorInput()])
      expect(
        validateVehicleConstruction(input).errors.map((e) => e.ruleId),
      ).not.toContain('VAL-VEHICLE-CREW');
  });
});

describe('VAL-VEHICLE-POWER-AMP', () => {
  it('valid: fusion engine — no power amps required', () => {
    const result = validateVehicleConstruction(
      manticoreInput({ energyWeaponWeight: 5, powerAmpWeight: 0 }),
    );
    const ampErrors = result.errors.filter(
      (e) => e.ruleId === 'VAL-VEHICLE-POWER-AMP',
    );
    expect(ampErrors).toHaveLength(0);
  });

  it('error: ICE engine with energy weapons and missing power amps', () => {
    // Wheeled ICE vehicle — legally can use ICE (not hover)
    const result = validateVehicleConstruction({
      tonnage: 30,
      motionType: GroundMotionType.WHEELED,
      engineType: EngineType.ICE,
      cruiseMP: 4,
      turretType: TurretType.NONE,
      turretEquipmentWeight: 0,
      turretStructureWeight: 0,
      secondaryTurretEquipmentWeight: 0,
      secondaryTurretStructureWeight: 0,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: {
        Front: 8,
        Left: 6,
        Right: 6,
        Rear: 4,
        Turret: 0,
        Body: 0,
      },
      energyWeaponWeight: 10, // has energy weapons
      powerAmpWeight: 0, // but no power amps declared
      structureType: VehicleStructureType.STANDARD,
    });
    const ampErrors = result.errors.filter(
      (e) => e.ruleId === 'VAL-VEHICLE-POWER-AMP',
    );
    expect(ampErrors.length).toBeGreaterThan(0);
  });

  it('valid: ICE engine with energy weapons AND correct power amps', () => {
    // 10t energy weapons → 1t power amps needed
    const result = validateVehicleConstruction({
      tonnage: 30,
      motionType: GroundMotionType.WHEELED,
      engineType: EngineType.ICE,
      cruiseMP: 4,
      turretType: TurretType.NONE,
      turretEquipmentWeight: 0,
      turretStructureWeight: 0,
      secondaryTurretEquipmentWeight: 0,
      secondaryTurretStructureWeight: 0,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: {
        Front: 8,
        Left: 6,
        Right: 6,
        Rear: 4,
        Turret: 0,
        Body: 0,
      },
      energyWeaponWeight: 10,
      powerAmpWeight: 1,
      structureType: VehicleStructureType.STANDARD,
    });
    const ampErrors = result.errors.filter(
      (e) => e.ruleId === 'VAL-VEHICLE-POWER-AMP',
    );
    expect(ampErrors).toHaveLength(0);
  });
});

// =============================================================================
// §10.4  Integration: legal 40t tracked tank end-to-end
// =============================================================================

describe('Integration: legal 40t tracked tank', () => {
  it('passes all VAL-VEHICLE-* rules with a minimal-but-valid build', () => {
    const result = validateVehicleConstruction({
      tonnage: 40,
      motionType: GroundMotionType.TRACKED,
      engineType: EngineType.STANDARD,
      cruiseMP: 4, // rating = 160, well within 400
      turretType: TurretType.SINGLE,
      turretEquipmentWeight: 6,
      turretStructureWeight: 1, // 10% of 6t = 0.6 → ceil-to-half = 1.0
      secondaryTurretEquipmentWeight: 0,
      secondaryTurretStructureWeight: 0,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: {
        Front: 16, // max at 40t front = 2 × 10 = 20 ✓
        Left: 12,
        Right: 12,
        Rear: 8,
        Turret: 8,
        Body: 0,
      },
      energyWeaponWeight: 0,
      powerAmpWeight: 0,
      structureType: VehicleStructureType.STANDARD,
    });

    expect(result.isValid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });
});
