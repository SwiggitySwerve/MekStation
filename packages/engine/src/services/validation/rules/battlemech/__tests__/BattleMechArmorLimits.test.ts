import {
  UnitLoaderService,
  type IRawSerializedUnit,
} from '@/services/units/unitLoaderService';
import {
  initializeUnitValidationRules,
  resetUnitValidationRules,
} from '@/services/validation/initializeUnitValidation';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { createDefaultUnitState, type UnitState } from '@/stores/unitState';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { Era, RulesLevel, TechBase } from '@/types/enums';
import { MechConfiguration, UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  type IValidatableUnit,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import { getMaxArmorForLocation } from '@/utils/construction/armorCalculations';
import { getEditorMechWeight } from '@/utils/construction/editorMechWeight';
import {
  getMechConstructionSelections,
  projectMechValidation,
} from '@/utils/validation/mechValidationProjection';
import { ArmorMaximumRule } from '@/utils/validation/rules/StandardValidationRules.armor';

import scorpionJson from '../../../../../../../../public/data/units/battlemechs/1-age-of-war/standard/Scorpion SCP-1N.json';
import atlasJson from '../../../../../../../../public/data/units/battlemechs/3-succession-wars/standard/Atlas AS7-A.json';
import sneedeJson from '../../../../../../../../public/data/units/battlemechs/3-succession-wars/standard/Hybrid Rifleman RFL-3N (Sneede).json';
import zeusXJson from '../../../../../../../../public/data/units/battlemechs/4-clan-invasion/standard/Zeus-X ZEU-X.json';
import omegaJson from '../../../../../../../../public/data/units/battlemechs/5-civil-war/standard/Omega SHP-4X.json';
import gustavJson from '../../../../../../../../public/data/units/battlemechs/5-civil-war/standard/Schwerer Gustav Unknown.json';
import aresJson from '../../../../../../../../public/data/units/battlemechs/6-dark-age/experimental/Ares ARS-V1 Zeus.json';

function loadState(raw: unknown): UnitState {
  return new UnitLoaderService().mapToUnitState(
    raw as IRawSerializedUnit,
    true,
  );
}

function validateMechState(state: UnitState) {
  initializeUnitValidationRules();
  const selections = getMechConstructionSelections(state);
  const { weights } = getEditorMechWeight(
    state.tonnage,
    selections,
    state.armorTonnage,
    state.configuration,
  );
  const input = projectMechValidation(state, {
    totalStructuralWeight: weights.totalStructuralWeight,
    equipmentRegistryReady: false,
    equipmentCatalog: [],
  });
  return validateUnit(input);
}

function getArmorLimitRule(result: ReturnType<typeof validateUnit>) {
  return result.results.find((rule) => rule.ruleId === 'VAL-BM-013');
}

describe('BattleMech armor maximum and over-allocation validation (TestMek.correctArmor)', () => {
  beforeEach(() => {
    resetUnitValidationRules();
    initializeUnitValidationRules();
  });

  afterAll(() => {
    resetUnitValidationRules();
  });

  describe('per-location head maxima (TestMek.java:685-692, Mek.java:7167-7169)', () => {
    it('accepts head armor 9 and rejects head armor 10 on 100t Atlas AS7-A', () => {
      const base = loadState(atlasJson);
      expect(getArmorLimitRule(validateMechState(base))?.passed).toBe(true);

      // Keep total weight within 100t by trading 1 pt from CT to Head so only head max fails.
      const mutated: UnitState = {
        ...base,
        armorAllocation: {
          ...base.armorAllocation,
          [MechLocation.HEAD]: 10,
          [MechLocation.CENTER_TORSO]:
            base.armorAllocation[MechLocation.CENTER_TORSO] - 1,
        },
      };
      const result = validateMechState(mutated);
      expect(result.isValid).toBe(false);
      expect(getArmorLimitRule(result)).toMatchObject({
        passed: false,
        errors: [
          expect.objectContaining({
            ruleId: 'VAL-BM-013',
            severity: UnitValidationSeverity.ERROR,
            field: 'armorAllocation.head',
            expected: '<= 9',
            actual: '10',
          }),
        ],
      });
    });

    it('accepts head armor 12 and rejects head armor 13 on 150t superheavy Omega SHP-4X', () => {
      expect(getMaxArmorForLocation(150, 'head')).toBe(12);
      expect(getMaxArmorForLocation(105, 'head')).toBe(12);
      expect(getMaxArmorForLocation(100, 'head')).toBe(9);

      const base = loadState(omegaJson);
      expect(base.armorAllocation[MechLocation.HEAD]).toBe(12);
      expect(getArmorLimitRule(validateMechState(base))?.passed).toBe(true);

      const mutated: UnitState = {
        ...base,
        armorAllocation: {
          ...base.armorAllocation,
          [MechLocation.HEAD]: 13,
          [MechLocation.CENTER_TORSO]:
            base.armorAllocation[MechLocation.CENTER_TORSO] - 1,
        },
      };
      const result = validateMechState(mutated);
      expect(result.isValid).toBe(false);
      expect(getArmorLimitRule(result)).toMatchObject({
        passed: false,
        errors: [
          expect.objectContaining({
            ruleId: 'VAL-BM-013',
            field: 'armorAllocation.head',
            expected: '<= 12',
            actual: '13',
          }),
        ],
      });
    });
  });

  describe('torso front + rear combined maxima (TestMek.java:694-702, Mek.java:2547-2549)', () => {
    it('enforces exact 2*IS on odd-IS torsos (100t CT IS=31 => max 62, not 47+16=63)', () => {
      const base = loadState(atlasJson);
      // 47 + 15 = 62 passes even though 47 == round(62 * 0.75)
      const atBoundary: UnitState = {
        ...base,
        armorAllocation: {
          ...base.armorAllocation,
          [MechLocation.CENTER_TORSO]: 47,
          centerTorsoRear: 15,
          [MechLocation.LEFT_ARM]: 0,
        },
      };
      expect(getArmorLimitRule(validateMechState(atBoundary))?.passed).toBe(
        true,
      );

      // 47 + 16 = 63 exceeds 2 * 31 = 62 (catches naive front.max + rear.max rounding sum!)
      const overBoundary: UnitState = {
        ...base,
        armorAllocation: {
          ...base.armorAllocation,
          [MechLocation.CENTER_TORSO]: 47,
          centerTorsoRear: 16,
          [MechLocation.LEFT_ARM]: 0,
        },
      };
      const result = validateMechState(overBoundary);
      expect(result.isValid).toBe(false);
      expect(getArmorLimitRule(result)).toMatchObject({
        passed: false,
        errors: [
          expect.objectContaining({
            ruleId: 'VAL-BM-013',
            field: 'armorAllocation.centerTorso',
            expected: '<= 62',
            actual: '63',
          }),
        ],
      });
    });

    it('allows unbalanced legal front/rear torso splits exceeding 75% UI ratio', () => {
      const state = createDefaultUnitState({
        name: 'Unbalanced 50t',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
      // 50t CT IS=16 => max 32. 31 front + 1 rear = 32 is legal even though 31 > 24 (75%).
      const mutated: UnitState = {
        ...state,
        armorTonnage: 10.5,
        armorAllocation: {
          ...state.armorAllocation,
          [MechLocation.CENTER_TORSO]: 31,
          centerTorsoRear: 1,
          [MechLocation.LEFT_TORSO]: 23,
          leftTorsoRear: 1,
          [MechLocation.RIGHT_TORSO]: 1,
          rightTorsoRear: 23,
        },
      };
      expect(getArmorLimitRule(validateMechState(mutated))?.passed).toBe(true);
    });

    it('rejects side torso front+rear overflow and rear-only overflow', () => {
      const state = createDefaultUnitState({
        name: 'Overflow ST',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
      // 50t LT/RT IS=12 => max 24
      const mutated: UnitState = {
        ...state,
        armorTonnage: 12,
        armorAllocation: {
          ...state.armorAllocation,
          [MechLocation.LEFT_TORSO]: 18,
          leftTorsoRear: 7, // 25 > 24
          [MechLocation.RIGHT_TORSO]: 0,
          rightTorsoRear: 25, // 25 > 24
        },
      };
      const rule = getArmorLimitRule(validateMechState(mutated));
      expect(rule?.passed).toBe(false);
      expect(rule?.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'armorAllocation.leftTorso',
            expected: '<= 24',
            actual: '25',
          }),
          expect.objectContaining({
            field: 'armorAllocation.rightTorso',
            expected: '<= 24',
            actual: '25',
          }),
        ]),
      );
    });
  });

  describe('configuration variants (Quad, QuadVee, Tripod, LAM, Ultralight, FrankenMek)', () => {
    it('uses leg internal structure for Quad and QuadVee front legs (QuadMek.java:306-315)', () => {
      const quad = loadState(scorpionJson); // 55t Quad: leg IS=13 => max 26 (arm would be 18)
      const atLegMax: UnitState = {
        ...quad,
        armorTonnage: 12,
        armorAllocation: {
          ...quad.armorAllocation,
          [MechLocation.FRONT_LEFT_LEG]: 26,
          [MechLocation.FRONT_RIGHT_LEG]: 26,
        },
      };
      expect(getArmorLimitRule(validateMechState(atLegMax))?.passed).toBe(true);

      const overLegMax: UnitState = {
        ...atLegMax,
        armorAllocation: {
          ...atLegMax.armorAllocation,
          [MechLocation.FRONT_LEFT_LEG]: 27,
        },
      };
      const rule = getArmorLimitRule(validateMechState(overLegMax));
      expect(rule?.passed).toBe(false);
      expect(rule?.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'armorAllocation.frontLeftLeg',
            expected: '<= 26',
            actual: '27',
          }),
        ]),
      );

      // QuadVee uses identical Quad leg caps
      const quadVee: UnitState = {
        ...overLegMax,
        configuration: MechConfiguration.QUADVEE,
      };
      expect(getArmorLimitRule(validateMechState(quadVee))?.passed).toBe(false);
    });

    it('checks Tripod center leg and superheavy head on 135t Ares ARS-V1 Zeus (TripodMek.java:263-273)', () => {
      const ares = loadState(aresJson); // 135t Tripod: head max 12, leg IS=28 => CL max 56
      expect(getArmorLimitRule(validateMechState(ares))?.passed).toBe(true);

      const overCenterLeg: UnitState = {
        ...ares,
        armorTonnage: 35,
        armorAllocation: {
          ...ares.armorAllocation,
          [MechLocation.CENTER_LEG]: 57,
        },
      };
      const rule = getArmorLimitRule(validateMechState(overCenterLeg));
      expect(rule?.passed).toBe(false);
      expect(rule?.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'armorAllocation.centerLeg',
            expected: '<= 56',
            actual: '57',
          }),
        ]),
      );
    });

    it('enforces ultralight 10t limits (arm IS=1 => max 2)', () => {
      const ultra = createDefaultUnitState({
        name: 'Ultralight 10t',
        tonnage: 10,
        techBase: TechBase.INNER_SPHERE,
      });
      const atMax: UnitState = {
        ...ultra,
        armorTonnage: 3,
        armorAllocation: {
          ...ultra.armorAllocation,
          [MechLocation.LEFT_ARM]: 2,
          [MechLocation.RIGHT_ARM]: 2,
        },
      };
      expect(getArmorLimitRule(validateMechState(atMax))?.passed).toBe(true);

      const overArm: UnitState = {
        ...atMax,
        armorAllocation: {
          ...atMax.armorAllocation,
          [MechLocation.LEFT_ARM]: 3,
        },
      };
      expect(getArmorLimitRule(validateMechState(overArm))?.passed).toBe(false);
    });

    it('uses FrankenMek per-location donor tonnage structure points (Mek.java:1062-1135)', () => {
      // Hybrid Rifleman RFL-3N (Sneede): 60t chassis, 70t LA (max 22 > 20), 65t LT (max 30 > 28)
      const sneede = loadState(sneedeJson);
      expect(sneede.armorAllocation[MechLocation.LEFT_ARM]).toBe(22);
      expect(getArmorLimitRule(validateMechState(sneede))?.passed).toBe(true);

      const overDonorLA: UnitState = {
        ...sneede,
        armorTonnage: 12,
        armorAllocation: {
          ...sneede.armorAllocation,
          [MechLocation.LEFT_ARM]: 23,
        },
      };
      expect(getArmorLimitRule(validateMechState(overDonorLA))).toMatchObject({
        passed: false,
        errors: [
          expect.objectContaining({
            field: 'armorAllocation.leftArm',
            expected: '<= 22',
            actual: '23',
          }),
        ],
      });

      // Schwerer Gustav: 100t chassis, 65t LA (max 20 < 34)
      const gustav = loadState(gustavJson);
      expect(getArmorLimitRule(validateMechState(gustav))?.passed).toBe(true);
      const overSmallerDonor: UnitState = {
        ...gustav,
        armorTonnage: 20,
        armorAllocation: {
          ...gustav.armorAllocation,
          [MechLocation.LEFT_ARM]: 21,
        },
      };
      expect(
        getArmorLimitRule(validateMechState(overSmallerDonor)),
      ).toMatchObject({
        passed: false,
        errors: [
          expect.objectContaining({
            field: 'armorAllocation.leftArm',
            expected: '<= 20',
            actual: '21',
          }),
        ],
      });
    });
  });

  describe('armor-tonnage over-allocation (TestMek.java:705-709, Entity.java:17139-17147)', () => {
    it('rejects allocating more total points than purchased armor tonnage supports', () => {
      const base = loadState(atlasJson); // Standard armor: 16 pts/t
      const exactPoints = base.armorTonnage * 16;
      expect(exactPoints).toBeGreaterThanOrEqual(
        Object.values(base.armorAllocation).reduce((a, b) => a + b, 0),
      );
      expect(getArmorLimitRule(validateMechState(base))?.passed).toBe(true);

      const underTonned: UnitState = {
        ...base,
        armorTonnage: base.armorTonnage - 0.5,
      };
      const result = validateMechState(underTonned);
      expect(result.isValid).toBe(false);
      expect(getArmorLimitRule(result)).toMatchObject({
        passed: false,
        errors: [
          expect.objectContaining({
            ruleId: 'VAL-BM-013',
            severity: UnitValidationSeverity.ERROR,
            field: 'armorTonnage',
            message: expect.stringContaining('Too many armor points allocated'),
          }),
        ],
      });
    });

    it('uses armor type points-per-ton (Ferro-Fibrous IS 17.92, Hardened 8)', () => {
      const state = createDefaultUnitState({
        name: 'FF Test',
        tonnage: 60,
        techBase: TechBase.INNER_SPHERE,
      });
      // 10t IS FF => floor(10 * 17.92) = 179 points available
      const validFF: UnitState = {
        ...state,
        armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
        armorTonnage: 10,
        armorAllocation: {
          ...state.armorAllocation,
          [MechLocation.HEAD]: 9,
          [MechLocation.CENTER_TORSO]: 30,
          centerTorsoRear: 10,
          [MechLocation.LEFT_TORSO]: 20,
          leftTorsoRear: 8,
          [MechLocation.RIGHT_TORSO]: 20,
          rightTorsoRear: 8,
          [MechLocation.LEFT_ARM]: 18,
          [MechLocation.RIGHT_ARM]: 18,
          [MechLocation.LEFT_LEG]: 19,
          [MechLocation.RIGHT_LEG]: 19, // total = 179
        },
      };
      expect(getArmorLimitRule(validateMechState(validFF))?.passed).toBe(true);

      const overFF: UnitState = {
        ...validFF,
        armorAllocation: {
          ...validFF.armorAllocation,
          [MechLocation.RIGHT_LEG]: 20, // total = 180 > 179
        },
      };
      expect(getArmorLimitRule(validateMechState(overFF))?.passed).toBe(false);

      // Hardened: 8 pts/t => 10t = 80 pts; 179 > 80 fails
      const hardenedOver: UnitState = {
        ...validFF,
        armorType: ArmorTypeEnum.HARDENED,
      };
      expect(getArmorLimitRule(validateMechState(hardenedOver))?.passed).toBe(
        false,
      );
    });

    it('skips tonnage over-allocation for patchwork armor while still checking per-location caps (TestMek.java:705)', () => {
      const zeusX = loadState(zeusXJson);
      expect(getArmorLimitRule(validateMechState(zeusX))?.passed).toBe(true);

      // Lowered armorTonnage on patchwork must NOT trigger over-allocation
      const lowTonnagePatchwork: UnitState = {
        ...zeusX,
        armorTonnage: 0.5,
      };
      expect(
        getArmorLimitRule(validateMechState(lowTonnagePatchwork))?.passed,
      ).toBe(true);

      // Per-location head cap STILL triggers on patchwork
      const headOverPatchwork: UnitState = {
        ...zeusX,
        armorAllocation: {
          ...zeusX.armorAllocation,
          [MechLocation.HEAD]: 10,
        },
      };
      expect(
        getArmorLimitRule(validateMechState(headOverPatchwork))?.passed,
      ).toBe(false);
    });
  });

  describe('isolation, non-invention, and unrelated warnings preservation', () => {
    it('applies to OmniMechs, skips non-BattleMech families, and never invents missing armorTonnage', () => {
      const omni: IValidatableUnit = {
        id: 'omni-1',
        name: 'Test Omni',
        unitType: UnitType.OMNIMECH,
        techBase: TechBase.CLAN,
        rulesLevel: RulesLevel.STANDARD,
        introductionYear: 3050,
        era: Era.CLAN_INVASION,
        weight: 50,
        cost: 0,
        battleValue: 0,
        engineType: 'XL 250',
        gyroType: 'Standard',
        cockpitType: 'Standard',
        internalStructureType: 'Standard',
        heatSinkCount: 10,
        totalArmorPoints: 9,
        armorByLocation: {
          head: { current: 10, max: 9, displayName: 'Head' },
        },
      };
      expect(getArmorLimitRule(validateUnit(omni))?.passed).toBe(false);

      // Valid head with omitted armorTonnage must pass (do not invent armorTonnage=0)
      const omittedTonnage: IValidatableUnit = {
        ...omni,
        armorByLocation: {
          head: { current: 9, max: 9, displayName: 'Head' },
        },
      };
      expect(getArmorLimitRule(validateUnit(omittedTonnage))?.passed).toBe(
        true,
      );

      // Non-BattleMech family (Vehicle) is untouched by VAL-BM-013
      const vehicle: IValidatableUnit = {
        ...omni,
        unitType: UnitType.VEHICLE,
      };
      expect(getArmorLimitRule(validateUnit(vehicle))).toBeUndefined();
    });

    it('preserves VAL-UNIV-013 low/critical armor warnings alongside VAL-BM-013', () => {
      const state = createDefaultUnitState({
        name: 'Low Arm Warning',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
      const mutated: UnitState = {
        ...state,
        armorAllocation: {
          ...state.armorAllocation,
          [MechLocation.LEFT_ARM]: 1,
        },
      };
      const result = validateMechState(mutated);
      expect(getArmorLimitRule(result)?.passed).toBe(true);
      const univArmor = result.results.find((r) => r.ruleId === 'VAL-UNIV-013');
      expect(univArmor?.passed).toBe(true);
      expect(univArmor?.warnings.length).toBeGreaterThan(0);
    });
  });

  describe('StandardValidationRules.armor consolidation', () => {
    it('enforces torso front+rear totals and superheavy head=12 via the same owner', () => {
      const makeCtx = (unit: Record<string, unknown>) => ({
        unit,
        options: {},
        cache: new Map<string, unknown>(),
      });

      // Torso front+rear sum exceeds 2*IS (15 + 10 = 25 > 20)
      const torsoOverflow = ArmorMaximumRule.validate(
        makeCtx({
          armorAllocation: { centerTorso: 15, centerTorsoRear: 10 },
          structure: { points: { centerTorso: 10 } },
        }),
      );
      expect(torsoOverflow.passed).toBe(false);
      expect(torsoOverflow.errors[0].message).toContain('exceeds maximum');

      // Superheavy head=12 passes, head=13 fails
      expect(
        ArmorMaximumRule.validate(
          makeCtx({
            tonnage: 150,
            armorAllocation: { head: 12 },
            structure: { points: { head: 4 } },
          }),
        ).passed,
      ).toBe(true);
      expect(
        ArmorMaximumRule.validate(
          makeCtx({
            tonnage: 150,
            armorAllocation: { head: 13 },
            structure: { points: { head: 4 } },
          }),
        ).passed,
      ).toBe(false);
    });
  });
});
