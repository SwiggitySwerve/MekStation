/**
 * Scoped proof for:
 * 1. Aerospace component armor tonnage cap separation (`isOverWeightCap` /
 *    `assessWeightCap`) vs whole-unit tonnage (`isUnitOverweight`) at
 *    `sourceValidation.ts:66,137` and `validationRules.ts:355` (valid `0` t
 *    armor cap when SI=0 or small capital craft vs invalid whole-unit `0` t).
 * 2. Live editor FixedWingSupport armor validation at `validationRules.ts:341`
 *    delegating to the shared FWS projection (`projectAerospaceEditorMassDocument`)
 *    and validation owner (`validateFixedWingSupportSourceArmor`) without
 *    duplicated math, repeated errors, defaulting missing facts to zero, or
 *    losing mixed tech, separate protection, BAR material, or armor side.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSmallCraft.java:133-139,514-528` (`maxArmorWeight`, `correctArmor`: `armor > maxArmor`)
 *   - `TestAdvancedAerospace.java:140-152,617-632` (`maxArmorWeight`, `correctArmor`: `armor > maxArmor`)
 *   - `TestSupportVehicle.java:585-639,1040-1075,1284-1297` (`maxArmorFactor`, `armorWeightPerPoint`,
 *     BAR 2..10 & tech-rating max, non-BAR Armored Chassis Mod)
 *   - `TestEntity.java:1106-1168` (`correctArmorOverAllocation`)
 *   - `BLKFixedWingSupportFile.java:73-177`, `BLKFile.java:484-532,1950-1958`
 *   - `FixedWingSupport.java:57-134`
 * - `megameklab`: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 *   - `MVFArmorView.java:225,268-277,298-308`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import {
  AerospaceArc,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';

import type {
  AerospaceEditorMassState,
  AerospaceEditorSourceOnlyFacts,
} from '../editorMassTypes';
import type { Source } from '../sourceWeight';

import { projectAerospaceEditorMassDocument } from '../editorMassDocument';
import { validateFixedWingSupportEditorArmor } from '../fixedWingSupportValidation';
import {
  assessAerospaceSource,
  validateAerospaceSource,
} from '../sourceValidation';
import {
  validateAerospaceUnit,
  type AerospaceValidationInput,
} from '../validationRules';

function makeFwsState(
  overrides: Partial<AerospaceEditorMassState> = {},
): AerospaceEditorMassState {
  const base = createDefaultAerospaceState({
    id: 'fws-editor-val-probe',
    name: 'FWS Validation Probe',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    isConventional: true,
    isFixedWingSupport: true,
  });
  return {
    ...base,
    safeThrust: 4,
    structuralIntegrity: 4,
    fuelPoints: 400,
    structuralTechRating: 3,
    engineTechRating: 3,
    armorTechRating: 3,
    usesBarArmor: true,
    barRating: 6,
    barMaterialRating: undefined,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: {
      [AerospaceLocation.NOSE]: 10,
      [AerospaceLocation.LEFT_WING]: 10,
      [AerospaceLocation.RIGHT_WING]: 10,
      [AerospaceLocation.AFT]: 10,
    },
    equipment: [],
    ...overrides,
  };
}

function fwsValidationInputFromState(
  state: AerospaceEditorMassState,
  sourceOnly?: AerospaceEditorSourceOnlyFacts,
): AerospaceValidationInput {
  return {
    tonnage: state.tonnage,
    isFixedWingSupport: true,
    subType: state.aerospaceSubType,
    engineType: state.aerospaceEngineType,
    safeThrust: state.safeThrust,
    structuralIntegrity: state.structuralIntegrity,
    fuelTons: 5,
    arcArmor: {
      [AerospaceArc.NOSE]: state.armorAllocation[AerospaceLocation.NOSE],
      [AerospaceArc.LEFT_WING]:
        state.armorAllocation[AerospaceLocation.LEFT_WING],
      [AerospaceArc.RIGHT_WING]:
        state.armorAllocation[AerospaceLocation.RIGHT_WING],
      [AerospaceArc.AFT]: state.armorAllocation[AerospaceLocation.AFT],
    },
    quartersTons: 0,
    crewCount: 0,
    fixedWingSupport: {
      state,
      ...(sourceOnly ? { sourceOnly } : {}),
    },
  };
}

function armorErrors(input: AerospaceValidationInput): string[] {
  return validateAerospaceUnit(input)
    .filter(
      (e) =>
        e.ruleId === 'VAL-AERO-ARMOR-TOTAL' || e.ruleId === 'VAL-AERO-ARC-MAX',
    )
    .map((e) => e.message);
}

describe('Component armor tonnage caps (isOverWeightCap / assessWeightCap) vs whole-unit tonnage', () => {
  describe('sourceValidation.ts:66 (native BLK sourceArmorErrors)', () => {
    it('accepts zero armor on a zero-cap SmallCraft (SI=0) and rejects positive armor over 0t cap', () => {
      const zeroCapSmallCraft: IBlkDocument = {
        blockVersion: 1,
        version: 'MAM0',
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        name: 'Zero Cap Craft',
        model: 'ZC-1',
        year: 3050,
        type: 'IS Level 2',
        motionType: 'Aerodyne',
        tonnage: 100,
        safeThrust: 0,
        structuralIntegrity: 0,
        heatsinks: 0,
        sinkType: 0,
        fuel: 0,
        armorType: 41,
        armor: [0, 0, 0, 0],
        crew: 6,
        transporters: ['crewquarters:42:0:1'],
        equipmentByLocation: {},
        rawTags: { UnitType: 'SmallCraft' },
      };

      const validErrors = validateAerospaceSource(zeroCapSmallCraft).filter(
        (e) => /Total armor/.test(e),
      );
      expect(validErrors).toEqual([]);

      const overZeroCap: IBlkDocument = {
        ...zeroCapSmallCraft,
        rawTags: { UnitType: 'SmallCraft', armorWeight: '0.5' },
      };
      expect(validateAerospaceSource(overZeroCap)).toContain(
        'Total armor,0.5 tons, is greater than the maximum: 0.0',
      );
    });

    it('accepts zero armor on zero-cap Warship (SI*tonnage < 25000) and Jumpship (SI*tonnage < 900) and rejects 0.5t', () => {
      // TestAdvancedAerospace.java:144: floor(1 * 20000 / 50000, HALF_TON) = 0.0
      const zeroCapWarship: IBlkDocument = {
        blockVersion: 1,
        version: 'MAM0',
        unitType: 'Warship',
        mappedUnitType: UnitType.WARSHIP,
        name: 'Zero Cap Warship',
        model: 'ZCW-1',
        year: 3050,
        type: 'IS Level 3',
        tonnage: 20000,
        safeThrust: 0,
        structuralIntegrity: 1,
        heatsinks: 0,
        sinkType: 0,
        fuel: 0,
        armorType: 41,
        armor: [0, 0, 0, 0, 0, 0],
        crew: 6,
        officers: 1,
        transporters: ['crewquarters:42:0:1'],
        equipmentByLocation: {},
        rawTags: { UnitType: 'Warship', kf_core: '1', sail: '0' },
      };

      expect(
        validateAerospaceSource(zeroCapWarship).filter((e) =>
          /Total armor/.test(e),
        ),
      ).toEqual([]);
      expect(
        validateAerospaceSource({
          ...zeroCapWarship,
          rawTags: { ...zeroCapWarship.rawTags, armorWeight: '0.5' },
        }),
      ).toContain('Total armor, 0.5 tons, is greater than the maximum: 0.0');

      // TestAdvancedAerospace.java:150: floor(1 * 500 / 1800, HALF_TON) = 0.0
      const zeroCapJumpship: IBlkDocument = {
        ...zeroCapWarship,
        unitType: 'Jumpship',
        mappedUnitType: UnitType.JUMPSHIP,
        tonnage: 500,
        rawTags: { UnitType: 'Jumpship', kf_core: '1', sail: '0' },
      };
      expect(
        validateAerospaceSource(zeroCapJumpship).filter((e) =>
          /Total armor/.test(e),
        ),
      ).toEqual([]);
      expect(
        validateAerospaceSource({
          ...zeroCapJumpship,
          rawTags: { ...zeroCapJumpship.rawTags, armorWeight: '0.5' },
        }),
      ).toContain('Total armor, 0.5 tons, is greater than the maximum: 0.0');
    });

    it('keeps strict 0t armor cap tolerance (no +0.25t whole-unit aero allowance)', () => {
      // SI=8 Aerodyne SmallCraft -> maxArmorWeight = floor(8 * 4.5, 0.5) = 36.0 t
      const overByQuarterTon: IBlkDocument = {
        blockVersion: 1,
        version: 'MAM0',
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        name: 'Strict Cap Craft',
        model: 'SC-1',
        year: 3050,
        type: 'IS Level 2',
        motionType: 'Aerodyne',
        tonnage: 200,
        safeThrust: 0,
        structuralIntegrity: 8,
        heatsinks: 0,
        sinkType: 0,
        fuel: 0,
        armorType: 41,
        armor: [0, 0, 0, 0],
        crew: 6,
        transporters: ['crewquarters:42:0:1'],
        equipmentByLocation: {},
        rawTags: { UnitType: 'SmallCraft', armorWeight: '36.25' },
      };

      expect(validateAerospaceSource(overByQuarterTon)).toContain(
        'Total armor,36.25 tons, is greater than the maximum: 36.0',
      );
    });
  });

  describe('sourceValidation.ts:137 (non-native small-craft projection) vs whole-unit tonnage (:114)', () => {
    const baseSmallProjection: Source = {
      unitType: 'SmallCraft',
      tonnage: 100,
      safeThrust: 0,
      structuralIntegrity: 0,
      year: 3050,
      type: 'IS Level 2',
      motionType: 'Aerodyne',
      heatsinks: 0,
      fuel: 0,
      armor: [0, 0, 0, 0],
      rawTags: {},
      crew: 6,
      transporters: ['crewquarters:42:0:1'],
    };

    it('accepts 0t armor against 0t cap (SI=0) and rejects positive armor over 0t cap', () => {
      expect(
        validateAerospaceSource(baseSmallProjection).filter((e) =>
          /Total armor/.test(e),
        ),
      ).toEqual([]);

      expect(
        validateAerospaceSource({
          ...baseSmallProjection,
          armor: [16, 0, 0, 0], // 1.0 t armor > 0.0 t max
        }),
      ).toContain('Total armor,1.0 tons, is greater than the maximum: 0.0');
    });

    it('still fails closed on nonpositive whole-unit tonnage (control for :114)', () => {
      const zeroTonnage = assessAerospaceSource({
        ...baseSmallProjection,
        tonnage: 0,
      });
      expect(
        zeroTonnage.errors.some((e) =>
          /^Construction weight unavailable:/i.test(e),
        ),
      ).toBe(true);
    });
  });

  describe('validationRules.ts:355 (live SmallCraft editor armor cap)', () => {
    const baseSmallCraftInput: AerospaceValidationInput = {
      tonnage: 200,
      subType: AerospaceSubType.SMALL_CRAFT,
      engineType: AerospaceEngineType.FUSION,
      safeThrust: 4,
      structuralIntegrity: 0,
      fuelTons: 20,
      arcArmor: {},
      quartersTons: 20,
      crewCount: 4,
      smallCraftArmor: {
        tonnage: 200,
        structuralIntegrity: 0,
        motionType: AerospaceMotionType.AERODYNE,
        techBase: TechBase.INNER_SPHERE,
        armorType: ArmorTypeEnum.STANDARD,
        armorTonnage: 0,
      },
    };

    it('accepts 0t armor when small-craft maximumTonnage is 0 (SI=0) and rejects > 0t strictly', () => {
      expect(armorErrors(baseSmallCraftInput)).toEqual([]);

      expect(
        armorErrors({
          ...baseSmallCraftInput,
          smallCraftArmor: {
            ...baseSmallCraftInput.smallCraftArmor!,
            armorTonnage: 0.004,
          },
        }),
      ).toEqual([]);

      expect(
        armorErrors({
          ...baseSmallCraftInput,
          smallCraftArmor: {
            ...baseSmallCraftInput.smallCraftArmor!,
            armorTonnage: 0.005,
          },
        }),
      ).toEqual([
        'Armor tonnage (0.01t) exceeds the small-craft maximum of 0t',
      ]);

      expect(
        armorErrors({
          ...baseSmallCraftInput,
          smallCraftArmor: {
            ...baseSmallCraftInput.smallCraftArmor!,
            armorTonnage: 0.25,
          },
        }),
      ).toEqual([
        'Armor tonnage (0.25t) exceeds the small-craft maximum of 0t',
      ]);
    });

    it('still fails closed on negative/NaN armorTonnage or negative maximumTonnage (SI < 0)', () => {
      expect(
        armorErrors({
          ...baseSmallCraftInput,
          smallCraftArmor: {
            ...baseSmallCraftInput.smallCraftArmor!,
            armorTonnage: -0.5,
          },
        }),
      ).toContain('Armor tonnage is unavailable (small-craft maximum 0t)');

      expect(
        armorErrors({
          ...baseSmallCraftInput,
          smallCraftArmor: {
            ...baseSmallCraftInput.smallCraftArmor!,
            structuralIntegrity: -1,
            armorTonnage: 0,
          },
        }),
      ).toContain('Armor tonnage is unavailable (small-craft maximum -4.5t)');
    });
  });
});

describe('Live editor FixedWingSupport armor validation (validationRules.ts:341)', () => {
  describe('minimal FWS validateAerospaceUnit input (tonnage + arcArmor without full editor state)', () => {
    it.each([
      [4.999, 8],
      [5, 9],
      [50, 54],
      [100.5, 104],
      [200, 204],
    ] as const)(
      'enforces TestSupportVehicle.maxArmorFactor (%s t -> max %i) without fabricating missing material facts',
      (tonnage, maxArmor) => {
        const base: AerospaceValidationInput = {
          tonnage,
          isFixedWingSupport: true,
          subType: AerospaceSubType.CONVENTIONAL_FIGHTER,
          engineType: AerospaceEngineType.ICE,
          safeThrust: 4,
          structuralIntegrity: 4,
          fuelTons: 5,
          arcArmor: { [AerospaceArc.NOSE]: maxArmor },
          quartersTons: 0,
          crewCount: 0,
        };

        // At FWS max (notably 54 > CF max 50 at 50 t): valid and no fabricated BAR/ACM errors.
        expect(armorErrors(base)).toEqual([]);

        // Over FWS max (max + 1): fails with canonical max-armor error.
        expect(
          armorErrors({
            ...base,
            arcArmor: { [AerospaceArc.NOSE]: maxArmor + 1 },
          }),
        ).toEqual([
          `Total armor (${maxArmor + 1}) exceeds maximum (${maxArmor})`,
        ]);
      },
    );

    it('rejects 80 pts on a 50t FWS (previously skipped) and rejects NaN/negative/fractional arc values', () => {
      const base: AerospaceValidationInput = {
        tonnage: 50,
        isFixedWingSupport: true,
        subType: AerospaceSubType.CONVENTIONAL_FIGHTER,
        engineType: AerospaceEngineType.ICE,
        safeThrust: 4,
        structuralIntegrity: 4,
        fuelTons: 5,
        arcArmor: { [AerospaceArc.NOSE]: 80 },
        quartersTons: 0,
        crewCount: 0,
      };
      expect(armorErrors(base)).toEqual([
        'Total armor (80) exceeds maximum (54)',
      ]);

      for (const bad of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
        expect(
          armorErrors({ ...base, arcArmor: { [AerospaceArc.NOSE]: bad } }),
        ).toEqual(['Armor allocation must be non-negative whole points']);
      }

      // Non-positive tonnage reports VAL-AERO-TONNAGE without bogus exceeds-maximum(0).
      expect(
        armorErrors({
          ...base,
          tonnage: 0,
          arcArmor: { [AerospaceArc.NOSE]: 10 },
        }),
      ).toEqual([]);
    });
  });

  describe('full live editor FWS state via shared projection + validateFixedWingSupportSourceArmor', () => {
    it('enforces max armor points, BAR over-allocation, and BAR tech-rating max (including at 0 pts) without duplicate errors', () => {
      // 1) Over max armor (55 > 54 on 50t): reported once, no duplicate over-allocation.
      const overMax = makeFwsState({
        tonnage: 50,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 55,
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.RIGHT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      });
      expect(armorErrors(fwsValidationInputFromState(overMax))).toEqual([
        'Total armor (55) exceeds maximum (54)',
      ]);

      // 2) Small FWS BAR 2 Tech B over-allocation (6 > 5, passes at 5).
      const smallOver = makeFwsState({
        tonnage: 4.999,
        barRating: 2,
        armorTechRating: 1, // Tech B: 0.025 t/pt -> 6 pts = 0.15 t -> floor(0.15/0.025) = 5
        armorAllocation: {
          [AerospaceLocation.NOSE]: 6,
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.RIGHT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      });
      expect(armorErrors(fwsValidationInputFromState(smallOver))).toEqual([
        'Armor allocated (6) exceeds the 5 points its armor tonnage provides',
      ]);
      expect(
        armorErrors(
          fwsValidationInputFromState({
            ...smallOver,
            armorAllocation: {
              ...smallOver.armorAllocation,
              [AerospaceLocation.NOSE]: 5,
            },
          }),
        ),
      ).toEqual([]);

      // 3) BAR 10 at Tech C: fails at 0 pts (tech rating max) and at 64 pts (over-alloc + tech rating max).
      const bar10TechCZero = makeFwsState({
        tonnage: 100,
        barRating: 10,
        armorTechRating: 2,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 0,
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.RIGHT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      });
      expect(armorErrors(fwsValidationInputFromState(bar10TechCZero))).toEqual([
        'BAR 10 exceeds maximum for armor tech rating C.',
      ]);

      const bar10TechC64 = makeFwsState({
        ...bar10TechCZero,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 16,
          [AerospaceLocation.LEFT_WING]: 16,
          [AerospaceLocation.RIGHT_WING]: 16,
          [AerospaceLocation.AFT]: 16,
        },
      });
      expect(armorErrors(fwsValidationInputFromState(bar10TechC64))).toEqual([
        'Armor allocated (64) exceeds the 0 points its armor tonnage provides',
        'BAR 10 exceeds maximum for armor tech rating C.',
      ]);
    });

    it('preserves split BAR material vs protection, absent protection, invalid protection (no duplicate error), and invalid BAR material without falling back', () => {
      // Split BAR: material 7, protection 5 at Tech B (1): BAR 5 is legal at Tech B, BAR 7 is NOT.
      const splitBarTechB = makeFwsState({
        tonnage: 50,
        usesBarArmor: true,
        barMaterialRating: 7,
        barRating: 5,
        armorTechRating: 1, // Tech B max BAR is 5
        armorAllocation: {
          [AerospaceLocation.NOSE]: 0,
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.RIGHT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      });
      expect(armorErrors(fwsValidationInputFromState(splitBarTechB))).toEqual([
        'BAR 5 exceeds maximum for armor tech rating B.',
      ]);

      // Split BAR at Tech D (3) is legal.
      expect(
        armorErrors(
          fwsValidationInputFromState({
            ...splitBarTechB,
            armorTechRating: 3,
          }),
        ),
      ).toEqual([]);

      // BAR material with absent protection -> single BAR range error.
      const barNoProtection = makeFwsState({
        usesBarArmor: true,
        barMaterialRating: 7,
        barRating: undefined,
      });
      expect(armorErrors(fwsValidationInputFromState(barNoProtection))).toEqual(
        ['Armor must have a BAR between 2 and 10.'],
      );

      // BAR material with invalid protection (11) -> single BAR range error (NO repeated gap!).
      const barInvalidProtection = makeFwsState({
        usesBarArmor: true,
        barMaterialRating: 7,
        barRating: 11,
      });
      expect(
        armorErrors(fwsValidationInputFromState(barInvalidProtection)),
      ).toEqual(['Armor must have a BAR between 2 and 10.']);

      // Invalid BAR material (11) paired with valid protection (6) at Tech B:
      // must NOT silently infer BAR 6 material and fabricate a Tech B BAR 6 error!
      const invalidMaterialValidProtection = makeFwsState({
        tonnage: 50,
        usesBarArmor: true,
        barMaterialRating: 11,
        barRating: 6,
        armorTechRating: 1, // Tech B would reject BAR 6 if wrongly inferred!
        armorAllocation: {
          [AerospaceLocation.NOSE]: 10,
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.RIGHT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      });
      expect(
        armorErrors(
          fwsValidationInputFromState(invalidMaterialValidProtection),
        ),
      ).toEqual(['Fixed-Wing Support requires BAR rating (2-10)']);

      // BAR mode with neither barRating nor barMaterialRating: single BAR error, never misclassified as non-BAR.
      const barMissingBoth = makeFwsState({
        usesBarArmor: true,
        barRating: undefined,
        barMaterialRating: undefined,
      });
      const missingBothErrors = armorErrors(
        fwsValidationInputFromState(barMissingBoth),
      );
      expect(missingBothErrors).toEqual([
        'Fixed-Wing Support requires BAR rating (2-10)',
      ]);
      expect(missingBothErrors).not.toContain(
        'Advanced armor requires the Armored Chassis Mod.',
      );
    });

    it('validates non-BAR Commercial and Standard armor (including separate protection, Armored Chassis Mod, and no BAR tech-rating requirement)', () => {
      const armoredChassisMount = {
        id: 'acm-1',
        equipmentId: 'Armored Chassis',
        name: 'Armored Chassis',
        location: AerospaceLocation.FUSELAGE,
      };

      // Commercial (10) with separate protection barRating=5 at Tech A (0), missing Armored Chassis Mod:
      const commercialMissingAcm = makeFwsState({
        usesBarArmor: false,
        armorType: ArmorTypeEnum.COMMERCIAL,
        barRating: 5,
        armorTechRating: 0, // Tech A — must NOT trigger BAR tech-rating error on non-BAR armor
        armorAllocation: {
          [AerospaceLocation.NOSE]: 6,
          [AerospaceLocation.LEFT_WING]: 6,
          [AerospaceLocation.RIGHT_WING]: 6,
          [AerospaceLocation.AFT]: 5, // 23 pts (fits 1.0t Commercial)
        },
        equipment: [],
      });
      expect(
        armorErrors(fwsValidationInputFromState(commercialMissingAcm)),
      ).toEqual(['Advanced armor requires the Armored Chassis Mod.']);

      // With Armored Chassis Mod: 23 pts passes, 24 pts fails Commercial over-allocation (24 > 23).
      expect(
        armorErrors(
          fwsValidationInputFromState({
            ...commercialMissingAcm,
            equipment: [armoredChassisMount],
          }),
        ),
      ).toEqual([]);
      expect(
        armorErrors(
          fwsValidationInputFromState({
            ...commercialMissingAcm,
            equipment: [armoredChassisMount],
            armorAllocation: {
              [AerospaceLocation.NOSE]: 6,
              [AerospaceLocation.LEFT_WING]: 6,
              [AerospaceLocation.RIGHT_WING]: 6,
              [AerospaceLocation.AFT]: 6, // 24 pts -> over-allocated
            },
          }),
        ),
      ).toEqual([
        'Armor allocated (24) exceeds the 23 points its armor tonnage provides',
      ]);

      // Non-BAR Standard (0) with usesBarArmor: false and barRating=10 at Tech C (2):
      // requires Armored Chassis, checks 16 pts/t over-allocation (32 > 31), and does NOT emit BAR 10 Tech C error.
      const nonBarStandard = makeFwsState({
        usesBarArmor: false,
        armorType: ArmorTypeEnum.STANDARD,
        barRating: 10,
        armorTechRating: 2,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 8,
          [AerospaceLocation.LEFT_WING]: 8,
          [AerospaceLocation.RIGHT_WING]: 8,
          [AerospaceLocation.AFT]: 8, // 32 pts -> > 31
        },
        equipment: [],
      });
      expect(armorErrors(fwsValidationInputFromState(nonBarStandard))).toEqual([
        'Armor allocated (32) exceeds the 31 points its armor tonnage provides',
        'Advanced armor requires the Armored Chassis Mod.',
      ]);

      // Non-BAR with contradictory barMaterialRating or out-of-range barRating surfaces explicit error.
      const nonBarWithContradictoryMaterial = makeFwsState({
        usesBarArmor: false,
        armorType: ArmorTypeEnum.COMMERCIAL,
        barRating: 5,
        barMaterialRating: 7,
        armorTechRating: undefined,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 5,
          [AerospaceLocation.LEFT_WING]: 5,
          [AerospaceLocation.RIGHT_WING]: 5,
          [AerospaceLocation.AFT]: 5,
        },
        equipment: [armoredChassisMount],
      });
      expect(
        armorErrors(
          fwsValidationInputFromState(nonBarWithContradictoryMaterial),
        ),
      ).toEqual([
        'Fixed-Wing Support non-BAR armor cannot carry barMaterialRating',
      ]);
    });

    it('preserves explicit mixed tech, opposite armor side, sourceOnly overrides, and refuses unknown mixed chassisTechBase', () => {
      const armoredChassisMount = {
        id: 'acm-1',
        equipmentId: 'Armored Chassis',
        name: 'Armored Chassis',
        location: AerospaceLocation.FUSELAGE,
      };

      // Mixed (IS Chassis) + Clan FF at 150t, 143 pts -> 7.5t -> floor(7.5/0.052)=144 >= 143 (VALID).
      const mixedIsWithClanFf = makeFwsState({
        tonnage: 150,
        techBase: TechBase.INNER_SPHERE,
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: TechBase.INNER_SPHERE,
        usesBarArmor: false,
        armorType: ArmorTypeEnum.FERRO_FIBROUS_CLAN,
        barRating: undefined,
        armorTechRating: undefined, // non-BAR does not require armorTechRating
        armorAllocation: {
          [AerospaceLocation.NOSE]: 40,
          [AerospaceLocation.LEFT_WING]: 35,
          [AerospaceLocation.RIGHT_WING]: 35,
          [AerospaceLocation.AFT]: 33,
        },
        equipment: [armoredChassisMount],
      });
      expect(
        armorErrors(fwsValidationInputFromState(mixedIsWithClanFf)),
      ).toEqual([]);

      // Mixed (Clan Chassis) + IS FF at 150t, 143 pts -> 8.0t -> floor(8.0/0.056)=142 < 143 (OVER-ALLOCATED).
      const mixedClanWithIsFf = makeFwsState({
        ...mixedIsWithClanFf,
        techBase: TechBase.CLAN,
        chassisTechBase: TechBase.CLAN,
        armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
      });
      expect(
        armorErrors(fwsValidationInputFromState(mixedClanWithIsFf)),
      ).toEqual([
        'Armor allocated (143) exceeds the 142 points its armor tonnage provides',
      ]);

      // Kilogram (<5t) boundary: Mixed (IS Chassis) + Clan FF 8 pts valid vs IS FF 8 pts over-allocated (8 > 7).
      const smallMixedClanFf = makeFwsState({
        ...mixedIsWithClanFf,
        tonnage: 4.999,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 8,
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.RIGHT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      });
      expect(
        armorErrors(fwsValidationInputFromState(smallMixedClanFf)),
      ).toEqual([]);
      expect(
        armorErrors(
          fwsValidationInputFromState({
            ...smallMixedClanFf,
            armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
          }),
        ),
      ).toEqual([
        'Armor allocated (8) exceeds the 7 points its armor tonnage provides',
      ]);

      // sourceOnly armorTypeCode + armorTechLevel preserved until armorType diverges from baseline.
      expect(
        armorErrors(
          fwsValidationInputFromState(
            {
              ...mixedIsWithClanFf,
              armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
            },
            {
              armorTypeCode: 1,
              armorTechLevel: 2, // Clan FF via sourceOnly
              baselineArmorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
            },
          ),
        ),
      ).toEqual([]);

      // Mixed tech missing chassisTechBase fails honestly (does not default to IS or Clan) AND checks max armor.
      const mixedUnknownChassis = makeFwsState({
        tonnage: 50,
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: undefined,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 55, // > 54 max
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.RIGHT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      });
      expect(
        armorErrors(fwsValidationInputFromState(mixedUnknownChassis)),
      ).toEqual([
        'Total armor (55) exceeds maximum (54)',
        'Mixed-tech aerospace design is missing chassis tech base (Inner Sphere or Clan)',
      ]);
    });

    it('never fabricates Tech F over-allocation or substitutes structuralTechRating when armorTechRating is missing/invalid', () => {
      // BAR 5 at Tech F (5) has 0.025 t/pt -> 6 pts on 4.999t would falsely trigger 6 > 5 if defaulted to Tech F!
      const missingTechRating = makeFwsState({
        tonnage: 4.999,
        usesBarArmor: true,
        barRating: 5,
        structuralTechRating: undefined,
        armorTechRating: undefined,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 6,
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.RIGHT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      });
      expect(
        armorErrors(fwsValidationInputFromState(missingTechRating)),
      ).toEqual([
        'Fixed-Wing Support with allocated armor requires Armor Tech Rating (A-F)',
      ]);

      // Explicitly invalid armorTechRating (9) with valid structuralTechRating (2 = Tech C) must NOT silently substitute Tech C.
      const invalidArmorTechWithStructC = makeFwsState({
        tonnage: 100,
        usesBarArmor: true,
        barRating: 10,
        structuralTechRating: 2,
        armorTechRating: 9,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 10,
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.RIGHT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      });
      expect(
        armorErrors(fwsValidationInputFromState(invalidArmorTechWithStructC)),
      ).toEqual([
        'Fixed-Wing Support with allocated armor requires Armor Tech Rating (A-F)',
      ]);

      // Missing armorTechRating still checks max armor AND BAR 2..10 range.
      const missingTechAndBadBarAndOverMax = makeFwsState({
        tonnage: 4.999,
        usesBarArmor: true,
        barMaterialRating: 7,
        barRating: undefined,
        structuralTechRating: undefined,
        armorTechRating: undefined,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 9, // > 8 max
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.RIGHT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      });
      expect(
        armorErrors(
          fwsValidationInputFromState(missingTechAndBadBarAndOverMax),
        ),
      ).toEqual([
        'Total armor (9) exceeds maximum (8)',
        'Armor must have a BAR between 2 and 10.',
        'Fixed-Wing Support with allocated armor requires Armor Tech Rating (A-F)',
      ]);
    });

    it('agrees with validateAerospaceSource(projected.document) on complete BAR and non-BAR FWS designs', () => {
      const states = [
        makeFwsState({
          tonnage: 50,
          barRating: 6,
          armorTechRating: 3,
          armorAllocation: {
            [AerospaceLocation.NOSE]: 14,
            [AerospaceLocation.LEFT_WING]: 14,
            [AerospaceLocation.RIGHT_WING]: 13,
            [AerospaceLocation.AFT]: 13, // 54 <= 54
          },
        }),
        makeFwsState({
          tonnage: 4.999,
          barRating: 2,
          armorTechRating: 1,
          armorAllocation: {
            [AerospaceLocation.NOSE]: 6,
            [AerospaceLocation.LEFT_WING]: 0,
            [AerospaceLocation.RIGHT_WING]: 0,
            [AerospaceLocation.AFT]: 0,
          },
        }),
        makeFwsState({
          tonnage: 50,
          usesBarArmor: false,
          armorType: ArmorTypeEnum.COMMERCIAL,
          barRating: 5,
          armorTechRating: 0,
          armorAllocation: {
            [AerospaceLocation.NOSE]: 6,
            [AerospaceLocation.LEFT_WING]: 6,
            [AerospaceLocation.RIGHT_WING]: 6,
            [AerospaceLocation.AFT]: 6,
          },
        }),
      ];

      for (const state of states) {
        const projected = projectAerospaceEditorMassDocument(state);
        expect(projected.document).toBeDefined();
        const nativeProjectedDoc: IBlkDocument = {
          ...projected.document!,
          rawTags: {
            UnitType: projected.document!.unitType,
            ...projected.document!.rawTags,
          },
        };
        const sourceArmorErrs = validateAerospaceSource(
          nativeProjectedDoc,
        ).filter((e) =>
          /Total armor|Armor allocated|Armored Chassis|BAR /.test(e),
        );
        expect(validateFixedWingSupportEditorArmor(state)).toEqual(
          sourceArmorErrs,
        );
        expect(armorErrors(fwsValidationInputFromState(state))).toEqual(
          sourceArmorErrs,
        );
      }
    });
  });
});
