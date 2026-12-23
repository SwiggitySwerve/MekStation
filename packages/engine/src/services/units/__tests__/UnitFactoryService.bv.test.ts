/**
 * Battle Value tests for computeSerializedMechBV (UnitFactoryService.bv).
 *
 * Verifies it returns the single verified BV path (bvAdapter.calculateUnitBV)
 * on complete BattleMech designs and reports unavailable honestly (Number.NaN,
 * never a fabricated 0) on incomplete or invalid data.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `battlevalue/BVCalculator.java:103-120` (`getBVCalculator` single family dispatch)
 *   - `battlevalue/BVCalculator.java:131-168,190-194` (`calculateBaseBV` base unit BV)
 *   - `battlevalue/BVCalculator.java:232-242` (`processBaseBV` intact units never fabricate 0)
 *   - `battlevalue/MekBVCalculator.java:80-115,455-503` (BattleMech BV assembly & summary)
 * - mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`:
 *   - `data/mekfiles/UnitVerifierOptions.xml:43-45` (`<mek>` failed-equipment ignore list)
 */

import * as fs from 'fs';
import * as path from 'path';

import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import { computeSerializedMechBV } from '@/services/units/UnitFactoryService.bv';
import { MechConfiguration, UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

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
    id: 'synthetic-bv-001',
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

describe('computeSerializedMechBV', () => {
  describe('complete BattleMech designs use the single verified BV path', () => {
    it.each([
      '2-star-league/standard/Atlas AS7-D.json',
      '2-star-league/standard/Hunchback HBK-4G.json',
      '3-succession-wars/standard/Jenner JR7-D.json',
      '4-clan-invasion/advanced/Piranha 2.json',
      '5-civil-war/advanced/Archangel C-ANG-OA Dominus.json',
      '5-civil-war/advanced/Archangel C-ANG-O Invictus.json',
    ])('matches bvAdapter.calculateUnitBV for %s', (fixturePath) => {
      const data = loadLiveFixture(fixturePath);
      const expectedBV = calculateUnitBV(data);

      const bv = computeSerializedMechBV(data);
      expect(expectedBV).toBeGreaterThan(0);
      expect(bv).toBe(expectedBV);
    });

    it('recomputes verified BV when a custom BattleMech design is edited', () => {
      const hunchback = loadLiveFixture(
        '2-star-league/standard/Hunchback HBK-4G.json',
      );
      const stockBV = calculateUnitBV(hunchback);
      const edited: ISerializedUnit = {
        ...hunchback,
        id: 'custom-hunchback-4g-mod',
        equipment: [
          ...hunchback.equipment,
          { id: 'medium-laser', location: 'LEFT_TORSO' },
        ],
      };
      const expectedEditedBV = calculateUnitBV(edited);

      const bv = computeSerializedMechBV(edited);
      expect(expectedEditedBV).not.toBe(stockBV);
      expect(bv).toBe(expectedEditedBV);
    });

    it('computes verified positive BV for a complete zero-armor, zero-jump design', () => {
      const unit = createSyntheticUnit({
        armor: { type: 'STANDARD', allocation: { HEAD: 0 } },
        movement: { walk: 4, jump: 0 },
        equipment: [{ id: 'tsm', location: 'LEFT_TORSO' }],
      });
      const expectedBV = calculateUnitBV(unit);

      const bv = computeSerializedMechBV(unit);
      expect(expectedBV).toBeGreaterThan(0);
      expect(bv).toBe(expectedBV);
    });

    it('preserves default engine-type fallback while computing verified BV', () => {
      const atlas = loadLiveFixture('2-star-league/standard/Atlas AS7-D.json');
      const fallbackEngineData: ISerializedUnit = {
        ...atlas,
        engine: { type: 'INVALID_ENGINE', rating: 300 },
      };

      const bv = computeSerializedMechBV(fallbackEngineData);
      expect(bv).toBe(calculateUnitBV(fallbackEngineData));
    });
  });

  describe('incomplete or invalid designs report unavailable honestly (NaN, never 0)', () => {
    it('returns NaN (not 0) on unresolved equipment ID', () => {
      const unit = createSyntheticUnit({
        equipment: [
          { id: 'totally-nonexistent-cannon-9000', location: 'LEFT_TORSO' },
        ],
      });

      const bv = computeSerializedMechBV(unit);
      expect(Number.isNaN(bv)).toBe(true);
      expect(bv).not.toBe(0);
    });

    it('returns NaN (not 0) on unknown equipment token in criticalSlots', () => {
      const unit = createSyntheticUnit({
        criticalSlots: {
          LEFT_TORSO: ['Unknown Alien Hyper-Laser', null, null],
        },
      });

      const bv = computeSerializedMechBV(unit);
      expect(Number.isNaN(bv)).toBe(true);
    });

    it.each([Number.NaN, Number.POSITIVE_INFINITY, 0, -100, 303])(
      'returns NaN (not 0) on invalid engine rating (%s)',
      (rating) => {
        const bv = computeSerializedMechBV(
          createSyntheticUnit({ engine: { type: 'STANDARD', rating } }),
        );
        expect(Number.isNaN(bv)).toBe(true);
      },
    );

    it.each([Number.NaN, Number.POSITIVE_INFINITY, 0, -50])(
      'returns NaN (not 0) on invalid tonnage (%s)',
      (tonnage) => {
        const bv = computeSerializedMechBV(createSyntheticUnit({ tonnage }));
        expect(Number.isNaN(bv)).toBe(true);
      },
    );

    it.each([Number.NaN, -1, Number.POSITIVE_INFINITY])(
      'returns NaN (not 0) on invalid heat sink count (%s)',
      (count) => {
        const bv = computeSerializedMechBV(
          createSyntheticUnit({ heatSinks: { type: 'SINGLE', count } }),
        );
        expect(Number.isNaN(bv)).toBe(true);
      },
    );

    it.each([Number.NaN, -1, 2.5])(
      'returns NaN (not 0) on invalid jump MP (%s)',
      (jump) => {
        const bv = computeSerializedMechBV(
          createSyntheticUnit({ movement: { walk: 4, jump } }),
        );
        expect(Number.isNaN(bv)).toBe(true);
      },
    );

    it('returns NaN (not 0) on negative walk MP', () => {
      const bv = computeSerializedMechBV(
        createSyntheticUnit({ movement: { walk: -1, jump: 0 } }),
      );
      expect(Number.isNaN(bv)).toBe(true);
    });

    it('returns NaN (not 0) on unknown jumpJetType when jump > 0', () => {
      const bv = computeSerializedMechBV(
        createSyntheticUnit({
          movement: { walk: 4, jump: 3, jumpJetType: 'ANTIGRAV_BOOSTER' },
        }),
      );
      expect(Number.isNaN(bv)).toBe(true);
    });

    it('returns NaN (not 0) on incomplete Patchwork armor without Standard fallback', () => {
      const bv = computeSerializedMechBV(
        createSyntheticUnit({
          armor: {
            type: 'PATCHWORK',
            allocation: { HEAD: 9 },
          },
        }),
      );
      expect(Number.isNaN(bv)).toBe(true);
    });

    it('returns NaN (not 0) on negative armor allocation values', () => {
      const bv = computeSerializedMechBV(
        createSyntheticUnit({
          armor: {
            type: 'STANDARD',
            allocation: { HEAD: 9, CENTER_TORSO: { front: 10, rear: -2 } },
          },
        }),
      );
      expect(Number.isNaN(bv)).toBe(true);
    });
  });
});
