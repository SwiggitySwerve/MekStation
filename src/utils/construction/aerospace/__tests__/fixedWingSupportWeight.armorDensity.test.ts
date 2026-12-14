/**
 * FixedWingSupport uniform non-BAR armor density, authored `armorTechLevel`,
 * material-vs-protection (`armor_type` vs `barrating`), live public import
 * (`FixedWingSupportUnitHandler` / `measureBlkSourceMass` / `computeAerospaceConstructionMass`),
 * and fail-closed boundary tests.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `BLKFixedWingSupportFile.java:73-177` (`loadSVArmor`, tech ratings, 4-arc armor)
 *   - `BLKFile.java:484-532,1950-1959` (`loadSVArmor`, `setArmorTechLevelFromDataFile`)
 *   - `FixedWingSupport.java:65-114` (`barRating` zero-init, `hasBARArmor` checks installed material)
 *   - `Entity.java:13133-13164` (`getArmorWeight`: patchwork, BAR, ordinary `getPointsPerTon`)
 *   - `ArmorType.java:61,70-102,301-335,384-453,545-692,694-785,920-1166`
 *   - `RoundWeight.java:56-68,92-96,119-121` (`STANDARD`: kg < 5 t, half-ton >= 5 t)
 *   - `TestSupportVehicle.java:556-575,630-639,756-775,1057-1075,1284-1303,1563-1565`
 * - `megameklab` `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `SVArmorTab.java:132-145`, `MVFArmorView.java:225,268-277,298-308`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import {
  readBlkArmorTechLevel,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { initializeUnitTypeHandlers } from '@/services/units/handlers/initializeHandlers';
import { getUnitTypeRegistry } from '@/services/units/UnitTypeRegistry';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { barRatingFromArmorCode } from '@/types/construction/SupportArmorCodes';
import { measureBlkSourceMass } from '@/utils/construction/blkSourceMass';
import {
  computeVehicleArmorWeight,
  getSupportVehicleBarArmorWeight,
  resolveVehicleClanArmor,
} from '@/utils/construction/vehicle/armor';
import { supportPatchworkPointsPerTon } from '@/utils/construction/vehicle/supportPatchworkArmor';

import { parseFixedWingSupportBlk } from '../fixedWingSupportBlk';
import { computeFixedWingSupportWeight } from '../fixedWingSupportWeight';
import { computeAerospaceConstructionMass } from '../sourceMass';

const parser = new BlkParserService();

function makeBlkString(
  tags: Readonly<Record<string, string | undefined>>,
): string {
  return Object.entries(tags)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n\n');
}

function parseBlk(
  tags: Readonly<Record<string, string | undefined>>,
): IBlkDocument {
  const parsed = parser.parse(makeBlkString(tags));
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

function makeArmorArcs(totalPoints: number): string {
  return `${totalPoints}\n0\n0\n0`;
}

const BASE_FWS_TAGS: Readonly<Record<string, string | undefined>> = {
  BlockVersion: '1',
  Version: 'MAM0',
  UnitType: 'FixedWingSupport',
  Name: 'Density Probe FWS',
  Model: 'DP-1',
  year: '3145',
  type: 'IS Level 3',
  motion_type: 'Aerodyne',
  SafeThrust: '4',
  fuel: '10',
  engine_type: '0',
  structural_tech_rating: '3',
  armor_tech_rating: '3',
  tonnage: '50',
  armor: '16\n0\n0\n0',
  'Body Equipment': 'Armored Chassis',
};

beforeAll(() => {
  initializeUnitTypeHandlers();
});

describe('Independent verification of shared support armor owners', () => {
  it('shared owners parse armor_tech_level, separate BAR material codes, and compute densities', () => {
    expect(readBlkArmorTechLevel({ armor_tech_level: '2' })).toEqual({
      present: true,
      value: 2,
    });
    expect(readBlkArmorTechLevel({ armor_tech: '2' })).toEqual({
      present: true,
      value: 2,
    });
    expect(
      readBlkArmorTechLevel({ armor_tech_level: 'bad', armor_tech: '2' }),
    ).toEqual({
      present: true,
      value: undefined,
    });
    expect(readBlkInteger({ armor_type: '10' }, 'armor_type')).toEqual({
      present: true,
      value: 10,
    });
    expect(barRatingFromArmorCode(51)).toBe(10);
    expect(barRatingFromArmorCode(10)).toBeUndefined();
    expect(resolveVehicleClanArmor(2, false)).toBe(true);
    expect(resolveVehicleClanArmor(-1, true)).toBe(false);
    expect(computeVehicleArmorWeight(24, ArmorTypeEnum.COMMERCIAL, 50)).toBe(1);
    expect(supportPatchworkPointsPerTon(19, true)).toBe(19.2);
  });
});

describe('FixedWingSupport uniform Commercial armor (ArmorType.java:669-692, 24 pts/t)', () => {
  it.each([
    // [tonnage, points, expectedArmor]
    [4.999, 0, 0],
    [4.999, 1, 0.042], // 1/24 = 0.041666... -> 41667 g -> 0.042 t (Standard would be 0.063)
    [4.999, 3, 0.125], // exact 125000 g -> 0.125 t
    [4.999, 12, 0.5], // exact 0.5 t (Standard would be 0.75)
    [4.999, 13, 0.542], // 13/24 -> 0.542 t (Standard would be 0.813)
    [4.999, 24, 1], // exact 1.0 t (Standard would be 1.5)
    [5, 0, 0],
    [5, 1, 0.5],
    [5, 12, 0.5], // exact 0.5 t (Standard would be 1.0)
    [5, 13, 1],
    [5, 24, 1], // exact 1.0 t (Standard would be 1.5)
    [50, 25, 1.5], // 25/24 = 1.041666... -> 1.5 t (Standard would be 2.0)
    [100.5, 36, 1.5], // large FWS: exact 1.5 t (Standard would be 2.5)
  ] as const)(
    'weighs Commercial (code 10) on %s t FWS with %i pts as %s t',
    (tonnage, totalArmorPoints, expectedArmor) => {
      const doc = parseBlk({
        ...BASE_FWS_TAGS,
        tonnage: String(tonnage),
        armor_type: '10',
        armor: makeArmorArcs(totalArmorPoints),
      });
      const result = computeFixedWingSupportWeight(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;
      expect(result.terms.getWeightArmor).toBe(expectedArmor);
      expect(result.terms.getWeightArmor).toBe(
        computeVehicleArmorWeight(
          totalArmorPoints,
          ArmorTypeEnum.COMMERCIAL,
          tonnage,
        ),
      );
    },
  );

  it('preserves Commercial material (10) separately from barrating even at armor_tech_rating A (0)', () => {
    for (const [barTag, expectedBar] of [
      [undefined, 0],
      ['2', 2],
      ['5', 5],
      ['10', 10],
    ] as const) {
      const doc = parseBlk({
        ...BASE_FWS_TAGS,
        tonnage: '50',
        armor_type: '10',
        barrating: barTag,
        armor_tech_rating: '0', // Tech A: BAR 5 and BAR 10 do not exist, but Commercial is non-BAR
        armor: makeArmorArcs(24),
      });
      const parsed = parseFixedWingSupportBlk(doc);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.data.armorType).toBe(10);
      expect(parsed.data.barRating).toBe(expectedBar);

      const weight = computeFixedWingSupportWeight(doc);
      expect(weight.available).toBe(true);
      if (!weight.available) return;
      expect(weight.terms.getWeightArmor).toBe(1);
    }
  });
});

describe('FixedWingSupport uniform non-BAR & fighter-code armor densities across < 5 t / >= 5 t boundary', () => {
  it.each([
    // [label, code, typeHeader, armorTechLevel, pts, smallExpected (<5t), medExpected (>=5t)]
    ['Standard (0)', '0', 'IS Level 3', undefined, 16, 1, 1],
    ['IS Ferro-Fibrous (1)', '1', 'IS Level 3', undefined, 19, 1.061, 1.5],
    ['Clan Ferro-Fibrous (1)', '1', 'Clan Level 3', undefined, 19, 0.99, 1],
    ['Reactive (2)', '2', 'IS Level 3', undefined, 16, 1, 1],
    ['Reflective (3)', '3', 'IS Level 3', undefined, 16, 1, 1],
    ['Hardened (4)', '4', 'IS Level 3', undefined, 16, 2, 2],
    ['Hardened (4) 1pt', '4', 'IS Level 3', undefined, 1, 0.125, 0.5],
    ['Light Ferro (5)', '5', 'IS Level 3', undefined, 17, 1.003, 1.5],
    ['Heavy Ferro (6)', '6', 'IS Level 3', undefined, 19, 0.958, 1],
    ['Mek Stealth (8)', '8', 'IS Level 3', undefined, 16, 1, 1],
    ['FF Prototype (9)', '9', 'IS Level 3', undefined, 17, 0.949, 1],
    ['Industrial (14)', '14', 'IS Level 3', undefined, 11, 1.027, 1.5],
    ['Heavy Industrial (15)', '15', 'IS Level 3', undefined, 16, 1, 1],
    ['Ferro-Lamellor (16)', '16', 'Clan Level 3', undefined, 15, 1.072, 1.5],
    ['Primitive (17)', '17', 'IS Level 3', undefined, 11, 1.027, 1.5],
    ['IS Ferro-Aluminum (19)', '19', 'IS Level 3', undefined, 19, 1.061, 1.5],
    ['Clan Ferro-Aluminum (19)', '19', 'Clan Level 3', undefined, 19, 0.99, 1],
    ['Heavy Ferro-Aluminum (20)', '20', 'IS Level 3', undefined, 19, 0.958, 1],
    [
      'Light Ferro-Aluminum (21)',
      '21',
      'IS Level 3',
      undefined,
      17,
      1.003,
      1.5,
    ],
    ['Vehicular Stealth (22)', '22', 'IS Level 3', undefined, 16, 1, 1],
    ['APA (23)', '23', 'IS Level 3', undefined, 13, 1.084, 1.5],
    ['Heat-Dissipating (24) 11pt', '24', 'IS Level 3', undefined, 11, 1.1, 1.5],
    [
      'Heat-Dissipating (24) 161pt IEEE gram boundary',
      '24',
      'IS Level 3',
      undefined,
      161,
      16.1,
      16.5,
    ],
    ['Impact-Resistant (25)', '25', 'IS Level 3', undefined, 15, 1.072, 1.5],
    [
      'Ballistic-Reinforced (26)',
      '26',
      'IS Level 3',
      undefined,
      13,
      1.084,
      1.5,
    ],
    ['FA Prototype (27)', '27', 'IS Level 3', undefined, 17, 0.949, 1],
    ['Primitive Fighter (39)', '39', 'IS Level 3', undefined, 11, 1.027, 1.5],
  ] as const)(
    '%s: weighs <5t and >=5t at pinned density',
    (_label, armorType, typeHeader, armorTechLevel, pts, smallExp, medExp) => {
      const smallRes = computeFixedWingSupportWeight(
        parseBlk({
          ...BASE_FWS_TAGS,
          tonnage: '4.999',
          type: typeHeader,
          armor_type: armorType,
          armor_tech_level: armorTechLevel,
          armor: makeArmorArcs(pts),
        }),
      );
      expect(smallRes.available).toBe(true);
      if (smallRes.available) {
        expect(smallRes.terms.getWeightArmor).toBe(smallExp);
      }

      const medRes = computeFixedWingSupportWeight(
        parseBlk({
          ...BASE_FWS_TAGS,
          tonnage: '5',
          type: typeHeader,
          armor_type: armorType,
          armor_tech_level: armorTechLevel,
          armor: makeArmorArcs(pts),
        }),
      );
      expect(medRes.available).toBe(true);
      if (medRes.available) {
        expect(medRes.terms.getWeightArmor).toBe(medExp);
      }
    },
  );
});

describe('FixedWingSupport authored armorTechLevel preservation and side overrides (BLKFile.java:508-525,1950-1958)', () => {
  it.each([
    [
      'IS chassis + Clan armor_tech_level=2 FF (1)',
      'IS Level 3',
      '1',
      { armor_tech_level: '2' },
      2,
      0.99,
      1,
    ],
    [
      'Mixed (IS Chassis) + Clan armor_tech_level=2 FF (1)',
      'Mixed (IS Chassis) Advanced',
      '1',
      { armor_tech_level: '2' },
      2,
      0.99,
      1,
    ],
    [
      'Clan chassis + IS armor_tech_level=1 FF (1)',
      'Clan Level 3',
      '1',
      { armor_tech_level: '1' },
      1,
      1.061,
      1.5,
    ],
    [
      'Clan chassis + explicit armor_tech_level=-1 FF (1)',
      'Clan Level 3',
      '1',
      { armor_tech_level: '-1' },
      -1,
      1.061,
      1.5,
    ],
    [
      'IS chassis ignores legacy armor_tech=2 FA (19) per BLKFile.java:508-525',
      'IS Level 3',
      '19',
      { armor_tech: '2' },
      undefined,
      1.061,
      1.5,
    ],
    [
      'Clan chassis ignores malformed legacy armor_tech',
      'Clan Level 3',
      '1',
      { armor_tech: 'Clan' },
      undefined,
      0.99,
      1,
    ],
    [
      'armor_tech_level=1 takes precedence over legacy armor_tech=2 FF (1)',
      'Clan Level 3',
      '1',
      { armor_tech_level: '1', armor_tech: '2' },
      1,
      1.061,
      1.5,
    ],
    [
      'Absent armor_tech_level inherits Clan chassis FF (1)',
      'Clan Level 3',
      '1',
      {},
      undefined,
      0.99,
      1,
    ],
    [
      'Absent armor_tech_level inherits Mixed (Clan Chassis) FF (1)',
      'Mixed (Clan Chassis) Advanced',
      '1',
      {},
      undefined,
      0.99,
      1,
    ],
  ] as const)(
    '%s',
    (
      _label,
      typeHeader,
      armorType,
      techTags,
      expectedLevel,
      smallExp,
      medExp,
    ) => {
      const smallDoc = parseBlk({
        ...BASE_FWS_TAGS,
        tonnage: '4.999',
        type: typeHeader,
        armor_type: armorType,
        ...techTags,
        armor: makeArmorArcs(19),
      });
      const parsed = parseFixedWingSupportBlk(smallDoc);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.data.armorTechLevel).toBe(expectedLevel);
      }

      const smallRes = computeFixedWingSupportWeight(smallDoc);
      expect(smallRes.available).toBe(true);
      if (smallRes.available) {
        expect(smallRes.terms.getWeightArmor).toBe(smallExp);
      }

      const medRes = computeFixedWingSupportWeight(
        parseBlk({
          ...BASE_FWS_TAGS,
          tonnage: '5',
          type: typeHeader,
          armor_type: armorType,
          ...techTags,
          armor: makeArmorArcs(19),
        }),
      );
      expect(medRes.available).toBe(true);
      if (medRes.available) {
        expect(medRes.terms.getWeightArmor).toBe(medExp);
      }
    },
  );
});

describe('FixedWingSupport material vs protection separation (BLKFile.java:501-525, Entity.java:13153-13163)', () => {
  it('preserves barRating=0 when barrating tag is omitted on Standard (0), Commercial (10), and BAR (47)', () => {
    for (const [armorCode, expectedArmor] of [
      ['0', 1], // 16 / 16 = 1 t
      ['10', 1], // 16 / 24 = 0.667 -> 1 t
      ['47', 1], // 16 * 0.038 = 0.608 -> 1 t (BAR 6 at tech D)
    ] as const) {
      const doc = parseBlk({
        ...BASE_FWS_TAGS,
        tonnage: '50',
        armor_type: armorCode,
        armor: makeArmorArcs(16),
      });
      const parsed = parseFixedWingSupportBlk(doc);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.data.armorType).toBe(Number(armorCode));
        expect(parsed.data.barRating).toBe(0);
      }
      const weight = computeFixedWingSupportWeight(doc);
      expect(weight.available).toBe(true);
      if (weight.available) {
        expect(weight.terms.getWeightArmor).toBe(expectedArmor);
      }
    }
  });

  it('weighs installed BAR material separately from protection barrating', () => {
    // Installed BAR 10 material (51) + protection barrating 6 at tech D (3):
    // 40 * 0.063 = 2.52 -> 3.0 t (BAR 6 would be 40 * 0.038 = 1.52 -> 2.0 t).
    const bar10MatBar6Prot = parseBlk({
      ...BASE_FWS_TAGS,
      tonnage: '50',
      armor_type: '51',
      barrating: '6',
      armor_tech_rating: '3',
      armor: '10\n10\n10\n10',
    });
    const parsed1 = parseFixedWingSupportBlk(bar10MatBar6Prot);
    expect(parsed1.ok).toBe(true);
    if (parsed1.ok) {
      expect(parsed1.data.armorType).toBe(51);
      expect(parsed1.data.barRating).toBe(6);
    }
    const w1 = computeFixedWingSupportWeight(bar10MatBar6Prot);
    expect(w1.available).toBe(true);
    if (w1.available) {
      expect(w1.terms.getWeightArmor).toBe(
        getSupportVehicleBarArmorWeight(40, 10, 3, false),
      );
      expect(w1.terms.getWeightArmor).toBe(3);
    }

    // Installed BAR 2 material (43) + protection barrating 10 at tech A (0):
    // BAR 2 exists at tech A (0.04 t/pt -> 40 * 0.04 = 1.6 -> 2.0 t); must NOT fail on barrating 10.
    const bar2MatBar10Prot = parseBlk({
      ...BASE_FWS_TAGS,
      tonnage: '50',
      armor_type: '43',
      barrating: '10',
      armor_tech_rating: '0',
      armor: '10\n10\n10\n10',
    });
    const w2 = computeFixedWingSupportWeight(bar2MatBar10Prot);
    expect(w2.available).toBe(true);
    if (w2.available) {
      expect(w2.terms.getWeightArmor).toBe(2);
    }

    // Installed BAR 10 material (51) + protection barrating 2 at tech A (0):
    // BAR 10 does NOT exist at tech A -> must fail closed even though barrating 2 exists at tech A.
    const bar10MatInvalidTech = parseBlk({
      ...BASE_FWS_TAGS,
      tonnage: '50',
      armor_type: '51',
      barrating: '2',
      armor_tech_rating: '0',
      armor: '10\n10\n10\n10',
    });
    const w3 = computeFixedWingSupportWeight(bar10MatInvalidTech);
    expect(w3.available).toBe(false);
    if (!w3.available) {
      expect(w3.reason).toMatch(/BAR 10.*armor_tech_rating 0/i);
    }
  });
});

describe('Live public import & calculation paths (FixedWingSupportUnitHandler, measureBlkSourceMass, computeAerospaceConstructionMass)', () => {
  it('imports and validates a Commercial-armored FWS BLK with true 24 pts/t density', () => {
    // 20 t Medium FWS (Aerodyne, SafeThrust 4, Fusion tech D, Armored Chassis):
    // structure = ceilHalf(20 * 0.1 * 1.0 * 1.5 = 3.0) = 3.0 t
    // engine = ceilHalf(0.01 * (4+16) * 1.0 * 20 = 4.0) = 4.0 t
    // fuel = ceilHalf(50 * 20 / 1000 = 1.0) = 1.0 t
    // cargo = 11.0 t
    // Commercial armor 24 pts = 24 / 24 = 1.0 t -> total = 20.0 t (Standard 16 pts/t would be 1.5 t -> 20.5 t overweight!)
    const doc = parseBlk({
      ...BASE_FWS_TAGS,
      Name: 'Commercial Courier FWS',
      tonnage: '20',
      SafeThrust: '4',
      fuel: '50',
      transporters: 'cargobay:11.0:1:1::-1:0',
      armor_type: '10',
      barrating: '5',
      armor: '6\n6\n6\n6',
    });

    const handler = getUnitTypeRegistry().getHandlerForDocument(doc);
    expect(handler?.displayName).toBe('Fixed-Wing Support');
    const imported = handler!.parse(doc);
    expect(imported.success).toBe(true);
    if (!imported.success) return;

    const unit = imported.data.unit;
    const validation = handler!.validate(unit);
    // TestSupportVehicle.java:630-639 and TestEntity.java:1127-1135 (48fcb2f64).
    // Commercial costs 24 points per ton, but the separate allocation
    // check rounds each point to 42 kg, so this 1 t buys only 23 points.
    expect(validation.isValid).toBe(false);
    expect(validation.errors).toEqual([
      'Armor allocated (24) exceeds the 23 points its armor tonnage provides',
    ]);
    expect(unit.totalWeight).toBe(20);
    expect(unit.remainingTonnage).toBe(0);

    const sourceMass = measureBlkSourceMass(doc);
    expect(sourceMass?.weightExact).toBe(20);
    expect(sourceMass?.weightRounded).toBe(20);
    expect(sourceMass?.terms.getWeightArmor).toBe(1);

    const aeroMass = computeAerospaceConstructionMass(doc);
    expect(aeroMass?.available).toBe(true);
    if (aeroMass?.available) {
      expect(aeroMass.terms.getWeightArmor).toBe(1);
      expect(aeroMass.exact).toBe(20);
      expect(aeroMass.rounded).toBe(20);
    }
  });

  it('distinguishes Clan vs IS Ferro-Fibrous via authored armor_tech_level on Mixed (IS Chassis) FWS import', () => {
    // 20 t Medium FWS: structure 3.0 + engine 4.0 + fuel 1.0 + cargo 11.0 = 19.0 t before armor.
    // 19 pts Clan FF (armor_tech_level=2) = ceilHalf(19 / 19.2 = 0.9896) = 1.0 t -> exact 20.0 t (valid!).
    // 19 pts IS FF (armor_tech_level omitted) = ceilHalf(19 / 17.92 = 1.0603) = 1.5 t -> exact 20.5 t (overweight!).
    const baseMixed = {
      ...BASE_FWS_TAGS,
      Name: 'Mixed Ferro FWS',
      type: 'Mixed (IS Chassis) Advanced',
      tonnage: '20',
      SafeThrust: '4',
      fuel: '50',
      transporters: 'cargobay:11.0:1:1::-1:0',
      armor_type: '1',
      armor: '7\n4\n4\n4',
    };

    const clanArmorDoc = parseBlk({
      ...baseMixed,
      armor_tech_level: '2',
    });
    const isArmorDoc = parseBlk(baseMixed);

    const handler = getUnitTypeRegistry().getHandlerForDocument(clanArmorDoc)!;
    const clanLoaded = handler.parse(clanArmorDoc);
    const isLoaded = handler.parse(isArmorDoc);
    expect(clanLoaded.success && isLoaded.success).toBe(true);
    if (!clanLoaded.success || !isLoaded.success) return;

    expect(clanLoaded.data.unit.totalWeight).toBe(20);
    expect(handler.validate(clanLoaded.data.unit).isValid).toBe(true);

    expect(isLoaded.data.unit.totalWeight).toBe(20.5);
    expect(handler.validate(isLoaded.data.unit).isValid).toBe(false);
    expect(handler.validate(isLoaded.data.unit).errors.join('\n')).toMatch(
      /weight|overweight|greater than/i,
    );
  });

  it('enforces < 5 t kg rounding vs >= 5 t half-ton rounding through measureBlkSourceMass', () => {
    // 4.999 t small FWS with 19 pts Clan FF (armor_tech_level=2): armor = 0.99 t (kg-standard).
    const smallDoc = parseBlk({
      ...BASE_FWS_TAGS,
      tonnage: '4.999',
      type: 'Mixed (IS Chassis) Advanced',
      SafeThrust: '2',
      fuel: '10',
      armor_type: '1',
      armor_tech_level: '2',
      armor: makeArmorArcs(19),
    });
    const smallMass = measureBlkSourceMass(smallDoc);
    expect(smallMass?.terms.getWeightArmor).toBe(0.99);
    expect(smallMass?.weightCharged).toBe(smallMass?.weightRounded);

    // 5.0 t medium FWS with 19 pts Clan FF (armor_tech_level=2): armor = 1.0 t (half-ton).
    const medDoc = parseBlk({
      ...BASE_FWS_TAGS,
      tonnage: '5',
      type: 'Mixed (IS Chassis) Advanced',
      SafeThrust: '2',
      fuel: '10',
      armor_type: '1',
      armor_tech_level: '2',
      armor: makeArmorArcs(19),
    });
    const medMass = measureBlkSourceMass(medDoc);
    expect(medMass?.terms.getWeightArmor).toBe(1);
  });
});

describe('Fail-closed invalid input & native-requirement boundaries', () => {
  it('fails closed when both armor_type and barrating are missing (including non-native <bar> tag)', () => {
    const missingBoth = computeFixedWingSupportWeight(
      parseBlk({
        ...BASE_FWS_TAGS,
        armor_type: undefined,
        barrating: undefined,
      }),
    );
    expect(missingBoth.available).toBe(false);
    if (!missingBoth.available) {
      expect(missingBoth.reason).toMatch(/barrating.*armor_type|armor_type/i);
    }

    // Native BLKFile.java:501 reads <barrating>, never <bar>.
    const nonNativeBarTag = computeFixedWingSupportWeight(
      parseBlk({
        ...BASE_FWS_TAGS,
        armor_type: undefined,
        barrating: undefined,
        bar: '6',
      }),
    );
    expect(nonNativeBarTag.available).toBe(false);
  });

  it('fails closed on malformed <armor_type>, <barrating>, and <armor_tech_level>', () => {
    const cases: readonly Readonly<Record<string, string | undefined>>[] = [
      // Malformed armor_type (even with valid barrating)
      { ...BASE_FWS_TAGS, armor_type: 'abc', barrating: '6' },
      { ...BASE_FWS_TAGS, armor_type: '10.5', barrating: '5' },
      { ...BASE_FWS_TAGS, armor_type: '', barrating: '6' },
      // Malformed or out-of-range barrating (even with valid armor_type)
      { ...BASE_FWS_TAGS, armor_type: '10', barrating: 'abc' },
      { ...BASE_FWS_TAGS, armor_type: '10', barrating: '5.5' },
      { ...BASE_FWS_TAGS, armor_type: '10', barrating: '0' },
      { ...BASE_FWS_TAGS, armor_type: '10', barrating: '1' },
      { ...BASE_FWS_TAGS, armor_type: '10', barrating: '11' },
      { ...BASE_FWS_TAGS, armor_type: '10', barrating: '' },
      // Malformed armor_tech_level
      { ...BASE_FWS_TAGS, armor_type: '1', armor_tech_level: 'abc' },
      { ...BASE_FWS_TAGS, armor_type: '1', armor_tech_level: '2.5' },
      { ...BASE_FWS_TAGS, armor_type: '1', armor_tech_level: '' },
      {
        ...BASE_FWS_TAGS,
        armor_type: '1',
        armor_tech_level: 'bad',
        armor_tech: '2',
      },
    ];

    for (const tags of cases) {
      const res = computeFixedWingSupportWeight(parseBlk(tags));
      expect(res.available).toBe(false);
    }
  });

  it.each([-1, 11, 12, 13, 18, 28, 40, 41, 42, 99])(
    'fails closed on unsupported uniform armor_type %i (including at 0 pts) without exposing NaN terms',
    (badCode) => {
      for (const pts of [0, 16]) {
        const res = computeFixedWingSupportWeight(
          parseBlk({
            ...BASE_FWS_TAGS,
            armor_type: String(badCode),
            armor: makeArmorArcs(pts),
          }),
        );
        expect(res.available).toBe(false);
        if (!res.available) {
          expect(res.unresolved?.[0]).toMatch(/Unsupported support vehicle/i);
          expect(res.terms?.getWeightArmor).toBeUndefined();
          for (const value of Object.values(res.terms ?? {})) {
            expect(Number.isFinite(value)).toBe(true);
          }
        }
      }
    },
  );

  it('fails closed on FWS patchwork armor (both complete and incomplete tags)', () => {
    const taggedPatchwork = computeFixedWingSupportWeight(
      parseBlk({
        ...BASE_FWS_TAGS,
        armor_type: '7',
        Nose_armor_type: '10',
        'Right Wing_armor_type': '0',
        'Left Wing_armor_type': '0',
        Aft_armor_type: '0',
        armor: '12\n0\n0\n0',
      }),
    );
    expect(taggedPatchwork.available).toBe(false);
    if (!taggedPatchwork.available) {
      expect(taggedPatchwork.reason).toMatch(
        /patchwork.*unsupported.*FixedWingSupport/i,
      );
    }

    const incompletePatchwork = computeFixedWingSupportWeight(
      parseBlk({
        ...BASE_FWS_TAGS,
        armor_type: '7',
        Nose_armor_type: '10',
        armor: '12\n0\n0\n0',
      }),
    );
    expect(incompletePatchwork.available).toBe(false);
    if (!incompletePatchwork.available) {
      expect(incompletePatchwork.reason).toMatch(
        /patchwork.*unsupported.*FixedWingSupport/i,
      );
    }
  });
});
