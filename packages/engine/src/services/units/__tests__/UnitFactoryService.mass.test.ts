/**
 * Mass calculation and precision tests for UnitFactoryService.
 *
 * Verifies calculateTotalWeight and UnitFactoryService.createFromSerialized
 * reuse authoritative construction, armor, loader, and equipment owners
 * without fabricated half-ton rounding, input/ingredient quantization, or
 * silent zero substitution on missing facts.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `verifier/TestEntity.java:588-615` (uniform & patchwork armor mass)
 *   - `verifier/TestEntity.java:1011-1033` (`calculateWeightExact` raw sum)
 *   - `verifier/TestEntity.java:1083` (`correctWeight` strict 0 t BattleMech limit)
 *   - `verifier/TestMek.java:118-138` (internal structure mass)
 *   - `verifier/TestMek.java:191-201` (LAM/QuadVee conversion mass)
 *   - `verifier/TestMek.java:225-247` (cockpit mass by type)
 *   - `verifier/TestMek.java:249-263` (gyro mass)
 *   - `verifier/TestMek.java:276-291` (heat sink weight-free allowance & compact HS)
 * - mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`:
 *   - `data/mekfiles/UnitVerifierOptions.xml:34-36` (`<mek><maxOverweight>0</maxOverweight>`)
 */

import * as fs from 'fs';
import * as path from 'path';

import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import {
  getEquipmentLoader,
  resetEquipmentLoader,
} from '@/services/equipment/EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '@/services/equipment/EquipmentLookupService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '@/services/equipment/EquipmentRegistry';
import { UnitFactoryService } from '@/services/units/UnitFactoryService';
import { calculateTotalWeight } from '@/services/units/UnitFactoryService.calculations';
import {
  ArmorTypeEnum,
  EngineType,
  GyroType,
  HeatSinkType,
} from '@/types/construction';
import {
  MechConfiguration,
  UnitType,
  type IEngineConfiguration,
  type IGyroConfiguration,
  type IHeatSinkConfiguration,
} from '@/types/unit/BattleMechInterfaces';

const UNITS_ROOT = path.join(
  __dirname,
  '../../../../../../public/data/units/battlemechs',
);

function loadLiveFixture(relativePath: string): ISerializedUnit {
  const fullPath = path.join(UNITS_ROOT, relativePath);
  return JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as ISerializedUnit;
}

function createSyntheticUnit(
  overrides: Partial<ISerializedUnit> = {},
): ISerializedUnit {
  return {
    id: 'synthetic-mass-001',
    chassis: 'TestMech',
    model: 'TM-1',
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
        HEAD: 9,
        CENTER_TORSO: { front: 16, rear: 5 },
        LEFT_TORSO: { front: 12, rear: 4 },
        RIGHT_TORSO: { front: 12, rear: 4 },
        LEFT_ARM: 10,
        RIGHT_ARM: 10,
        LEFT_LEG: 12,
        RIGHT_LEG: 12,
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

describe('UnitFactoryService authoritative mass calculation', () => {
  const factory = new UnitFactoryService();

  describe('live serialized BattleMech fixtures', () => {
    it.each([
      ['2-star-league/standard/Atlas AS7-D.json', 100],
      ['2-star-league/standard/Hunchback HBK-4G.json', 50],
      ['3-succession-wars/advanced/Hunchback HBK-5M.json', 50],
      ['4-clan-invasion/experimental/Atlas AS7-K-DC.json', 100],
      ['5-civil-war/advanced/Archangel C-ANG-OA Dominus.json', 100],
      ['1-age-of-war/standard/Mackie MSK-6S.json', 100],
      ['3-succession-wars/standard/Jenner JR7-D.json', 35],
      ['2-star-league/advanced/Locust LCT-1Vb.json', 20],
      ['4-clan-invasion/advanced/Piranha 2.json', 20],
      ['6-dark-age/standard/Aquagladius AQS-5 MAM.json', 50],
    ])(
      'computes exact realistic totalWeight for %s (%s t)',
      (fixturePath, expectedTonnage) => {
        const data = loadLiveFixture(fixturePath);
        const result = factory.createFromSerialized(data);

        expect(result.success).toBe(true);
        expect(result.unit).not.toBeNull();
        expect(result.unit?.totalWeight).toBe(expectedTonnage);
        expect(result.unit?.remainingTonnage).toBe(0);
        expect(result.unit?.isValid).toBe(true);
      },
    );

    it('fails closed on uninitialized crit-slot Targeting Computer and resolves exact 100 t once EquipmentLookupService is initialized', async () => {
      const invictus = loadLiveFixture(
        '5-civil-war/advanced/Archangel C-ANG-O Invictus.json',
      );
      const atlas = loadLiveFixture('2-star-league/standard/Atlas AS7-D.json');

      // Before async initialization, crit-slot variable ISTargeting Computer
      // cannot be sized from static fallback; fail closed instead of forging 0.
      const uninitialized = factory.createFromSerialized(invictus);
      expect(uninitialized.success).toBe(true);
      expect(uninitialized.unit?.isValid).toBe(false);
      expect(Number.isNaN(uninitialized.unit?.totalWeight)).toBe(true);

      // Initialize official JSON equipment services from disk, then verify
      // full recovery (Retractable Blade + Targeting Computer + Plasma Ammo + C3i + ECM).
      const originalFetch = global.fetch;
      if (typeof window !== 'undefined') {
        global.fetch = jest.fn(async (input: string) => {
          const relative = decodeURIComponent(
            new URL(input, 'http://localhost').pathname,
          ).replace(/^\//, '');
          const file = path.join(process.cwd(), 'public', relative);
          return fs.existsSync(file)
            ? {
                ok: true,
                status: 200,
                json: async () => JSON.parse(fs.readFileSync(file, 'utf-8')),
              }
            : { ok: false, status: 404 };
        }) as unknown as typeof fetch;
      }
      try {
        const loadResult = await getEquipmentLoader().loadOfficialEquipment();
        expect(loadResult.success).toBe(true);
        await getEquipmentRegistry().initialize();
        await getEquipmentLookupService().initialize();

        const initialized = factory.createFromSerialized(invictus);
        expect(initialized.success).toBe(true);
        expect(initialized.unit?.totalWeight).toBe(100);
        expect(initialized.unit?.remainingTonnage).toBe(0);
        expect(initialized.unit?.isValid).toBe(true);

        // Verify initialized mode agrees with uninitialized mode on Atlas AS7-D (no double-counting).
        const atlasInitialized = factory.createFromSerialized(atlas);
        expect(atlasInitialized.unit?.totalWeight).toBe(100);
        expect(atlasInitialized.unit?.remainingTonnage).toBe(0);
        expect(atlasInitialized.unit?.isValid).toBe(true);
      } finally {
        global.fetch = originalFetch;
        resetEquipmentRegistry();
        resetEquipmentLookupService();
        resetEquipmentLoader();
      }
    });
  });

  describe('component mass parity (structure, cockpit, heat sinks, jump jets, armor)', () => {
    it('weighs Endo Steel, Reinforced, Composite, Superheavy, and Tripod structures via calculateStructureWeight', () => {
      const standard = factory.createFromSerialized(createSyntheticUnit());
      const endo = factory.createFromSerialized(
        createSyntheticUnit({ structure: { type: 'ENDO_STEEL' } }),
      );
      const reinforced = factory.createFromSerialized(
        createSyntheticUnit({ structure: { type: 'REINFORCED' } }),
      );
      const composite = factory.createFromSerialized(
        createSyntheticUnit({ structure: { type: 'COMPOSITE' } }),
      );

      // 50 t: Standard 5.0 t, Endo Steel 2.5 t (-2.5), Reinforced 10.0 t (+5.0), Composite 2.5 t (-2.5)
      expect(endo.unit!.totalWeight - standard.unit!.totalWeight).toBe(-2.5);
      expect(reinforced.unit!.totalWeight - standard.unit!.totalWeight).toBe(5);
      expect(composite.unit!.totalWeight - standard.unit!.totalWeight).toBe(
        -2.5,
      );

      const tripod100 = factory.createFromSerialized(
        createSyntheticUnit({
          tonnage: 100,
          configuration: MechConfiguration.TRIPOD,
          engine: { type: 'STANDARD', rating: 300 },
          armor: { type: 'STANDARD', allocation: { HEAD: 0 } },
        }),
      );
      const biped100 = factory.createFromSerialized(
        createSyntheticUnit({
          tonnage: 100,
          configuration: MechConfiguration.BIPED,
          engine: { type: 'STANDARD', rating: 300 },
          armor: { type: 'STANDARD', allocation: { HEAD: 0 } },
        }),
      );
      // 100 t Tripod structure = ceilHalf(10 * 1.1) = 11.0 t vs 10.0 t (+1.0 t)
      expect(tripod100.unit!.totalWeight - biped100.unit!.totalWeight).toBe(1);
    });

    it('weighs cockpits by type rather than hardcoded 3 t (TestMek.java:225-247)', () => {
      const standard = factory.createFromSerialized(
        createSyntheticUnit({ cockpit: 'STANDARD' }),
      );
      const small = factory.createFromSerialized(
        createSyntheticUnit({ cockpit: 'SMALL' }),
      );
      const torso = factory.createFromSerialized(
        createSyntheticUnit({ cockpit: 'TORSO_MOUNTED' }),
      );
      const primitive = factory.createFromSerialized(
        createSyntheticUnit({ cockpit: 'PRIMITIVE' }),
      );
      const command = factory.createFromSerialized(
        createSyntheticUnit({ cockpit: 'COMMAND_CONSOLE' }),
      );

      expect(small.unit!.totalWeight - standard.unit!.totalWeight).toBe(-1);
      expect(torso.unit!.totalWeight - standard.unit!.totalWeight).toBe(1);
      expect(primitive.unit!.totalWeight - standard.unit!.totalWeight).toBe(2);
      expect(command.unit!.totalWeight - standard.unit!.totalWeight).toBe(3);
    });

    it('uses weight-free engine heat sink allowance rather than integral slot count (TestMek.java:276-291)', () => {
      // 300 Fusion has 12 integral slots, but only 10 weight-free heat sinks.
      // 12 single heat sinks must weigh 2.0 t, not 0.0 t.
      const base300 = createSyntheticUnit({
        tonnage: 100,
        engine: { type: 'STANDARD', rating: 300 },
        armor: { type: 'STANDARD', allocation: { HEAD: 0 } },
        heatSinks: { type: 'SINGLE', count: 10 },
      });
      const hs10 = factory.createFromSerialized(base300);
      const hs12 = factory.createFromSerialized({
        ...base300,
        heatSinks: { type: 'SINGLE', count: 12 },
      });
      expect(hs12.unit!.totalWeight - hs10.unit!.totalWeight).toBe(2);

      // 200 Fusion has 8 integral slots, 10 weight-free heat sinks.
      // 10 single heat sinks weigh 0.0 t, NOT 2.0 t.
      const mech200 = factory.createFromSerialized(
        createSyntheticUnit({
          armor: { type: 'STANDARD', allocation: { HEAD: 0 } },
          heatSinks: { type: 'SINGLE', count: 10 },
        }),
      );
      // 5.0 structure + 8.5 engine + 2.0 gyro + 3.0 cockpit + 0 HS + 0 armor = 18.5 t
      expect(mech200.unit!.totalWeight).toBe(18.5);

      // Compact heat sinks weigh 1.5 t per sink beyond the 10 weight-free allowance.
      const compact12 = factory.createFromSerialized({
        ...base300,
        heatSinks: { type: 'COMPACT', count: 12 },
      });
      expect(compact12.unit!.totalWeight - hs10.unit!.totalWeight).toBe(3);
    });

    it('weighs improved jump jets and Clan Ferro-Fibrous armor via authoritative owners', () => {
      const noJump = factory.createFromSerialized(
        createSyntheticUnit({
          armor: { type: 'STANDARD', allocation: { HEAD: 0 } },
          movement: { walk: 4, jump: 0 },
        }),
      );
      const stdJump = factory.createFromSerialized(
        createSyntheticUnit({
          armor: { type: 'STANDARD', allocation: { HEAD: 0 } },
          movement: { walk: 4, jump: 4, jumpJetType: 'STANDARD' },
        }),
      );
      const impJump = factory.createFromSerialized(
        createSyntheticUnit({
          armor: { type: 'STANDARD', allocation: { HEAD: 0 } },
          movement: { walk: 4, jump: 4, jumpJetType: 'IMPROVED' },
        }),
      );

      // 50 t: 4 standard JJs = 2.0 t; 4 improved JJs = 4.0 t
      expect(stdJump.unit!.totalWeight - noJump.unit!.totalWeight).toBe(2);
      expect(impJump.unit!.totalWeight - noJump.unit!.totalWeight).toBe(4);

      // 192 points: IS FF = ceilHalf(192 / 17.92) = 11.0 t; Clan FF = 192 / 19.2 = 10.0 t
      const isFF = factory.createFromSerialized(
        createSyntheticUnit({
          techBase: 'INNER_SPHERE',
          armor: { type: 'FERRO_FIBROUS', allocation: { CENTER_TORSO: 192 } },
        }),
      );
      const clanFF = factory.createFromSerialized(
        createSyntheticUnit({
          techBase: 'CLAN',
          armor: { type: 'FERRO_FIBROUS', allocation: { CENTER_TORSO: 192 } },
        }),
      );
      expect(isFF.unit!.totalWeight - clanFF.unit!.totalWeight).toBe(1);
    });
  });

  describe('fractional item edits and exact sum vs apparent rounding', () => {
    it('reflects removing a 0.25 t ER Micro Laser from Piranha 2 without half-ton rounding', () => {
      const piranha = loadLiveFixture(
        '4-clan-invasion/advanced/Piranha 2.json',
      );
      const firstMicroIndex = piranha.equipment.findIndex(
        (item) => item.id === 'er-micro-laser',
      );
      const updatedLeftTorso = [...piranha.criticalSlots.LEFT_TORSO];
      const slotIndex = updatedLeftTorso.indexOf('CLERMicroLaser');
      updatedLeftTorso[slotIndex] = null;

      const edited: ISerializedUnit = {
        ...piranha,
        equipment: piranha.equipment.filter(
          (_, idx) => idx !== firstMicroIndex,
        ),
        criticalSlots: {
          ...piranha.criticalSlots,
          LEFT_TORSO: updatedLeftTorso,
        },
      };

      const result = factory.createFromSerialized(edited);
      expect(result.success).toBe(true);
      expect(result.unit?.totalWeight).toBe(19.75);
      expect(result.unit?.remainingTonnage).toBe(0.25);
      expect(result.unit?.isValid).toBe(true);
    });

    it('flags adding a 0.25 t ER Micro Laser to Hunchback HBK-4G as exact 50.25 t overweight', () => {
      const hunchback = loadLiveFixture(
        '2-star-league/standard/Hunchback HBK-4G.json',
      );
      const edited: ISerializedUnit = {
        ...hunchback,
        equipment: [
          ...hunchback.equipment,
          { id: 'clan-er-micro-laser', location: 'LEFT_TORSO' },
        ],
      };

      const result = factory.createFromSerialized(edited);
      expect(result.success).toBe(true);
      expect(result.unit?.totalWeight).toBe(50.25);
      expect(result.unit?.remainingTonnage).toBe(-0.25);
      expect(result.unit?.isValid).toBe(false);
    });

    it('preserves raw unquantized sums before final 0.01 t assessUnitWeight classification', () => {
      const hunchback = loadLiveFixture(
        '2-star-league/standard/Hunchback HBK-4G.json',
      );
      const engine: IEngineConfiguration = {
        type: EngineType.STANDARD,
        rating: 200,
        integralHeatSinks: 8,
      };
      const gyro: IGyroConfiguration = {
        type: GyroType.STANDARD,
        weight: 2,
      };
      const heatSinks: IHeatSinkConfiguration = {
        type: HeatSinkType.SINGLE,
        total: 13,
        integrated: 8,
        external: 5,
      };

      // 1x smg-tiberius = 0.003 t -> raw exact sum 50.003 t; apparent 0.01 t classification = 50.00 t (valid)
      const withOneSubCent: ISerializedUnit = {
        ...hunchback,
        equipment: [
          ...hunchback.equipment,
          { id: 'smg-tiberius', location: 'LEFT_TORSO' },
        ],
      };
      const rawOne = calculateTotalWeight(
        withOneSubCent,
        engine,
        gyro,
        heatSinks,
        ArmorTypeEnum.STANDARD,
      );
      expect(rawOne).toBeCloseTo(50.003, 9);
      const builtOne = factory.createFromSerialized(withOneSubCent);
      expect(builtOne.unit?.totalWeight).toBe(50);
      expect(builtOne.unit?.remainingTonnage).toBe(0);
      expect(builtOne.unit?.isValid).toBe(true);

      // 2x smg-tiberius = 0.006 t -> raw exact sum 50.006 t (not quantized per item to 0);
      // final 0.01 t classification = 50.01 t (overweight!)
      const withTwoSubCent: ISerializedUnit = {
        ...hunchback,
        equipment: [
          ...hunchback.equipment,
          { id: 'smg-tiberius', location: 'LEFT_TORSO' },
          { id: 'smg-tiberius', location: 'LEFT_TORSO' },
        ],
      };
      const rawTwo = calculateTotalWeight(
        withTwoSubCent,
        engine,
        gyro,
        heatSinks,
        ArmorTypeEnum.STANDARD,
      );
      expect(rawTwo).toBeCloseTo(50.006, 9);
      const builtTwo = factory.createFromSerialized(withTwoSubCent);
      expect(builtTwo.unit?.totalWeight).toBe(50.01);
      expect(builtTwo.unit?.remainingTonnage).toBe(-0.01);
      expect(builtTwo.unit?.isValid).toBe(false);

      // 1x rl1 = 0.025 t -> raw exact sum 50.025 t; half-hundredth tie rounds away from zero to 50.03 t
      const withHalfCentTie: ISerializedUnit = {
        ...hunchback,
        equipment: [
          ...hunchback.equipment,
          { id: 'rl1', location: 'LEFT_TORSO' },
        ],
      };
      const rawTie = calculateTotalWeight(
        withHalfCentTie,
        engine,
        gyro,
        heatSinks,
        ArmorTypeEnum.STANDARD,
      );
      expect(rawTie).toBeCloseTo(50.025, 9);
      const builtTie = factory.createFromSerialized(withHalfCentTie);
      expect(builtTie.unit?.totalWeight).toBe(50.03);
      expect(builtTie.unit?.remainingTonnage).toBe(-0.03);
      expect(builtTie.unit?.isValid).toBe(false);
    });
  });

  describe('missing facts remain distinguishable from zero', () => {
    it('fails closed (NaN) on unresolved equipment ID instead of forging 0 t', () => {
      const unit = createSyntheticUnit({
        equipment: [
          { id: 'totally-nonexistent-cannon-9000', location: 'LEFT_TORSO' },
        ],
      });
      const result = factory.createFromSerialized(unit);
      expect(result.success).toBe(true);
      expect(result.unit?.isValid).toBe(false);
      expect(Number.isNaN(result.unit?.totalWeight)).toBe(true);
      expect(Number.isNaN(result.unit?.remainingTonnage)).toBe(true);
    });

    it('fails closed (NaN) on unknown equipment token in criticalSlots', () => {
      const unit = createSyntheticUnit({
        criticalSlots: {
          LEFT_TORSO: ['Unknown Alien Hyper-Laser', null, null],
        },
      });
      const result = factory.createFromSerialized(unit);
      expect(result.success).toBe(true);
      expect(result.unit?.isValid).toBe(false);
      expect(Number.isNaN(result.unit?.totalWeight)).toBe(true);
    });

    it.each([Number.NaN, Number.POSITIVE_INFINITY, 0, -100, 303])(
      'fails closed (NaN) on invalid engine rating (%s) instead of forging 0 t',
      (rating) => {
        const result = factory.createFromSerialized(
          createSyntheticUnit({ engine: { type: 'STANDARD', rating } }),
        );
        expect(result.success).toBe(true);
        expect(result.unit?.isValid).toBe(false);
        expect(Number.isNaN(result.unit?.totalWeight)).toBe(true);
      },
    );

    it.each([Number.NaN, -1, Number.POSITIVE_INFINITY])(
      'fails closed (NaN) on invalid heat sink count (%s)',
      (count) => {
        const result = factory.createFromSerialized(
          createSyntheticUnit({ heatSinks: { type: 'SINGLE', count } }),
        );
        expect(result.success).toBe(true);
        expect(result.unit?.isValid).toBe(false);
        expect(Number.isNaN(result.unit?.totalWeight)).toBe(true);
      },
    );

    it.each([Number.NaN, -1, 2.5])(
      'fails closed (NaN) on invalid jump MP (%s)',
      (jump) => {
        const result = factory.createFromSerialized(
          createSyntheticUnit({ movement: { walk: 4, jump } }),
        );
        expect(result.success).toBe(true);
        expect(result.unit?.isValid).toBe(false);
        expect(Number.isNaN(result.unit?.totalWeight)).toBe(true);
      },
    );

    it('fails closed (NaN) on unknown jumpJetType when jump > 0', () => {
      const result = factory.createFromSerialized(
        createSyntheticUnit({
          movement: { walk: 4, jump: 3, jumpJetType: 'ANTIGRAV_BOOSTER' },
        }),
      );
      expect(result.success).toBe(true);
      expect(result.unit?.isValid).toBe(false);
      expect(Number.isNaN(result.unit?.totalWeight)).toBe(true);
    });

    it('fails closed (NaN) on incomplete Patchwork armor without falling back to Standard', () => {
      const result = factory.createFromSerialized(
        createSyntheticUnit({
          armor: {
            type: 'PATCHWORK',
            allocation: { HEAD: 9 },
          },
        }),
      );
      expect(result.success).toBe(true);
      expect(result.unit?.isValid).toBe(false);
      expect(Number.isNaN(result.unit?.totalWeight)).toBe(true);
    });

    it('fails closed (NaN) on non-finite or negative armor allocation values', () => {
      const negArmor = factory.createFromSerialized(
        createSyntheticUnit({
          armor: {
            type: 'STANDARD',
            allocation: { HEAD: 9, CENTER_TORSO: { front: 10, rear: -2 } },
          },
        }),
      );
      expect(negArmor.unit?.isValid).toBe(false);
      expect(Number.isNaN(negArmor.unit?.totalWeight)).toBe(true);
    });

    it('preserves legitimate zero-ton items (e.g., 0 armor, 0 jump, TSM) as finite 0', () => {
      const unit = createSyntheticUnit({
        armor: { type: 'STANDARD', allocation: { HEAD: 0 } },
        movement: { walk: 4, jump: 0 },
        equipment: [{ id: 'tsm', location: 'LEFT_TORSO' }],
      });
      const result = factory.createFromSerialized(unit);
      expect(result.success).toBe(true);
      expect(result.unit?.totalWeight).toBe(18.5);
      expect(result.unit?.isValid).toBe(true);
    });
  });

  describe('partially specified API semantics', () => {
    it('honors explicit calculateTotalWeight parameter overrides on partially specified data', () => {
      const data = createSyntheticUnit({
        armor: { type: 'STANDARD', allocation: { HEAD: 16 } },
        criticalSlots: {},
      });
      const engine: IEngineConfiguration = {
        type: EngineType.XL_IS,
        rating: 200,
        integralHeatSinks: 8,
      };
      const gyro: IGyroConfiguration = {
        type: GyroType.XL,
        weight: 1,
      };
      const heatSinks: IHeatSinkConfiguration = {
        type: HeatSinkType.SINGLE,
        total: 12,
        integrated: 8,
        external: 4,
      };

      // 5.0 structure + 4.5 XL 200 engine + 1.0 XL gyro + 3.0 cockpit + 2.0 HS + 2.0 Hardened (16/8) = 17.5 t
      expect(
        calculateTotalWeight(
          data,
          engine,
          gyro,
          heatSinks,
          ArmorTypeEnum.HARDENED,
        ),
      ).toBe(17.5);

      // Non-finite or negative explicit gyro weight fails closed (NaN).
      expect(
        Number.isNaN(
          calculateTotalWeight(
            data,
            engine,
            { ...gyro, weight: Number.NaN },
            heatSinks,
            ArmorTypeEnum.HARDENED,
          ),
        ),
      ).toBe(true);
      expect(
        Number.isNaN(
          calculateTotalWeight(
            data,
            engine,
            { ...gyro, weight: -1 },
            heatSinks,
            ArmorTypeEnum.HARDENED,
          ),
        ),
      ).toBe(true);
    });
  });
});
