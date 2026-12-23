/**
 * Rules that several BLK families share. Port of test_blk_armor_codes.py and of
 * the family-independent cases of test_blk_engine_codes.py,
 * test_mixed_tech_sides.py and test_weapon_quirk_conversion.py.
 */
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';

import type { BlkTags } from '../source';

import pinnedQuirks from '../../../src/services/conversion/__tests__/fixtures/weaponQuirks.pinned.json';
import {
  appendWeaponQuirk,
  barArmorFields,
  componentTechBases,
  locationEquipment,
  parseArmorArray,
  parseSystemManufacturers,
  sourceQualifiers,
} from '../blk-fields';
import { SourceError } from '../python-values';
import {
  comparePaths,
  parseBlkTags,
  readMtfLines,
  sourceHash,
} from '../source';
import {
  BAR_ARMOR_CODES,
  blkArmorType,
  blkEngineType,
  equipmentId,
  eraOfYear,
  unitId,
} from '../tables';

function tags(blocks: Readonly<Record<string, string>>): BlkTags {
  return new Map(Object.entries(blocks));
}

function sides(blocks: Readonly<Record<string, string>>): unknown {
  const all = tags(blocks);
  return componentTechBases(blocks.type, all).componentTechBases;
}

describe('BLK text', () => {
  it('reads blocks, drops comment lines and lists only Equipment blocks', () => {
    const text =
      '# <Name>no</Name>\n<Name>\n A \n</Name>\n<armor>\n1\n\n2\n</armor>\n' +
      '<Body Equipment>\n X \n\nY\n</Body Equipment>\n<Name>B</Name>';
    expect([...parseBlkTags(text)]).toStrictEqual([
      ['Name', 'B'],
      ['armor', '1\n\n2'],
      ['Body Equipment', ['X', 'Y']],
    ]);
  });

  it('reads MTF lines and hashes both line ends alike', () => {
    const file = (text: string) => ({
      path: 'meks/a.mtf',
      file: 'a.mtf',
      bytes: Buffer.from(text),
    });
    expect(readMtfLines(file('a\r\n\x0bb\r\n'))).toStrictEqual(['a', '\x0bb']);
    expect(sourceHash(Buffer.from('a\r\nb'))).toBe(
      sourceHash(Buffer.from('a\nb')),
    );
    expect(() =>
      readMtfLines({ ...file(''), bytes: Buffer.from([0xff]) }),
    ).toThrow(SourceError);
  });

  it('orders paths folder by folder', () => {
    const paths = ['a b/x', 'a/y', 'a/b/z', 'B/x'];
    expect(paths.sort(comparePaths)).toStrictEqual([
      'B/x',
      'a/b/z',
      'a/y',
      'a b/x',
    ]);
  });
});

describe('BLK codes', () => {
  it.each(['52', '', '1.5', '1junk', 'Unclassified'])(
    'rejects the armor code %j',
    (code) => {
      expect(() => blkArmorType(code)).toThrow(
        `Unsupported BLK armor_type code: '${code}'`,
      );
    },
  );

  it('keeps every armor identity', () => {
    expect(
      ['0', '1', '4', '7', '8', '22', '42', '43', '51'].map(blkArmorType),
    ).toStrictEqual([
      'STANDARD',
      'FERRO_FIBROUS',
      'HARDENED',
      'PATCHWORK',
      'STEALTH',
      'STEALTH',
      'STANDARD_PROTOMEK',
      'BAR',
      'BAR',
    ]);
    expect(blkArmorType(undefined)).toBe('STANDARD');
    expect(BAR_ARMOR_CODES).toStrictEqual([43, 44, 45, 46, 47, 48, 49, 50, 51]);
  });

  it('keeps every engine identity (BLKFile.java:80-93,538-568)', () => {
    const engines = [
      'FUSION',
      'ICE',
      'XL',
      'XXL',
      'LIGHT',
      'COMPACT',
      'FUEL_CELL',
      'FISSION',
      'NONE',
      'MAGLEV',
      'STEAM',
      'BATTERY',
      'SOLAR',
      'EXTERNAL',
    ];
    engines.forEach((engine, code) => {
      expect(blkEngineType(String(code))).toBe(engine);
      expect(blkEngineType(` ${code} `)).toBe(engine);
    });
    expect(blkEngineType(undefined)).toBe('FUSION');
    for (const code of ['-1', '14', '15', '99', 'unknown', '1.5', '1.0', ''])
      expect(() => blkEngineType(code)).toThrow('BLK engine_type');
  });

  it('rejects an empty block and a list, which are not an absent block', () => {
    const { armor_type, engine_type } = Object.fromEntries(
      tags({ armor_type: '', engine_type: '' }),
    );
    expect(() => blkArmorType(armor_type)).toThrow('BLK armor_type');
    expect(() => blkEngineType(engine_type)).toThrow('BLK engine_type');
    expect(() => blkArmorType(['1'])).toThrow("BLK armor_type code: ['1']");
    expect(() => blkEngineType(['1'])).toThrow("BLK engine_type code: ['1']");
  });

  it('derives eras and ids', () => {
    expect(
      [2004, 2005, 2571, 2781, 3050, 3068, 3081, 3152].map(eraOfYear),
    ).toStrictEqual([
      'EARLY_SPACEFLIGHT',
      'AGE_OF_WAR',
      'STAR_LEAGUE',
      'SUCCESSION_WARS',
      'CLAN_INVASION',
      'CIVIL_WAR',
      'DARK_AGE',
      'ILCLAN',
    ]);
    expect(unitId("Tomahawk 'C'", '(Mk. 2/3)')).toBe('tomahawk-c-mk-2-3');
    expect(
      [
        'ER PPC (Clan)',
        'Improved ATM 9',
        'Rifle (Cannon, Heavy)',
        'Prototype Rocket Launcher 10',
        'Primitive Prototype Autocannon/10',
      ].map(equipmentId),
    ).toStrictEqual([
      'er-ppc-clan',
      'iatm-9',
      'heavy-rifle',
      'clrocketlauncher10prototype',
      'ac-10p',
    ]);
  });
});

describe('BLK fields', () => {
  it('reads armor values, equipment and makers', () => {
    expect(parseArmorArray('1\n 2.9 \nx\n\n-3')).toStrictEqual([1, 2, -3]);
    expect(
      locationEquipment(new Map([['Body Equipment', ['A B', 'C']]]), [
        ['Nose Equipment', 'NOSE'],
        ['Body Equipment', 'BODY'],
      ]),
    ).toStrictEqual([
      { id: 'a-b', name: 'A B', location: 'BODY' },
      { id: 'c', name: 'C', location: 'BODY' },
    ]);
    expect(
      parseSystemManufacturers(
        tags({ systemManufacturers: 'ENGINE: A:B\nnone\n ARMOR :' }),
      ),
    ).toStrictEqual(
      new Map([
        ['ENGINE', 'A:B'],
        ['ARMOR', ''],
      ]),
    );
  });

  it('states a BAR rating only when the source does', () => {
    expect(barArmorFields(tags({ barrating: '7' }), 48)).toStrictEqual({
      barRating: 7,
      barMaterialRating: undefined,
    });
    expect(barArmorFields(tags({ barrating: '5' }), 48)).toMatchObject({
      barRating: 5,
      barMaterialRating: 7,
    });
    expect(barArmorFields(tags({}), 48)).toMatchObject({
      barRating: undefined,
      barMaterialRating: 7,
    });
    expect({
      type: blkArmorType('1'),
      ...barArmorFields(tags({}), 1),
    }).toMatchObject({ type: 'FERRO_FIBROUS' });
    expect(barArmorFields(tags({ barrating: '7' }), 48, false)).toStrictEqual({
      barRating: undefined,
      barMaterialRating: undefined,
    });
  });

  it.each([
    'accurate:RA:bad:Medium Laser',
    'accurate:RA:-1:Medium Laser',
    'accurate:RA:1.5:Medium Laser',
    'accurate:RA:3:',
    'accurate:Medium Laser',
  ])('rejects the weapon quirk %s', (entry) => {
    expect(() => appendWeaponQuirk(new Map(), entry)).toThrow(
      `Invalid native weapon quirk: '${entry}'`,
    );
  });

  it('reads the pinned weapon quirk lines', () => {
    expect(pinnedQuirks.mmDataPin).toBe(
      '50f7efef0c9f775b0258f8283525ed4f906e1985',
    );
    const lines = [
      ...pinnedQuirks.mtf.lines.map(([text, ...rest]) => [
        String(text).replace('weaponquirk:', ''),
        ...rest,
      ]),
      ...pinnedQuirks.blk.lines,
    ];
    expect(lines.length).toBeGreaterThan(0);
    for (const [text, mount, quirk] of lines) {
      const quirks = new Map<string, string[]>();
      appendWeaponQuirk(quirks, String(text));
      expect([...quirks]).toStrictEqual([[mount, [quirk]]]);
    }
  });
});

describe('Tech sides of parts', () => {
  it('takes the armor side of a Mixed unit from its level, else its chassis', () => {
    const mixed = (chassis: string, blocks: Readonly<Record<string, string>>) =>
      sides({
        type: `Mixed (${chassis} Chassis)`,
        UnitType: 'Tank',
        ...blocks,
      });
    for (const level of ['2', '6', '8', '10', '12'])
      expect(mixed('IS', { armor_tech_level: level })).toStrictEqual({
        chassis: 'INNER_SPHERE',
        armor: 'CLAN',
      });
    for (const level of ['1', '5', '7', '-1'])
      expect(mixed('Clan', { armor_tech_level: level })).toStrictEqual({
        chassis: 'CLAN',
        armor: 'INNER_SPHERE',
      });
    expect(mixed('IS', { armor_tech: '8' })).toMatchObject({ armor: 'CLAN' });
    expect(mixed('IS', {})).toMatchObject({ armor: 'INNER_SPHERE' });
    expect(mixed('Clan', {})).toMatchObject({ armor: 'CLAN' });
    // Patchwork armor has no single side.
    for (const [tag, code] of [
      ['armor_type', '7'],
      ['Nose_armor_type', '1'],
    ] as const)
      expect(mixed('Clan', { [tag]: code })).toStrictEqual({
        chassis: 'CLAN',
        armor: undefined,
      });
  });

  it('states an opposite armor side for exactly the two-sided codes', () => {
    // ArmorType.java:122-210.
    const twoSided = [...Array(52).keys()].filter(
      (code) =>
        sides({
          type: 'Clan Level 2',
          UnitType: 'Tank',
          armor_type: String(code),
          armor_tech_level: '1',
        }) !== undefined,
    );
    expect(twoSided).toStrictEqual([
      1, 2, 3, 11, 12, 13, 19, 28, 31, 32, 33, 37, 38, 41,
    ]);
  });

  it.each([
    [{ armor_tech_level: '1' }, 'INNER_SPHERE'],
    [{ ARMOR_TECH_LEVEL: '1' }, 'INNER_SPHERE'],
    [{ armor_tech: '1' }, 'INNER_SPHERE'],
    [{ armor_tech_level: '2', armor_tech: '1' }, undefined],
    [{ armor_tech_level: '2' }, undefined],
    [{}, undefined],
    [{ armor_tech_level: '1', armor_type: '7' }, undefined],
    [{ armor_tech_level: '1', UnitType: 'SupportTank' }, 'INNER_SPHERE'],
    // loadSVArmor does not read armor_tech, so a malformed one is no error.
    [{ armor_tech: 'bad', UnitType: 'SupportTank' }, undefined],
  ])('reads %j on a Clan unit as %s', (blocks, armor) => {
    const base = { type: 'Clan', UnitType: 'Tank', armor_type: '1' };
    expect(sides({ ...base, ...blocks })).toStrictEqual(armor && { armor });
  });

  it('reads no armor code of a Small Craft as aerospace armor', () => {
    // BLKSmallCraftFile.java:154-161.
    const base = {
      type: 'Clan',
      UnitType: 'SmallCraft',
      armor_tech_level: '1',
    };
    const noCode: Readonly<Record<string, string>>[] = [
      {},
      { armor_type: '0' },
    ];
    for (const blocks of noCode)
      expect(sides({ ...base, ...blocks })).toStrictEqual({
        armor: 'INNER_SPHERE',
      });
  });

  it('gives an unstated Mixed engine the side of its loader', () => {
    const engine = (blocks: Readonly<Record<string, string>>) =>
      sourceQualifiers(tags(blocks)).clanEngine;
    const { loaders } = vocabulary.blkEngineSide;
    for (const [UnitType, side] of Object.entries(loaders)) {
      expect(engine({ UnitType, type: 'Mixed (Clan Chassis)' })).toBe(
        side === 'chassis',
      );
      expect(engine({ UnitType, type: 'Mixed (IS Chassis)' })).toBe(false);
    }
    const hover = { UnitType: 'Hover', type: 'Mixed (Clan Chassis)' };
    expect(() => engine(hover)).toThrow(
      "No pinned engine-side rule for Mixed BLK UnitType 'Hover'",
    );
    expect(engine({ ...hover, clan_engine: 'FALSE' })).toBe(false);
    expect(() => engine({ ...hover, clan_engine: 'yes' })).toThrow(
      "Invalid BLK clan_engine: 'yes'",
    );
    expect(engine({ UnitType: 'Tank', type: 'Clan' })).toBeUndefined();
  });
});
