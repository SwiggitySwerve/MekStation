import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';

import {
  advancedAerospaceMaxArmorTonnage,
  aerospaceArmor,
  aerospaceArmorProfile,
  aerospaceArmorTonnageForPoints,
  aerospaceFighterMaxArmorPoints,
  aerospacePatchworkArmorWeight,
  smallCraftArmor,
  smallCraftArmorWeight,
} from '../armor';
import { fighterArmor } from '../armorArcCalculations';

/** MegaMek 48fcb2f64 TestSmallCraft:99-139; SmallCraft.getArmorWeight:783-797. */
it.each([
  {
    clan: false,
    spheroid: false,
    armorCode: 0,
    allocated: 608,
    mass: 36,
    maximum: 36,
    available: 608,
  },
  {
    clan: true,
    spheroid: false,
    armorCode: 0,
    allocated: 752,
    mass: 36,
    maximum: 36,
    available: 752,
  },
  {
    clan: false,
    spheroid: true,
    armorCode: 0,
    allocated: 488,
    mass: 28.5,
    maximum: 28.5,
    available: 488,
  },
  {
    clan: false,
    spheroid: false,
    armorCode: 40,
    allocated: 401,
    mass: 36,
    maximum: 36,
    available: 401,
  },
])(
  'preserves the native armor result: $armorCode/$clan/$spheroid',
  ({ mass, maximum, available, ...facts }) => {
    expect(
      aerospaceArmor({
        ...facts,
        structuralIntegrity: 8,
        large: true,
        advanced: false,
        tonnage: 200,
      }),
    ).toEqual({ mass, maximum, available });
  },
);

it('preserves unavailable native mass for previously unsupported armor', () => {
  expect(
    aerospaceArmor({
      armorCode: 20,
      clan: false,
      structuralIntegrity: 8,
      large: true,
      advanced: false,
      spheroid: true,
      tonnage: 200,
      allocated: 100,
    }),
  ).toBeUndefined();
});

const facts = {
  tonnage: 200,
  structuralIntegrity: 8,
  motionType: AerospaceMotionType.AERODYNE,
  techBase: TechBase.INNER_SPHERE,
  armorType: ArmorTypeEnum.STANDARD,
};
it.each([
  {
    smallCraftArmorType: 'AEROSPACE',
    armorTonnage: 36,
    maximumPoints: 608,
    availablePoints: 608,
    pointsPerTon: 16,
  },
  {
    smallCraftArmorType: 'FERRO_ALUMINUM',
    armorTonnage: 36,
    maximumPoints: 677,
    availablePoints: 677,
    pointsPerTon: 17.92,
  },
  {
    smallCraftArmorType: 'PRIMITIVE_AERO',
    armorTonnage: 36,
    maximumPoints: 401,
    availablePoints: 401,
    pointsPerTon: 16,
  },
  {
    smallCraftArmorType: 'HEAVY_FERRO_ALUMINUM',
    armorTonnage: 36,
    maximumPoints: 746,
    availablePoints: 746,
    pointsPerTon: 19.84,
  },
])(
  'uses pinned whole-craft limits for $smallCraftArmorType',
  ({ maximumPoints, availablePoints, pointsPerTon, ...armor }) => {
    expect(smallCraftArmor({ ...facts, ...armor })).toEqual({
      maximumPoints,
      availablePoints,
      pointsPerTon,
      maximumTonnage: 36,
    });
  },
);

it('uses spheroid half-ton floors and Clan large-craft density', () => {
  expect(
    smallCraftArmor({
      ...facts,
      motionType: AerospaceMotionType.SPHEROID,
      armorTonnage: 99,
    }).maximumTonnage,
  ).toBe(28.5);
  expect(
    smallCraftArmor({ ...facts, techBase: TechBase.CLAN, armorTonnage: 36 }),
  ).toEqual({
    maximumTonnage: 36,
    maximumPoints: 752,
    availablePoints: 752,
    pointsPerTon: 20,
  });
});

it('reverses primitive rounding and deducts SI bonus when loading armor mass', () => {
  const primitive = {
    ...facts,
    structuralIntegrity: 7,
    smallCraftArmorType: 'PRIMITIVE_AERO',
  };
  expect(smallCraftArmorWeight(primitive, 281)).toBe(25);
  expect(
    smallCraftArmor({ ...primitive, armorTonnage: 25 }).availablePoints,
  ).toBe(282);
});

it('keeps unsupported BAR armor explicit for the later FWS owner', () => {
  expect(() =>
    smallCraftArmor({ ...facts, armorTonnage: 1, smallCraftArmorType: 'BAR' }),
  ).toThrow(/Unsupported small-craft armor/);
});

it('retains the explicit Clan ferro meaning of older shared fighter armor tags', () => {
  expect(
    smallCraftArmor({
      ...facts,
      armorType: ArmorTypeEnum.FERRO_FIBROUS_CLAN,
      smallCraftArmorType: 'FERRO_FIBROUS_CLAN',
      armorTonnage: 36,
    }),
  ).toEqual({
    maximumTonnage: 36,
    maximumPoints: 896,
    availablePoints: 896,
    pointsPerTon: 24,
  });
});

describe('expanded aerospaceArmorProfile and limits (MegaMek 48fcb2f64)', () => {
  // ArmorType.java:378-1163; TestAero.java:187-197.
  it.each([
    [0, false, 16],
    [2, false, 16],
    [3, true, 16],
    [4, false, 8],
    [16, false, 14],
    [19, false, 17.92],
    [19, true, 19.2],
    [20, false, 19.84],
    [21, false, 16.96],
    [22, false, 16],
    [23, false, 12],
    [26, false, 12],
    [27, false, 17.92],
    [39, false, 16 * 0.67],
  ] as const)(
    'resolves fighter armor code %i (clan=%s) to %s pts/ton',
    (armorCode, clan, pointsPerTon) => {
      expect(
        aerospaceArmorProfile({
          armorCode,
          clan,
          structuralIntegrity: 0,
          spheroid: false,
          large: false,
          advanced: false,
          tonnage: 50,
        }),
      ).toMatchObject({ pointsPerTon, bonusPoints: 0, primitiveFactor: 1 });
    },
  );

  // ArmorType.java:1185-1371; Jumpship.java:1067-1079,1232-1234.
  it.each([
    [41, false, 100000, false, 0.8, 1],
    [41, true, 250000, false, 0.5, 1],
    [13, false, 200000, false, 0.8, 1],
    [13, true, 250000, false, 0.7, 1],
    [11, false, 100000, false, 1.2, 1],
    [11, true, 750000, false, 0.9, 1],
    [12, false, 200000, false, 1.2, 1],
    [12, true, 810000, false, 1.1, 1],
    [40, false, 50000, false, 0.8, 1],
    [40, false, 700000, true, 0.4, 0.66],
  ] as const)(
    'resolves capital code %i (clan=%s, %it, primitive=%s)',
    (armorCode, clan, tonnage, primitive, pointsPerTon, primitiveFactor) => {
      expect(
        aerospaceArmorProfile({
          armorCode,
          clan,
          structuralIntegrity: 20,
          spheroid: false,
          large: false,
          advanced: true,
          tonnage,
          primitive,
        }),
      ).toMatchObject({ pointsPerTon, bonusPoints: 12, primitiveFactor });
    },
  );

  // RoundWeight.java:56,119-121: 84 / 0.7 = 120.00000000000001 -> 120.0 (NOT 120.5).
  it('truncates IEEE-754 gram drift before half-ton ceiling (Comitatus/Olympus)', () => {
    const profile = aerospaceArmorProfile({
      armorCode: 13,
      clan: true,
      structuralIntegrity: 1,
      spheroid: false,
      large: false,
      advanced: true,
      tonnage: 250000,
      primitive: false,
    });
    expect(profile).toBeDefined();
    expect(aerospaceArmorTonnageForPoints(profile!, 84)).toBe(120);
  });

  // TestEntity.java:605-615; TestAero.java:187-197; TestAdvancedAerospace.java:140-152.
  it('computes patchwork fighter armor weight and craft armor limits', () => {
    expect(
      aerospacePatchworkArmorWeight([
        { points: 32, armorCode: 0, clan: false },
        { points: 20, armorCode: 3, clan: false },
        { points: 20, armorCode: 3, clan: false },
        { points: 14, armorCode: 2, clan: true },
      ]),
    ).toBe(5.5);
    expect(
      aerospacePatchworkArmorWeight([
        { points: 10, armorCode: 99, clan: false },
      ]),
    ).toBeUndefined();
    expect(aerospaceFighterMaxArmorPoints(50, false)).toBe(400);
    expect(aerospaceFighterMaxArmorPoints(50, true)).toBe(50);
    expect(advancedAerospaceMaxArmorTonnage('warship', 700000, 20)).toBe(280);
    expect(advancedAerospaceMaxArmorTonnage('spaceStation', 1000000, 1)).toBe(
      3393,
    );
    expect(advancedAerospaceMaxArmorTonnage('jumpShip', 250000, 1)).toBe(138.5);
  });

  // MegaMek 48fcb2f64 TestAero.java:187-197, TestEntity.java:1148-1154,1206-1210;
  // MML 62bf1936 UnitUtil.java:789-793,861-865.
  it('computes fighterArmor limits, capped available points, wasted points, and NaN safety', () => {
    expect(
      fighterArmor({
        tonnage: 50,
        conventional: false,
        armorType: ArmorTypeEnum.STANDARD,
        armorTonnage: 8,
      }),
    ).toEqual({
      pointsPerTon: 16,
      maximumPoints: 400,
      maximumTonnage: 25,
      rawPoints: 128,
      availablePoints: 128,
      wastedPoints: 0,
    });

    expect(
      fighterArmor({
        tonnage: 50,
        conventional: false,
        armorType: ArmorTypeEnum.FERRO_FIBROUS_CLAN,
        armorTonnage: 21,
      }),
    ).toEqual({
      pointsPerTon: 19.2,
      maximumPoints: 400,
      maximumTonnage: 21,
      rawPoints: 403,
      availablePoints: 400,
      wastedPoints: 3,
    });

    expect(
      fighterArmor({
        tonnage: 50,
        conventional: true,
        armorType: ArmorTypeEnum.STANDARD,
        armorTonnage: 3.5,
      }),
    ).toEqual({
      pointsPerTon: 16,
      maximumPoints: 50,
      maximumTonnage: 3.5,
      rawPoints: 56,
      availablePoints: 50,
      wastedPoints: 6,
    });

    expect(
      fighterArmor({
        tonnage: 50,
        conventional: true,
        armorType: ArmorTypeEnum.HARDENED,
        armorTonnage: 6.5,
      }),
    ).toEqual({
      pointsPerTon: 8,
      maximumPoints: 50,
      maximumTonnage: 6.5,
      rawPoints: 52,
      availablePoints: 50,
      wastedPoints: 2,
    });

    const nanTons = fighterArmor({
      tonnage: 50,
      conventional: false,
      armorType: ArmorTypeEnum.STANDARD,
      armorTonnage: Number.NaN,
    });
    expect(nanTons.maximumPoints).toBe(400);
    expect(nanTons.maximumTonnage).toBe(25);
    expect(Number.isNaN(nanTons.availablePoints)).toBe(true);
    expect(nanTons.wastedPoints).toBe(0);
  });
});
