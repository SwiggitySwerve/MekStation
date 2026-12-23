import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import {
  DEFAULT_VALIDATION_YEAR_SENTINEL,
  INTRO_YEAR_MARGIN,
} from '@/utils/construction/validationYear';

import type { Source } from '../sourceWeight';

import {
  javaAerospaceCockpitIntroduction,
  resolveAerospaceSourceTechSide,
  resolveIntroYearAerospaceFamily,
  validateAerospaceSourceIntroYears,
} from '../sourceIntroduction';
import {
  assessAerospaceSource,
  validateAerospaceSource,
  validateEquipmentIntroYears,
} from '../sourceValidation';

const parser = new BlkParserService();

function parseBlk(content: string) {
  const result = parser.parse(content);
  if (!result.success) {
    throw new Error(`BLK parse failed: ${JSON.stringify(result.error)}`);
  }
  return result.data.document;
}

// Legal baseline derived from pinned mm-data 50f7efef0c9:
// data/mekfiles/fighters/TRO3050U/IS/Trident TRN-3V.blk
function makeTridentBlk(
  overrides: {
    year?: number;
    originalBuildYear?: number;
    type?: string;
    cockpitType?: number;
    armorType?: number;
    armorTechLevel?: number;
    engineType?: number;
    safeThrust?: number;
    tonnage?: number;
    omni?: boolean;
    clanEngine?: boolean;
    extraTags?: string;
    noseEquipment?: string;
    leftWingEquipment?: string;
    rightWingEquipment?: string;
    aftEquipment?: string;
    fuselageEquipment?: string;
    unitType?: string;
  } = {},
): string {
  const {
    unitType = 'AeroSpaceFighter',
    year = 3069,
    originalBuildYear,
    type = 'IS Level 2',
    cockpitType = 1,
    armorType = 20,
    armorTechLevel = -1,
    engineType = 0,
    safeThrust = 12,
    tonnage = 20,
    omni = false,
    clanEngine,
    extraTags = '',
    noseEquipment = 'ISMediumPulseLaser',
    leftWingEquipment = 'ISERMediumLaser',
    rightWingEquipment = 'ISERMediumLaser',
    aftEquipment = 'ISERSmallLaser',
    fuselageEquipment = '',
  } = overrides;
  return [
    `<UnitType>\n${unitType}\n</UnitType>`,
    '<Name>\nTrident\n</Name>',
    '<Model>\nTRN-3V\n</Model>',
    `<year>\n${year}\n</year>`,
    originalBuildYear !== undefined
      ? `<originalBuildYear>\n${originalBuildYear}\n</originalBuildYear>`
      : '',
    `<type>\n${type}\n</type>`,
    '<motion_type>\nAerodyne\n</motion_type>',
    `<SafeThrust>\n${safeThrust}\n</SafeThrust>`,
    `<cockpit_type>\n${cockpitType}\n</cockpit_type>`,
    '<heatsinks>\n10\n</heatsinks>',
    '<sink_type>\n1\n</sink_type>',
    '<fuel>\n240\n</fuel>',
    `<engine_type>\n${engineType}\n</engine_type>`,
    clanEngine !== undefined
      ? `<clan_engine>\n${clanEngine ? 'true' : 'false'}\n</clan_engine>`
      : '',
    `<armor_type>\n${armorType}\n</armor_type>`,
    `<armor_tech_level>\n${armorTechLevel}\n</armor_tech_level>`,
    omni ? '<omni>\n1\n</omni>' : '',
    '<armor>\n12\n11\n11\n5\n</armor>',
    `<Nose Equipment>\n${noseEquipment}\n</Nose Equipment>`,
    `<Left Wing Equipment>\n${leftWingEquipment}\n</Left Wing Equipment>`,
    `<Right Wing Equipment>\n${rightWingEquipment}\n</Right Wing Equipment>`,
    `<Aft Equipment>\n${aftEquipment}\n</Aft Equipment>`,
    '<Wings Equipment>\n</Wings Equipment>',
    `<Fuselage Equipment>\n${fuselageEquipment}\n</Fuselage Equipment>`,
    extraTags,
    `<tonnage>\n${tonnage}.0\n</tonnage>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

// Legal baseline derived from pinned mm-data 50f7efef0c9:
// data/mekfiles/convfighter/3039u/Mechbuster (LB-X).blk
function makeMechbusterBlk(
  overrides: {
    year?: number;
    originalBuildYear?: number;
    type?: string;
    cockpitType?: number;
    armorType?: number;
    armorTechLevel?: number;
    engineType?: number;
    safeThrust?: number;
    tonnage?: number;
    omni?: boolean;
    noseEquipment?: string;
    fuselageEquipment?: string;
  } = {},
): string {
  const {
    year = 3063,
    originalBuildYear,
    type = 'IS Level 2',
    cockpitType = 0,
    armorType = 0,
    armorTechLevel = 1,
    engineType = 1,
    safeThrust = 5,
    tonnage = 50,
    omni = false,
    noseEquipment = 'ISLBXAC20',
    fuselageEquipment = 'IS LB 20-X Cluster Ammo',
  } = overrides;
  return [
    '<UnitType>\nConvFighter\n</UnitType>',
    '<Name>\nMechbuster\n</Name>',
    '<Model>\n(LB-X)\n</Model>',
    `<year>\n${year}\n</year>`,
    originalBuildYear !== undefined
      ? `<originalBuildYear>\n${originalBuildYear}\n</originalBuildYear>`
      : '',
    `<type>\n${type}\n</type>`,
    '<motion_type>\nAerodyne\n</motion_type>',
    `<SafeThrust>\n${safeThrust}\n</SafeThrust>`,
    `<cockpit_type>\n${cockpitType}\n</cockpit_type>`,
    '<heatsinks>\n0\n</heatsinks>',
    '<sink_type>\n0\n</sink_type>',
    '<fuel>\n320\n</fuel>',
    `<engine_type>\n${engineType}\n</engine_type>`,
    `<armor_type>\n${armorType}\n</armor_type>`,
    `<armor_tech_level>\n${armorTechLevel}\n</armor_tech_level>`,
    omni ? '<omni>\n1\n</omni>' : '',
    '<armor>\n18\n10\n10\n10\n</armor>',
    `<Nose Equipment>\n${noseEquipment}\n</Nose Equipment>`,
    '<Left Wing Equipment>\n</Left Wing Equipment>',
    '<Right Wing Equipment>\n</Right Wing Equipment>',
    '<Aft Equipment>\n</Aft Equipment>',
    '<Wings Equipment>\n</Wings Equipment>',
    `<Fuselage Equipment>\n${fuselageEquipment}\n</Fuselage Equipment>`,
    `<tonnage>\n${tonnage}.0\n</tonnage>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

// Legal baseline derived from pinned mm-data 50f7efef0c9:
// data/mekfiles/convfighter/XTRs/Succession Wars/Tsuru VIP Aircraft.blk
// (legal when year >= 3064 for ISChaffPod intro 3069)
function makeTsuruFwsBlk(
  overrides: {
    year?: number;
    originalBuildYear?: number;
    type?: string;
    cockpitType?: number;
    armorType?: number;
    barRating?: number;
    engineType?: number;
    omni?: boolean;
    leftWingEquipment?: string;
  } = {},
): string {
  const {
    year = 3070,
    originalBuildYear,
    type = 'IS Level 4',
    cockpitType = 0,
    armorType = 51,
    barRating = 10,
    engineType = 0,
    omni = false,
    leftWingEquipment = 'ISChaffPod',
  } = overrides;
  return [
    '<UnitType>\nFixedWingSupport\n</UnitType>',
    '<Name>\nTsuru VIP Aircraft\n</Name>',
    '<Model>\n</Model>',
    `<year>\n${year}\n</year>`,
    originalBuildYear !== undefined
      ? `<originalBuildYear>\n${originalBuildYear}\n</originalBuildYear>`
      : '',
    `<type>\n${type}\n</type>`,
    '<motion_type>\nAerodyne\n</motion_type>',
    '<transporters>\ncargobay:15.0:1:1::-1:0\n1stclassquarters:10.0:1:-1::-1:0\nejectionseats:20.0:0:-1::-1:0\n</transporters>',
    '<SafeThrust>\n5\n</SafeThrust>',
    `<cockpit_type>\n${cockpitType}\n</cockpit_type>`,
    '<heatsinks>\n0\n</heatsinks>',
    '<sink_type>\n0\n</sink_type>',
    '<fuel>\n400\n</fuel>',
    `<engine_type>\n${engineType}\n</engine_type>`,
    `<armor_type>\n${armorType}\n</armor_type>`,
    '<armor_tech_rating>\n3\n</armor_tech_rating>',
    '<armor_tech_level>\n1\n</armor_tech_level>',
    omni ? '<omni>\n1\n</omni>' : '',
    '<armor>\n24\n24\n24\n31\n</armor>',
    '<Nose Equipment>\n</Nose Equipment>',
    `<Left Wing Equipment>\n${leftWingEquipment}\n</Left Wing Equipment>`,
    '<Right Wing Equipment>\n</Right Wing Equipment>',
    '<Aft Equipment>\n</Aft Equipment>',
    '<Wings Equipment>\n</Wings Equipment>',
    '<Body Equipment>\nArmored Chassis\nSTOLChassisMod\nCommunications Equipment:SIZE:3.0\n</Body Equipment>',
    barRating !== undefined ? `<barrating>\n${barRating}\n</barrating>` : '',
    '<structural_tech_rating>\n3\n</structural_tech_rating>',
    '<engine_tech_rating>\n3\n</engine_tech_rating>',
    '<tonnage>\n100.0\n</tonnage>',
  ]
    .filter(Boolean)
    .join('\n\n');
}

describe('aerospace sourceIntroduction (pinned TestAero & TestSupportVehicle)', () => {
  describe('family routing and exclusion of SmallCraft / AdvancedAerospace', () => {
    it.each([
      ['Aero', 'aerospaceFighter'],
      ['AeroSpaceFighter', 'aerospaceFighter'],
      ['Aerospace Fighter', 'aerospaceFighter'],
      ['ConvFighter', 'conventionalFighter'],
      ['Conventional Fighter', 'conventionalFighter'],
      ['FixedWingSupport', 'fixedWingSupport'],
    ] as const)('routes %s -> %s', (unitType, expected) => {
      expect(resolveIntroYearAerospaceFamily(unitType)).toBe(expected);
    });

    it.each([
      'SmallCraft',
      'Dropship',
      'Jumpship',
      'Warship',
      'SpaceStation',
      'BattleMech',
    ])('excludes %s from the 5-year intro-year margin check', (unitType) => {
      expect(resolveIntroYearAerospaceFamily(unitType)).toBeUndefined();
      const source: Source = {
        unitType,
        tonnage: 500,
        year: 2100,
        type: 'IS Level 3',
        armor: [0, 0, 0, 0],
        armorType: 2,
        cockpitType: 1,
        engineType: 2,
        safeThrust: 5,
        rawTags: {
          omni: '1',
          'Nose Equipment': ['ISChaffPod'],
        },
      };
      expect(validateAerospaceSourceIntroYears(source)).toEqual([]);
      expect(validateAerospaceSourceIntroYears(source, 2000)).toEqual([]);
      expect(validateEquipmentIntroYears(source, 2000)).toEqual([]);
      expect(
        assessAerospaceSource(source, 2000).errors.filter((e) =>
          /has intro date of/.test(e),
        ),
      ).toEqual([]);
    });
  });

  describe('pinned Aero cockpit intro dates (Aero.java:340-426,2270-2279)', () => {
    it.each([
      [0, false, false, 'Standard Cockpit', 2455],
      [0, true, false, 'Standard Cockpit', 2455],
      [1, false, false, 'Small Cockpit', 3060],
      [1, true, false, 'Small Cockpit', 3080],
      [1, true, true, 'Small Cockpit', 3060],
      [2, false, false, 'Command Console', 2620],
      [2, true, false, 'Command Console', 2620],
      [3, false, false, 'Primitive Cockpit', 2100],
      [3, true, false, 'Primitive Cockpit', 2100],
    ] as const)(
      'code %i (clan=%s, mixed=%s) -> %s (%i)',
      (code, clan, mixed, name, year) => {
        expect(javaAerospaceCockpitIntroduction(code, clan, mixed)).toEqual({
          name,
          year,
        });
      },
    );

    it('returns undefined for unknown/out-of-range cockpit codes', () => {
      expect(
        javaAerospaceCockpitIntroduction(-1, false, false),
      ).toBeUndefined();
      expect(javaAerospaceCockpitIntroduction(4, false, false)).toBeUndefined();
      expect(javaAerospaceCockpitIntroduction(99, true, true)).toBeUndefined();
    });
  });

  describe('tech-side decoding via unitTechnology owner', () => {
    it('decodes canonical BLK tech headers and sparse fallback strings', () => {
      expect(
        resolveAerospaceSourceTechSide({ type: 'IS Level 2', year: 3050 }),
      ).toEqual({ clan: false, mixed: false });
      expect(
        resolveAerospaceSourceTechSide({ type: 'Clan Level 3', year: 3060 }),
      ).toEqual({ clan: true, mixed: false });
      expect(
        resolveAerospaceSourceTechSide({
          type: 'Mixed (IS Chassis) Experimental',
          year: 3068,
        }),
      ).toEqual({ clan: false, mixed: true });
      expect(
        resolveAerospaceSourceTechSide({
          type: 'Mixed (Clan Chassis) Advanced',
          year: 3070,
        }),
      ).toEqual({ clan: true, mixed: true });
      expect(
        resolveAerospaceSourceTechSide({ type: 'Inner Sphere', year: 3050 }),
      ).toEqual({ clan: false, mixed: false });
    });
  });

  describe('Aerospace Fighter (TestAero) — edited legal design, margins, overrides & components', () => {
    it('accepts legal Trident TRN-3V baseline and flips Small Cockpit (3060) across exact 5-year margin', () => {
      const legalDoc = parseBlk(makeTridentBlk({ year: 3069 }));
      expect(validateAerospaceSource(legalDoc)).toEqual([]);

      // Margin boundary for Small Cockpit (3060):
      // 3055 = 3060 - 5 -> valid (ER Medium/Small Laser 3058 <= 3060, Heavy Ferro-Alum 3051 <= 3060)
      const atMargin = parseBlk(
        makeTridentBlk({ year: 3060 - INTRO_YEAR_MARGIN }),
      );
      expect(validateAerospaceSource(atMargin)).toEqual([]);

      // 3054 = 3060 - 6 -> Small Cockpit fails
      const pastMargin = parseBlk(
        makeTridentBlk({ year: 3060 - INTRO_YEAR_MARGIN - 1 }),
      );
      expect(validateAerospaceSource(pastMargin)).toContain(
        'Small Cockpit has intro date of 3060',
      );
    });

    it('honors positive validationYear override and <= 0 sentinel fallback on Aerospace Fighter', () => {
      const legal = parseBlk(makeTridentBlk({ year: 3069 }));
      // Tightening override below legal unit year
      expect(assessAerospaceSource(legal, 3054).errors).toContain(
        'Small Cockpit has intro date of 3060',
      );
      expect(assessAerospaceSource(legal, 3055).errors).toEqual([]);
      // Sentinel <= 0 falls back to unit year (3069 -> valid)
      expect(
        validateAerospaceSource(legal, DEFAULT_VALIDATION_YEAR_SENTINEL),
      ).toEqual([]);
      expect(validateAerospaceSource(legal, 0)).toEqual([]);

      // Relaxing override rescues an early-year fighter
      const early = parseBlk(makeTridentBlk({ year: 3040 }));
      expect(validateAerospaceSource(early)).toContain(
        'Small Cockpit has intro date of 3060',
      );
      expect(validateAerospaceSource(early, -1)).toContain(
        'Small Cockpit has intro date of 3060',
      );
      expect(validateAerospaceSource(early, 3055)).toEqual([]);
    });

    it('honors originalBuildYear rescue and ignores non-positive originalBuildYear', () => {
      const rescued = parseBlk(
        makeTridentBlk({ year: 3040, originalBuildYear: 3055 }),
      );
      expect(validateAerospaceSource(rescued)).toEqual([]);

      const stillTooEarly = parseBlk(
        makeTridentBlk({ year: 3040, originalBuildYear: 3054 }),
      );
      expect(validateAerospaceSource(stillTooEarly)).toContain(
        'Small Cockpit has intro date of 3060',
      );

      const sentinelOrig = parseBlk(
        makeTridentBlk({ year: 3040, originalBuildYear: -1 }),
      );
      expect(validateAerospaceSource(sentinelOrig)).toContain(
        'Small Cockpit has intro date of 3060',
      );
    });

    it('checks AeroSpaceFighter uniform armor, patchwork armor, engine, cockpit, and omni in Java order', () => {
      // Uniform armor (Reactive IS 3063), engine (Light Fusion code 4: 3050), cockpit (Small 3060), Omni (IS 3052)
      const doc = parseBlk(
        makeTridentBlk({
          year: 3040,
          armorType: 2,
          armorTechLevel: 5,
          engineType: 4,
          cockpitType: 1,
          omni: true,
          noseEquipment: 'ISMediumLaser',
          leftWingEquipment: '',
          rightWingEquipment: '',
          aftEquipment: '',
        }),
      );
      expect(validateAerospaceSourceIntroYears(doc)).toEqual([
        'Omni technology has intro date of 3052',
        'Reactive armor has intro date of 3063',
        'Small Cockpit has intro date of 3060',
        '200 Light has intro date of 3050',
      ]);

      // Also accepts legacy UnitType "Aero"
      const legacyAero = parseBlk(
        makeTridentBlk({
          unitType: 'Aero',
          year: 3054,
          armorType: 0,
          cockpitType: 1,
          noseEquipment: 'ISMediumLaser',
          leftWingEquipment: '',
          rightWingEquipment: '',
          aftEquipment: '',
        }),
      );
      expect(validateAerospaceSourceIntroYears(legacyAero)).toEqual([
        'Small Cockpit has intro date of 3060',
      ]);
    });

    it('handles Patchwork armor (code 7) per-arc dates, deduplication, and Mixed-tech Nanook pattern', () => {
      const patchwork = parseBlk(
        makeTridentBlk({
          year: 3057,
          type: 'Mixed (IS Chassis) Experimental',
          armorType: 7,
          cockpitType: 0,
          engineType: 3, // XXL (IS 3055, Clan 3030 -> mixed 3030 <= 3062)
          noseEquipment: 'ISMediumLaser',
          leftWingEquipment: '',
          rightWingEquipment: '',
          aftEquipment: '',
          extraTags: [
            '<Nose_armor_type>\n0\n</Nose_armor_type>',
            '<Nose_armor_tech>\nInner Sphere\n</Nose_armor_tech>',
            '<Left Wing_armor_type>\n3\n</Left Wing_armor_type>',
            '<Left Wing_armor_tech>\n(Unknown Technology Base)\n</Left Wing_armor_tech>',
            '<Right Wing_armor_type>\n3\n</Right Wing_armor_type>',
            '<Right Wing_armor_tech>\n(Unknown Technology Base)\n</Right Wing_armor_tech>',
            '<Aft_armor_type>\n2\n</Aft_armor_type>',
            '<Aft_armor_tech>\nClan\n</Aft_armor_tech>',
            '<Wings_armor_type>\n0\n</Wings_armor_type>',
          ].join('\n'),
        }),
      );
      // Aft is Clan Reactive (3065 > 3057 + 5); LW & RW are IS Reflective (3058 <= 3062)
      expect(validateAerospaceSourceIntroYears(patchwork)).toEqual([
        'Reactive armor has intro date of 3065',
      ]);
      // At year 3052: both IS Reflective (3058, deduplicated once) and Clan Reactive (3065) fail
      expect(validateAerospaceSourceIntroYears(patchwork, 3052)).toEqual([
        'Reflective armor has intro date of 3058',
        'Reactive armor has intro date of 3065',
      ]);
      // At year 3060: passes (3065 <= 3065)
      expect(validateAerospaceSourceIntroYears(patchwork, 3060)).toEqual([]);
    });

    it('handles Large engine (> 400 rating), Clan XL, and primitive 1.2x engine rating', () => {
      // 100t ASF, SafeThrust 7 -> rating 500 > 400 -> Large IS XL (2630)
      const largeXl = parseBlk(
        makeTridentBlk({
          year: 2624,
          tonnage: 100,
          safeThrust: 7,
          engineType: 2,
          armorType: 0,
          cockpitType: 0,
          noseEquipment: 'ISMediumLaser',
          leftWingEquipment: '',
          rightWingEquipment: '',
          aftEquipment: '',
        }),
      );
      expect(validateAerospaceSourceIntroYears(largeXl)).toEqual([
        '500 XL has intro date of 2630',
      ]);
      expect(validateAerospaceSourceIntroYears(largeXl, 2625)).toEqual([]);

      // Clan fighter with Small Cockpit (Clan 3080) & Clan Omni (2849) & Clan XL (2819)
      const clanFighter = parseBlk(
        makeTridentBlk({
          year: 3074,
          type: 'Clan Level 2',
          armorType: 19,
          armorTechLevel: 2,
          engineType: 2,
          cockpitType: 1,
          omni: true,
          noseEquipment: 'CLERMediumLaser',
          leftWingEquipment: '',
          rightWingEquipment: '',
          aftEquipment: '',
        }),
      );
      expect(validateAerospaceSourceIntroYears(clanFighter)).toEqual([
        'Small Cockpit has intro date of 3080',
      ]);
      expect(validateAerospaceSourceIntroYears(clanFighter, 3075)).toEqual([]);

      // Primitive cockpit (3) 1.2x engine rating: 50t, SafeThrust 9 -> base 350 -> 420 > 400 -> Large IS XL (2630)
      const primitiveLargeXl = parseBlk(
        makeTridentBlk({
          year: 2624,
          tonnage: 50,
          safeThrust: 9,
          engineType: 2,
          armorType: 0,
          cockpitType: 3,
          noseEquipment: 'ISMediumLaser',
          leftWingEquipment: '',
          rightWingEquipment: '',
          aftEquipment: '',
        }),
      );
      expect(validateAerospaceSourceIntroYears(primitiveLargeXl)).toEqual([
        '420 XL has intro date of 2630',
      ]);
      expect(validateAerospaceSourceIntroYears(primitiveLargeXl, 2625)).toEqual(
        [],
      );
    });

    it('normalizes ALL-tech-base armor side on non-mixed Clan fighter (BLKFile.java:1965-1995)', () => {
      // Non-mixed Clan fighter with armor_type=1 (Ferro-Fibrous) and IS armor_tech_level=1:
      // IS FF has TechBase.ALL, so BLKFile normalizes to Clan FF (2815, not IS FF 2557).
      const doc = parseBlk(
        makeTridentBlk({
          year: 2809,
          type: 'Clan Level 2',
          armorType: 1,
          armorTechLevel: 1,
          engineType: 0,
          cockpitType: 0,
          noseEquipment: 'CLMediumPulseLaser',
          leftWingEquipment: '',
          rightWingEquipment: '',
          aftEquipment: '',
        }),
      );
      expect(validateAerospaceSourceIntroYears(doc)).toContain(
        'Ferro-Fibrous armor has intro date of 2815',
      );
      expect(validateAerospaceSourceIntroYears(doc, 2810)).not.toContain(
        'Ferro-Fibrous armor has intro date of 2815',
      );
    });
  });

  describe('Conventional Fighter (TestAero) — edited legal design, margins, overrides & ConvFighter cockpit rule', () => {
    it('accepts legal Mechbuster (LB-X) baseline and crosses equipment/armor/engine margins with override & sentinel', () => {
      const lbxIntro = getEquipmentEntry('ISLBXAC20')!.introductionYear!;
      const legal = parseBlk(makeMechbusterBlk({ year: 3063 }));
      expect(validateAerospaceSource(legal)).toEqual([]);

      // Equipment margin boundary
      const atMargin = parseBlk(
        makeMechbusterBlk({ year: lbxIntro - INTRO_YEAR_MARGIN }),
      );
      expect(validateAerospaceSource(atMargin)).toEqual([]);

      const pastMargin = parseBlk(
        makeMechbusterBlk({ year: lbxIntro - INTRO_YEAR_MARGIN - 1 }),
      );
      expect(
        validateAerospaceSource(pastMargin).some((e) =>
          e.includes(`has intro date of ${lbxIntro}`),
        ),
      ).toBe(true);

      // Positive override & sentinel fallback
      expect(
        validateAerospaceSource(legal, lbxIntro - 6).length,
      ).toBeGreaterThan(0);
      expect(validateAerospaceSource(legal, -1)).toEqual([]);
      expect(validateAerospaceSource(legal, 0)).toEqual([]);
      expect(validateAerospaceSource(pastMargin, lbxIntro - 5)).toEqual([]);

      // originalBuildYear rescue
      const rebuilt = parseBlk(
        makeMechbusterBlk({
          year: lbxIntro - 10,
          originalBuildYear: lbxIntro - 5,
        }),
      );
      expect(validateAerospaceSource(rebuilt)).toEqual([]);
    });

    it('checks ConvFighter XL/Large engine (SafeThrust * tonnage) and Ferro-Aluminum armor, and ignores <cockpit_type> tag', () => {
      // BLKConvFighterFile never reads <cockpit_type> (stays COCKPIT_STANDARD = 2455).
      // Even with <cockpit_type>1</cockpit_type>, year 3000 must NOT flag Small Cockpit (3060)!
      const ignoredCockpit = parseBlk(
        makeMechbusterBlk({
          year: 3000,
          cockpitType: 1,
          noseEquipment: 'ISMediumLaser',
          fuselageEquipment: '',
        }),
      );
      expect(validateAerospaceSourceIntroYears(ignoredCockpit)).toEqual([]);

      // Standard Cockpit (2455) IS checked on ConvFighter when year < 2450
      expect(validateAerospaceSourceIntroYears(ignoredCockpit, 2449)).toEqual([
        'Standard Cockpit has intro date of 2455',
      ]);
      expect(validateAerospaceSourceIntroYears(ignoredCockpit, 2450)).toEqual(
        [],
      );

      // ConvFighter 50t, SafeThrust 9 -> rating 450 > 400 -> Large IS XL (2630)
      // + Ferro-Aluminum (19: IS 2557)
      const largeCf = parseBlk(
        makeMechbusterBlk({
          year: 2624,
          tonnage: 50,
          safeThrust: 9,
          engineType: 2,
          armorType: 19,
          noseEquipment: 'ISMediumLaser',
          fuselageEquipment: '',
        }),
      );
      expect(validateAerospaceSourceIntroYears(largeCf)).toEqual([
        '450 XL has intro date of 2630',
      ]);
      expect(validateAerospaceSourceIntroYears(largeCf, 2625)).toEqual([]);
      expect(validateAerospaceSourceIntroYears(largeCf, 2551)).toEqual([
        'Ferro-Aluminum armor has intro date of 2557',
        '450 XL has intro date of 2630',
      ]);
    });
  });

  describe('FixedWingSupport (TestSupportVehicle) — edited legal design, margins, overrides & SV rules', () => {
    it('accepts legal edited Tsuru VIP Aircraft and crosses Chaff Pod margin with override, sentinel & originalBuildYear', () => {
      const chaffIntro = getEquipmentEntry('ISChaffPod')!.introductionYear!;
      const legal = parseBlk(makeTsuruFwsBlk({ year: chaffIntro }));
      expect(validateAerospaceSource(legal)).toEqual([]);

      const atMargin = parseBlk(
        makeTsuruFwsBlk({ year: chaffIntro - INTRO_YEAR_MARGIN }),
      );
      expect(validateAerospaceSource(atMargin)).toEqual([]);

      const pastMargin = parseBlk(
        makeTsuruFwsBlk({ year: chaffIntro - INTRO_YEAR_MARGIN - 1 }),
      );
      expect(validateAerospaceSource(pastMargin)).toContain(
        `Chaff Pod has intro date of ${chaffIntro}`,
      );

      // Positive override tightens legal unit and relaxes early unit; sentinel <= 0 falls back
      expect(validateAerospaceSource(legal, chaffIntro - 6)).toContain(
        `Chaff Pod has intro date of ${chaffIntro}`,
      );
      expect(validateAerospaceSource(legal, -1)).toEqual([]);
      expect(validateAerospaceSource(legal, 0)).toEqual([]);
      expect(validateAerospaceSource(pastMargin, chaffIntro - 5)).toEqual([]);

      // originalBuildYear rescue
      const rebuilt = parseBlk(
        makeTsuruFwsBlk({
          year: chaffIntro - 20,
          originalBuildYear: chaffIntro - 5,
        }),
      );
      expect(validateAerospaceSource(rebuilt)).toEqual([]);
    });

    it('skips cockpit & BAR armor (43..51), uses SUPPORT_VEE_ENGINE without rating prefix, and uses TA_OMNI (3052)', () => {
      // FixedWingSupport.isSupportVehicle() == true -> skips cockpit even with cockpit_type=1;
      // BAR 10 (code 51) is skipped in hasIncorrectIntroYear;
      // Support Fusion engine has intro 2100 with short name "Fusion" (no rating prefix).
      const fws = parseBlk(
        makeTsuruFwsBlk({
          year: 2094,
          cockpitType: 1,
          engineType: 0,
          armorType: 51,
          barRating: 10,
          leftWingEquipment: '',
        }),
      );
      expect(validateAerospaceSourceIntroYears(fws)).toEqual([
        'Fusion has intro date of 2100',
      ]);
      expect(validateAerospaceSourceIntroYears(fws, 2095)).toEqual([]);

      // Omni FixedWingSupport is NOT instanceof Tank -> uses TA_OMNI (IS 3052, not 3003)
      const omniFws = parseBlk(
        makeTsuruFwsBlk({
          year: 3046,
          omni: true,
          leftWingEquipment: '',
        }),
      );
      expect(validateAerospaceSourceIntroYears(omniFws)).toEqual([
        'Omni technology has intro date of 3052',
      ]);
      expect(validateAerospaceSourceIntroYears(omniFws, 3047)).toEqual([]);
    });
  });

  describe('sparse inputs, exemptions & BOTH techBase handling', () => {
    it('avoids guesses and false positives on sparse typed projections', () => {
      const sparse: Source = {
        unitType: 'AeroSpaceFighter',
        tonnage: 50,
        year: 3050,
        type: 'Inner Sphere',
        armor: [0, 0, 0, 0],
        rawTags: {},
      };
      expect(validateAerospaceSourceIntroYears(sparse)).toEqual([]);

      const nonFiniteYear: Source = {
        ...sparse,
        year: Number.NaN,
      };
      expect(validateAerospaceSourceIntroYears(nonFiniteYear)).toEqual([]);
    });

    it('reads equipmentByLocation when rawTags has no equipment blocks, exempts EI/DNI, and checks BOTH items on Clan', () => {
      const sparseEquip: Source = {
        unitType: 'AeroSpaceFighter',
        tonnage: 50,
        year: 2500,
        type: 'Clan Level 2',
        armor: [0, 0, 0, 0],
        rawTags: {},
        equipmentByLocation: {
          Nose: [
            'EIInterface',
            'DNICockpitModification',
            'clbaheavyflamer-registry',
          ],
        },
      };
      const errors = validateAerospaceSourceIntroYears(sparseEquip);
      expect(errors.some((e) => /EI|Neural Interface/i.test(e))).toBe(false);
      expect(errors.some((e) => /Flamer/i.test(e))).toBe(true);
    });
  });
});
