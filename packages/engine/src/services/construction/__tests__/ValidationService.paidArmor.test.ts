/**
 * Focused paid-armor over-allocation tests for legacy ValidationService.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `verifier/TestMek.java:682-712` (`:705-709` non-patchwork over-allocation:
 *     `!getEntity().hasPatchworkArmor() && (getEntity().getLabTotalArmorPoints() < getEntity().getTotalOArmor())`)
 *   - `units/Entity.java:17135-17147` (`getLabArmorTonnage()`,
 *     `getLabTotalArmorPoints()` = `floor(armorPerTon * armorTonnage)`)
 *   - `verifier/TestEntity.java:584-586,600-616` (`getWeightArmor()` paid vs
 *     patchwork `getWeightAllocatedArmor()`)
 */

import fs from 'node:fs';
import path from 'node:path';

import type { IEditableMech } from '@/services/construction/editableMech.types';
import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import { ValidationSeverity } from '@/services/common/types';
import {
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { ValidationService } from '@/services/construction/ValidationService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore } from '@/stores/useUnitStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

/**
 * Handwritten 50 t BattleMech with 128 allocated armor points (8.0 t Standard).
 * No location exceeds its TechManual per-location cap.
 */
function createHandwrittenMech(
  overrides: Partial<IEditableMech> = {},
): IEditableMech {
  return {
    id: 'handwritten-paid-armor-mech',
    chassis: 'Hunchback',
    variant: 'HBK-4G',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    engineType: EngineType.STANDARD,
    engineRating: 200,
    walkMP: 4,
    structureType: InternalStructureType.STANDARD,
    gyroType: GyroType.STANDARD,
    cockpitType: CockpitType.STANDARD,
    armorType: 'Standard',
    armorAllocation: {
      head: 8,
      centerTorso: 20,
      centerTorsoRear: 6,
      leftTorso: 14,
      leftTorsoRear: 4,
      rightTorso: 14,
      rightTorsoRear: 4,
      leftArm: 14,
      rightArm: 14,
      leftLeg: 15,
      rightLeg: 15,
    },
    heatSinkType: HeatSinkType.SINGLE,
    heatSinkCount: 10,
    equipment: [],
    isDirty: false,
    ...overrides,
  };
}

function loadRawCatalogMech(relPath: string): IRawSerializedUnit {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/battlemechs', relPath),
      'utf8',
    ),
  ) as IRawSerializedUnit;
}

describe('ValidationService — uniform paid armor over-allocation (TestMek.java:705-709)', () => {
  const service = new ValidationService();

  beforeAll(async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
  });

  describe('explicit live armorTonnage on handwritten IEditableMech', () => {
    it('flags explicit paid 0 t (and -0) when armor points are allocated, and allows 0 t with 0 points', () => {
      for (const zeroPaid of [0, -0]) {
        const over = createHandwrittenMech({ armorTonnage: zeroPaid });
        const armorErrors = service.validateArmor(over);
        expect(armorErrors).toEqual([
          expect.objectContaining({
            code: 'ARMOR_OVER_ALLOCATED',
            severity: ValidationSeverity.ERROR,
            field: 'armorTonnage',
            message: expect.stringContaining('Too many armor points allocated'),
            details: {
              allocatedPoints: 128,
              availablePoints: 0,
              armorTonnage: 0,
              armorType: ArmorTypeEnum.STANDARD,
            },
          }),
        ]);

        const fullResult = service.validate(over);
        expect(fullResult.isValid).toBe(false);
        expect(
          fullResult.errors.some((e) => e.code === 'ARMOR_OVER_ALLOCATED'),
        ).toBe(true);
      }

      // 0 paid tons with 0 allocated points is NOT over-allocated (only existing NO_ARMOR warnings).
      const zeroPointsZeroPaid = createHandwrittenMech({
        armorTonnage: 0,
        armorAllocation: {
          head: 0,
          centerTorso: 0,
          centerTorsoRear: 0,
          leftTorso: 0,
          leftTorsoRear: 0,
          rightTorso: 0,
          rightTorsoRear: 0,
          leftArm: 0,
          rightArm: 0,
          leftLeg: 0,
          rightLeg: 0,
        },
      });
      expect(
        service
          .validateArmor(zeroPointsZeroPaid)
          .filter((e) => e.code === 'ARMOR_OVER_ALLOCATED'),
      ).toEqual([]);
    });

    it('flags allocated surplus and passes unallocated legal budgets at exact points-per-ton boundaries', () => {
      // Standard 16 pts/t: 7.5 t = 120 pts < 128 allocated -> over-allocated.
      const over = createHandwrittenMech({ armorTonnage: 7.5 });
      expect(service.validateArmor(over)).toEqual([
        expect.objectContaining({
          code: 'ARMOR_OVER_ALLOCATED',
          severity: ValidationSeverity.ERROR,
          field: 'armorTonnage',
          details: {
            allocatedPoints: 128,
            availablePoints: 120,
            armorTonnage: 7.5,
            armorType: ArmorTypeEnum.STANDARD,
          },
        }),
      ]);

      // Exact boundary: 8.0 t = 128 pts == 128 allocated -> legal.
      expect(
        service.validateArmor(createHandwrittenMech({ armorTonnage: 8 })),
      ).toEqual([]);

      // Unallocated legal surplus: 10.0 t = 160 pts > 128 allocated -> legal.
      expect(
        service.validateArmor(createHandwrittenMech({ armorTonnage: 10 })),
      ).toEqual([]);
      expect(
        service.validate(createHandwrittenMech({ armorTonnage: 10 })).isValid,
      ).toBe(true);

      // Fractional paid tonnage: 7.75 t Standard = floor(124) = 124 < 128 -> over-allocated.
      expect(
        service.validateArmor(createHandwrittenMech({ armorTonnage: 7.75 })),
      ).toEqual([
        expect.objectContaining({
          code: 'ARMOR_OVER_ALLOCATED',
          details: expect.objectContaining({
            allocatedPoints: 128,
            availablePoints: 124,
            armorTonnage: 7.75,
          }),
        }),
      ]);
    });

    it('honors handwritten string armor types (Ferro-Fibrous IS/Clan, Hardened, Primitive) without inventing Standard for unknown strings', () => {
      // 75 t chassis so 180-193 total pts fit comfortably within per-location caps.
      const alloc179 = {
        head: 9,
        centerTorso: 30,
        centerTorsoRear: 10,
        leftTorso: 20,
        leftTorsoRear: 8,
        rightTorso: 20,
        rightTorsoRear: 8,
        leftArm: 18,
        rightArm: 18,
        leftLeg: 19,
        rightLeg: 19, // total = 179
      };
      const alloc180 = { ...alloc179, rightLeg: 20 }; // total = 180
      const alloc192 = { ...alloc179, leftLeg: 25, rightLeg: 26 }; // total = 192
      const alloc193 = { ...alloc192, rightLeg: 27 }; // total = 193

      // Handwritten 'Ferro-Fibrous' + IS => 17.92 pts/t => 10 t = 179 pts.
      expect(
        service.validateArmor(
          createHandwrittenMech({
            tonnage: 75,
            techBase: TechBase.INNER_SPHERE,
            armorType: 'Ferro-Fibrous',
            armorTonnage: 10,
            armorAllocation: alloc179,
          }),
        ),
      ).toEqual([]);
      expect(
        service.validateArmor(
          createHandwrittenMech({
            tonnage: 75,
            techBase: TechBase.INNER_SPHERE,
            armorType: 'Ferro-Fibrous',
            armorTonnage: 10,
            armorAllocation: alloc180,
          }),
        ),
      ).toEqual([
        expect.objectContaining({
          code: 'ARMOR_OVER_ALLOCATED',
          details: expect.objectContaining({
            allocatedPoints: 180,
            availablePoints: 179,
            armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
          }),
        }),
      ]);

      // Handwritten 'Ferro-Fibrous' + Clan => 19.2 pts/t => 10 t = 192 pts.
      expect(
        service.validateArmor(
          createHandwrittenMech({
            tonnage: 75,
            techBase: TechBase.CLAN,
            armorType: 'Ferro-Fibrous',
            armorTonnage: 10,
            armorAllocation: alloc192,
          }),
        ),
      ).toEqual([]);
      expect(
        service.validateArmor(
          createHandwrittenMech({
            tonnage: 75,
            techBase: TechBase.CLAN,
            armorType: 'Ferro-Fibrous',
            armorTonnage: 10,
            armorAllocation: alloc193,
          }),
        ),
      ).toEqual([
        expect.objectContaining({
          code: 'ARMOR_OVER_ALLOCATED',
          details: expect.objectContaining({
            allocatedPoints: 193,
            availablePoints: 192,
            armorType: ArmorTypeEnum.FERRO_FIBROUS_CLAN,
          }),
        }),
      ]);

      // Hardened 8 pts/t: 15 t = 120 pts < 128 allocated -> over-allocated; 16 t = 128 -> legal.
      expect(
        service.validateArmor(
          createHandwrittenMech({ armorType: 'Hardened', armorTonnage: 15 }),
        ),
      ).toEqual([
        expect.objectContaining({
          code: 'ARMOR_OVER_ALLOCATED',
          details: expect.objectContaining({
            allocatedPoints: 128,
            availablePoints: 120,
            armorType: ArmorTypeEnum.HARDENED,
          }),
        }),
      ]);
      expect(
        service.validateArmor(
          createHandwrittenMech({ armorType: 'Hardened', armorTonnage: 16 }),
        ),
      ).toEqual([]);

      // Unknown armor string must NOT invent Standard (16 pts/t).
      expect(
        service.validateArmor(
          createHandwrittenMech({
            armorType: 'UNRECOGNIZED_ARMOR',
            armorTonnage: 0,
          }),
        ),
      ).toEqual([]);
    });

    it('skips over-allocation for legacy omitted armorTonnage and invalid non-finite/negative armorTonnage', () => {
      // Legacy omitted: plain IEditableMech with no armorTonnage and no bvContext.
      const legacyOmitted: IEditableMech = createHandwrittenMech();
      expect(service.validateArmor(legacyOmitted)).toEqual([]);
      expect(service.validate(legacyOmitted).isValid).toBe(true);

      // Invalid explicit armorTonnage: validateArmor does not fabricate 0 available points,
      // while validateWeight still fails closed with OVERWEIGHT.
      for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
        const mech = createHandwrittenMech({ armorTonnage: bad });
        expect(service.validateArmor(mech)).toEqual([]);
        expect(service.validateWeight(mech)).toEqual([
          expect.objectContaining({ code: 'OVERWEIGHT' }),
        ]);
      }
    });

    it('counts only active configuration locations for Quad and ignores dormant legs on Biped', () => {
      // Biped with 128 active pts and 8 t paid, plus dormant Quad/Tripod leg points -> NOT over-allocated.
      const bipedWithDormant = createHandwrittenMech({
        configuration: MechConfiguration.BIPED,
        armorTonnage: 8,
        armorAllocation: {
          ...createHandwrittenMech().armorAllocation,
          frontLeftLeg: 20,
          centerLeg: 20,
        },
      });
      expect(service.validateArmor(bipedWithDormant)).toEqual([]);

      // Quad with 4 quad legs totaling 140 active pts and 8 t paid (128 available) -> over-allocated.
      const quadOver = createHandwrittenMech({
        configuration: MechConfiguration.QUAD,
        armorTonnage: 8,
        armorAllocation: {
          head: 8,
          centerTorso: 20,
          centerTorsoRear: 6,
          leftTorso: 14,
          leftTorsoRear: 4,
          rightTorso: 14,
          rightTorsoRear: 4,
          leftArm: 1,
          rightArm: 1,
          leftLeg: 1,
          rightLeg: 1,
          frontLeftLeg: 18,
          frontRightLeg: 18,
          rearLeftLeg: 17,
          rearRightLeg: 17, // active quad total = 70 + 70 = 140 > 128
        },
      });
      expect(
        service
          .validateArmor(quadOver)
          .filter((e) => e.code === 'ARMOR_OVER_ALLOCATED'),
      ).toEqual([
        expect.objectContaining({
          code: 'ARMOR_OVER_ALLOCATED',
          details: expect.objectContaining({
            allocatedPoints: 140,
            availablePoints: 128,
          }),
        }),
      ]);
    });

    it('skips over-allocation for patchwork armor while keeping per-location maxima', () => {
      for (const patchworkType of [
        ArmorTypeEnum.PATCHWORK,
        'Patchwork',
        'PATCHWORK',
      ]) {
        const patchwork = createHandwrittenMech({
          armorType: patchworkType,
          armorTonnage: 0,
        });
        expect(service.validateArmor(patchwork)).toEqual([]);
      }

      // Per-location max (head > 9) still fires on patchwork.
      const patchworkHeadOver = createHandwrittenMech({
        armorType: ArmorTypeEnum.PATCHWORK,
        armorTonnage: 0,
        armorAllocation: {
          ...createHandwrittenMech().armorAllocation,
          head: 10,
        },
      });
      const errors = service.validateArmor(patchworkHeadOver);
      expect(errors.some((e) => e.code === 'ARMOR_EXCEEDS_MAX')).toBe(true);
      expect(errors.some((e) => e.code === 'ARMOR_OVER_ALLOCATED')).toBe(false);
    });
  });

  describe('reopened bvContext.source.armor.paidTonnage and canonical fixtures', () => {
    it('flags reopened Atlas AS7-D with paidTonnage: 0 or 15, passes unallocated 19 t, honors live override, and drops stale source on armorType swap', () => {
      const raw = loadRawCatalogMech('2-star-league/standard/Atlas AS7-D.json');
      const loader = new UnitLoaderService();
      const store = createUnitStore(loader.mapToUnitState(raw, true));

      const reopenProjected = () => {
        const saved = serializeCustomUnitState(store.getState(), {
          id: 'atlas-val-reopen',
          chassis: store.getState().chassis,
          variant: store.getState().model,
          era: Era.STAR_LEAGUE,
        });
        const reopened = loader.mapToUnitState(
          parseUnit(JSON.parse(JSON.stringify(saved))),
          false,
        );
        return projectEditableMech(
          buildEditableMechProjectionInput(reopened),
          3,
        );
      };

      // 1) Explicit paidTonnage: 0 with 304 allocated pts -> over-allocated.
      store.getState().setArmorTonnage(0);
      const projectedZero = reopenProjected();
      expect(service.validateArmor(projectedZero)).toEqual([
        expect.objectContaining({
          code: 'ARMOR_OVER_ALLOCATED',
          severity: ValidationSeverity.ERROR,
          field: 'armorTonnage',
          details: {
            allocatedPoints: 304,
            availablePoints: 0,
            armorTonnage: 0,
            armorType: ArmorTypeEnum.STANDARD,
          },
        }),
      ]);

      // Live explicit armorTonnage: 19 overrides stale reopened paidTonnage: 0 -> legal.
      expect(
        service.validateArmor({ ...projectedZero, armorTonnage: 19 }),
      ).toEqual([]);

      // When live armorTonnage is omitted (older caller relying only on bvContext.source.armor),
      // matching baseline still catches reopened paidTonnage: 0, while swapping armorType drops stale source.
      const withoutLivePaidTonnage: IEditableMech = {
        ...projectedZero,
        armorTonnage: undefined,
      };
      expect(service.validateArmor(withoutLivePaidTonnage)).toEqual([
        expect.objectContaining({
          code: 'ARMOR_OVER_ALLOCATED',
          details: expect.objectContaining({
            allocatedPoints: 304,
            availablePoints: 0,
            armorTonnage: 0,
          }),
        }),
      ]);
      expect(
        service.validateArmor({
          ...withoutLivePaidTonnage,
          armorType: ArmorTypeEnum.HARDENED,
        }),
      ).toEqual([]);

      // Conversely, when live explicit armorTonnage: 0 IS present, swapping armorType still checks 0 t Hardened.
      expect(
        service.validateArmor({
          ...projectedZero,
          armorTonnage: 0,
          armorType: ArmorTypeEnum.HARDENED,
        }),
      ).toEqual([
        expect.objectContaining({
          code: 'ARMOR_OVER_ALLOCATED',
          details: {
            allocatedPoints: 304,
            availablePoints: 0,
            armorTonnage: 0,
            armorType: ArmorTypeEnum.HARDENED,
          },
        }),
      ]);

      // 2) Over-allocated non-zero paidTonnage: 15 t = 240 pts < 304 allocated.
      store.getState().setArmorTonnage(15);
      const projected15 = reopenProjected();
      expect(service.validateArmor(projected15)).toEqual([
        expect.objectContaining({
          code: 'ARMOR_OVER_ALLOCATED',
          details: expect.objectContaining({
            allocatedPoints: 304,
            availablePoints: 240,
            armorTonnage: 15,
          }),
        }),
      ]);

      // 3) Unallocated legal: paid 19 t (304 available), CT cleared to 0/0 (243 allocated).
      store.getState().setArmorTonnage(19);
      store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 0, 0);
      const projectedUnder = reopenProjected();
      expect(
        service
          .validateArmor(projectedUnder)
          .filter((e) => e.code === 'ARMOR_OVER_ALLOCATED'),
      ).toEqual([]);
    });

    it('enforces read-only PRIMITIVE armor density (Mackie MSK-6S) and skips PATCHWORK (Victor VTR-9K2 St. James)', () => {
      const loader = new UnitLoaderService();

      // Mackie MSK-6S: 214 pts PRIMITIVE (10.72 pts/t). 19 t = 203 pts < 214 -> over-allocated; 20 t = 214 -> legal.
      const mackieState = loader.mapToUnitState(
        loadRawCatalogMech('1-age-of-war/standard/Mackie MSK-6S.json'),
        true,
      );
      const mackieProjected = projectEditableMech(
        buildEditableMechProjectionInput(mackieState),
        3,
      );
      expect(
        service.validateArmor({ ...mackieProjected, armorTonnage: 20 }),
      ).toEqual([]);
      expect(
        service.validateArmor({ ...mackieProjected, armorTonnage: 19 }),
      ).toEqual([
        expect.objectContaining({
          code: 'ARMOR_OVER_ALLOCATED',
          details: {
            allocatedPoints: 214,
            availablePoints: 203,
            armorTonnage: 19,
            armorType: ArmorTypeEnum.PRIMITIVE,
          },
        }),
      ]);

      // Victor VTR-9K2 (St. James): PATCHWORK must never trigger uniform over-allocation even with armorTonnage: 0.
      const victorState = loader.mapToUnitState(
        loadRawCatalogMech(
          '5-civil-war/standard/Victor VTR-9K2 (St. James).json',
        ),
        true,
      );
      const victorProjected = projectEditableMech(
        buildEditableMechProjectionInput(victorState),
        4,
      );
      expect(
        service.validateArmor({ ...victorProjected, armorTonnage: 0 }),
      ).toEqual([]);
    });
  });

  describe('isolated in-memory mutant kills', () => {
    afterEach(() => {
      jest.dontMock('@/services/units/unitLoaderService/paidArmorTonnage');
      jest.dontMock('@/utils/validation/mechArmorValidation');
    });

    it('kills a truthiness mutant that drops explicit armorTonnage: 0 in ValidationService.validateArmor', () => {
      const zeroPaid = createHandwrittenMech({ armorTonnage: 0 });
      let mutatedErrors: ReturnType<ValidationService['validateArmor']> = [];
      jest.isolateModules(() => {
        const real = jest.requireActual<
          typeof import('@/services/units/unitLoaderService/paidArmorTonnage')
        >('@/services/units/unitLoaderService/paidArmorTonnage');
        jest.doMock(
          '@/services/units/unitLoaderService/paidArmorTonnage',
          () => ({
            ...real,
            resolveExplicitUniformPaidArmorTonnage: (
              armorType: Parameters<
                typeof real.resolveExplicitUniformPaidArmorTonnage
              >[0],
              source: Parameters<
                typeof real.resolveExplicitUniformPaidArmorTonnage
              >[1],
            ) => {
              if (!source?.paidTonnage) return undefined;
              return real.resolveExplicitUniformPaidArmorTonnage(
                armorType,
                source,
              );
            },
          }),
        );
        const { ValidationService: MutatedValidationService } =
          jest.requireActual<
            typeof import('@/services/construction/ValidationService')
          >('@/services/construction/ValidationService');
        mutatedErrors = new MutatedValidationService().validateArmor(zeroPaid);
      });
      // Mutant drops 0 and misses ARMOR_OVER_ALLOCATED, proving the test kills it.
      expect(mutatedErrors).toEqual([]);
    });

    it('kills a patchwork-leak mutant that treats PATCHWORK as uniform Standard in ValidationService.validateArmor', () => {
      const patchwork = createHandwrittenMech({
        armorType: ArmorTypeEnum.PATCHWORK,
        armorTonnage: 0,
      });
      let mutatedErrors: ReturnType<ValidationService['validateArmor']> = [];
      jest.isolateModules(() => {
        const real = jest.requireActual<
          typeof import('@/utils/validation/mechArmorValidation')
        >('@/utils/validation/mechArmorValidation');
        jest.doMock('@/utils/validation/mechArmorValidation', () => ({
          ...real,
          resolveEffectiveBattleMechArmorType: () => ({
            armorType: ArmorTypeEnum.STANDARD,
            isPatchwork: false,
          }),
          validateBattleMechArmorLimits: (
            input: Parameters<typeof real.validateBattleMechArmorLimits>[0],
          ) =>
            real.validateBattleMechArmorLimits({
              ...input,
              armorType: ArmorTypeEnum.STANDARD,
              sourceArmorType: undefined,
              hasPatchworkArmor: false,
            }),
        }));
        const { ValidationService: MutatedValidationService } =
          jest.requireActual<
            typeof import('@/services/construction/ValidationService')
          >('@/services/construction/ValidationService');
        mutatedErrors = new MutatedValidationService().validateArmor(patchwork);
      });
      // Mutant falsely flags PATCHWORK as ARMOR_OVER_ALLOCATED.
      expect(mutatedErrors.some((e) => e.code === 'ARMOR_OVER_ALLOCATED')).toBe(
        true,
      );
    });

    it('kills a no-op owner mutant on validateBattleMechArmorLimits, proving delegation to the single existing owner', () => {
      const over = createHandwrittenMech({ armorTonnage: 7.5 });
      let mutatedErrors: ReturnType<ValidationService['validateArmor']> = [];
      jest.isolateModules(() => {
        const real = jest.requireActual<
          typeof import('@/utils/validation/mechArmorValidation')
        >('@/utils/validation/mechArmorValidation');
        jest.doMock('@/utils/validation/mechArmorValidation', () => ({
          ...real,
          validateBattleMechArmorLimits: () => [],
        }));
        const { ValidationService: MutatedValidationService } =
          jest.requireActual<
            typeof import('@/services/construction/ValidationService')
          >('@/services/construction/ValidationService');
        mutatedErrors = new MutatedValidationService().validateArmor(over);
      });
      expect(mutatedErrors).toEqual([]);
    });
  });
});
