import { BlkParserService } from '@/services/conversion/BlkParserService';
import { MTFParserService } from '@/services/conversion/MTFParserService';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';

import {
  ALL_COMPOUND_TECH_LEVELS,
  ALL_SOURCE_RULES_LEVELS,
  SOURCE_RULES_LEVEL_ORDER,
  UNOFFICIAL_RULES_LEVEL,
  UnitTechnologyDecodeError,
  decodeBlkUnitTechnology,
  decodeMtfUnitTechnology,
  isCompoundTechLevel,
  readBlkUnitTechnology,
  readMtfUnitTechnology,
  readUnitTechnology,
  toChassisTechBase,
  toCompoundTechLevel,
  toSimpleRulesLevel,
  toSimpleRulesOrdinal,
  type CompoundTechLevel,
  type NativeUnitTechnologySource,
  type SimpleRulesOrdinal,
  type SourceRulesLevel,
} from '../unitTechnology';

function buildMinimalMtf(techBaseLine: string, rulesLevelLine: string): string {
  return [
    'Version:1.1',
    'chassis:Atlas',
    'model:AS7-A',
    '',
    'Config:Biped',
    techBaseLine,
    'Era:3025',
    rulesLevelLine,
    '',
    'Mass:100',
    'Engine:300 Fusion Engine',
    'Structure:Standard',
    'Myomer:Standard',
    '',
    'Heat Sinks:10 Single',
    'Walk MP:3',
    'Jump MP:0',
    '',
    'Armor:Standard(Inner Sphere)',
    'LA Armor:34',
    'RA Armor:34',
    'LT Armor:32',
    'RT Armor:32',
    'CT Armor:47',
    'HD Armor:9',
    'LL Armor:41',
    'RL Armor:41',
    'RTL Armor:10',
    'RTR Armor:10',
    'RTC Armor:14',
    '',
    'Weapons:0',
    '',
    'Left Arm:',
    'Shoulder',
    'Upper Arm Actuator',
    'Lower Arm Actuator',
    'Hand Actuator',
    '-Empty-',
    '-Empty-',
    '-Empty-',
    '-Empty-',
    '-Empty-',
    '-Empty-',
    '-Empty-',
    '-Empty-',
  ].join('\n');
}

function buildMinimalBlk(options: {
  unitType?: string;
  name?: string;
  model?: string;
  yearTag?: string;
  typeTag?: string;
  tonnage?: number;
  extra?: string[];
}): string {
  const {
    unitType = 'Tank',
    name = 'Test Unit',
    model = 'A',
    yearTag = '<year>\n3050\n</year>',
    typeTag = '<type>\nIS Level 2\n</type>',
    tonnage = 50,
    extra = [],
  } = options;
  return [
    '<BlockVersion>',
    '1',
    '</BlockVersion>',
    '<Version>',
    'MAM0',
    '</Version>',
    '<UnitType>',
    unitType,
    '</UnitType>',
    '<Name>',
    name,
    '</Name>',
    '<Model>',
    model,
    '</Model>',
    ...(tonnage > 0 ? ['<Tonnage>', String(tonnage), '</Tonnage>'] : []),
    ...(yearTag ? [yearTag] : []),
    ...(typeTag ? [typeTag] : []),
    ...extra,
  ].join('\n');
}

// MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
// MtfFile.java:828-909, BLKFile.java:654-742,
// SimpleTechLevel.java:46-51,98-122, TechConstants.java:57-71,90-94,394-399,
// Entity.java:1978-1983,2001-2003.
describe('unitTechnology core decoders (MegaMek 48fcb2f64)', () => {
  describe('decodeMtfUnitTechnology', () => {
    const LEGAL_MTF_CASES: readonly (readonly [
      string,
      string,
      TechBase,
      SourceRulesLevel,
      boolean,
      CompoundTechLevel,
      SimpleRulesOrdinal,
    ])[] = [
      [
        'Inner Sphere',
        '1',
        TechBase.INNER_SPHERE,
        RulesLevel.INTRODUCTORY,
        false,
        0,
        0,
      ],
      [
        'Inner Sphere',
        '2',
        TechBase.INNER_SPHERE,
        RulesLevel.STANDARD,
        false,
        1,
        1,
      ],
      [
        'Inner Sphere',
        '3',
        TechBase.INNER_SPHERE,
        RulesLevel.ADVANCED,
        false,
        5,
        2,
      ],
      [
        'Inner Sphere',
        '4',
        TechBase.INNER_SPHERE,
        RulesLevel.EXPERIMENTAL,
        false,
        7,
        3,
      ],
      [
        'Inner Sphere',
        '5',
        TechBase.INNER_SPHERE,
        UNOFFICIAL_RULES_LEVEL,
        false,
        9,
        4,
      ],
      ['Clan', '2', TechBase.CLAN, RulesLevel.STANDARD, false, 2, 1],
      ['Clan', '3', TechBase.CLAN, RulesLevel.ADVANCED, false, 6, 2],
      ['Clan', '4', TechBase.CLAN, RulesLevel.EXPERIMENTAL, false, 8, 3],
      ['Clan', '5', TechBase.CLAN, UNOFFICIAL_RULES_LEVEL, false, 10, 4],
      [
        'Mixed (IS Chassis)',
        '2',
        TechBase.INNER_SPHERE,
        RulesLevel.STANDARD,
        true,
        1,
        1,
      ],
      [
        'Mixed (IS Chassis)',
        '3',
        TechBase.INNER_SPHERE,
        RulesLevel.ADVANCED,
        true,
        5,
        2,
      ],
      [
        'Mixed (IS Chassis)',
        '4',
        TechBase.INNER_SPHERE,
        RulesLevel.EXPERIMENTAL,
        true,
        7,
        3,
      ],
      [
        'Mixed (IS Chassis)',
        '5',
        TechBase.INNER_SPHERE,
        UNOFFICIAL_RULES_LEVEL,
        true,
        9,
        4,
      ],
      [
        'Mixed (Clan Chassis)',
        '2',
        TechBase.CLAN,
        RulesLevel.STANDARD,
        true,
        2,
        1,
      ],
      [
        'Mixed (Clan Chassis)',
        '3',
        TechBase.CLAN,
        RulesLevel.ADVANCED,
        true,
        6,
        2,
      ],
      [
        'Mixed (Clan Chassis)',
        '4',
        TechBase.CLAN,
        RulesLevel.EXPERIMENTAL,
        true,
        8,
        3,
      ],
      [
        'Mixed (Clan Chassis)',
        '5',
        TechBase.CLAN,
        UNOFFICIAL_RULES_LEVEL,
        true,
        10,
        4,
      ],
    ];

    it.each(LEGAL_MTF_CASES)(
      'decodes MTF (%s, %s) -> (%s, %s, mixed=%s, compound=%i, simple=%i)',
      (
        techBase,
        rulesLevel,
        chassisTechBase,
        expectedRules,
        isMixedTech,
        compound,
        simple,
      ) => {
        const identity = decodeMtfUnitTechnology(techBase, rulesLevel);
        expect(identity).toEqual({
          chassisTechBase,
          rulesLevel: expectedRules,
          isMixedTech,
        });
        expect(toCompoundTechLevel(identity)).toBe(compound);
        expect(toSimpleRulesOrdinal(compound)).toBe(simple);
        expect(toSimpleRulesLevel(compound)).toBe(expectedRules);
        expect(toChassisTechBase(compound)).toBe(chassisTechBase);
      },
    );

    it('matches MTF techbase case-insensitively and applies Java String.trim and Integer.parseInt', () => {
      expect(decodeMtfUnitTechnology('  inner sphere\t', ' +1 ')).toEqual({
        chassisTechBase: TechBase.INNER_SPHERE,
        rulesLevel: RulesLevel.INTRODUCTORY,
        isMixedTech: false,
      });
      expect(decodeMtfUnitTechnology('\tCLAN ', '02')).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: RulesLevel.STANDARD,
        isMixedTech: false,
      });
      expect(decodeMtfUnitTechnology('MIXED (is chassis)', ' 3\r')).toEqual({
        chassisTechBase: TechBase.INNER_SPHERE,
        rulesLevel: RulesLevel.ADVANCED,
        isMixedTech: true,
      });
      expect(decodeMtfUnitTechnology('mixed (CLAN chassis)', '\t5')).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: UNOFFICIAL_RULES_LEVEL,
        isMixedTech: true,
      });
    });

    it.each([
      ['Clan', '1', /rules level/i],
      ['Mixed (IS Chassis)', '1', /rules level/i],
      ['Mixed (Clan Chassis)', '1', /rules level/i],
      ['Mixed', '2', /Mixed \(IS Chassis\).*Mixed \(Clan Chassis\)/],
      ['mixed', '3', /Mixed \(IS Chassis\).*Mixed \(Clan Chassis\)/],
      ['IS', '2', /tech base/i],
      ['Unknown', '2', /tech base/i],
      ['', '2', /tech base/i],
      ['Mixed(IS Chassis)', '2', /tech base/i],
      ['\u00a0Inner Sphere', '1', /tech base/i],
      ['toString', '2', /tech base/i],
      ['Inner Sphere', '0', /rules level/i],
      ['Inner Sphere', '-1', /rules level/i],
      ['Inner Sphere', '6', /rules level/i],
      ['Inner Sphere', '', /rules level/i],
      ['Inner Sphere', '2.0', /rules level/i],
      ['Inner Sphere', '2a', /rules level/i],
      ['Inner Sphere', 'Standard', /rules level/i],
      ['Inner Sphere', '\u00a02', /rules level/i],
      ['Inner Sphere', '9999999999999', /rules level/i],
    ])('rejects illegal MTF pair (%j, %j)', (techBase, rulesLevel, pattern) => {
      expect(() => decodeMtfUnitTechnology(techBase, rulesLevel)).toThrow(
        UnitTechnologyDecodeError,
      );
      expect(() => decodeMtfUnitTechnology(techBase, rulesLevel)).toThrow(
        pattern,
      );
    });
  });

  describe('decodeBlkUnitTechnology', () => {
    const LEGAL_BLK_CASES: readonly (readonly [
      string,
      number,
      TechBase,
      SourceRulesLevel,
      boolean,
      CompoundTechLevel,
      SimpleRulesOrdinal,
    ])[] = [
      // Bare "IS" year-sensitive default (BLKFile.java:669-675)
      ['IS', 3025, TechBase.INNER_SPHERE, RulesLevel.INTRODUCTORY, false, 0, 0],
      ['IS', 3024, TechBase.INNER_SPHERE, RulesLevel.STANDARD, false, 1, 1],
      ['IS', 3026, TechBase.INNER_SPHERE, RulesLevel.STANDARD, false, 1, 1],
      ['IS', 2750, TechBase.INNER_SPHERE, RulesLevel.STANDARD, false, 1, 1],
      ['IS', 3050, TechBase.INNER_SPHERE, RulesLevel.STANDARD, false, 1, 1],
      ['IS', 0, TechBase.INNER_SPHERE, RulesLevel.STANDARD, false, 1, 1],
      // Explicit IS Levels 1..5 (year-independent)
      [
        'IS Level 1',
        3050,
        TechBase.INNER_SPHERE,
        RulesLevel.INTRODUCTORY,
        false,
        0,
        0,
      ],
      [
        'IS Level 2',
        3025,
        TechBase.INNER_SPHERE,
        RulesLevel.STANDARD,
        false,
        1,
        1,
      ],
      [
        'IS Level 3',
        3050,
        TechBase.INNER_SPHERE,
        RulesLevel.ADVANCED,
        false,
        5,
        2,
      ],
      [
        'IS Level 4',
        3050,
        TechBase.INNER_SPHERE,
        RulesLevel.EXPERIMENTAL,
        false,
        7,
        3,
      ],
      [
        'IS Level 5',
        3050,
        TechBase.INNER_SPHERE,
        UNOFFICIAL_RULES_LEVEL,
        false,
        9,
        4,
      ],
      // Bare "Clan" alias and Clan Levels 2..5
      ['Clan', 3025, TechBase.CLAN, RulesLevel.STANDARD, false, 2, 1],
      ['Clan', 3050, TechBase.CLAN, RulesLevel.STANDARD, false, 2, 1],
      ['Clan Level 2', 3050, TechBase.CLAN, RulesLevel.STANDARD, false, 2, 1],
      ['Clan Level 3', 3050, TechBase.CLAN, RulesLevel.ADVANCED, false, 6, 2],
      [
        'Clan Level 4',
        3050,
        TechBase.CLAN,
        RulesLevel.EXPERIMENTAL,
        false,
        8,
        3,
      ],
      [
        'Clan Level 5',
        3050,
        TechBase.CLAN,
        UNOFFICIAL_RULES_LEVEL,
        false,
        10,
        4,
      ],
      // Mixed (IS Chassis)
      [
        'Mixed (IS Chassis)',
        3050,
        TechBase.INNER_SPHERE,
        RulesLevel.STANDARD,
        true,
        1,
        1,
      ],
      [
        'Mixed (IS Chassis) Advanced',
        3050,
        TechBase.INNER_SPHERE,
        RulesLevel.ADVANCED,
        true,
        5,
        2,
      ],
      [
        'Mixed (IS Chassis) Experimental',
        3050,
        TechBase.INNER_SPHERE,
        RulesLevel.EXPERIMENTAL,
        true,
        7,
        3,
      ],
      [
        'Mixed (IS Chassis) Unofficial',
        3050,
        TechBase.INNER_SPHERE,
        UNOFFICIAL_RULES_LEVEL,
        true,
        9,
        4,
      ],
      // Mixed (Clan Chassis)
      [
        'Mixed (Clan Chassis)',
        3050,
        TechBase.CLAN,
        RulesLevel.STANDARD,
        true,
        2,
        1,
      ],
      [
        'Mixed (Clan Chassis) Advanced',
        3050,
        TechBase.CLAN,
        RulesLevel.ADVANCED,
        true,
        6,
        2,
      ],
      [
        'Mixed (Clan Chassis) Experimental',
        3050,
        TechBase.CLAN,
        RulesLevel.EXPERIMENTAL,
        true,
        8,
        3,
      ],
      [
        'Mixed (Clan Chassis) Unofficial',
        3050,
        TechBase.CLAN,
        UNOFFICIAL_RULES_LEVEL,
        true,
        10,
        4,
      ],
    ];

    it.each(LEGAL_BLK_CASES)(
      'decodes BLK (%s, year=%i) -> (%s, %s, mixed=%s, compound=%i, simple=%i)',
      (
        type,
        year,
        chassisTechBase,
        expectedRules,
        isMixedTech,
        compound,
        simple,
      ) => {
        const identity = decodeBlkUnitTechnology(type, year);
        expect(identity).toEqual({
          chassisTechBase,
          rulesLevel: expectedRules,
          isMixedTech,
        });
        expect(toCompoundTechLevel(identity)).toBe(compound);
        expect(toSimpleRulesOrdinal(compound)).toBe(simple);
      },
    );

    it('trims ASCII whitespace (<= U+0020) like BuildingBlock.readInputStream', () => {
      expect(decodeBlkUnitTechnology('  IS  ', 3025)).toEqual({
        chassisTechBase: TechBase.INNER_SPHERE,
        rulesLevel: RulesLevel.INTRODUCTORY,
        isMixedTech: false,
      });
      expect(
        decodeBlkUnitTechnology('\tMixed (Clan Chassis) Unofficial ', 3145),
      ).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: UNOFFICIAL_RULES_LEVEL,
        isMixedTech: true,
      });
    });

    it.each([
      ['Mixed', 3050, /Mixed \(IS Chassis\).*Mixed \(Clan Chassis\)/],
      ['is', 3025, /BLK tech type/i],
      ['Is', 3025, /BLK tech type/i],
      ['IS level 2', 3050, /BLK tech type/i],
      ['clan', 3050, /BLK tech type/i],
      ['CLAN', 3050, /BLK tech type/i],
      ['Clan Level 1', 3050, /BLK tech type/i],
      ['Clan level 2', 3050, /BLK tech type/i],
      ['mixed (IS Chassis)', 3050, /BLK tech type/i],
      ['Mixed (is chassis)', 3050, /BLK tech type/i],
      ['Mixed (Clan Chassis) advanced', 3050, /BLK tech type/i],
      ['Mixed (IS Chassis) Standard', 3050, /BLK tech type/i],
      ['Mixed (IS Chassis) Introductory', 3050, /BLK tech type/i],
      ['Mixed (IS Chassis) Level 2', 3050, /BLK tech type/i],
      ['Inner Sphere', 3025, /BLK tech type/i],
      ['IS Level 0', 3025, /BLK tech type/i],
      ['IS Level 6', 3050, /BLK tech type/i],
      ['Clan Level 6', 3050, /BLK tech type/i],
      ['IS  Level 2', 3050, /BLK tech type/i],
      ['\u00a0IS Level 2', 3050, /BLK tech type/i],
      ['Unknown', 3050, /BLK tech type/i],
      ['', 3050, /BLK tech type/i],
      ['toString', 3050, /BLK tech type/i],
      ['__proto__', 3050, /BLK tech type/i],
    ])('rejects illegal BLK type (%j, %i)', (type, year, pattern) => {
      expect(() => decodeBlkUnitTechnology(type, year)).toThrow(
        UnitTechnologyDecodeError,
      );
      expect(() => decodeBlkUnitTechnology(type, year)).toThrow(pattern);
    });

    it.each([NaN, Infinity, -Infinity, 3025.5, 2147483648, -2147483649])(
      'rejects malformed BLK year %p',
      (year) => {
        expect(() => decodeBlkUnitTechnology('IS', year)).toThrow(
          UnitTechnologyDecodeError,
        );
        expect(() => decodeBlkUnitTechnology('IS', year)).toThrow(/year/i);
      },
    );
  });

  describe('compound tech level & simple ordinal conversions', () => {
    it('maintains a bijection over all 9 entity compound levels and agrees with ArmorTechSide.isClanTechLevel', () => {
      expect(ALL_COMPOUND_TECH_LEVELS).toEqual([0, 1, 2, 5, 6, 7, 8, 9, 10]);
      expect(ALL_SOURCE_RULES_LEVELS).toEqual([
        RulesLevel.INTRODUCTORY,
        RulesLevel.STANDARD,
        RulesLevel.ADVANCED,
        RulesLevel.EXPERIMENTAL,
        UNOFFICIAL_RULES_LEVEL,
      ]);

      for (const compound of ALL_COMPOUND_TECH_LEVELS) {
        expect(isCompoundTechLevel(compound)).toBe(true);
        const chassisTechBase = toChassisTechBase(compound);
        const rulesLevel = toSimpleRulesLevel(compound);
        expect(chassisTechBase).toBe(
          isClanTechLevel(compound) ? TechBase.CLAN : TechBase.INNER_SPHERE,
        );
        expect(toCompoundTechLevel({ chassisTechBase, rulesLevel })).toBe(
          compound,
        );
        expect(toSimpleRulesOrdinal(compound)).toBe(
          SOURCE_RULES_LEVEL_ORDER[rulesLevel],
        );
      }
    });

    it('rejects Clan Introductory in toCompoundTechLevel and invalid runtime inputs', () => {
      expect(() =>
        toCompoundTechLevel({
          chassisTechBase: TechBase.CLAN,
          rulesLevel: RulesLevel.INTRODUCTORY,
        }),
      ).toThrow(UnitTechnologyDecodeError);
      expect(() =>
        toCompoundTechLevel({
          chassisTechBase: 'Mixed' as TechBase,
          rulesLevel: RulesLevel.STANDARD,
        }),
      ).toThrow(UnitTechnologyDecodeError);
      expect(() =>
        toCompoundTechLevel({
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: 'Bogus' as SourceRulesLevel,
        }),
      ).toThrow(UnitTechnologyDecodeError);
    });

    it.each([-2, -1, 3, 4, 11, 12, 13, 99, NaN, 1.5])(
      'rejects non-entity compound level %p',
      (invalid) => {
        expect(isCompoundTechLevel(invalid)).toBe(false);
        expect(() =>
          toSimpleRulesOrdinal(invalid as CompoundTechLevel),
        ).toThrow(UnitTechnologyDecodeError);
        expect(() => toSimpleRulesLevel(invalid as CompoundTechLevel)).toThrow(
          UnitTechnologyDecodeError,
        );
        expect(() => toChassisTechBase(invalid as CompoundTechLevel)).toThrow(
          UnitTechnologyDecodeError,
        );
      },
    );
  });
});

describe('unitTechnology native source accessors', () => {
  const mtfParser = new MTFParserService();
  const blkParser = new BlkParserService();

  describe('readMtfUnitTechnology', () => {
    it('recovers mixed chassis side and Unofficial level from live MTFParserService output without losing chassis side', () => {
      const mixedClanExp = mtfParser.parse(
        buildMinimalMtf('TechBase:Mixed (Clan Chassis)', 'Rules Level:4'),
      );
      expect(mixedClanExp.success).toBe(true);
      expect(mixedClanExp.unit?.techBase).toBe('MIXED');
      const identity = readMtfUnitTechnology(mixedClanExp.unit!);
      expect(identity).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: RulesLevel.EXPERIMENTAL,
        isMixedTech: true,
      });
      expect(
        readUnitTechnology({ format: 'mtf', parsed: mixedClanExp.unit! }),
      ).toEqual(identity);
      expect(toCompoundTechLevel(identity)).toBe(8);

      const clanUnofficial = mtfParser.parse(
        buildMinimalMtf('TechBase:Clan', 'Rules Level:5'),
      );
      expect(clanUnofficial.success).toBe(true);
      expect(readMtfUnitTechnology(clanUnofficial.unit!)).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: UNOFFICIAL_RULES_LEVEL,
        isMixedTech: false,
      });
      expect(
        toCompoundTechLevel(readMtfUnitTechnology(clanUnofficial.unit!)),
      ).toBe(10);

      const isIntro = mtfParser.parse(
        buildMinimalMtf('TechBase:Inner Sphere', 'Rules Level:1'),
      );
      expect(isIntro.success).toBe(true);
      expect(toCompoundTechLevel(readMtfUnitTechnology(isIntro.unit!))).toBe(0);
    });

    it('reads ParsedMTFHeader objects directly', () => {
      expect(
        readMtfUnitTechnology({
          techBase: 'Mixed (IS Chassis)',
          rulesLevel: '3',
        }),
      ).toEqual({
        chassisTechBase: TechBase.INNER_SPHERE,
        rulesLevel: RulesLevel.ADVANCED,
        isMixedTech: true,
      });
    });

    it('reads original pinned MTF bytes (string & Uint8Array, CRLF/CR, comments, mixed case)', () => {
      const raw = [
        '# techbase: Inner Sphere',
        '# rules level: 1',
        'Version:1.0',
        'Epimetheus',
        'Prime',
        'TECHBASE:  Mixed (Clan Chassis) ',
        'RULES LEVEL: 4',
      ].join('\r\n');
      const bytes = new TextEncoder().encode(raw);

      expect(readMtfUnitTechnology(raw)).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: RulesLevel.EXPERIMENTAL,
        isMixedTech: true,
      });
      expect(readMtfUnitTechnology(bytes)).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: RulesLevel.EXPERIMENTAL,
        isMixedTech: true,
      });
      expect(readMtfUnitTechnology(Buffer.from(raw, 'utf8'))).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: RulesLevel.EXPERIMENTAL,
        isMixedTech: true,
      });
      expect(
        readUnitTechnology({
          format: 'mtf',
          bytes: raw.replace(/\r\n/g, '\r'),
        }),
      ).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: RulesLevel.EXPERIMENTAL,
        isMixedTech: true,
      });
    });

    it('throws explicit errors when MTF techbase or rules level lines are missing or malformed', () => {
      expect(() =>
        readMtfUnitTechnology('Version:1.0\nRules Level:2\n'),
      ).toThrow(/techbase/i);
      expect(() =>
        readMtfUnitTechnology('Version:1.0\nTechBase:Inner Sphere\n'),
      ).toThrow(/rules level/i);
      expect(() =>
        readMtfUnitTechnology('TechBase:Clan\nRules Level:1\n'),
      ).toThrow(UnitTechnologyDecodeError);
    });
  });

  describe('readBlkUnitTechnology', () => {
    it('decodes live BlkParserService documents accurately across families, aliases, Mixed, and Level 5', () => {
      const cases: readonly (readonly [
        Parameters<typeof buildMinimalBlk>[0],
        TechBase,
        SourceRulesLevel,
        boolean,
        CompoundTechLevel,
      ])[] = [
        [
          {
            unitType: 'Tank',
            yearTag: '<year>\n3025\n</year>',
            typeTag: '<type>\nIS\n</type>',
          },
          TechBase.INNER_SPHERE,
          RulesLevel.INTRODUCTORY,
          false,
          0,
        ],
        [
          {
            unitType: 'Tank',
            yearTag: '<year>\n3026\n</year>',
            typeTag: '<type>\nIS\n</type>',
          },
          TechBase.INNER_SPHERE,
          RulesLevel.STANDARD,
          false,
          1,
        ],
        [
          {
            unitType: 'ProtoMek',
            tonnage: 6,
            yearTag: '<year>\n3060\n</year>',
            typeTag: '<type>\nClan\n</type>',
          },
          TechBase.CLAN,
          RulesLevel.STANDARD,
          false,
          2,
        ],
        [
          {
            unitType: 'SmallCraft',
            tonnage: 200,
            yearTag: '<year>\n3085\n</year>',
            typeTag: '<type>\nIS Level 4\n</type>',
          },
          TechBase.INNER_SPHERE,
          RulesLevel.EXPERIMENTAL,
          false,
          7,
        ],
        [
          {
            unitType: 'BattleArmor',
            tonnage: 0,
            yearTag: '<year>\n3058\n</year>',
            typeTag: '<type>\nIS Level 4\n</type>',
          },
          TechBase.INNER_SPHERE,
          RulesLevel.EXPERIMENTAL,
          false,
          7,
        ],
        [
          {
            unitType: 'SupportTank',
            tonnage: 5,
            yearTag: '<year>\n3070\n</year>',
            typeTag: '<type>\nIS Level 5\n</type>',
          },
          TechBase.INNER_SPHERE,
          UNOFFICIAL_RULES_LEVEL,
          false,
          9,
        ],
        [
          {
            unitType: 'SupportTank',
            tonnage: 25,
            yearTag: '<year>\n3070\n</year>',
            typeTag: '<type>\nClan Level 5\n</type>',
          },
          TechBase.CLAN,
          UNOFFICIAL_RULES_LEVEL,
          false,
          10,
        ],
        [
          {
            unitType: 'Dropship',
            tonnage: 1750,
            yearTag: '<year>\n3048\n</year>',
            typeTag: '<type>\nMixed (Clan Chassis) Advanced\n</type>',
          },
          TechBase.CLAN,
          RulesLevel.ADVANCED,
          true,
          6,
        ],
        [
          {
            unitType: 'Tank',
            tonnage: 50,
            yearTag: '<year>\n3085\n</year>',
            typeTag: '<type>\nMixed (Clan Chassis) Experimental\n</type>',
          },
          TechBase.CLAN,
          RulesLevel.EXPERIMENTAL,
          true,
          8,
        ],
        [
          {
            unitType: 'SupportTank',
            tonnage: 20,
            yearTag: '<year>\n3100\n</year>',
            typeTag: '<type>\nMixed (IS Chassis) Unofficial\n</type>',
          },
          TechBase.INNER_SPHERE,
          UNOFFICIAL_RULES_LEVEL,
          true,
          9,
        ],
      ];

      for (const [
        blkOpts,
        chassisTechBase,
        rulesLevel,
        isMixedTech,
        compound,
      ] of cases) {
        const raw = buildMinimalBlk(blkOpts);
        const parsed = blkParser.parse(raw);
        expect(parsed.success).toBe(true);
        if (!parsed.success) continue;

        const fromParsed = readBlkUnitTechnology(parsed.data.document);
        const fromBytes = readBlkUnitTechnology(new TextEncoder().encode(raw));
        expect(fromParsed).toEqual({
          chassisTechBase,
          rulesLevel,
          isMixedTech,
        });
        expect(fromBytes).toEqual(fromParsed);
        expect(toCompoundTechLevel(fromParsed)).toBe(compound);
      }
    });

    it('reads case-insensitive BLK tags and comma-formatted years from rawTags and raw bytes, and rejects malformed rawTags', () => {
      const commaRaw = buildMinimalBlk({
        yearTag: '<YEAR>\n3,025\n</YEAR>',
        typeTag: '<Type>\n# comment inside block\nIS\n</Type>',
      });
      expect(readBlkUnitTechnology(commaRaw)).toEqual({
        chassisTechBase: TechBase.INNER_SPHERE,
        rulesLevel: RulesLevel.INTRODUCTORY,
        isMixedTech: false,
      });

      // Even when BlkParserService falls back to document.type='Unknown' on <Type>,
      // rawTags preserves the case-insensitive native tag.
      expect(
        readBlkUnitTechnology({
          type: 'Unknown',
          year: 3025,
          rawTags: { YEAR: '3,025', Type: 'IS' },
        }),
      ).toEqual({
        chassisTechBase: TechBase.INNER_SPHERE,
        rulesLevel: RulesLevel.INTRODUCTORY,
        isMixedTech: false,
      });

      // Catches malformed raw <year> that permissive parseFloat turned into 3025.
      expect(() =>
        readBlkUnitTechnology({
          type: 'IS',
          year: 3025,
          rawTags: { year: '3025abc', type: 'IS' },
        }),
      ).toThrow(UnitTechnologyDecodeError);

      // Missing <type> tag on a parsed BlkParserService document fails explicitly.
      const missingTypeParsed = blkParser.parse(
        buildMinimalBlk({ typeTag: '' }),
      );
      expect(missingTypeParsed.success).toBe(true);
      if (missingTypeParsed.success) {
        expect(() =>
          readBlkUnitTechnology(missingTypeParsed.data.document),
        ).toThrow(UnitTechnologyDecodeError);
      }
    });

    it('accepts typed ParsedNativeBlkSource without rawTags and rejects missing/empty/malformed BLK bytes', () => {
      expect(readBlkUnitTechnology({ type: 'IS', year: 3025 })).toEqual({
        chassisTechBase: TechBase.INNER_SPHERE,
        rulesLevel: RulesLevel.INTRODUCTORY,
        isMixedTech: false,
      });
      expect(
        readUnitTechnology({
          format: 'blk',
          parsed: { type: 'Clan Level 3', year: 3050 },
        }),
      ).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: RulesLevel.ADVANCED,
        isMixedTech: false,
      });

      expect(() =>
        readBlkUnitTechnology(buildMinimalBlk({ yearTag: '' })),
      ).toThrow(/year/i);
      expect(() =>
        readBlkUnitTechnology(
          buildMinimalBlk({ yearTag: '<year>\n\n</year>' }),
        ),
      ).toThrow(/year/i);
      expect(() =>
        readBlkUnitTechnology(
          buildMinimalBlk({ yearTag: '<year>\n3025x\n</year>' }),
        ),
      ).toThrow(/year/i);
      expect(() =>
        readBlkUnitTechnology(buildMinimalBlk({ typeTag: '' })),
      ).toThrow(/type/i);
      expect(() =>
        readBlkUnitTechnology(
          buildMinimalBlk({ typeTag: '<type>\n\n</type>' }),
        ),
      ).toThrow(/type/i);
      expect(() =>
        readBlkUnitTechnology(
          buildMinimalBlk({ typeTag: '<type>\nClan Level 1\n</type>' }),
        ),
      ).toThrow(UnitTechnologyDecodeError);
    });
  });

  describe('readUnitTechnology dispatch errors and runtime guards', () => {
    it('rejects unknown format or malformed source envelopes', () => {
      expect(() =>
        readUnitTechnology({
          format: 'json',
          bytes: '{}',
        } as unknown as NativeUnitTechnologySource),
      ).toThrow(UnitTechnologyDecodeError);
      expect(() =>
        readUnitTechnology(null as unknown as NativeUnitTechnologySource),
      ).toThrow(UnitTechnologyDecodeError);
      expect(() =>
        decodeMtfUnitTechnology(null as unknown as string, '2'),
      ).toThrow(UnitTechnologyDecodeError);
      expect(() =>
        decodeMtfUnitTechnology('Inner Sphere', 2 as unknown as string),
      ).toThrow(UnitTechnologyDecodeError);
      expect(() =>
        decodeBlkUnitTechnology(null as unknown as string, 3025),
      ).toThrow(UnitTechnologyDecodeError);
      expect(() => readMtfUnitTechnology(null as unknown as string)).toThrow(
        UnitTechnologyDecodeError,
      );
      expect(() =>
        readMtfUnitTechnology({
          mtfSource: { text: 123 as unknown as string },
        }),
      ).toThrow(UnitTechnologyDecodeError);
      expect(() => readMtfUnitTechnology({} as unknown as string)).toThrow(
        UnitTechnologyDecodeError,
      );
      expect(() => readBlkUnitTechnology(null as unknown as string)).toThrow(
        UnitTechnologyDecodeError,
      );
      expect(() =>
        readBlkUnitTechnology({
          type: 'IS',
          year: 3025,
          rawTags: { UnitType: 'Tank', year: '3025' },
        }),
      ).toThrow(/<type>/i);
      expect(() =>
        readBlkUnitTechnology({
          type: 'IS',
          year: 3025,
          rawTags: { UnitType: 'Tank', type: 'IS' },
        }),
      ).toThrow(/<year>/i);
      expect(() =>
        readBlkUnitTechnology({
          type: 'IS',
          year: 3025,
          rawTags: { type: '', year: '3025' },
        }),
      ).toThrow(/<type>/i);
    });

    it('returns isolated identity objects that cannot corrupt internal BLK tables', () => {
      const first = decodeBlkUnitTechnology('IS Level 2', 3050) as {
        rulesLevel: SourceRulesLevel;
      };
      first.rulesLevel = UNOFFICIAL_RULES_LEVEL;
      expect(decodeBlkUnitTechnology('IS Level 2', 3050).rulesLevel).toBe(
        RulesLevel.STANDARD,
      );
    });
  });
});
