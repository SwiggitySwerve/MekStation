/**
 * Focused FixedWingSupport validation tests covering:
 * 1. Introduction-year armor material priority (`armor_type` over `barrating`)
 * 2. FWS maximum armor points (`TestSupportVehicle.maxArmorFactor`, factor 1.0)
 * 3. Uniform BAR & non-BAR armor over-allocation (`TestEntity.correctArmorOverAllocation`)
 * 4. BAR 2..10 range & armor tech-rating maximum (`TestSupportVehicle.java:1057-1075`)
 * 5. Non-BAR Armored Chassis Mod requirement (`TestSupportVehicle.java:1291-1297`)
 * 6. Live source (`validateAerospaceSource`), direct (`validateFixedWingSupport`),
 *    and import (`FixedWingSupportUnitHandler`) path agreement & canonical parity.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `BLKFile.java:484-532,1950-1995` (`loadSVArmor`, `setArmorTechLevelFromDataFile`)
 *   - `BLKFixedWingSupportFile.java:73-177` (4-arc armor, tech-rating defaults, `setArmorTonnage`)
 *   - `FixedWingSupport.java:57-134` (`barRating` zero-init, `hasBARArmor`, `isSupportVehicle`)
 *   - `Entity.java:4600-4602,13133-13164` (`firstArmorIndex`, `getArmorWeight`)
 *   - `TestEntity.java:147-148,355-357,1106-1168,1196-1197,1513-1554`
 *   - `TestSupportVehicle.java:146-151,585-639,1040-1075,1221-1223,1284-1297`
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import fwsFixtures from '@/services/units/handlers/__tests__/fixtures/fixed-wing-support.json';
import { getUnitSourceTechnology } from '@/services/units/handlers/blkUnitTechnology';
import { FixedWingSupportUnitHandler } from '@/services/units/handlers/FixedWingSupportUnitHandler';
import { initializeUnitTypeHandlers } from '@/services/units/handlers/initializeHandlers';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';

import { validateFixedWingSupport } from '../fixedWingSupport';
import { validateAerospaceSourceIntroYears } from '../sourceIntroduction';
import {
  assessAerospaceSource,
  validateAerospaceSource,
} from '../sourceValidation';

const parser = new BlkParserService();
const fwsHandler = new FixedWingSupportUnitHandler();

function parseBlk(
  tags: Readonly<Record<string, string | undefined>>,
): IBlkDocument {
  const content = Object.entries(tags)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n\n');
  const parsed = parser.parse(content);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

const BASE_FWS_TAGS: Readonly<Record<string, string | undefined>> = {
  BlockVersion: '1',
  Version: 'MAM0',
  UnitType: 'FixedWingSupport',
  Name: 'Validation Probe FWS',
  Model: 'VP-1',
  year: '3145',
  type: 'IS Level 3',
  motion_type: 'Aerodyne',
  SafeThrust: '4',
  fuel: '50',
  engine_type: '0',
  structural_tech_rating: '3',
  armor_tech_rating: '3',
  tonnage: '50',
  armor_type: '47',
  barrating: '6',
  armor: '10\n10\n10\n10',
};

function importAndValidate(doc: IBlkDocument, validationYear?: number) {
  const parsed = fwsHandler.parse(doc);
  if (!parsed.success) {
    throw new Error(
      `FWS handler parse failed: ${JSON.stringify(parsed.error)}`,
    );
  }
  return {
    unit: parsed.data.unit,
    validation: fwsHandler.validate(
      parsed.data.unit,
      validationYear !== undefined ? { validationYear } : undefined,
    ),
  };
}

beforeAll(() => {
  initializeUnitTypeHandlers();
});

describe('FixedWingSupport introduction-year material priority (BLKFile.java:501-525, TestEntity.java:1513-1554)', () => {
  it('checks explicit non-BAR armor_type intro date even when barrating is present', () => {
    // IS Reactive armor (code 2, intro 3063) paired with barrating 10.
    const reactiveDoc = parseBlk({
      ...BASE_FWS_TAGS,
      year: '3050',
      armor_type: '2',
      barrating: '10',
      armor: '4\n4\n4\n3',
      'Body Equipment': 'Armored Chassis',
    });

    expect(validateAerospaceSourceIntroYears(reactiveDoc)).toContain(
      'Reactive armor has intro date of 3063',
    );
    expect(validateAerospaceSource(reactiveDoc)).toContain(
      'Reactive armor has intro date of 3063',
    );
    expect(importAndValidate(reactiveDoc).validation.errors).toContain(
      'Reactive armor has intro date of 3063',
    );
    // Within 5-year margin (3063 - 5 = 3058): legal.
    expect(validateAerospaceSourceIntroYears(reactiveDoc, 3058)).toEqual([]);
    expect(importAndValidate(reactiveDoc, 3058).validation.isValid).toBe(true);

    // Clan Ferro-Lamellor (code 16, intro 3070) paired with barrating 10.
    const lamellorDoc = parseBlk({
      ...BASE_FWS_TAGS,
      type: 'Clan Level 3',
      year: '3060',
      armor_type: '16',
      barrating: '10',
      armor: '3\n3\n3\n3',
      'Body Equipment': 'Armored Chassis',
    });
    expect(validateAerospaceSourceIntroYears(lamellorDoc)).toContain(
      'Ferro-Lamellor armor has intro date of 3070',
    );
    expect(validateAerospaceSourceIntroYears(lamellorDoc, 3065)).toEqual([]);
  });

  it('honors authored armor_tech_level when explicit armor_type is paired with barrating on Mixed-tech FWS', () => {
    // Mixed (IS Chassis) + Ferro-Fibrous (1) + barrating 10 at year 2800:
    // Clan armor_tech_level=2 -> Clan FF (intro 2815 > 2805) fails;
    // omitted armor_tech_level -> IS FF (intro 2557 <= 2805) passes.
    const clanFf = parseBlk({
      ...BASE_FWS_TAGS,
      type: 'Mixed (IS Chassis) Advanced',
      year: '2800',
      armor_type: '1',
      armor_tech_level: '2',
      barrating: '10',
      armor: '4\n4\n4\n4',
      'Body Equipment': 'Armored Chassis',
    });
    expect(validateAerospaceSourceIntroYears(clanFf)).toContain(
      'Ferro-Fibrous armor has intro date of 2815',
    );
    expect(validateAerospaceSourceIntroYears(clanFf, 2810)).toEqual([]);

    const isFf = parseBlk({
      ...BASE_FWS_TAGS,
      type: 'Mixed (IS Chassis) Advanced',
      year: '2800',
      armor_type: '1',
      barrating: '10',
      armor: '4\n4\n4\n4',
      'Body Equipment': 'Armored Chassis',
    });
    expect(validateAerospaceSourceIntroYears(isFf)).toEqual([]);
  });

  it('keeps BAR armor (explicit 43..51 or barrating-only) and patchwork (7) working cleanly', () => {
    const explicitBar = parseBlk({
      ...BASE_FWS_TAGS,
      year: '2100',
      armor_type: '51',
      barrating: '10',
      'Body Equipment': 'Armored Chassis',
    });
    expect(validateAerospaceSourceIntroYears(explicitBar)).toEqual([]);

    const barOnly = parseBlk({
      ...BASE_FWS_TAGS,
      year: '2100',
      armor_type: undefined,
      barrating: '6',
    });
    expect(validateAerospaceSourceIntroYears(barOnly)).toEqual([]);

    const patchwork = parseBlk({
      ...BASE_FWS_TAGS,
      year: '3050',
      armor_type: '7',
      barrating: '6',
      Nose_armor_type: '0',
      'Right Wing_armor_type': '2', // IS Reactive (3063)
      'Left Wing_armor_type': '0',
      Aft_armor_type: '0',
      'Body Equipment': 'Armored Chassis',
    });
    expect(validateAerospaceSourceIntroYears(patchwork)).toContain(
      'Reactive armor has intro date of 3063',
    );
  });
});

describe('FixedWingSupport armor point limit (TestSupportVehicle.java:585-620,1040-1053)', () => {
  it.each([
    [4.999, 8],
    [5, 9],
    [80, 84],
    [100.5, 104],
    [200, 204],
  ] as const)(
    'allows %s t FWS at %i pts and rejects %i + 1 pts on source, direct, and handler paths',
    (tonnage, maxArmor) => {
      const atMax = parseBlk({
        ...BASE_FWS_TAGS,
        tonnage: String(tonnage),
        SafeThrust: '2',
        fuel: '10',
        armor_type: '43',
        barrating: '2',
        armor_tech_rating: '3',
        armor: `${maxArmor}\n0\n0\n0`,
      });
      expect(
        validateAerospaceSource(atMax).filter((e) => /Total armor/.test(e)),
      ).toEqual([]);
      expect(
        validateFixedWingSupport(atMax).filter((e) => /Total armor/.test(e)),
      ).toEqual([]);
      expect(
        importAndValidate(atMax).validation.errors.filter((e) =>
          /Total armor/.test(e),
        ),
      ).toEqual([]);

      const overMax = parseBlk({
        ...BASE_FWS_TAGS,
        tonnage: String(tonnage),
        SafeThrust: '2',
        fuel: '10',
        armor_type: '43',
        barrating: '2',
        armor_tech_rating: '3',
        armor: `${maxArmor + 1}\n0\n0\n0`,
      });
      const expected = `Total armor (${maxArmor + 1}) exceeds maximum (${maxArmor})`;
      expect(validateAerospaceSource(overMax)).toContain(expected);
      expect(validateFixedWingSupport(overMax)).toContain(expected);
      const handlerErrors = importAndValidate(overMax).validation.errors;
      expect(handlerErrors).toContain(expected);
      // Reported once (deduplicated across common and type-specific checks) and not duplicated with over-allocation.
      expect(handlerErrors.filter((e) => e === expected)).toHaveLength(1);
      expect(
        handlerErrors.some((e) =>
          /exceeds the \d+ points its armor tonnage/.test(e),
        ),
      ).toBe(false);
    },
  );
});

describe('FixedWingSupport uniform armor over-allocation (TestSupportVehicle.java:630-639,1055; TestEntity.java:1106-1168)', () => {
  it('catches BAR 2 Tech B small FWS over-allocation (6 > 5, Outrider analogue) and passes at 5 pts', () => {
    const over = parseBlk({
      ...BASE_FWS_TAGS,
      tonnage: '4.999',
      SafeThrust: '2',
      fuel: '10',
      armor_type: '43',
      barrating: '2',
      armor_tech_rating: '1', // Tech B: 0.025 t/pt -> 6 * 0.025 = 0.15 t, floor(0.15 / 0.025) = 5
      armor: '6\n0\n0\n0',
    });
    const expected =
      'Armor allocated (6) exceeds the 5 points its armor tonnage provides';
    expect(validateAerospaceSource(over)).toContain(expected);
    expect(validateFixedWingSupport(over)).toContain(expected);
    const handlerErrors = importAndValidate(over).validation.errors;
    expect(handlerErrors).toContain(expected);
    expect(handlerErrors.filter((e) => e === expected)).toHaveLength(1);

    const exact = parseBlk({
      ...BASE_FWS_TAGS,
      tonnage: '4.999',
      SafeThrust: '2',
      fuel: '10',
      armor_type: '43',
      barrating: '2',
      armor_tech_rating: '1',
      armor: '5\n0\n0\n0',
    });
    expect(validateAerospaceSource(exact)).toEqual([]);
    expect(importAndValidate(exact).validation.isValid).toBe(true);
  });

  it('catches Standard (32 > 31, Air Car analogue) and Commercial (24 > 23) non-BAR uniform over-allocation', () => {
    const standardOver = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: '0',
      barrating: undefined,
      armor: '8\n8\n8\n8',
      'Body Equipment': 'Armored Chassis',
    });
    const expectedStd =
      'Armor allocated (32) exceeds the 31 points its armor tonnage provides';
    expect(validateAerospaceSource(standardOver)).toEqual([expectedStd]);
    expect(validateFixedWingSupport(standardOver)).toEqual([expectedStd]);
    expect(importAndValidate(standardOver).validation.errors).toEqual([
      expectedStd,
    ]);

    const standardOk = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: '0',
      barrating: undefined,
      armor: '8\n8\n8\n7',
      'Body Equipment': 'Armored Chassis',
    });
    expect(validateAerospaceSource(standardOk)).toEqual([]);
    expect(importAndValidate(standardOk).validation.isValid).toBe(true);

    const commercialOver = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: '10',
      barrating: '5',
      armor: '6\n6\n6\n6',
      'Body Equipment': 'Armored Chassis',
    });
    const expectedComm =
      'Armor allocated (24) exceeds the 23 points its armor tonnage provides';
    expect(validateAerospaceSource(commercialOver)).toEqual([expectedComm]);
    expect(importAndValidate(commercialOver).validation.errors).toEqual([
      expectedComm,
    ]);

    const commercialOk = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: '10',
      barrating: '5',
      armor: '6\n6\n6\n5',
      'Body Equipment': 'Armored Chassis',
    });
    expect(validateAerospaceSource(commercialOk)).toEqual([]);
    expect(importAndValidate(commercialOk).validation.isValid).toBe(true);
  });

  it('honors authored armor_tech_level side override for Mixed-tech Ferro-Fibrous over-allocation at both half-ton and kg boundaries', () => {
    // Half-ton (150 t): 143 pts IS FF = 8.0 t -> floor(8.0 / 0.056) = 142 < 143 (over-allocated);
    // 143 pts Clan FF (armor_tech_level=2) = 7.5 t -> floor(7.5 / 0.052) = 144 >= 143 (valid).
    const isFfOver = parseBlk({
      ...BASE_FWS_TAGS,
      type: 'Mixed (IS Chassis) Advanced',
      tonnage: '150',
      armor_type: '1',
      barrating: undefined,
      armor: '40\n35\n35\n33',
      'Body Equipment': 'Armored Chassis',
    });
    expect(validateAerospaceSource(isFfOver)).toEqual([
      'Armor allocated (143) exceeds the 142 points its armor tonnage provides',
    ]);
    expect(importAndValidate(isFfOver).validation.errors).toEqual([
      'Armor allocated (143) exceeds the 142 points its armor tonnage provides',
    ]);

    const clanFfOk = parseBlk({
      ...BASE_FWS_TAGS,
      type: 'Mixed (IS Chassis) Advanced',
      tonnage: '150',
      armor_type: '1',
      armor_tech_level: '2',
      barrating: undefined,
      armor: '40\n35\n35\n33',
      'Body Equipment': 'Armored Chassis',
    });
    expect(validateAerospaceSource(clanFfOk)).toEqual([]);
    expect(importAndValidate(clanFfOk).validation.isValid).toBe(true);

    // Kilogram (< 5 t): 8 pts IS FF = 0.447 t -> floor(0.447 / 0.056) = 7 < 8 (over-allocated);
    // 8 pts Clan FF (armor_tech_level=2) = 0.417 t -> floor(0.417 / 0.052) = 8 >= 8 (valid).
    const smallIsFfOver = parseBlk({
      ...BASE_FWS_TAGS,
      type: 'Mixed (IS Chassis) Advanced',
      tonnage: '4.999',
      SafeThrust: '2',
      fuel: '10',
      armor_type: '1',
      barrating: undefined,
      armor: '8\n0\n0\n0',
      'Body Equipment': 'Armored Chassis',
    });
    expect(validateAerospaceSource(smallIsFfOver)).toEqual([
      'Armor allocated (8) exceeds the 7 points its armor tonnage provides',
    ]);

    const smallClanFfOk = parseBlk({
      ...BASE_FWS_TAGS,
      type: 'Mixed (IS Chassis) Advanced',
      tonnage: '4.999',
      SafeThrust: '2',
      fuel: '10',
      armor_type: '1',
      armor_tech_level: '2',
      barrating: undefined,
      armor: '8\n0\n0\n0',
      'Body Equipment': 'Armored Chassis',
    });
    expect(validateAerospaceSource(smallClanFfOk)).toEqual([]);
  });

  it('reports unsupported patchwork diagnostic for patchwork FWS armor instead of treating it as valid', () => {
    const patchwork = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: '7',
      barrating: undefined,
      Nose_armor_type: '0',
      'Right Wing_armor_type': '0',
      'Left Wing_armor_type': '0',
      Aft_armor_type: '0',
      armor: '8\n8\n8\n8',
      'Body Equipment': 'Armored Chassis',
    });
    const sourceErrors = validateAerospaceSource(patchwork);
    expect(sourceErrors.join(' ')).toMatch(
      /patchwork.*unsupported.*FixedWingSupport/i,
    );
    expect(
      sourceErrors.some((e) =>
        /exceeds the \d+ points its armor tonnage/.test(e),
      ),
    ).toBe(false);
    const handlerValidation = importAndValidate(patchwork).validation;
    expect(handlerValidation.isValid).toBe(false);
    expect(handlerValidation.errors.join(' ')).toMatch(
      /patchwork.*unsupported.*FixedWingSupport/i,
    );
  });
});

describe('FixedWingSupport BAR range, tech-rating max, and Armored Chassis Mod (TestSupportVehicle.java:1057-1075,1291-1297)', () => {
  it('enforces BAR 2..10 range when barrating is omitted or out-of-range on BAR armor', () => {
    const omittedBarOnBarCode = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: '51',
      barrating: undefined,
      armor: '10\n10\n10\n10',
    });
    expect(validateAerospaceSource(omittedBarOnBarCode)).toContain(
      'Armor must have a BAR between 2 and 10.',
    );
    expect(importAndValidate(omittedBarOnBarCode).validation.errors).toContain(
      'Armor must have a BAR between 2 and 10.',
    );

    const outOfRangeBar = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: '51',
      barrating: '11',
      armor: '10\n10\n10\n10',
    });
    expect(validateAerospaceSource(outOfRangeBar)).toContain(
      'Armor must have a BAR between 2 and 10.',
    );

    // Absent armor_type with invalid barrating=1: BAR error only, never misclassified as non-BAR.
    const barOnlyOutOfRange = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: undefined,
      barrating: '1',
      armor: '10\n10\n10\n10',
    });
    const barOnlyErrors = validateAerospaceSource(barOnlyOutOfRange);
    expect(barOnlyErrors).toContain('Armor must have a BAR between 2 and 10.');
    expect(barOnlyErrors).not.toContain(
      'Advanced armor requires the Armored Chassis Mod.',
    );
  });

  it('enforces BAR armor tech-rating maximum including structural_tech_rating fallback and zero-armor designs', () => {
    // BAR 10 at Tech C (2) with 64 pts (Trireme analogue): both over-allocation and tech-rating max.
    const bar10TechC = parseBlk({
      ...BASE_FWS_TAGS,
      tonnage: '100',
      armor_type: '51',
      barrating: '10',
      armor_tech_rating: '2',
      armor: '16\n16\n16\n16',
    });
    const errors64 = validateAerospaceSource(bar10TechC);
    expect(errors64).toContain(
      'Armor allocated (64) exceeds the 0 points its armor tonnage provides',
    );
    expect(errors64).toContain(
      'BAR 10 exceeds maximum for armor tech rating C.',
    );

    // At 0 pts, weight is available (0 t) and tech-rating max STILL fails (TestSupportVehicle.java:1064-1073).
    const bar10TechCZero = parseBlk({
      ...BASE_FWS_TAGS,
      tonnage: '100',
      armor_type: '51',
      barrating: '10',
      armor_tech_rating: '2',
      armor: '0\n0\n0\n0',
    });
    expect(validateAerospaceSource(bar10TechCZero)).toEqual([
      'BAR 10 exceeds maximum for armor tech rating C.',
    ]);
    expect(importAndValidate(bar10TechCZero).validation.errors).toEqual([
      'BAR 10 exceeds maximum for armor tech rating C.',
    ]);

    // Omitting armor_tech_rating inherits structural_tech_rating=2 (BLKFixedWingSupportFile.java:138-142).
    const inheritedTechC = parseBlk({
      ...BASE_FWS_TAGS,
      tonnage: '100',
      armor_type: '51',
      barrating: '10',
      structural_tech_rating: '2',
      armor_tech_rating: undefined,
      armor: '0\n0\n0\n0',
    });
    expect(validateAerospaceSource(inheritedTechC)).toEqual([
      'BAR 10 exceeds maximum for armor tech rating C.',
    ]);
  });

  it('requires Armored Chassis Mod for non-BAR uniform armor, accepts all aliases, and rejects FWS patchwork honestly', () => {
    const missingAcm = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: '10',
      barrating: '5',
      armor: '5\n5\n5\n5',
    });
    expect(validateAerospaceSource(missingAcm)).toEqual([
      'Advanced armor requires the Armored Chassis Mod.',
    ]);
    expect(validateFixedWingSupport(missingAcm)).toEqual([
      'Advanced armor requires the Armored Chassis Mod.',
    ]);
    expect(importAndValidate(missingAcm).validation.errors).toEqual([
      'Advanced armor requires the Armored Chassis Mod.',
    ]);

    // Armored Motive System does NOT satisfy Armored Chassis Mod.
    const motiveOnly = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: '0',
      barrating: undefined,
      armor: '5\n5\n5\n5',
      'Body Equipment': 'ISArmoredMotiveSystem',
    });
    expect(validateAerospaceSource(motiveOnly)).toContain(
      'Advanced armor requires the Armored Chassis Mod.',
    );

    // Valid Armored Chassis aliases (including :OMNI suffix) clear the requirement.
    for (const [alias, catalogRecognized] of [
      ['Armored Chassis', true],
      ['Armored Chassis:OMNI', true],
      ['SV Chassis Mod [Armored Chassis]', true],
      ['ArmoredChassisMod', false],
    ] as const) {
      const withAcm = parseBlk({
        ...BASE_FWS_TAGS,
        armor_type: '10',
        barrating: '5',
        armor: '5\n5\n5\n5',
        'Body Equipment': alias,
      });
      expect(validateAerospaceSource(withAcm)).toEqual([]);
      expect(validateFixedWingSupport(withAcm)).toEqual([]);
      const imported = importAndValidate(withAcm).validation;
      expect(imported.errors).not.toContain(
        'Advanced armor requires the Armored Chassis Mod.',
      );
      if (catalogRecognized) {
        expect(imported.isValid).toBe(true);
      }
    }

    // Patchwork FWS (whether Nose is non-BAR or BAR) fails closed as unsupported
    // because pinned MegaMek BLKFile.loadSVArmor never loads Nose (index 0).
    const patchworkNonBar = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: '7',
      barrating: undefined,
      Nose_armor_type: '10',
      'Right Wing_barrating': '6',
      'Left Wing_barrating': '6',
      Aft_barrating: '6',
      armor: '5\n5\n5\n5',
    });
    expect(validateAerospaceSource(patchworkNonBar).join(' ')).toMatch(
      /patchwork.*unsupported.*FixedWingSupport/i,
    );

    const patchworkBarNose = parseBlk({
      ...BASE_FWS_TAGS,
      armor_type: '7',
      barrating: undefined,
      Nose_barrating: '6',
      'Right Wing_armor_type': '10',
      'Left Wing_armor_type': '10',
      Aft_armor_type: '10',
      armor: '5\n5\n5\n5',
    });
    expect(validateAerospaceSource(patchworkBarNose).join(' ')).toMatch(
      /patchwork.*unsupported.*FixedWingSupport/i,
    );
  });
});

describe('FixedWingSupportUnitHandler import preservation and canonical parity', () => {
  it('resolves barrating-only armorType on import while preserving explicit material, tech, and FWS flags', () => {
    const barOnlyDoc = parseBlk({
      ...BASE_FWS_TAGS,
      type: 'Mixed (Clan Chassis) Advanced',
      tonnage: '120',
      armor_type: undefined,
      barrating: '6',
      armor: '10\n10\n10\n10',
    });
    const { unit: barUnit, validation: barVal } = importAndValidate(barOnlyDoc);
    expect(barUnit.armorType).toBe(47);
    expect(barUnit.isFixedWingSupport).toBe(true);
    expect(barUnit.isSupportVehicle).toBe(true);
    expect(getUnitSourceTechnology(barUnit)).toEqual({
      chassisTechBase: TechBase.CLAN,
      rulesLevel: RulesLevel.ADVANCED,
      isMixedTech: true,
    });
    expect(barVal.isValid).toBe(true);

    // Medium FWS (<= 100 t) preserves isSupportVehicle === undefined and explicit non-BAR armorType.
    const explicitCommercial = parseBlk({
      ...BASE_FWS_TAGS,
      tonnage: '50',
      armor_type: '10',
      barrating: '5',
      armor: '5\n5\n5\n5',
      'Body Equipment': 'Armored Chassis',
    });
    const { unit: commUnit, validation: commVal } =
      importAndValidate(explicitCommercial);
    expect(commUnit.armorType).toBe(10);
    expect(commUnit.isFixedWingSupport).toBe(true);
    expect(commUnit.isSupportVehicle).toBeUndefined();
    expect(commVal.isValid).toBe(true);
  });

  it('preserves exact pinned validity across all 33 canonical mm-data FixedWingSupport BLKs', () => {
    const allCanonical = [...fwsFixtures.rows, ...fwsFixtures.legacyRows];
    expect(allCanonical).toHaveLength(33);
    for (const row of allCanonical) {
      const parsed = parser.parse(row.content);
      if (!parsed.success) throw new Error(row.path);
      const { validation } = importAndValidate(parsed.data.document);
      expect({ path: row.path, isValid: validation.isValid }).toEqual({
        path: row.path,
        isValid: row.valid,
      });
      const assessed = assessAerospaceSource(parsed.data.document);
      expect({
        path: row.path,
        unexpectedArmorErrors: assessed.errors.filter((e) =>
          /Total armor|Armor allocated|Armored Chassis|BAR /.test(e),
        ),
      }).toEqual({
        path: row.path,
        unexpectedArmorErrors: [],
      });
    }
  });
});
