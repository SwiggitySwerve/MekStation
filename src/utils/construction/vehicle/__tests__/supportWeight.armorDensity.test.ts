/**
 * Support Vehicle uniform non-BAR (Commercial, Ferro-Fibrous IS/Clan, advanced,
 * fighter-code) and patchwork armor density & rounding tests for `supportWeight.ts`.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `ArmorType.java:61,70-102,301-335,384-453,545-692,694-785,920-1166`
 * - `Entity.java:13133-13164` (`getArmorWeight`: patchwork, BAR, ordinary `getPointsPerTon`)
 * - `TestSupportVehicle.java:756-775,1563-1565` (`ceilWeight`, `calculateWeightExact`, `getWeightArmor`)
 * - `TestEntity.java:588-616,1011-1033` (`getWeightAllocatedArmor`, `calculateWeightExact`)
 * - `RoundWeight.java:56-68,92-96,119-121` (`STANDARD`, `usesKilogramStandard`, `truncate`)
 * - `BLKFile.java:484-532,1950-1959` (`loadSVArmor`, `setArmorTechLevelFromDataFile`)
 * - `EntityWeightClass.java:76` (`WEIGHT_SMALL_SUPPORT` < 5 t)
 */

import { decodeNativeArmorType } from '@/services/conversion/BlkArmorCodes';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  ArmorTypeEnum,
  getArmorDefinition,
} from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import {
  computeVehicleArmorWeight,
  getSupportVehicleBarArmorWeight,
  resolveVehicleClanArmor,
} from '../armor';
import { supportPatchworkPointsPerTon } from '../supportPatchworkArmor';
import {
  computeSupportVehicleWeight,
  type SupportVehicleWeightInput,
} from '../supportWeight';
import { computeVehicleWeightBreakdown } from '../weightComposition';

function makeBlk(fields: Readonly<Record<string, string | undefined>>): string {
  return Object.entries(fields)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n\n');
}

function parseSupportUnit(
  fields: Readonly<Record<string, string | undefined>>,
) {
  const parsed = new BlkParserService().parse(makeBlk(fields));
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  const loaded = new SupportVehicleUnitHandler().parse(parsed.data.document);
  if (!loaded.success) {
    throw new Error(`Handler parse failed: ${loaded.error.errors.join('; ')}`);
  }
  return loaded.data.unit;
}

function makeWeightInput(
  overrides: Partial<SupportVehicleWeightInput> = {},
): SupportVehicleWeightInput {
  return {
    tonnage: 20,
    motionType: GroundMotionType.WHEELED,
    structuralTechRating: 3,
    engineRating: 0,
    engineType: 1, // ICE
    engineTechRating: 3,
    movement: { cruiseMP: 4 },
    armorType: 0,
    totalArmorPoints: 16,
    barRating: 0,
    armorTechRating: 3,
    fuelTonnage: 0,
    equipment: [],
    transporters: [],
    techBase: TechBase.INNER_SPHERE,
    metadata: { year: 3145 },
    ...overrides,
  };
}

function makeSupportContract(overrides: {
  tonnage: number;
  techBase: 'INNER_SPHERE' | 'CLAN' | 'MIXED';
  chassisTechBase?: 'INNER_SPHERE' | 'CLAN';
  armorType: string;
  armorTechBase?: 'INNER_SPHERE' | 'CLAN';
  points: readonly [number, number, number, number];
  fuel?: number;
}) {
  return {
    id: 'sv-parity-probe',
    unitType: 'SupportVehicle',
    chassis: 'Density Probe',
    model: 'SV-1',
    tonnage: overrides.tonnage,
    year: 3145,
    rulesLevel: 'ADVANCED',
    techBase: overrides.techBase,
    ...(overrides.chassisTechBase
      ? { chassisTechBase: overrides.chassisTechBase }
      : {}),
    ...(overrides.armorTechBase
      ? { componentTechBases: { armor: overrides.armorTechBase } }
      : {}),
    motionType: 'Wheeled',
    movement: { cruiseMP: 4 },
    engine: { type: 'ICE' },
    structuralTechRating: 3,
    engineTechRating: 3,
    armorTechRating: 3,
    fuel: overrides.fuel ?? 0,
    armor: {
      type: overrides.armorType,
      byLocation: {
        FRONT: overrides.points[0],
        LEFT: overrides.points[1],
        RIGHT: overrides.points[2],
        REAR: overrides.points[3],
      },
    },
    equipment: [],
    transporters: [],
  };
}

describe('Shared armor density and tech-side owners (independent verification)', () => {
  it('resolveVehicleClanArmor inherits chassis only when armorTechLevel is absent', () => {
    expect(resolveVehicleClanArmor(undefined, false)).toBe(false);
    expect(resolveVehicleClanArmor(undefined, true)).toBe(true);
    expect(resolveVehicleClanArmor(2, false)).toBe(true); // Clan TW on IS chassis
    expect(resolveVehicleClanArmor(1, true)).toBe(false); // IS TW on Clan chassis
    expect(resolveVehicleClanArmor(-1, true)).toBe(false); // explicit unknown is non-Clan
  });

  it('decodeNativeArmorType and ArmorType definitions expose pinned points/ton including Commercial 24', () => {
    expect(decodeNativeArmorType(10, false)).toBe(ArmorTypeEnum.COMMERCIAL);
    expect(getArmorDefinition(ArmorTypeEnum.COMMERCIAL)?.pointsPerTon).toBe(24);
    expect(decodeNativeArmorType(1, false)).toBe(
      ArmorTypeEnum.FERRO_FIBROUS_IS,
    );
    expect(
      getArmorDefinition(ArmorTypeEnum.FERRO_FIBROUS_IS)?.pointsPerTon,
    ).toBe(17.92);
    expect(decodeNativeArmorType(1, true)).toBe(
      ArmorTypeEnum.FERRO_FIBROUS_CLAN,
    );
    expect(
      getArmorDefinition(ArmorTypeEnum.FERRO_FIBROUS_CLAN)?.pointsPerTon,
    ).toBe(19.2);
    expect(decodeNativeArmorType(4, false)).toBe(ArmorTypeEnum.HARDENED);
    expect(getArmorDefinition(ArmorTypeEnum.HARDENED)?.pointsPerTon).toBe(8);
  });

  it('computeVehicleArmorWeight applies RoundWeight.STANDARD kg (< 5 t) vs half-ton (>= 5 t)', () => {
    expect(computeVehicleArmorWeight(1, ArmorTypeEnum.COMMERCIAL, 4.999)).toBe(
      0.042,
    );
    expect(computeVehicleArmorWeight(1, ArmorTypeEnum.COMMERCIAL, 5)).toBe(0.5);
    expect(computeVehicleArmorWeight(24, ArmorTypeEnum.COMMERCIAL, 5)).toBe(1);
    expect(
      computeVehicleArmorWeight(19, ArmorTypeEnum.FERRO_FIBROUS_CLAN, 4.999),
    ).toBe(0.99);
    expect(
      computeVehicleArmorWeight(19, ArmorTypeEnum.FERRO_FIBROUS_CLAN, 5),
    ).toBe(1);
    expect(
      computeVehicleArmorWeight(19, ArmorTypeEnum.FERRO_FIBROUS_IS, 4.999),
    ).toBe(1.061);
    expect(
      computeVehicleArmorWeight(19, ArmorTypeEnum.FERRO_FIBROUS_IS, 5),
    ).toBe(1.5);
  });

  it('supportPatchworkPointsPerTon covers fighter-only codes and rejects unsupported codes', () => {
    expect(supportPatchworkPointsPerTon(19, false)).toBe(17.92);
    expect(supportPatchworkPointsPerTon(19, true)).toBe(19.2);
    expect(supportPatchworkPointsPerTon(20, false)).toBe(19.84);
    expect(supportPatchworkPointsPerTon(21, false)).toBe(16.96);
    expect(supportPatchworkPointsPerTon(27, false)).toBe(17.92);
    expect(supportPatchworkPointsPerTon(39, false)).toBe(10.72);
    expect(supportPatchworkPointsPerTon(10, false)).toBe(24);
    for (const bad of [-1, 7, 11, 12, 13, 18, 28, 40, 41, 42, 99]) {
      expect(supportPatchworkPointsPerTon(bad, false)).toBeUndefined();
    }
  });
});

describe('Commercial support armor (ArmorType.java:669-692, 24 pts/t)', () => {
  it.each([
    // [tonnage, points, expectedArmor]
    [4.999, 0, 0],
    [4.999, 1, 0.042], // 1/24 = 0.041666... -> 41667 g -> 0.042 t (Standard would be 0.063)
    [4.999, 3, 0.125], // exact 125000 g -> 0.125 t (no gram overshoot)
    [4.999, 12, 0.5], // exact 0.5 t (Standard would be 0.75)
    [4.999, 13, 0.542], // 13/24 = 0.541666... -> 0.542 t (Standard would be 0.813)
    [4.999, 24, 1], // exact 1.0 t (Standard would be 1.5)
    [5, 0, 0],
    [5, 1, 0.5],
    [5, 12, 0.5], // exact 0.5 t (Standard would be 1.0)
    [5, 13, 1],
    [5, 24, 1], // exact 1.0 t (Standard would be 1.5)
    [20, 25, 1.5], // 25/24 = 1.041666... -> 1.5 t (Standard would be 2.0)
    [20, 36, 1.5], // exact 1.5 t (Standard would be 2.5)
  ] as const)(
    'weighs Commercial (code 10) at %s t with %i pts as %s t',
    (tonnage, totalArmorPoints, expectedArmor) => {
      const result = computeSupportVehicleWeight(
        makeWeightInput({
          tonnage,
          armorType: 10,
          barRating: 5,
          totalArmorPoints,
        }),
      );
      expect(result.unresolved).toEqual([]);
      expect(result.armor).toBe(expectedArmor);
      expect(result.armor).toBe(
        computeVehicleArmorWeight(
          totalArmorPoints,
          ArmorTypeEnum.COMMERCIAL,
          tonnage,
        ),
      );
    },
  );

  it('preserves installed material separate from BAR protection rating (Commercial vs BAR 2)', () => {
    // Commercial material (10) with explicit barRating 2, 5, or omitted 0 always uses Commercial 24 pts/t.
    for (const barRating of [0, 2, 5, 10]) {
      const commercial = computeSupportVehicleWeight(
        makeWeightInput({
          tonnage: 20,
          armorType: 10,
          barRating,
          armorTechRating: 1,
          totalArmorPoints: 24,
        }),
      );
      expect(commercial.armor).toBe(1);
    }

    // Installed BAR 2 material (43) with protection barRating 7 still weighs using BAR 2 table (0.025 t/pt at tech B).
    const bar2 = computeSupportVehicleWeight(
      makeWeightInput({
        tonnage: 4.999,
        armorType: 43,
        barRating: 7,
        armorTechRating: 1,
        totalArmorPoints: 6,
      }),
    );
    expect(bar2.armor).toBe(getSupportVehicleBarArmorWeight(6, 2, 1, true));
    expect(bar2.armor).toBe(0.15);

    // Source BLK with both <armor_type>10</armor_type> and <barrating>5</barrating> weighs Commercial 24 pts/t.
    const unit = parseSupportUnit({
      BlockVersion: '1',
      UnitType: 'SupportTank',
      Name: 'Commercial Probe',
      Model: 'C-24',
      year: '3050',
      type: 'IS Level 2',
      tonnage: '20',
      motion_type: 'Wheeled',
      cruiseMP: '4',
      engine_type: '1',
      structural_tech_rating: '3',
      armor_tech_rating: '3',
      armor_type: '10',
      barrating: '5',
      armor: '6\n6\n6\n6',
    });
    expect(unit.armorType).toBe(10);
    expect(unit.barRating).toBe(5);
    expect(computeSupportVehicleWeight(unit).armor).toBe(1);
  });
});

describe('Ordinary non-BAR support armor densities, Clan/IS tech side, and sub/above-5 t boundaries', () => {
  it.each([
    // [label, code, techBase, armorTechLevel, pts, smallExpected (<5t), medExpected (>=5t)]
    ['Standard (0)', 0, TechBase.INNER_SPHERE, undefined, 16, 1, 1],
    ['IS Ferro-Fibrous (1)', 1, TechBase.INNER_SPHERE, undefined, 17, 0.949, 1],
    [
      'IS Ferro-Fibrous (1) 19pt',
      1,
      TechBase.INNER_SPHERE,
      undefined,
      19,
      1.061,
      1.5,
    ],
    ['Clan Ferro-Fibrous (1) 19pt', 1, TechBase.CLAN, undefined, 19, 0.99, 1],
    [
      'Clan Ferro-Fibrous (1) 48pt exact',
      1,
      TechBase.CLAN,
      undefined,
      48,
      2.5,
      2.5,
    ],
    [
      'IS chassis + Clan armorTechLevel=2 FF (1)',
      1,
      TechBase.INNER_SPHERE,
      2,
      19,
      0.99,
      1,
    ],
    [
      'Clan chassis + IS armorTechLevel=1 FF (1)',
      1,
      TechBase.CLAN,
      1,
      19,
      1.061,
      1.5,
    ],
    [
      'Clan chassis + explicit armorTechLevel=-1 FF (1)',
      1,
      TechBase.CLAN,
      -1,
      19,
      1.061,
      1.5,
    ],
    ['Reactive (2)', 2, TechBase.INNER_SPHERE, undefined, 16, 1, 1],
    ['Reflective (3)', 3, TechBase.INNER_SPHERE, undefined, 16, 1, 1],
    ['Hardened (4)', 4, TechBase.INNER_SPHERE, undefined, 16, 2, 2],
    ['Hardened (4) 1pt', 4, TechBase.INNER_SPHERE, undefined, 1, 0.125, 0.5],
    ['Light Ferro (5)', 5, TechBase.INNER_SPHERE, undefined, 17, 1.003, 1.5],
    ['Heavy Ferro (6)', 6, TechBase.INNER_SPHERE, undefined, 19, 0.958, 1],
    ['Mek Stealth (8)', 8, TechBase.INNER_SPHERE, undefined, 16, 1, 1],
    ['FF Prototype (9)', 9, TechBase.INNER_SPHERE, undefined, 17, 0.949, 1],
    ['Industrial (14)', 14, TechBase.INNER_SPHERE, undefined, 11, 1.027, 1.5],
    ['Heavy Industrial (15)', 15, TechBase.INNER_SPHERE, undefined, 16, 1, 1],
    ['Ferro-Lamellor (16)', 16, TechBase.CLAN, undefined, 15, 1.072, 1.5],
    ['Primitive (17)', 17, TechBase.INNER_SPHERE, undefined, 11, 1.027, 1.5],
    [
      'IS Ferro-Aluminum (19)',
      19,
      TechBase.INNER_SPHERE,
      undefined,
      19,
      1.061,
      1.5,
    ],
    ['Clan Ferro-Aluminum (19)', 19, TechBase.CLAN, undefined, 19, 0.99, 1],
    [
      'IS chassis + Clan armorTechLevel=2 FA (19)',
      19,
      TechBase.INNER_SPHERE,
      2,
      19,
      0.99,
      1,
    ],
    [
      'Heavy Ferro-Aluminum (20)',
      20,
      TechBase.INNER_SPHERE,
      undefined,
      19,
      0.958,
      1,
    ],
    [
      'Light Ferro-Aluminum (21)',
      21,
      TechBase.INNER_SPHERE,
      undefined,
      17,
      1.003,
      1.5,
    ],
    ['Vehicular Stealth (22)', 22, TechBase.INNER_SPHERE, undefined, 16, 1, 1],
    [
      'Anti-Penetrative Ablation (23)',
      23,
      TechBase.INNER_SPHERE,
      undefined,
      13,
      1.084,
      1.5,
    ],
    [
      'Heat-Dissipating (24)',
      24,
      TechBase.INNER_SPHERE,
      undefined,
      11,
      1.1,
      1.5,
    ],
    [
      'Heat-Dissipating (24) 161pt gram-truncation',
      24,
      TechBase.INNER_SPHERE,
      undefined,
      161,
      16.1,
      16.5,
    ],
    [
      'Impact-Resistant (25)',
      25,
      TechBase.INNER_SPHERE,
      undefined,
      15,
      1.072,
      1.5,
    ],
    [
      'Ballistic-Reinforced (26)',
      26,
      TechBase.INNER_SPHERE,
      undefined,
      13,
      1.084,
      1.5,
    ],
    [
      'Ferro-Aluminum Prototype (27)',
      27,
      TechBase.INNER_SPHERE,
      undefined,
      17,
      0.949,
      1,
    ],
    [
      'Primitive Fighter (39)',
      39,
      TechBase.INNER_SPHERE,
      undefined,
      11,
      1.027,
      1.5,
    ],
  ] as const)(
    '%s: matches pinned density at 4.999 t and 5 t',
    (
      _label,
      armorType,
      techBase,
      armorTechLevel,
      totalArmorPoints,
      smallExpected,
      medExpected,
    ) => {
      const small = computeSupportVehicleWeight(
        makeWeightInput({
          tonnage: 4.999,
          armorType,
          techBase,
          armorTechLevel,
          totalArmorPoints,
        }),
      );
      const medium = computeSupportVehicleWeight(
        makeWeightInput({
          tonnage: 5,
          armorType,
          techBase,
          armorTechLevel,
          totalArmorPoints,
        }),
      );
      expect(small.unresolved).toEqual([]);
      expect(medium.unresolved).toEqual([]);
      expect(small.armor).toBe(smallExpected);
      expect(medium.armor).toBe(medExpected);
    },
  );

  it('honors authored <armor_tech_level> from parsed SupportTank BLKs (mixed Clan/IS Ferro-Fibrous)', () => {
    const base = {
      BlockVersion: '1',
      UnitType: 'SupportTank',
      Name: 'Authored Tech FF',
      Model: 'AT-1',
      year: '3145',
      tonnage: '20',
      motion_type: 'Wheeled',
      cruiseMP: '4',
      engine_type: '1',
      structural_tech_rating: '3',
      armor_tech_rating: '3',
      armor_type: '1',
      armor: '7\n4\n4\n4', // 19 pts: Clan FF -> 1.0 t, IS FF -> 1.5 t
    };

    const isWithClanArmor = parseSupportUnit({
      ...base,
      type: 'Mixed (IS Chassis)',
      armor_tech_level: '2',
    });
    expect(isWithClanArmor.techBase).toBe(TechBase.INNER_SPHERE);
    expect(isWithClanArmor.armorTechLevel).toBe(2);
    expect(computeSupportVehicleWeight(isWithClanArmor).armor).toBe(1);

    const clanWithIsArmor = parseSupportUnit({
      ...base,
      type: 'Mixed (Clan Chassis)',
      armor_tech_level: '1',
    });
    expect(clanWithIsArmor.techBase).toBe(TechBase.CLAN);
    expect(clanWithIsArmor.armorTechLevel).toBe(1);
    expect(computeSupportVehicleWeight(clanWithIsArmor).armor).toBe(1.5);
  });
});

describe('Patchwork support armor with Commercial and calibrated completed totals', () => {
  it('weighs patchwork Commercial (24 pts/t) + Clan FF (19.2 pts/t) + Hardened (8 pts/t) + BAR (16 pts/t)', () => {
    // 12 Commercial (0.5 t) + 12 Clan FF (0.625 t) + 4 Hardened (0.5 t) + 4 BAR 2 (0.25 t) = 1.875 t -> 2.0 t HALF_TON
    const unit = parseSupportUnit({
      BlockVersion: '1',
      UnitType: 'SupportTank',
      Name: 'Patchwork Commercial Probe',
      Model: 'PWC-1',
      year: '3145',
      type: 'IS Level 3',
      tonnage: '50',
      motion_type: 'Tracked',
      cruiseMP: '4',
      engine_type: '0',
      structural_tech_rating: '3',
      armor_tech_rating: '3',
      armor_type: '7',
      Front_armor_type: '10',
      Front_armor_tech: '0',
      Right_armor_type: '1',
      Right_armor_tech: '2',
      Left_armor_type: '4',
      Left_armor_tech: '0',
      Rear_barrating: '2',
      armor: '12\n12\n4\n4',
    });
    const weights = computeSupportVehicleWeight(unit);
    expect(weights.unresolved).toEqual([]);
    expect(weights.armor).toBe(2);

    // Small (< 5 t) patchwork Commercial keeps HALF_TON allocated armor (0.5 t) and native kg outer total.
    const smallUnit = parseSupportUnit({
      BlockVersion: '1',
      UnitType: 'SupportTank',
      Name: 'Small Patchwork Commercial',
      Model: 'SPWC-1',
      year: '3145',
      type: 'IS Level 3',
      tonnage: '4',
      motion_type: 'Wheeled',
      cruiseMP: '4',
      engine_type: '1',
      fuel: '0.1',
      structural_tech_rating: '3',
      armor_tech_rating: '3',
      armor_type: '7',
      Front_armor_type: '10',
      Right_armor_type: '10',
      Left_armor_type: '10',
      Rear_armor_type: '10',
      armor: '1\n0\n0\n0', // raw 1/24 = 0.04166... -> allocated HALF_TON = 0.5 t
    });
    const smallWeights = computeSupportVehicleWeight(smallUnit);
    expect(smallWeights.unresolved).toEqual([]);
    expect(smallWeights.armor).toBe(0.5);
    expect(smallWeights.exact).toBeCloseTo(1.38, 9);
    expect(smallWeights.total).toBe(1.38);
    expect(smallWeights.charged).toBe(1.38);
  });

  it('preserves kg small totals (< 5 t) vs native half-ton verifier total and local 0.01 t charged (>= 5 t)', () => {
    // Small (4.999 t): structure=0.6, engine=0.35, Commercial 1 pt=0.042, fuel=0.0004 (sub-gram) vs 0.001 (+1 kg)
    const smallBase = computeSupportVehicleWeight(
      makeWeightInput({
        tonnage: 4.999,
        armorType: 10,
        totalArmorPoints: 1,
        fuelTonnage: 0,
      }),
    );
    expect(smallBase.armor).toBe(0.042);
    expect(smallBase.charged).toBe(smallBase.total);

    const smallSubGram = computeSupportVehicleWeight(
      makeWeightInput({
        tonnage: 4.999,
        armorType: 10,
        totalArmorPoints: 1,
        fuelTonnage: 0.0000004,
      }),
    );
    expect(smallSubGram.total).toBe(smallBase.total);
    expect(smallSubGram.charged).toBe(smallBase.total);

    const smallPlusGram = computeSupportVehicleWeight(
      makeWeightInput({
        tonnage: 4.999,
        armorType: 10,
        totalArmorPoints: 1,
        fuelTonnage: 0.000001,
      }),
    );
    expect(smallPlusGram.total).toBeCloseTo(smallBase.total + 0.001, 9);
    expect(smallPlusGram.charged).toBe(smallPlusGram.total);

    // Medium (20 t) Commercial 24 pts (1.0 t): native half-ton total vs local 0.01 t charged.
    const medBase = computeSupportVehicleWeight(
      makeWeightInput({
        tonnage: 20,
        armorType: 10,
        totalArmorPoints: 24,
        fuelTonnage: 0,
      }),
    );
    expect(medBase.armor).toBe(1);

    const medSmallResid = computeSupportVehicleWeight(
      makeWeightInput({
        tonnage: 20,
        armorType: 10,
        totalArmorPoints: 24,
        fuelTonnage: 0.004,
      }),
    );
    expect(medSmallResid.total).toBe(medBase.exact + 0.5);
    expect(medSmallResid.charged).toBe(medBase.exact);

    const medCentResid = computeSupportVehicleWeight(
      makeWeightInput({
        tonnage: 20,
        armorType: 10,
        totalArmorPoints: 24,
        fuelTonnage: 0.005,
      }),
    );
    expect(medCentResid.total).toBe(medBase.exact + 0.5);
    expect(medCentResid.charged).toBe(medBase.exact + 0.01);
  });
});

describe('Source BLK vs mapped/editor parity for Commercial and ordinary non-BAR support armor', () => {
  it.each([
    {
      label: 'Commercial 4.999 t (13 pts -> 0.542 t)',
      tonnage: 4.999,
      blkType: 'IS Level 2',
      contractTechBase: 'INNER_SPHERE' as const,
      blkArmorType: '10',
      blkArmorTechLevel: '1',
      contractArmorType: 'COMMERCIAL',
      points: [4, 3, 3, 3] as const,
      expectedArmor: 0.542,
    },
    {
      label: 'Commercial 20 t (24 pts -> 1.0 t)',
      tonnage: 20,
      blkType: 'IS Level 2',
      contractTechBase: 'INNER_SPHERE' as const,
      blkArmorType: '10',
      blkArmorTechLevel: '1',
      contractArmorType: 'COMMERCIAL',
      points: [6, 6, 6, 6] as const,
      expectedArmor: 1,
    },
    {
      label: 'IS Ferro-Fibrous 4.999 t (19 pts -> 1.061 t)',
      tonnage: 4.999,
      blkType: 'IS Level 3',
      contractTechBase: 'INNER_SPHERE' as const,
      blkArmorType: '1',
      blkArmorTechLevel: '1',
      contractArmorType: 'FERRO_FIBROUS',
      points: [7, 4, 4, 4] as const,
      expectedArmor: 1.061,
    },
    {
      label: 'IS Ferro-Fibrous 20 t (17 pts -> 1.0 t)',
      tonnage: 20,
      blkType: 'IS Level 3',
      contractTechBase: 'INNER_SPHERE' as const,
      blkArmorType: '1',
      blkArmorTechLevel: '1',
      contractArmorType: 'FERRO_FIBROUS',
      points: [5, 4, 4, 4] as const,
      expectedArmor: 1,
    },
    {
      label:
        'Clan Ferro-Fibrous 4.999 t on Mixed IS chassis (19 pts -> 0.99 t)',
      tonnage: 4.999,
      blkType: 'Mixed (IS Chassis)',
      contractTechBase: 'MIXED' as const,
      chassisTechBase: 'INNER_SPHERE' as const,
      blkArmorType: '1',
      blkArmorTechLevel: '2',
      contractArmorType: 'FERRO_FIBROUS',
      armorTechBase: 'CLAN' as const,
      points: [7, 4, 4, 4] as const,
      expectedArmor: 0.99,
    },
    {
      label: 'Clan Ferro-Fibrous 20 t (19 pts -> 1.0 t)',
      tonnage: 20,
      blkType: 'Clan Level 3',
      contractTechBase: 'CLAN' as const,
      blkArmorType: '1',
      blkArmorTechLevel: '2',
      contractArmorType: 'FERRO_FIBROUS_CLAN',
      points: [7, 4, 4, 4] as const,
      expectedArmor: 1,
    },
    {
      label: 'Hardened 20 t (16 pts -> 2.0 t)',
      tonnage: 20,
      blkType: 'IS Level 3',
      contractTechBase: 'INNER_SPHERE' as const,
      blkArmorType: '4',
      blkArmorTechLevel: '1',
      contractArmorType: 'HARDENED',
      points: [4, 4, 4, 4] as const,
      expectedArmor: 2,
    },
    {
      label: 'Ballistic-Reinforced 20 t (13 pts -> 1.5 t)',
      tonnage: 20,
      blkType: 'IS Level 3',
      contractTechBase: 'INNER_SPHERE' as const,
      blkArmorType: '26',
      blkArmorTechLevel: '1',
      contractArmorType: 'BALLISTIC_REINFORCED',
      points: [4, 3, 3, 3] as const,
      expectedArmor: 1.5,
    },
  ])(
    '$label agrees between source BLK (supportWeight) and mapped editor (vehicleMapping + weightComposition)',
    (row) => {
      const sourceUnit = parseSupportUnit({
        BlockVersion: '1',
        UnitType: 'SupportTank',
        Name: 'Density Probe',
        Model: 'SV-1',
        year: '3145',
        type: row.blkType,
        tonnage: String(row.tonnage),
        motion_type: 'Wheeled',
        cruiseMP: '4',
        engine_type: '1',
        structural_tech_rating: '3',
        armor_tech_rating: '3',
        engine_tech_rating: '3',
        armor_type: row.blkArmorType,
        armor_tech_level: row.blkArmorTechLevel,
        armor: row.points.join('\n'),
        fuel: '0',
      });
      const sourceWeight = computeSupportVehicleWeight(sourceUnit);

      const editorState = mapToVehicleState(
        makeSupportContract({
          tonnage: row.tonnage,
          techBase: row.contractTechBase,
          chassisTechBase: row.chassisTechBase,
          armorType: row.contractArmorType,
          armorTechBase: row.armorTechBase,
          points: row.points,
          fuel: 0,
        }),
      );
      const editorWeight = computeVehicleWeightBreakdown(
        editorState,
        () => undefined,
      );

      expect(sourceWeight.unresolved).toEqual([]);
      expect(editorWeight.isComplete).toBe(true);
      expect(sourceWeight.armor).toBe(row.expectedArmor);
      expect(editorWeight.armor).toBe(row.expectedArmor);
      expect(sourceWeight.structure).toBe(editorWeight.structure);
      expect(sourceWeight.engine).toBe(editorWeight.engine);
      expect(sourceWeight.exact).toBeCloseTo(editorWeight.exact!, 12);
    },
  );
});

describe('Fail-closed behavior on unsupported armor codes, source errors, and invalid armor points', () => {
  it.each([-1, 11, 12, 13, 18, 28, 40, 41, 42, 99, Number.NaN, 1.5])(
    'fails closed on unsupported armor_type %s (both positive and zero armor points)',
    (badCode) => {
      for (const totalArmorPoints of [16, 0]) {
        const result = computeSupportVehicleWeight(
          makeWeightInput({
            armorType: badCode,
            totalArmorPoints,
          }),
        );
        expect(Number.isNaN(result.armor)).toBe(true);
        expect(Number.isNaN(result.exact)).toBe(true);
        expect(Number.isNaN(result.total)).toBe(true);
        expect(Number.isNaN(result.charged)).toBe(true);
        expect(result.unresolved.length).toBeGreaterThan(0);
      }
    },
  );

  it('fails closed when armorSourceError is present instead of silently pricing fallback Standard', () => {
    const result = computeSupportVehicleWeight(
      makeWeightInput({
        armorType: 0,
        armorSourceError: 'Invalid support vehicle <armor_type> block',
      }),
    );
    expect(Number.isNaN(result.armor)).toBe(true);
    expect(result.unresolved).toContain(
      'Invalid support vehicle <armor_type> block',
    );
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])(
    'fails closed on invalid totalArmorPoints %s',
    (badPoints) => {
      const result = computeSupportVehicleWeight(
        makeWeightInput({
          armorType: 10,
          totalArmorPoints: badPoints,
        }),
      );
      expect(Number.isNaN(result.armor)).toBe(true);
      expect(result.unresolved.length).toBeGreaterThan(0);
    },
  );
});
