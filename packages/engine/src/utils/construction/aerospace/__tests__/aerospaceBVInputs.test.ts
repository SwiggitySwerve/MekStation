/**
 * Scoped structural input guard tests for aerospace and large-aerospace BV adapters.
 *
 * Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`, `config/reference-policy/derivation.json`):
 * - `Aero.java:166-167,748,799-808`, `FixedWingSupport.java:136-138`,
 *   `BLKSmallCraftFile.java:125-128`, `BLKDropshipFile.java:131-135`,
 *   `BLKJumpshipFile.java:136-139`, `BLKWarshipFile.java:138-141`,
 *   `BLKSpaceStationFile.java:131-134`: positive integer SI on constructed designs.
 * - `BVCalculator.java:235-239`: 0 BV is only for destroyed combat carcasses (`isCarcass()`).
 * - `TestSupportVehicle.java:1057-1061`, `ArmorType.java:92-94,1837-2057`:
 *   support vehicle BAR ratings are integers in `2..10`.
 * - `AeroBVCalculator.java:64-71,184-186`, `BVCalculator.java:1129-1132`:
 *   non-negative thrust, armor, and heat sink facts; fractional FWS tonnage (`> 0`).
 */

import fs from 'node:fs';
import path from 'node:path';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import fwsFixtures from '@/services/units/handlers/__tests__/fixtures/fixed-wing-support.json';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { contractUnitToBVUnit } from '@/utils/construction/contractBVUnitAdapter';

import {
  buildAerospaceBVInputFromUnit,
  calculateAerospaceBVFromUnit,
  type AerospaceBVDispatchInput,
} from '../aerospaceBVUnitAdapter';
import {
  calculateCapitalShipDefensiveBV,
  type ICapitalShipBVUnit,
} from '../capitalShipBV';
import {
  calculateDropShipDefensiveBV,
  type IDropShipBVUnit,
} from '../dropShipBV';
import { calculateLargeAerospaceBV } from '../dropShipComplete';

const AEROSPACE_DATA_DIR = path.join(
  process.cwd(),
  'public/data/units/aerospace',
);

function loadCanonicalAerospace(fileName: string): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(path.join(AEROSPACE_DATA_DIR, fileName), 'utf8'),
  ) as Record<string, unknown>;
}

function makeBaseUnit(
  overrides: Partial<AerospaceBVDispatchInput> = {},
): AerospaceBVDispatchInput {
  return {
    id: 'test-aero-unit',
    name: 'Test Aerospace',
    unitType: UnitType.AEROSPACE,
    tonnage: 50,
    structuralIntegrity: 5,
    movement: { safeThrust: 5, maxThrust: 8 },
    heatSinks: 10,
    heatSinkType: 0,
    fuel: 80,
    armorType: 0,
    totalArmorPoints: 40,
    equipment: [],
    ...overrides,
  } as AerospaceBVDispatchInput;
}

describe('aerospaceBVUnitAdapter structural input guards (MegaMek 48fcb2f64)', () => {
  describe('valid canonical and edge-case designs remain accepted', () => {
    it('accepts canonical Life Boat (5t, SI=1, 0/0 thrust, 0 heat sinks -> BV 12)', () => {
      const lifeBoat = loadCanonicalAerospace('Life Boat.json');
      expect(calculateUnitBV(lifeBoat)).toBe(12);

      // Unarmored 0-armor Small Craft with valid SI=1 and 0/0 thrust is still valid (BV = 2)
      const unarmoredLifeBoat = {
        ...lifeBoat,
        armor: {
          type: 'AEROSPACE',
          byArc: { NOSE: 0, RIGHT_SIDE: 0, LEFT_SIDE: 0, AFT: 0 },
        },
      };
      expect(calculateUnitBV(unarmoredLifeBoat)).toBe(2);
    });

    it('accepts canonical Boomerang Spotter Plane (FWS 4.999t fractional tonnage, 0 armor, BAR 2 -> BV 8)', () => {
      const boomerang = loadCanonicalAerospace('Boomerang Spotter Plane.json');
      expect(calculateUnitBV(boomerang)).toBe(8);
    });

    it('accepts FWS with omitted barRating (unfinished editor state) and non-FWS ignoring barRating', () => {
      const fwsNoBar = makeBaseUnit({
        unitType: UnitType.CONVENTIONAL_FIGHTER,
        isSupportVehicle: true,
        isFixedWingSupport: true,
        tonnage: 0.001,
        structuralIntegrity: 1,
        movement: { safeThrust: 1, maxThrust: 2 },
        heatSinks: 0,
        totalArmorPoints: 0,
        barRating: undefined,
      });
      expect(calculateAerospaceBVFromUnit(fwsNoBar).final).toBe(2);

      const nonFwsWithBar = makeBaseUnit({
        unitType: UnitType.AEROSPACE,
        isSupportVehicle: false,
        barRating: 0,
      });
      expect(calculateAerospaceBVFromUnit(nonFwsWithBar).final).toBeGreaterThan(
        0,
      );
    });

    it('accepts minimal IAerospaceUnit omitting optional heatSinks/heatCapacity', () => {
      const minimal = makeBaseUnit({
        heatSinks: undefined as unknown as number,
        heatCapacity: undefined,
      });
      const built = buildAerospaceBVInputFromUnit(minimal);
      expect(built.heatCapacity).toBeUndefined();
      expect(calculateAerospaceBVFromUnit(minimal).final).toBeGreaterThan(0);
    });
  });

  describe('corrupt or missing structural facts fail closed instead of producing false valid BV', () => {
    it('rejects corrupt Life Boat with SI=0 and 0 armor across unit adapter and bvAdapter', () => {
      const lifeBoat = loadCanonicalAerospace('Life Boat.json');
      const corruptZeroArmor = {
        ...lifeBoat,
        structuralIntegrity: 0,
        armor: {
          type: 'AEROSPACE',
          byArc: { NOSE: 0, RIGHT_SIDE: 0, LEFT_SIDE: 0, AFT: 0 },
        },
      };
      expect(() => calculateUnitBV(corruptZeroArmor)).toThrow(
        /Invalid Small Craft BV.*structuralIntegrity/i,
      );

      const corruptUnit = makeBaseUnit({
        unitType: UnitType.SMALL_CRAFT,
        tonnage: 5,
        structuralIntegrity: 0,
        movement: { safeThrust: 0, maxThrust: 0 },
        totalArmorPoints: 0,
      });
      expect(() => calculateAerospaceBVFromUnit(corruptUnit)).toThrow(
        /Invalid Small Craft BV.*structuralIntegrity/i,
      );
    });

    it('rejects SI=0 even when armor or weapons would otherwise mask it as a positive BV', () => {
      const lifeBoat = loadCanonicalAerospace('Life Boat.json');
      // Canonical Life Boat has 4 armor points (armorBV = 10) -> previously returned BV = 10 with SI=0!
      const corruptArmoredLifeBoat = {
        ...lifeBoat,
        structuralIntegrity: 0,
      };
      expect(() => calculateUnitBV(corruptArmoredLifeBoat)).toThrow(
        /Invalid Small Craft BV.*structuralIntegrity/i,
      );

      // Armed fighter with SI=0 would previously return weapon+armor BV
      const corruptArmedAsf = makeBaseUnit({
        structuralIntegrity: 0,
        totalArmorPoints: 40,
        equipment: [{ equipmentId: 'medium-laser', location: 'Nose' }],
      } as Partial<AerospaceBVDispatchInput>);
      expect(() => calculateAerospaceBVFromUnit(corruptArmedAsf)).toThrow(
        /Invalid Aerospace BV.*structuralIntegrity/i,
      );
    });

    it.each([
      ['negative SI', { structuralIntegrity: -3 }, /structuralIntegrity/i],
      ['NaN SI', { structuralIntegrity: Number.NaN }, /structuralIntegrity/i],
      [
        'Infinity SI',
        { structuralIntegrity: Number.POSITIVE_INFINITY },
        /structuralIntegrity/i,
      ],
      ['fractional SI', { structuralIntegrity: 1.5 }, /structuralIntegrity/i],
      ['zero tonnage', { tonnage: 0 }, /tonnage/i],
      ['negative tonnage', { tonnage: -25 }, /tonnage/i],
      ['NaN tonnage', { tonnage: Number.NaN }, /tonnage/i],
      [
        'missing movement',
        {
          movement:
            undefined as unknown as AerospaceBVDispatchInput['movement'],
        },
        /movement/i,
      ],
      [
        'negative safeThrust',
        { movement: { safeThrust: -1, maxThrust: 0 } },
        /safeThrust/i,
      ],
      [
        'NaN safeThrust',
        { movement: { safeThrust: Number.NaN, maxThrust: 0 } },
        /safeThrust/i,
      ],
      [
        'fractional safeThrust',
        { movement: { safeThrust: 2.5, maxThrust: 4 } },
        /safeThrust/i,
      ],
      [
        'negative maxThrust',
        { movement: { safeThrust: 0, maxThrust: -1 } },
        /maxThrust/i,
      ],
      [
        'NaN maxThrust',
        { movement: { safeThrust: 0, maxThrust: Number.NaN } },
        /maxThrust/i,
      ],
      [
        'fractional maxThrust',
        { movement: { safeThrust: 2, maxThrust: 3.5 } },
        /maxThrust/i,
      ],
      [
        'negative totalArmorPoints',
        { totalArmorPoints: -1 },
        /totalArmorPoints/i,
      ],
      [
        'NaN totalArmorPoints',
        { totalArmorPoints: Number.NaN },
        /totalArmorPoints/i,
      ],
      [
        'fractional totalArmorPoints',
        { totalArmorPoints: 10.5 },
        /totalArmorPoints/i,
      ],
      ['negative heatSinks', { heatSinks: -1 }, /heatSinks/i],
      ['fractional heatSinks', { heatSinks: 2.5 }, /heatSinks/i],
      ['NaN heatSinks', { heatSinks: Number.NaN }, /heatSinks/i],
      ['negative heatCapacity', { heatCapacity: -5 }, /heatCapacity/i],
      ['NaN heatCapacity', { heatCapacity: Number.NaN }, /heatCapacity/i],
    ] as const)('rejects %s', (_label, patch, pattern) => {
      const unit = makeBaseUnit(patch);
      expect(() => buildAerospaceBVInputFromUnit(unit)).toThrow(pattern);
    });

    it('rejects negative or non-finite per-arc armor even when totalArmorPoints is positive', () => {
      // Negative Aft cancels out part of Nose so sum looks positive (10), which must fail closed
      const negativeArc = makeBaseUnit({
        totalArmorPoints: 10,
        armorByArc: { NOSE: 20, AFT: -10 },
      });
      expect(() => buildAerospaceBVInputFromUnit(negativeArc)).toThrow(
        /armorByArc\.AFT/i,
      );

      const nanPatchworkArc = makeBaseUnit({
        totalArmorPoints: 20,
        armorAllocation: { Nose: 20, Aft: Number.NaN },
        armorTypeByArc: { NOSE: 0, AFT: 2 },
      });
      expect(() => buildAerospaceBVInputFromUnit(nanPatchworkArc)).toThrow(
        /armorAllocation\.Aft/i,
      );

      const invalidPatchworkCode = makeBaseUnit({
        totalArmorPoints: 20,
        armorByArc: { NOSE: 20 },
        armorTypeByArc: { NOSE: -1 },
      });
      expect(() => buildAerospaceBVInputFromUnit(invalidPatchworkCode)).toThrow(
        /armorTypeByArc\.NOSE/i,
      );

      const patchworkMissingArcs = makeBaseUnit({
        totalArmorPoints: 20,
        armorByArc: undefined,
        armorAllocation: undefined,
        armorTypeByArc: { NOSE: 4 },
      });
      expect(() => buildAerospaceBVInputFromUnit(patchworkMissingArcs)).toThrow(
        /patchwork/i,
      );
    });

    it.each([0, 1, 11, -2, 6.5, Number.NaN, Number.POSITIVE_INFINITY])(
      'rejects out-of-range or non-integer Fixed-Wing Support barRating: %s',
      (barRating) => {
        const fws = makeBaseUnit({
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          isSupportVehicle: true,
          isFixedWingSupport: true,
          barRating,
        });
        expect(() => buildAerospaceBVInputFromUnit(fws)).toThrow(/barRating/i);
      },
    );

    it.each(['', 'abc', '0', '1', '11', '-3'])(
      'rejects corrupt Fixed-Wing Support rawTags.barrating: %j',
      (barrating) => {
        const parsed = new BlkParserService().parse(
          fwsFixtures.rows[0].content,
        );
        if (!parsed.success) throw new Error(parsed.error.errors.join(', '));
        const document = parsed.data.document;
        const fws = makeBaseUnit({
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          isSupportVehicle: true,
          isFixedWingSupport: true,
          barRating: undefined,
          nativeAerospaceConstruction: {
            ...document,
            rawTags: { ...document.rawTags, barrating },
          },
        });
        expect(() => buildAerospaceBVInputFromUnit(fws)).toThrow(/barrating/i);
      },
    );
  });
});

describe('dropShipBV and capitalShipBV structural input guards (MegaMek 48fcb2f64)', () => {
  const validDropShip: IDropShipBVUnit = {
    unitType: UnitType.DROPSHIP,
    structuralIntegrity: 11,
    totalArmorPoints: 644,
    armorType: 'aerospace',
    maxThrust: 5,
    heatSinks: { type: HeatSinkType.SINGLE, count: 50 },
    equipment: [],
  };

  const validWarShip: ICapitalShipBVUnit = {
    unitType: UnitType.WARSHIP,
    structuralIntegrity: 75,
    totalArmorPoints: 586,
    armorType: 'ferro-carbide',
    maxThrust: 3,
    heatSinks: { type: HeatSinkType.DOUBLE_IS, count: 100 },
    equipment: [],
  };

  it('rejects negative SI/armor on DropShip that would otherwise produce a false positive BV', () => {
    // Previously: SI=-5 (-10) + 100 armor (+250) => defensive=240, final=240!
    expect(() =>
      calculateDropShipDefensiveBV({
        ...validDropShip,
        structuralIntegrity: -5,
        totalArmorPoints: 100,
      }),
    ).toThrow(/non-negative integer SI and total armor/i);

    // Previously: SI=20 (+40) + armor=-10 (-25) => defensive=15, final=15!
    expect(() =>
      calculateDropShipDefensiveBV({
        ...validDropShip,
        structuralIntegrity: 20,
        totalArmorPoints: -10,
      }),
    ).toThrow(/non-negative integer SI and total armor/i);

    expect(() =>
      calculateDropShipDefensiveBV({
        ...validDropShip,
        structuralIntegrity: 1.5,
      }),
    ).toThrow(/non-negative integer SI and total armor/i);

    expect(() =>
      calculateDropShipDefensiveBV({
        ...validDropShip,
        totalArmorPoints: Number.NaN,
      }),
    ).toThrow('finite SI and total armor');
  });

  it.each([
    UnitType.JUMPSHIP,
    UnitType.WARSHIP,
    UnitType.SPACE_STATION,
  ] as const)(
    'rejects negative/fractional SI/armor and invalid defensiveEquipmentBV on %s',
    (unitType) => {
      const base: ICapitalShipBVUnit = { ...validWarShip, unitType };

      // Previously: SI=-5 (-100) + armor=100 (+2500) => false valid positive defensive BV!
      expect(() =>
        calculateCapitalShipDefensiveBV({
          ...base,
          structuralIntegrity: -5,
          totalArmorPoints: 100,
        }),
      ).toThrow(/non-negative integer SI and total armor/i);

      expect(() =>
        calculateCapitalShipDefensiveBV({
          ...base,
          structuralIntegrity: 20,
          totalArmorPoints: -10,
        }),
      ).toThrow(/non-negative integer SI and total armor/i);

      expect(() =>
        calculateCapitalShipDefensiveBV({
          ...base,
          structuralIntegrity: 2.5,
        }),
      ).toThrow(/non-negative integer SI and total armor/i);

      expect(() =>
        calculateCapitalShipDefensiveBV({
          ...base,
          defensiveEquipmentBV: -25,
        }),
      ).toThrow(/defensiveEquipmentBV/i);

      expect(() =>
        calculateCapitalShipDefensiveBV({
          ...base,
          defensiveEquipmentBV: Number.NaN,
        }),
      ).toThrow(/defensiveEquipmentBV/i);

      expect(() =>
        calculateCapitalShipDefensiveBV({
          ...base,
          structuralIntegrity: Number.POSITIVE_INFINITY,
        }),
      ).toThrow('finite SI and total armor');
    },
  );

  it('preserves intentional partial defensive-only returns, incompleteReasons, and normalized zero inputs', () => {
    const partialDropShip = calculateLargeAerospaceBV({
      unitType: UnitType.DROPSHIP,
      structuralIntegrity: 11,
      totalArmorPoints: 644,
      armorType: 'aerospace',
      equipment: [],
    });
    expect(partialDropShip.calculationScope).toBe('defensive-only');
    expect(partialDropShip.final).toBeUndefined();
    expect(partialDropShip.incompleteReasons).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/maximum thrust/i),
        expect.stringMatching(/heat sink/i),
      ]),
    );

    const zeroCapital = calculateBattleValueForUnit(
      contractUnitToBVUnit({
        id: 'normalized-zero-warship',
        unitType: UnitType.WARSHIP,
        tonnage: 100000,
        structuralIntegrity: 0,
        movement: {},
        armor: { type: 'AEROSPACE', byArc: { NOSE: 0 } },
      }),
    );
    expect(zeroCapital?.kind).toBe('capital-ship');
    expect(zeroCapital?.breakdown).toMatchObject({
      calculationScope: 'defensive-only',
      defensive: 0,
      final: undefined,
    });
  });
});
