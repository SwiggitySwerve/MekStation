/**
 * Focused paid-armor over-allocation tests for UnitFactoryService.createFromSerialized.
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

import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import { UnitFactoryService } from '@/services/units/UnitFactoryService';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechConfiguration, UnitType } from '@/types/unit/BattleMechInterfaces';

const UNITS_ROOT = path.join(process.cwd(), 'public/data/units/battlemechs');

function loadLiveFixture(relPath: string): ISerializedUnit {
  return JSON.parse(
    fs.readFileSync(path.join(UNITS_ROOT, relPath), 'utf8'),
  ) as ISerializedUnit;
}

function createSyntheticUnit(
  overrides: Partial<ISerializedUnit> = {},
): ISerializedUnit {
  return {
    id: 'factory-paid-armor-001',
    chassis: 'Hunchback',
    model: 'HBK-4G',
    variant: 'Standard',
    unitType: UnitType.BATTLEMECH,
    configuration: MechConfiguration.BIPED,
    tonnage: 50,
    techBase: 'INNER_SPHERE',
    rulesLevel: 'STANDARD',
    era: 'SUCCESSION_WARS',
    year: 3025,
    engine: { type: 'STANDARD', rating: 200 },
    gyro: { type: 'STANDARD' },
    cockpit: 'STANDARD',
    structure: { type: 'STANDARD' },
    armor: {
      type: 'STANDARD',
      allocation: {
        HEAD: 8,
        CENTER_TORSO: { front: 20, rear: 6 },
        LEFT_TORSO: { front: 14, rear: 4 },
        RIGHT_TORSO: { front: 14, rear: 4 },
        LEFT_ARM: 14,
        RIGHT_ARM: 14,
        LEFT_LEG: 15,
        RIGHT_LEG: 15, // total = 128 pts = 8.0 t Standard
      },
    },
    heatSinks: { type: 'SINGLE', count: 10 },
    movement: { walk: 4, jump: 0 },
    equipment: [],
    criticalSlots: {
      HEAD: [null, null, null, null, null, null],
    },
    quirks: [],
    ...overrides,
  };
}

describe('UnitFactoryService.createFromSerialized — paid armor over-allocation (TestMek.java:705-709)', () => {
  const factory = new UnitFactoryService();

  it('flags explicit paidTonnage: 0 (and -0) with allocated points as invalid while keeping 0 pts / 0 t legal', () => {
    const atlas = loadLiveFixture('2-star-league/standard/Atlas AS7-D.json');

    for (const zeroPaid of [0, -0]) {
      const result = factory.createFromSerialized({
        ...atlas,
        armor: { ...atlas.armor, paidTonnage: zeroPaid },
      });
      expect(result.success).toBe(true);
      expect(result.unit?.totalWeight).toBe(81);
      expect(result.unit?.isValid).toBe(false);
      expect(result.errors).toEqual([
        expect.stringContaining(
          'Too many armor points allocated (304 allocated, 0 available for 0t Standard armor)',
        ),
      ]);
      expect(result.unit?.validationErrors).toEqual(result.errors);
    }

    const zeroBoth = factory.createFromSerialized(
      createSyntheticUnit({
        armor: {
          type: 'STANDARD',
          paidTonnage: 0,
          allocation: { HEAD: 0 },
        },
      }),
    );
    expect(zeroBoth.success).toBe(true);
    expect(zeroBoth.unit?.totalWeight).toBe(18.5);
    expect(zeroBoth.unit?.isValid).toBe(true);
    expect(zeroBoth.errors).toEqual([]);
  });

  it('flags non-zero allocated surplus and accepts unallocated legal paid budgets and legacy omitted paidTonnage', () => {
    const atlas = loadLiveFixture('2-star-league/standard/Atlas AS7-D.json');

    // Legacy omitted paidTonnage -> valid.
    const stock = factory.createFromSerialized(atlas);
    expect(stock.success).toBe(true);
    expect(stock.unit?.totalWeight).toBe(100);
    expect(stock.unit?.isValid).toBe(true);
    expect(stock.errors).toEqual([]);

    // Allocated surplus: 15 t paid = 240 available < 304 allocated -> invalid.
    const over15 = factory.createFromSerialized({
      ...atlas,
      armor: { ...atlas.armor, paidTonnage: 15 },
    });
    expect(over15.success).toBe(true);
    expect(over15.unit?.totalWeight).toBe(96);
    expect(over15.unit?.isValid).toBe(false);
    expect(over15.errors).toEqual([
      expect.stringContaining(
        'Too many armor points allocated (304 allocated, 240 available for 15t Standard armor)',
      ),
    ]);

    // Fractional over-allocation: 18.75 t = 300 available < 304 allocated -> invalid.
    const overFractional = factory.createFromSerialized({
      ...atlas,
      armor: { ...atlas.armor, paidTonnage: 18.75 },
    });
    expect(overFractional.success).toBe(true);
    expect(overFractional.unit?.totalWeight).toBe(99.75);
    expect(overFractional.unit?.isValid).toBe(false);
    expect(overFractional.errors).toEqual([
      expect.stringContaining('304 allocated, 300 available'),
    ]);

    // Unallocated legal: CT cleared to 0/0 (243 pts) while 19 t stays paid (304 available) -> valid.
    const underAllocated = factory.createFromSerialized({
      ...atlas,
      armor: {
        ...atlas.armor,
        paidTonnage: 19,
        allocation: {
          ...atlas.armor.allocation,
          CENTER_TORSO: { front: 0, rear: 0 },
        },
      },
    });
    expect(underAllocated.success).toBe(true);
    expect(underAllocated.unit?.totalWeight).toBe(100);
    expect(underAllocated.unit?.isValid).toBe(true);
    expect(underAllocated.errors).toEqual([]);
  });

  it('ignores paidTonnage on PATCHWORK serialized BattleMechs (Victor VTR-9K2 St. James)', () => {
    const victor = loadLiveFixture(
      '5-civil-war/standard/Victor VTR-9K2 (St. James).json',
    );
    const result = factory.createFromSerialized({
      ...victor,
      armor: { ...victor.armor, paidTonnage: 0 },
    });
    expect(result.success).toBe(true);
    expect(result.unit?.totalWeight).toBe(80);
    expect(result.unit?.isValid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('enforces read-only uniform PRIMITIVE armor (Mackie MSK-6S), Quad active locations (Scorpion SCP-1N), and Mixed-tech Clan Ferro-Fibrous', () => {
    // 1) Mackie MSK-6S: 214 pts PRIMITIVE (10.72 pts/t). 19 t = 203 pts < 214 -> invalid; 20 t = 214 -> valid.
    const mackie = loadLiveFixture('1-age-of-war/standard/Mackie MSK-6S.json');
    const mackieOver = factory.createFromSerialized({
      ...mackie,
      armor: { ...mackie.armor, paidTonnage: 19 },
    });
    expect(mackieOver.success).toBe(true);
    expect(mackieOver.unit?.totalWeight).toBe(99);
    expect(mackieOver.unit?.isValid).toBe(false);
    expect(mackieOver.errors).toEqual([
      expect.stringContaining(
        '214 allocated, 203 available for 19t Primitive armor',
      ),
    ]);

    const mackieExact = factory.createFromSerialized({
      ...mackie,
      armor: { ...mackie.armor, paidTonnage: 20 },
    });
    expect(mackieExact.unit?.isValid).toBe(true);
    expect(mackieExact.errors).toEqual([]);

    // 2) Quad Scorpion SCP-1N: total active Quad armor is 112 pts (72 torso/head + 40 FLL/FRL/RLL/RRL = 7.0 t).
    // 7.0 t = 112 available -> legal; 6.5 t = 104 available < 112 active pts (would miss if quad legs were dropped!).
    const scorpion = loadLiveFixture(
      '1-age-of-war/standard/Scorpion SCP-1N.json',
    );
    const scorpionExact = factory.createFromSerialized({
      ...scorpion,
      armor: { ...scorpion.armor, paidTonnage: 7 },
    });
    expect(scorpionExact.unit?.isValid).toBe(true);
    expect(scorpionExact.errors).toEqual([]);

    const scorpionOver = factory.createFromSerialized({
      ...scorpion,
      armor: { ...scorpion.armor, paidTonnage: 6.5 },
    });
    expect(scorpionOver.success).toBe(true);
    expect(scorpionOver.unit?.isValid).toBe(false);
    expect(scorpionOver.errors).toEqual([
      expect.stringContaining('112 allocated, 104 available'),
    ]);

    // 3) Mixed-tech with componentTechBases.armor = CLAN and FERRO_FIBROUS (19.2 pts/t):
    // 10 t = 192 pts legal, 193 pts over-allocated.
    const mixedClanFFLegal = factory.createFromSerialized(
      createSyntheticUnit({
        tonnage: 75,
        techBase: 'MIXED',
        componentTechBases: { armor: 'CLAN' },
        armor: {
          type: 'FERRO_FIBROUS',
          paidTonnage: 10,
          allocation: { CENTER_TORSO: 192 },
        },
      }),
    );
    expect(mixedClanFFLegal.unit?.isValid).toBe(true);
    expect(mixedClanFFLegal.errors).toEqual([]);

    const mixedClanFFOver = factory.createFromSerialized(
      createSyntheticUnit({
        tonnage: 75,
        techBase: 'MIXED',
        componentTechBases: { armor: 'CLAN' },
        armor: {
          type: 'FERRO_FIBROUS',
          paidTonnage: 10,
          allocation: { CENTER_TORSO: 193 },
        },
      }),
    );
    expect(mixedClanFFOver.unit?.isValid).toBe(false);
    expect(mixedClanFFOver.errors).toEqual([
      expect.stringContaining(
        '193 allocated, 192 available for 10t Ferro-Fibrous (Clan) armor',
      ),
    ]);
  });

  it('fails closed on invalid paidTonnage without fabricating over-allocation diagnostics', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      const result = factory.createFromSerialized(
        createSyntheticUnit({
          armor: {
            ...createSyntheticUnit().armor,
            paidTonnage: bad,
          },
        }),
      );
      expect(result.success).toBe(true);
      expect(Number.isNaN(result.unit?.totalWeight)).toBe(true);
      expect(result.unit?.isValid).toBe(false);
      expect(result.errors).toEqual([]);
    }
  });

  describe('isolated in-memory mutant kills', () => {
    afterEach(() => {
      jest.dontMock('@/services/units/unitLoaderService/paidArmorTonnage');
      jest.dontMock('@/utils/validation/mechArmorValidation');
    });

    it('kills a truthiness mutant that drops explicit paidTonnage: 0 in UnitFactoryService.createFromSerialized', () => {
      const atlas = loadLiveFixture('2-star-league/standard/Atlas AS7-D.json');
      const zeroPaid = { ...atlas, armor: { ...atlas.armor, paidTonnage: 0 } };
      let mutatedValid = false;
      let mutatedErrors: string[] = ['sentinel'];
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
        const { UnitFactoryService: MutatedFactory } = jest.requireActual<
          typeof import('@/services/units/UnitFactoryService')
        >('@/services/units/UnitFactoryService');
        const result = new MutatedFactory().createFromSerialized(zeroPaid);
        mutatedValid = result.unit?.isValid ?? false;
        mutatedErrors = result.errors;
      });
      // Mutant drops 0 and marks the over-allocated unit valid.
      expect(mutatedValid).toBe(true);
      expect(mutatedErrors).toEqual([]);
    });

    it('kills a patchwork-leak mutant that enforces uniform over-allocation on PATCHWORK in UnitFactoryService', () => {
      const victor = loadLiveFixture(
        '5-civil-war/standard/Victor VTR-9K2 (St. James).json',
      );
      const patched = { ...victor, armor: { ...victor.armor, paidTonnage: 0 } };
      let mutatedValid = true;
      let mutatedErrors: string[] = [];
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
        const { UnitFactoryService: MutatedFactory } = jest.requireActual<
          typeof import('@/services/units/UnitFactoryService')
        >('@/services/units/UnitFactoryService');
        const result = new MutatedFactory().createFromSerialized(patched);
        mutatedValid = result.unit?.isValid ?? true;
        mutatedErrors = result.errors;
      });
      // Mutant falsely rejects PATCHWORK as over-allocated.
      expect(mutatedValid).toBe(false);
      expect(mutatedErrors).toEqual([
        expect.stringContaining('Too many armor points allocated'),
      ]);
    });

    it('kills a no-op owner mutant on validateBattleMechArmorLimits, proving delegation to the single existing owner', () => {
      const atlas = loadLiveFixture('2-star-league/standard/Atlas AS7-D.json');
      const over15 = { ...atlas, armor: { ...atlas.armor, paidTonnage: 15 } };
      let mutatedValid = false;
      let mutatedErrors: string[] = ['sentinel'];
      jest.isolateModules(() => {
        const real = jest.requireActual<
          typeof import('@/utils/validation/mechArmorValidation')
        >('@/utils/validation/mechArmorValidation');
        jest.doMock('@/utils/validation/mechArmorValidation', () => ({
          ...real,
          validateBattleMechArmorLimits: () => [],
        }));
        const { UnitFactoryService: MutatedFactory } = jest.requireActual<
          typeof import('@/services/units/UnitFactoryService')
        >('@/services/units/UnitFactoryService');
        const result = new MutatedFactory().createFromSerialized(over15);
        mutatedValid = result.unit?.isValid ?? false;
        mutatedErrors = result.errors;
      });
      expect(mutatedValid).toBe(true);
      expect(mutatedErrors).toEqual([]);
    });
  });
});
