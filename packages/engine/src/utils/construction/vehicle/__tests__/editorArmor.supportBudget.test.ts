/**
 * Focused Support Vehicle editor armor budget & BAR material-vs-protection tests.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSupportVehicle.java:630-639` (`armorWeightPerPoint`: BAR table or `round(1.0 / ppt, Ceil.KILO)`)
 *   - `TestEntity.java:339-341,355-357,1127-1168` (`ceil`, `round`, `getRawArmorPoints`, `getArmorPoints`)
 *   - `BLKFile.java:484-532` (material code separate from per-location/uniform BAR protection rating)
 * - `megameklab`: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 *   - `UnitUtil.java:844-851` (`getMaximumArmorTonnage` for support vehicles)
 *   - `ArmorAllocationView.java:243-264` (`raw`, `available`, `wasted`, `unallocated`)
 *   - `SVArmorTab.java:229-236,298` (`armorWeightPerPoint`, `TestEntity.getArmorPoints`)
 */
import fs from 'node:fs';
import path from 'node:path';

import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import {
  getVehicleArmorProfile,
  type IVehicleArmorProfile,
} from '../armorLimits';
import {
  autoAllocateVehicleArmor,
  formatSupportBarArmorLabel,
  getVehicleArmorEditorFigures,
  type IVehicleArmorEditorInput,
} from '../editorArmor';

type BarMaterialEditorInput = IVehicleArmorEditorInput & {
  barMaterialRating?: number;
};

function loadCanonicalVehicle(file: string) {
  return mapToVehicleState(
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units/vehicles', file),
        'utf8',
      ),
    ),
  );
}

const supportWheeledProfile: IVehicleArmorProfile = {
  hasTurret: false,
  isVTOL: false,
  isSupport: true,
  motionType: GroundMotionType.WHEELED,
  usesBarArmor: false,
};

const supportBarProfile: IVehicleArmorProfile = {
  hasTurret: false,
  isVTOL: false,
  isSupport: true,
  motionType: GroundMotionType.TRACKED,
  usesBarArmor: true,
};

const combatProfile: IVehicleArmorProfile = {
  hasTurret: true,
  isVTOL: false,
  isSupport: false,
  motionType: GroundMotionType.TRACKED,
};

describe('Support Vehicle non-BAR uniform editor budget matches pinned MM/MML', () => {
  it('gives canonical Air Car 31 available points for 2.0 t (unallocated -1, maxUsefulTonnage 3.0 t)', () => {
    const airCar = loadCanonicalVehicle('Air Car.json');
    const profile = getVehicleArmorProfile(airCar);
    const figures = getVehicleArmorEditorFigures({
      ...airCar,
      profile,
    });
    // 40 t Hover SV: maxTotalArmor = 4 + 40*1 = 44; Standard perPoint = round(1/16, KILO) = 0.063
    // raw = floor(2.0 / 0.063) = 31; maxUsefulTonnage = ceil(44 * 0.063, HALF_TON) = ceil(2.772) = 3.0
    expect(figures).toEqual({
      availablePoints: 31,
      allocatedPoints: 32,
      maxTotalArmor: 44,
      maxUsefulTonnage: 3,
      unallocatedPoints: -1,
      wastedPoints: 0,
      overLimitPoints: 0,
    });

    const allocated = autoAllocateVehicleArmor({ ...airCar, profile });
    expect(Object.values(allocated).reduce((a, b) => a + b, 0)).toBe(31);
  });

  it('gives canonical Brunel Dump Truck (LRM) 150 available points for 9.5 t (unallocated -2, maxUsefulTonnage 19.5 t)', () => {
    const brunel = loadCanonicalVehicle('Brunel Dump Truck (LRM).json');
    const profile = getVehicleArmorProfile(brunel);
    const figures = getVehicleArmorEditorFigures({
      ...brunel,
      profile,
    });
    // 150 t Wheeled Large SV: maxTotalArmor = 4 + 150*2 = 304; Standard perPoint = 0.063
    // raw = floor(9.5 / 0.063) = 150; maxUsefulTonnage = ceil(304 * 0.063, HALF_TON) = ceil(19.152) = 19.5
    expect(figures).toEqual({
      availablePoints: 150,
      allocatedPoints: 152,
      maxTotalArmor: 304,
      maxUsefulTonnage: 19.5,
      unallocatedPoints: -2,
      wastedPoints: 0,
      overLimitPoints: 0,
    });

    const allocated = autoAllocateVehicleArmor({ ...brunel, profile });
    expect(Object.values(allocated).reduce((a, b) => a + b, 0)).toBe(150);
  });

  it.each([
    // Medium/Large (>= 5 t): UnitUtil.java:850 ceil(max * perPoint, HALF_TON)
    // 50 t Wheeled SV: max = 104
    [
      'Standard 50 t @ 6.5 t (max 104 needs 7.0 t, 6.5 t buys 103)',
      50,
      ArmorTypeEnum.STANDARD,
      6.5,
      103,
      104,
      7,
      0,
    ],
    [
      'Standard 50 t @ 7.0 t buys 104 (wasted 7 from raw 111)',
      50,
      ArmorTypeEnum.STANDARD,
      7.0,
      104,
      104,
      7,
      7,
    ],
    [
      'Commercial 40 t @ 0.5 t buys 11 (round(1/24, KILO) = 0.042)',
      40,
      ArmorTypeEnum.COMMERCIAL,
      0.5,
      11,
      84,
      4,
      0,
    ],
    [
      'Commercial 40 t @ 1.0 t buys 23',
      40,
      ArmorTypeEnum.COMMERCIAL,
      1.0,
      23,
      84,
      4,
      0,
    ],
    [
      'IS FF 100 t @ 7.5 t buys 133 (0.056 t/pt, max 204 -> 11.5 t)',
      100,
      ArmorTypeEnum.FERRO_FIBROUS_IS,
      7.5,
      133,
      204,
      11.5,
      0,
    ],
    [
      'Clan FF 100 t @ 7.5 t buys 144 (0.052 t/pt, max 204 -> 11.0 t)',
      100,
      ArmorTypeEnum.FERRO_FIBROUS_CLAN,
      7.5,
      144,
      204,
      11,
      0,
    ],
    [
      'Light FF 50 t @ 1.5 t buys 25 (0.059 t/pt, max 104 -> 6.5 t)',
      50,
      ArmorTypeEnum.LIGHT_FERRO,
      1.5,
      25,
      104,
      6.5,
      0,
    ],
    [
      'Heavy FF 50 t @ 1.5 t buys 30 (0.050 t/pt, max 104 -> 5.5 t)',
      50,
      ArmorTypeEnum.HEAVY_FERRO,
      1.5,
      30,
      104,
      5.5,
      0,
    ],
    [
      'Hardened 40 t @ 0.5 t buys 4 (0.125 t/pt, max 84 -> 10.5 t)',
      40,
      ArmorTypeEnum.HARDENED,
      0.5,
      4,
      84,
      10.5,
      0,
    ],
    // Small (< 5 t) vs Medium (5.0 t) boundary: UnitUtil.java:847-851
    [
      'Small 4.999 t Standard @ 0.125 t buys 1 (max 13 -> round(13 * 0.063, KILO) = 0.819 t)',
      4.999,
      ArmorTypeEnum.STANDARD,
      0.125,
      1,
      13,
      0.819,
      0,
    ],
    [
      'Small 4.999 t Heavy FF @ 0.303 t buys 6 (max 13 -> round(13 * 0.050, KILO) = 0.65 t)',
      4.999,
      ArmorTypeEnum.HEAVY_FERRO,
      0.303,
      6,
      13,
      0.65,
      0,
    ],
    [
      'Medium 5.0 t Standard @ 0.5 t buys 7 (max 14 -> ceil(14 * 0.063, HALF_TON) = 1.0 t)',
      5.0,
      ArmorTypeEnum.STANDARD,
      0.5,
      7,
      14,
      1,
      0,
    ],
  ] as const)(
    '%s',
    (
      _label,
      tonnage,
      armorType,
      armorTonnage,
      expectedAvailable,
      expectedMax,
      expectedMaxUsefulTonnage,
      expectedWasted,
    ) => {
      const figures = getVehicleArmorEditorFigures({
        tonnage,
        armorType,
        armorTonnage,
        armorAllocation: {},
        profile: supportWheeledProfile,
      });
      expect(figures.availablePoints).toBe(expectedAvailable);
      expect(figures.maxTotalArmor).toBe(expectedMax);
      expect(figures.maxUsefulTonnage).toBe(expectedMaxUsefulTonnage);
      expect(figures.wastedPoints).toBe(expectedWasted);
    },
  );

  it('returns NaN availablePoints on invalid non-BAR armorTonnage', () => {
    for (const armorTonnage of [Number.NaN, -0.5, Number.POSITIVE_INFINITY]) {
      const figures = getVehicleArmorEditorFigures({
        tonnage: 40,
        armorType: ArmorTypeEnum.STANDARD,
        armorTonnage,
        armorAllocation: {},
        profile: supportWheeledProfile,
      });
      expect(Number.isNaN(figures.availablePoints)).toBe(true);
    }
  });
});

describe('Preserved behavior: combat vehicles, patchwork, and ordinary BAR', () => {
  it('preserves combat vehicle points-per-ton multiplication (2 t Standard = 32 pts, Ajax 19 t = 304 pts / 22.5 t max)', () => {
    expect(
      getVehicleArmorEditorFigures({
        tonnage: 50,
        armorType: ArmorTypeEnum.STANDARD,
        armorTonnage: 2,
        armorAllocation: {},
        profile: combatProfile,
      }),
    ).toMatchObject({
      availablePoints: 32,
      maxTotalArmor: 215,
      maxUsefulTonnage: 13.5,
    });
    expect(
      getVehicleArmorEditorFigures({
        tonnage: 90,
        armorType: ArmorTypeEnum.STANDARD,
        armorTonnage: 19,
        armorAllocation: {
          Front: 76,
          Left: 60,
          Right: 60,
          Rear: 40,
          Turret: 68,
        },
        profile: combatProfile,
      }),
    ).toMatchObject({
      availablePoints: 304,
      allocatedPoints: 304,
      maxTotalArmor: 355,
      maxUsefulTonnage: 22.5,
      unallocatedPoints: 0,
    });
  });

  it('does not apply uniform 0.063 kg/pt non-BAR support rounding to Patchwork', () => {
    const figures = getVehicleArmorEditorFigures({
      tonnage: 40,
      armorType: ArmorTypeEnum.PATCHWORK,
      armorTonnage: 2,
      armorAllocation: {},
      profile: supportWheeledProfile,
    });
    expect(figures.availablePoints).toBe(32);
    expect(figures.maxUsefulTonnage).toBe(5.5);
  });

  it('preserves ordinary BAR support vehicles (Brunel Dump Truck and Small Steamer)', () => {
    const brunel = loadCanonicalVehicle('Brunel Dump Truck.json');
    expect(
      getVehicleArmorEditorFigures({
        ...brunel,
        profile: getVehicleArmorProfile(brunel),
      }),
    ).toMatchObject({
      availablePoints: 83,
      allocatedPoints: 83,
      maxTotalArmor: 304,
      maxUsefulTonnage: 15,
      unallocatedPoints: 0,
    });

    const steamer = loadCanonicalVehicle('Small Steamer.json');
    expect(
      getVehicleArmorEditorFigures({
        ...steamer,
        profile: getVehicleArmorProfile(steamer),
      }),
    ).toMatchObject({
      availablePoints: 4,
      maxUsefulTonnage: 0.1,
    });
  });
});

describe('BAR armor keeps material (barMaterialRating) separate from protection (barRating)', () => {
  it('uses explicit barMaterialRating for points, maxUsefulTonnage, and auto-allocation when distinct from barRating', () => {
    // 50 t Tracked SV (max 104), Tech F (index 5), 1.0 t armor:
    // BAR 10 Tech F = 0.052 t/pt -> floor(1 / 0.052) = 19 pts; 104 * 0.052 = 5.408 -> 5.5 t
    // BAR 5  Tech F = 0.026 t/pt -> floor(1 / 0.026) = 38 pts; 104 * 0.026 = 2.704 -> 3.0 t
    const input: BarMaterialEditorInput = {
      tonnage: 50,
      armorType: ArmorTypeEnum.STANDARD,
      armorTonnage: 1,
      barMaterialRating: 10,
      barRating: 5,
      armorTechRating: 5,
      armorAllocation: { Front: 0, Left: 0, Right: 0, Rear: 0 },
      profile: supportBarProfile,
    };
    const figures = getVehicleArmorEditorFigures(input);
    expect(figures).toMatchObject({
      availablePoints: 19,
      maxTotalArmor: 104,
      maxUsefulTonnage: 5.5,
      wastedPoints: 0,
    });

    const allocated = autoAllocateVehicleArmor(input);
    expect(Object.values(allocated).reduce((a, b) => a + b, 0)).toBe(19);
  });

  it('uses explicit barMaterialRating even when protection barRating is null or out of range', () => {
    for (const barRating of [null, 0, 1, 11]) {
      const figures = getVehicleArmorEditorFigures({
        tonnage: 50,
        armorType: ArmorTypeEnum.STANDARD,
        armorTonnage: 1,
        barMaterialRating: 10,
        barRating,
        armorTechRating: 5,
        armorAllocation: {},
        profile: supportBarProfile,
      } as BarMaterialEditorInput);
      expect(figures.availablePoints).toBe(19);
      expect(figures.maxUsefulTonnage).toBe(5.5);
    }
  });

  it('never falls back to barRating or non-BAR Standard when explicit barMaterialRating is invalid', () => {
    for (const barMaterialRating of [0, 1, 11, Number.NaN]) {
      const figures = getVehicleArmorEditorFigures({
        tonnage: 50,
        armorType: ArmorTypeEnum.STANDARD,
        armorTonnage: 2,
        barMaterialRating,
        barRating: 6,
        armorTechRating: 5,
        armorAllocation: { Front: 10 },
        profile: supportBarProfile,
      } as BarMaterialEditorInput);
      expect(figures.availablePoints).toBe(0);
      expect(figures.maxUsefulTonnage).toBe(0);
      expect(figures.unallocatedPoints).toBe(-10);
    }
  });

  it('never falls back to non-BAR Standard when usesBarArmor is true and both material and barRating are absent/invalid', () => {
    for (const barRating of [null, 0, 1, 11]) {
      const figures = getVehicleArmorEditorFigures({
        tonnage: 40,
        armorType: ArmorTypeEnum.STANDARD,
        armorTonnage: 2,
        barRating,
        armorTechRating: 5,
        armorAllocation: { Front: 8 },
        profile: supportBarProfile,
      });
      expect(figures.availablePoints).toBe(0);
      expect(figures.maxUsefulTonnage).toBe(0);
      expect(figures.unallocatedPoints).toBe(-8);
    }
  });

  it('preserves small-vehicle (< 5 t) kg rounding when barMaterialRating differs from barRating', () => {
    // 4.999 t Tracked SV: max = 4 + trunc(4.999 * 2) = 13
    // BAR 10 Tech F (0.052): 13 * 0.052 = 0.676 t; 0.52 t -> 10 pts
    // BAR 5  Tech F (0.026): 13 * 0.026 = 0.338 t; 0.52 t -> 20 pts
    const figures = getVehicleArmorEditorFigures({
      tonnage: 4.999,
      armorType: ArmorTypeEnum.STANDARD,
      armorTonnage: 0.52,
      barMaterialRating: 10,
      barRating: 5,
      armorTechRating: 5,
      armorAllocation: {},
      profile: supportBarProfile,
    } as BarMaterialEditorInput);
    expect(figures.availablePoints).toBe(10);
    expect(figures.maxTotalArmor).toBe(13);
    expect(figures.maxUsefulTonnage).toBe(0.676);
  });

  it('formats BAR armor type labels keeping material separate from protection', () => {
    expect(formatSupportBarArmorLabel({ barRating: 6 })).toBe('BAR 6');
    expect(
      formatSupportBarArmorLabel({ barMaterialRating: 6, barRating: 6 }),
    ).toBe('BAR 6');
    expect(
      formatSupportBarArmorLabel({ barMaterialRating: 10, barRating: 5 }),
    ).toBe('BAR 10 (rating 5)');
    expect(
      formatSupportBarArmorLabel({ barMaterialRating: 10, barRating: null }),
    ).toBe('BAR 10');
    expect(
      formatSupportBarArmorLabel({ barMaterialRating: 1, barRating: 6 }),
    ).toBe('BAR');
    expect(formatSupportBarArmorLabel({ barRating: null })).toBe('BAR');
  });
});
