/**
 * Targeted Support Vehicle & FixedWingSupport `> 0.05 t/point` (`50 kg/point`)
 * Armored Chassis Mod tests (`TestSupportVehicle.java:1284-1303`).
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSupportVehicle.java:1057-1075,1205,1284-1303`
 *   - `ArmorType.java:96-102,347-349,1837-2084` (`forEntity`, `getSVWeightPerPoint`, `weightPerPointSV`)
 *   - `Entity.java:4600-4602,17849-17854` (`firstArmorIndex`, `getArmorTechRating` fallback)
 *   - `Tank.java:1226-1228` (`firstArmorIndex() == LOC_FRONT`)
 *   - `BLKFile.java:484-532` (`loadSVArmor`)
 *   - `BLKSupportTankFile.java:136-147`, `BLKSupportVTOLFile.java:134-145`,
 *     `BLKLargeSupportTankFile.java:139-150`, `BLKFixedWingSupportFile.java:131-142`
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */
import fs from 'node:fs';
import path from 'node:path';

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import fwsFixtures from '@/services/units/handlers/__tests__/fixtures/fixed-wing-support.json';
import supportLocationFixtures from '@/services/units/handlers/__tests__/fixtures/support-handler-locations.pinned-sources.json';
import { FixedWingSupportUnitHandler } from '@/services/units/handlers/FixedWingSupportUnitHandler';
import { initializeUnitTypeHandlers } from '@/services/units/handlers/initializeHandlers';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';

import { validateFixedWingSupport } from '../../aerospace/fixedWingSupport';
import { validateFixedWingSupportEditorArmor } from '../../aerospace/fixedWingSupportValidation';
import { validateAerospaceSource } from '../../aerospace/sourceValidation';
import { projectEditorVehicleSourceRuleInput } from '../editorSourceRules';
import { validateVehicleSourceRules } from '../sourceRules';
import {
  isArmoredChassisModId,
  validateSupportVehicleArmorRules,
  type SupportArmorRuleInput,
} from '../supportArmorRules';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

const HEAVY_ARMOR_ERROR =
  'Armor heavier than 50kg/point requires the Armored Chassis Mod.';
const ADVANCED_ARMOR_ERROR = 'Advanced armor requires the Armored Chassis Mod.';

const blkParser = new BlkParserService();
const supportHandler = new SupportVehicleUnitHandler();
const fwsHandler = new FixedWingSupportUnitHandler();

beforeAll(async () => {
  initializeUnitTypeHandlers();
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
});

function barInput(
  overrides: Partial<SupportArmorRuleInput> = {},
): SupportArmorRuleInput {
  return {
    armorType: 48, // BAR 7
    barRating: 7,
    armorTechRating: 3, // Tech D (0.045 t/pt)
    techBase: TechBase.INNER_SPHERE,
    equipment: [],
    totalArmorPoints: 10,
    maxArmorPoints: 88,
    tonnage: 40,
    ...overrides,
  };
}

function parseBlkOrThrow(content: string): IBlkDocument {
  const parsed = blkParser.parse(content);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

function stripArmoredChassisFromBlk(content: string): string {
  return content
    .split(/\r?\n/)
    .filter(
      (line) => !isArmoredChassisModId(line.replace(/:OMNI$/i, '').trim()),
    )
    .join('\n');
}

function loadCanonicalVehicleJson(file: string) {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', file),
      'utf8',
    ),
  );
}

describe('BAR > 0.05 t/point strict threshold (TestSupportVehicle.java:1299-1302)', () => {
  // Every cell in ArmorType.weightPerPointSV strictly greater than 0.05 t/pt.
  it.each([
    [3, 0, 0.06], // BAR 3 @ A
    [5, 1, 0.063], // BAR 5 @ B
    [7, 2, 0.056], // BAR 7 @ C
    [8, 3, 0.051], // BAR 8 @ D (tightest above 0.05)
    [9, 3, 0.057], // BAR 9 @ D
    [9, 4, 0.051], // BAR 9 @ E (tightest above 0.05)
    [10, 3, 0.063], // BAR 10 @ D
    [10, 4, 0.056], // BAR 10 @ E
    [10, 5, 0.052], // BAR 10 @ F
  ])(
    'rejects BAR %d at armor tech rating %d (%s t/pt > 0.05) without Armored Chassis Mod and accepts with it',
    (bar, armorTechRating) => {
      const withoutMod = barInput({
        armorType: 41 + bar,
        barRating: bar,
        armorTechRating,
        totalArmorPoints: 0, // applies unconditionally even at 0 armor points
      });
      expect(validateSupportVehicleArmorRules(withoutMod)).toEqual([
        HEAVY_ARMOR_ERROR,
      ]);

      const withMod = barInput({
        armorType: 41 + bar,
        barRating: bar,
        armorTechRating,
        totalArmorPoints: 0,
        equipment: [{ equipmentId: 'Armored Chassis' }],
      });
      expect(validateSupportVehicleArmorRules(withMod)).toEqual([]);
    },
  );

  it.each([
    [4, 1, 0.05], // BAR 4 @ B: exact 0.050 boundary (strict > 0.05 must NOT fire)
    [6, 2, 0.048], // BAR 6 @ C
    [9, 5, 0.047], // BAR 9 @ F
    [7, 3, 0.045], // BAR 7 @ D
    [8, 4, 0.045], // BAR 8 @ E
    [2, 0, 0.04], // BAR 2 @ A
  ])(
    'accepts BAR %d at armor tech rating %d (%s t/pt <= 0.05) without Armored Chassis Mod',
    (bar, armorTechRating) => {
      expect(
        validateSupportVehicleArmorRules(
          barInput({
            armorType: 41 + bar,
            barRating: bar,
            armorTechRating,
          }),
        ),
      ).toEqual([]);
    },
  );

  it('accepts Armored Chassis aliases and rejects non-Armored-Chassis mods on > 0.05 BAR', () => {
    for (const alias of [
      'Armored Chassis',
      'ArmoredChassisMod',
      'SV Chassis Mod [Armored Chassis]',
      'armored-chassis',
    ]) {
      expect(
        validateSupportVehicleArmorRules(
          barInput({
            armorType: 51,
            barRating: 10,
            armorTechRating: 3,
            equipment: [{ equipmentId: alias }],
          }),
        ),
      ).toEqual([]);
    }

    expect(
      validateSupportVehicleArmorRules(
        barInput({
          armorType: 51,
          barRating: 10,
          armorTechRating: 3,
          equipment: [
            { equipmentId: 'ISArmoredMotiveSystem' },
            { equipmentId: 'ISOffRoadChassis' },
          ],
        }),
      ),
    ).toEqual([HEAVY_ARMOR_ERROR]);
  });

  it('does not emit heavy-armor error on disallowed BAR + tech-rating cells (getSVWeightPerPoint returns 0.0)', () => {
    for (const [bar, armorTechRating, ratingName] of [
      [4, 0, 'A'],
      [6, 1, 'B'],
      [8, 2, 'C'],
      [10, 2, 'C'],
    ] as const) {
      expect(
        validateSupportVehicleArmorRules(
          barInput({
            armorType: 41 + bar,
            barRating: bar,
            armorTechRating,
            totalArmorPoints: 0,
          }),
        ),
      ).toEqual([
        `BAR ${bar} exceeds maximum for armor tech rating ${ratingName}.`,
      ]);
    }
  });
});

describe('Non-BAR ArmorType.getSVWeightPerPoint === 0.0 (ArmorType.java:347-349)', () => {
  it.each([
    ['Standard (0, 0.063 t/pt)', { armorType: 0 }],
    ['IS Ferro-Fibrous (1, 0.056 t/pt)', { armorType: 1 }],
    ['Clan Ferro-Fibrous (1, 0.052 t/pt)', { armorType: 1, armorTechLevel: 2 }],
    ['Reactive (2, 0.063 t/pt)', { armorType: 2 }],
    ['Hardened (4, 0.125 t/pt)', { armorType: 4 }],
    ['Heat-Dissipating (24, 0.100 t/pt)', { armorType: 24 }],
    [
      'Non-BAR Standard with separate barRating=10 at Tech D',
      { armorType: 0, usesBarArmor: false, barRating: 10, armorTechRating: 3 },
    ],
  ] as const)(
    '%s emits ONLY Advanced armor error without Armored Chassis Mod (never heavy-armor error)',
    (_label, overrides) => {
      const errors = validateSupportVehicleArmorRules({
        armorTechRating: 3,
        techBase: TechBase.INNER_SPHERE,
        equipment: [],
        totalArmorPoints: 0,
        maxArmorPoints: 88,
        tonnage: 40,
        ...overrides,
      });
      expect(errors).toEqual([ADVANCED_ARMOR_ERROR]);
    },
  );
});

describe('Split BAR material vs protection & sparse/invalid inputs (BLKFile.java:501-513, TestSupportVehicle.java:1058,1292,1299)', () => {
  it('uses BAR material (armor_type), not protection (barrating), for the > 0.05 gate', () => {
    // Material BAR 10 (51) @ D = 0.063 > 0.05, protection BAR 5 (would be 0.032) -> MUST require Armored Chassis
    const heavyMaterialLightProtection = barInput({
      armorType: 51,
      barRating: 5,
      armorTechRating: 3,
    });
    expect(
      validateSupportVehicleArmorRules(heavyMaterialLightProtection),
    ).toEqual([HEAVY_ARMOR_ERROR]);
    expect(
      validateSupportVehicleArmorRules({
        ...heavyMaterialLightProtection,
        equipment: [{ equipmentId: 'Armored Chassis' }],
      }),
    ).toEqual([]);

    // Material BAR 5 (46) @ D = 0.032 <= 0.05, protection BAR 10 (would be 0.063) -> MUST NOT require Armored Chassis
    const lightMaterialHeavyProtection = barInput({
      armorType: 46,
      barRating: 10,
      armorTechRating: 3,
    });
    expect(
      validateSupportVehicleArmorRules(lightMaterialHeavyProtection),
    ).toEqual([]);
  });

  it('still evaluates material > 0.05 when protection BAR is out of range (TestSupportVehicle.java:1060 + 1299)', () => {
    for (const badProtection of [0, 1, 11]) {
      expect(
        validateSupportVehicleArmorRules(
          barInput({
            armorType: 51, // BAR 10 material @ D = 0.063
            barRating: badProtection,
            armorTechRating: 3,
            totalArmorPoints: 0,
          }),
        ),
      ).toEqual(['Armor must have a BAR between 2 and 10.', HEAVY_ARMOR_ERROR]);
    }
  });

  it('abstains cleanly on unresolved editor BAR placeholder or missing/invalid armorTechRating', () => {
    // Editor BAR mode placeholder armorType=0 with invalid/null barRating: BAR range error only
    for (const badBar of [null, 0, 1, 11]) {
      expect(
        validateSupportVehicleArmorRules(
          barInput({
            armorType: 0,
            usesBarArmor: true,
            barRating: badBar,
            armorTechRating: 3,
            totalArmorPoints: 0,
          }),
        ),
      ).toEqual(['Armor must have a BAR between 2 and 10.']);
    }

    // Direct BAR input using usesBarArmor + valid barRating without BAR armorType code
    expect(
      validateSupportVehicleArmorRules(
        barInput({
          armorType: 0,
          usesBarArmor: true,
          barRating: 10,
          armorTechRating: 3,
          totalArmorPoints: 0,
        }),
      ),
    ).toEqual([HEAVY_ARMOR_ERROR]);

    // Missing or out-of-range armorTechRating abstains instead of defaulting to Tech F (0.052 > 0.05)
    expect(
      validateSupportVehicleArmorRules(
        barInput({
          armorType: 51,
          barRating: 10,
          armorTechRating: undefined,
          totalArmorPoints: 0,
        }),
      ),
    ).toEqual([]);
    expect(
      validateSupportVehicleArmorRules(
        barInput({
          armorType: 51,
          barRating: 10,
          armorTechRating: 6,
          totalArmorPoints: 0,
        }),
      ),
    ).toEqual([]);
  });
});

describe('Patchwork firstArmorIndex() & entity armorTechRating (ArmorType.java:96-102, Tank.java:1226, Entity.java:4600,17849)', () => {
  it('checks Front on ground SV patchwork (even when passed out of order) and ignores non-first locations', () => {
    // Front = BAR 10 @ D (0.063) -> requires Armored Chassis; cleared by Armored Chassis
    const frontBar10 = barInput({
      armorType: 7,
      barRating: 2,
      armorTechRating: 3,
      patchworkArmors: [
        { location: 'Right', armorCode: 43, barRating: 2 },
        { location: 'Front', armorCode: 51, barRating: 10 },
        { location: 'Left', armorCode: 43, barRating: 2 },
        { location: 'Rear', armorCode: 43, barRating: 2 },
      ],
    });
    expect(validateSupportVehicleArmorRules(frontBar10)).toEqual([
      HEAVY_ARMOR_ERROR,
    ]);
    expect(
      validateSupportVehicleArmorRules({
        ...frontBar10,
        equipment: [{ equipmentId: 'Armored Chassis' }],
      }),
    ).toEqual([]);

    // Front = BAR 4 @ B (0.050 exact) + Right = BAR 5 @ B (0.063 > 0.05) -> passes (firstArmorIndex is Front)
    const frontBar4RightBar5 = barInput({
      armorType: 7,
      armorTechRating: 1,
      patchworkArmors: [
        { location: 'Front', armorCode: 45, barRating: 4 },
        { location: 'Right', armorCode: 46, barRating: 5 },
        { location: 'Left', armorCode: 45, barRating: 4 },
        { location: 'Rear', armorCode: 45, barRating: 4 },
      ],
    });
    expect(validateSupportVehicleArmorRules(frontBar4RightBar5)).toEqual([]);

    // Front = non-BAR Standard (0) -> ONLY Advanced armor error (never heavy-armor error)
    const frontNonBar = barInput({
      armorType: 7,
      armorTechRating: 3,
      patchworkArmors: [
        { location: 'Front', armorCode: 0, armorTechLevel: 1 },
        { location: 'Right', armorCode: 51, barRating: 10 },
      ],
    });
    expect(validateSupportVehicleArmorRules(frontNonBar)).toEqual([
      ADVANCED_ARMOR_ERROR,
    ]);
  });

  it('checks Nose on FWS patchwork (even when passed out of order) and uses entity armorTechRating', () => {
    // Out-of-order FWS patchwork: Nose = BAR 8 @ D (0.051 > 0.05) vs @ E (0.045 <= 0.05)
    const fwsPatchworkBar8 = barInput({
      armorType: 7,
      armorTechRating: 3,
      patchworkArmors: [
        { location: 'Right Wing', armorCode: 43, barRating: 2 },
        { location: 'Nose', armorCode: 49, barRating: 8 },
        { location: 'Left Wing', armorCode: 43, barRating: 2 },
        { location: 'Aft', armorCode: 43, barRating: 2 },
      ],
    });
    expect(validateSupportVehicleArmorRules(fwsPatchworkBar8)).toEqual([
      HEAVY_ARMOR_ERROR,
    ]);
    expect(
      validateSupportVehicleArmorRules({
        ...fwsPatchworkBar8,
        armorTechRating: 4, // Tech E: BAR 8 = 0.045 <= 0.05
      }),
    ).toEqual([]);

    // Nose = BAR 2 @ D (0.013) + Right Wing = BAR 10 -> passes (firstArmorIndex is Nose)
    const fwsNoseLightWingHeavy = barInput({
      armorType: 7,
      armorTechRating: 3,
      patchworkArmors: [
        { location: 'Nose', armorCode: 43, barRating: 2 },
        { location: 'Right Wing', armorCode: 51, barRating: 10 },
        { location: 'Left Wing', armorCode: 43, barRating: 2 },
        { location: 'Aft', armorCode: 43, barRating: 2 },
      ],
    });
    expect(validateSupportVehicleArmorRules(fwsNoseLightWingHeavy)).toEqual([]);
  });
});

describe('Integrated real FWS controls (33 canonical BLKs, stripped Armored Chassis, patchwork BLK, live editor)', () => {
  it('keeps all 33 canonical mm-data FWS BLKs free of false-positive heavy-armor errors (all 11 > 0.05 FWS mount Armored Chassis)', () => {
    const allFws = [...fwsFixtures.rows, ...fwsFixtures.legacyRows];
    expect(allFws).toHaveLength(33);

    for (const row of allFws) {
      const doc = parseBlkOrThrow(row.content);
      expect(
        validateAerospaceSource(doc).filter((e) => e === HEAVY_ARMOR_ERROR),
      ).toEqual([]);
      const parsed = fwsHandler.parse(doc);
      if (!parsed.success) throw new Error(row.path);
      expect({
        path: row.path,
        isValid: fwsHandler.validate(parsed.data.unit).isValid,
      }).toEqual({ path: row.path, isValid: row.valid });
    }
  });

  it.each([
    'Zugvogel Omni Support Aircraft Prime.blk', // BAR 10 @ E (0.056)
    'Stork Light Refueling Craft (Original).blk', // BAR 10 @ D (0.063)
    'Vendetta Medium Fighter.blk', // BAR 10 @ D (0.063)
  ])(
    'flags real canonical FWS %s across source, direct, and handler paths when Armored Chassis Mod is removed',
    (fileSuffix) => {
      const allFws = [...fwsFixtures.rows, ...fwsFixtures.legacyRows];
      const row = allFws.find((r) => r.path.endsWith(`/${fileSuffix}`));
      if (!row) throw new Error(`Missing FWS fixture ${fileSuffix}`);

      const strippedDoc = parseBlkOrThrow(
        stripArmoredChassisFromBlk(row.content),
      );
      expect(validateAerospaceSource(strippedDoc)).toContain(HEAVY_ARMOR_ERROR);
      expect(validateFixedWingSupport(strippedDoc)).toContain(
        HEAVY_ARMOR_ERROR,
      );
      const parsed = fwsHandler.parse(strippedDoc);
      if (!parsed.success) throw new Error(fileSuffix);
      const handlerVal = fwsHandler.validate(parsed.data.unit);
      expect(handlerVal.isValid).toBe(false);
      expect(handlerVal.errors).toContain(HEAVY_ARMOR_ERROR);
    },
  );

  it('rejects unsupported FWS patchwork BLK even when Armored Chassis is installed', () => {
    const patchworkFwsBlk = `<BlockVersion>\n1\n</BlockVersion>\n<Version>\nMAM0\n</Version>
<UnitType>\nFixedWingSupport\n</UnitType>\n<Name>\nPatchwork Probe\n</Name>\n<Model>\nP-1\n</Model>
<year>\n3145\n</year>\n<type>\nIS Level 3\n</type>\n<motion_type>\nAerodyne\n</motion_type>
<SafeThrust>\n4\n</SafeThrust>\n<fuel>\n50\n</fuel>\n<engine_type>\n0\n</engine_type>
<structural_tech_rating>\n3\n</structural_tech_rating>\n<tonnage>\n50\n</tonnage>
<armor_type>\n7\n</armor_type>
<Nose_barrating>\n10\n</Nose_barrating>
<Right Wing_barrating>\n2\n</Right Wing_barrating>
<Left Wing_barrating>\n2\n</Left Wing_barrating>
<Aft_barrating>\n2\n</Aft_barrating>
<armor>\n5\n5\n5\n5\n</armor>`;

    // BLKFile.java:484-532 and BLKFixedWingSupportFile.java:126-142
    // cannot round-trip these locations. Chassis equipment cannot fix that.
    for (const addition of [
      '',
      '\n<Body Equipment>\nArmored Chassis\n</Body Equipment>',
    ]) {
      const issues = validateAerospaceSource(
        parseBlkOrThrow(patchworkFwsBlk + addition),
      );
      expect(issues).toContainEqual(
        expect.stringMatching(
          /Patchwork armor is unsupported for FixedWingSupport/,
        ),
      );
      expect(issues).not.toContain(HEAVY_ARMOR_ERROR);
    }
  });

  it('enforces the heavy armor threshold for supported FWS editor armor', () => {
    // Live FWS editor state (BAR 10 @ E without Armored Chassis, split BAR, BAR 4 @ B boundary)
    const baseState = {
      ...createDefaultAerospaceState({
        id: 'fws-heavy-probe',
        name: 'FWS Heavy Probe',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      }),
      safeThrust: 4,
      structuralIntegrity: 4,
      fuelPoints: 400,
      structuralTechRating: 4,
      engineTechRating: 4,
      armorTechRating: 4,
      usesBarArmor: true,
      barRating: 10,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: {
        [AerospaceLocation.NOSE]: 10,
        [AerospaceLocation.LEFT_WING]: 10,
        [AerospaceLocation.RIGHT_WING]: 10,
        [AerospaceLocation.AFT]: 10,
      },
      equipment: [],
    };
    expect(validateFixedWingSupportEditorArmor(baseState)).toEqual([
      HEAVY_ARMOR_ERROR,
    ]);
    expect(
      validateFixedWingSupportEditorArmor({
        ...baseState,
        equipment: [
          {
            id: 'acm-1',
            equipmentId: 'Armored Chassis',
            name: 'Armored Chassis',
            location: AerospaceLocation.FUSELAGE,
          },
        ],
      }),
    ).toEqual([]);
    expect(
      validateFixedWingSupportEditorArmor({
        ...baseState,
        barRating: 4,
        armorTechRating: 1, // BAR 4 @ B = 0.050 exact -> passes without Armored Chassis
      }),
    ).toEqual([]);
  });
});

describe('Integrated real ground Support Vehicle controls & pinned catalog controls', () => {
  it.each([
    'Buffel VII Engineering Support Vehicle.blk', // BAR 7 @ C (0.056)
    'Lexan Surveillance VTOL.blk', // BAR 10 @ D (0.063)
    'Sturmvogel Gunship WiGE.blk', // BAR 10 @ D (0.063)
  ])(
    'passes real pinned ground SV BLK %s with Armored Chassis and flags it when Armored Chassis is removed',
    (fileSuffix) => {
      const row = supportLocationFixtures.rows.find((r) =>
        r.path.endsWith(`/${fileSuffix}`),
      );
      if (!row) throw new Error(`Missing ground SV fixture ${fileSuffix}`);

      const originalParsed = supportHandler.parse(parseBlkOrThrow(row.content));
      if (!originalParsed.success) throw new Error(fileSuffix);
      expect(
        validateVehicleSourceRules(originalParsed.data.unit).errors.filter(
          (e) => e === HEAVY_ARMOR_ERROR,
        ),
      ).toEqual([]);

      const strippedParsed = supportHandler.parse(
        parseBlkOrThrow(stripArmoredChassisFromBlk(row.content)),
      );
      if (!strippedParsed.success) throw new Error(fileSuffix);
      expect(
        validateVehicleSourceRules(strippedParsed.data.unit).errors,
      ).toContain(HEAVY_ARMOR_ERROR);
      expect(
        supportHandler.validate(strippedParsed.data.unit).errors,
      ).toContain(HEAVY_ARMOR_ERROR);
    },
  );

  it("keeps canonical exact-0.050 boundary unit Debbie 'The Warcrime Wagon' (BAR 4 @ B, no Armored Chassis) free of Armored Chassis errors", () => {
    const state = mapToVehicleState(
      loadCanonicalVehicleJson("Debbie 'The Warcrime Wagon'.json"),
    );
    expect(state.usesBarArmor).toBe(true);
    expect(state.barRating).toBe(4);
    expect(state.armorTechRating).toBe(1);
    expect(
      state.equipment.some((m) => isArmoredChassisModId(m.equipmentId)),
    ).toBe(false);

    const errors = validateVehicleSourceRules(
      projectEditorVehicleSourceRuleInput(state),
    ).errors;
    expect(errors.filter((e) => /Armored Chassis/i.test(e))).toEqual([]);
  });

  it.each([
    'Büffel Engineering Support Vehicle VII.json', // BAR 7 @ C (0.056)
    'JI-002 HoverBike.json', // BAR 8 @ D (0.051)
    'Sherpa Armored Truck.json', // BAR 10 @ D (0.063)
    'Shackleton AESV.json', // BAR 10 @ F (0.052)
  ])(
    'passes canonical ground SV JSON %s as-is and flags heavy-armor error when Armored Chassis is removed in live editor state',
    (jsonFile) => {
      const state = mapToVehicleState(loadCanonicalVehicleJson(jsonFile));
      const baseErrors = validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(state),
      ).errors;
      expect(baseErrors.filter((e) => e === HEAVY_ARMOR_ERROR)).toEqual([]);

      const strippedState = {
        ...state,
        equipment: state.equipment.filter(
          (m) =>
            !isArmoredChassisModId(m.sourceIdentity?.sourceId ?? m.equipmentId),
        ),
      };
      expect(strippedState.equipment.length).toBeLessThan(
        state.equipment.length,
      );
      expect(
        validateVehicleSourceRules(
          projectEditorVehicleSourceRuleInput(strippedState),
        ).errors,
      ).toContain(HEAVY_ARMOR_ERROR);
    },
  );
});
