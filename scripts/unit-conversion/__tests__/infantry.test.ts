/**
 * Infantry source facts, from the pinned files. Port of test_blk_infantry.py and
 * of the infantry cases of test_blk_mixed_chassis.py, test_mixed_tech_sides.py
 * and test_weapon_quirk_conversion.py.
 */
import { createHash } from 'node:crypto';

import registry from '../../../public/data/equipment/official/miscellaneous/java-registry.json';
import fixtures from '../../__tests__/fixtures/blk_infantry.json';
import mixedFixtures from '../../__tests__/fixtures/blk_mixed_chassis.json';
import { infantry } from '../families/infantry';
import { Float, writeJson } from '../json';
import { SourceError } from '../python-values';
import { validate } from '../schema';
import { blkFile, setBlock } from './helpers';

const [first] = fixtures;
if (!first) throw new Error('No infantry fixture');
const BODY = first.body;

const REQUIRED_TAGS = [
  'Name',
  'year',
  'type',
  'squad_size',
  'squadn',
  'motion_type',
  'Primary',
];

function convert(body: string) {
  const unit = infantry.convert(blkFile(body));
  if (!unit) throw new Error('The converter gave no unit');
  return unit;
}

function fixtureWith(tag: string): string {
  const found = fixtures.find(({ body }) => body.includes(`<${tag}>`));
  if (!found) throw new Error(`No fixture with <${tag}>`);
  return found.body;
}

/** Sets several blocks; `null` removes one. */
function withBlocks(
  body: string,
  blocks: Readonly<Record<string, string | null>>,
): string {
  return Object.entries(blocks).reduce(
    (text, [name, value]) => setBlock(text, name, value),
    body,
  );
}

function expectRejected(blocks: Readonly<Record<string, string | null>>): void {
  expect(() => convert(withBlocks(BODY, blocks))).toThrow(SourceError);
}

describe('infantry conversion', () => {
  it.each(fixtures)('keeps the source facts of $path', (fixture) => {
    // The text and the source bytes have different hashes: the pin uses CRLF.
    const hash = createHash('sha256').update(fixture.body).digest('hex');
    expect(hash).toBe(fixture.textSha256);

    const { tags } = blkFile(fixture.body);
    const unit = convert(fixture.body);
    const mode = String(tags.get('motion_type'));
    const modes: Record<string, string> = {
      Leg: 'FOOT',
      Jump: 'JUMP',
      Motorized: 'MOTORIZED',
      Tracked: 'TRACKED',
      Wheeled: 'WHEELED',
      Hover: 'HOVER',
      Submarine: 'SUBMARINE',
      Microcopter: 'VTOL',
      'Motorized SCUBA': 'UMU',
    };
    const beast = mode.startsWith('Beast:');
    expect(unit.motionType).toBe(beast ? 'BEAST' : modes[mode]);
    expect(unit.motiveType).toBe(mode);
    expect(unit.beastMount).toBe(beast ? mode : undefined);

    const names = (tag: string) => tags.get(tag) as readonly string[];
    const equipment = unit.equipment as readonly {
      name: string;
      location: string;
    }[];
    for (const [tag, location] of [
      ['Troopers Equipment', 'TROOPERS'],
      ['Field Guns Equipment', 'FIELD_GUNS'],
    ] as const)
      expect(
        equipment
          .filter((item) => item.location === location)
          .map((item) => item.name),
      ).toStrictEqual(names(tag));
    const fieldGuns = (unit.fieldGuns ?? []) as readonly { name: string }[];
    expect(fieldGuns.map((gun) => gun.name)).toStrictEqual(
      names('Field Guns Equipment'),
    );

    const scuba = [
      'Submarine',
      'Motorized SCUBA',
      'Beast:Orca',
      'Beast:Hipposaur',
    ];
    const tagged = ['infantrytag', 'infantry tag', 'tag (light, man-portable)'];
    const implied =
      (scuba.includes(mode) ? 4096 : 0) |
      (tagged.includes(String(tags.get('Secondary') ?? '').toLowerCase())
        ? 1024
        : 0);
    const specializations = Number(tags.get('specialization') ?? implied);
    expect(unit.specializations).toBe(specializations);
    expect(infantry.manifestEntry(unit).specializations).toBe(specializations);
    expect(unit).not.toHaveProperty('specialization');

    const augmentations = String(tags.get('augmentation') ?? '');
    expect(unit.augmentations).toStrictEqual(
      augmentations ? augmentations.split('\n') : [],
    );
    expect(unit.armorFlags).toStrictEqual(
      [
        'encumberingarmor',
        'spacesuit',
        'dest',
        'sneakcamo',
        'sneakir',
        'sneakecm',
      ].filter((flag) => tags.has(flag)),
    );
    expect(unit.customArmorDamageDivisor).toStrictEqual(
      tags.has('armordivisor')
        ? new Float(Number(tags.get('armordivisor')))
        : 1,
    );
    expect(unit).not.toHaveProperty('armorPoints');
    expect(validate('unit', unit)).toStrictEqual([]);
  });

  it.each(REQUIRED_TAGS)('rejects a source without <%s>', (tag) => {
    expectRejected({ [tag]: null });
    expectRejected({ [tag]: '' });
  });

  it.each(['year', 'squad_size', 'squadn'])(
    'rejects a <%s> that is no positive whole number',
    (tag) => {
      for (const value of ['oops', '1.5', '4.0', 'NaN', '-1', '0'])
        expectRejected({ [tag]: value });
    },
  );

  it('decodes the tech type and rejects an unknown one', () => {
    expect(
      convert(withBlocks(BODY, { type: 'IS', year: '3025' })),
    ).toMatchObject({ techBase: 'INNER_SPHERE', rulesLevel: 'INTRODUCTORY' });
    expect(convert(withBlocks(BODY, { type: 'Clan Level 3' }))).toMatchObject({
      techBase: 'CLAN',
      rulesLevel: 'ADVANCED',
    });
    for (const type of ['Clan Level 1', 'Typo']) expectRejected({ type });
  });

  it.each(['None', 'Foot', 'Mechanized', 'Beast:Dragon', 'Warp'])(
    'rejects the motion %s',
    (mode) => {
      expectRejected({ motion_type: mode });
    },
  );

  it('counts no secondary weapons without secondn', () => {
    const body = fixtureWith('Secondary');
    expect(convert(setBlock(body, 'secondn', null))).toMatchObject({
      secondaryWeapon: { count: 0 },
    });
    expect(
      convert(setBlock(body, 'Secondary', null)).secondaryWeapon,
    ).toBeUndefined();
    for (const [name, value] of [
      ['secondn', '1.5'],
      ['Secondary', ''],
    ] as const)
      expect(() => convert(setBlock(body, name, value))).toThrow(SourceError);
  });

  it('reads a custom beast mount and lets the file override its specialization', () => {
    const mount = 'Beast:Custom:Test,VERY_LARGE,7.2,5,SUBMARINE,2,1,2,10,0,180';
    const body = setBlock(BODY, 'motion_type', mount);
    expect(convert(body)).toMatchObject({
      beastMount: mount,
      specializations: 4096,
      damageDivisor: new Float(4),
    });
    expect(convert(setBlock(body, 'specialization', '0')).specializations).toBe(
      0,
    );
    for (const [from, to] of [
      ['SUBMARINE', 'WARP'],
      ['VERY_LARGE', 'HUGE'],
      [',180', ''],
      [',5,', ',5.5,'],
    ] as const)
      expectRejected({ motion_type: mount.replace(from, to) });
  });

  it('rejects unreviewed weapons, augmentations and specializations', () => {
    expectRejected({ Primary: 'Not A Weapon' });
    expectRejected({ augmentation: 'made_up_implant' });
    expectRejected({ specialization: 'NaN' });
  });

  it('adds the TAG specialization for a TAG secondary weapon', () => {
    const blocks = { Secondary: 'InfantryTAG', motion_type: 'Submarine' };
    expect(convert(withBlocks(BODY, blocks)).specializations).toBe(5120);
  });

  it('prefers armordivisor and keeps it a float', () => {
    const blocks = { InfantryArmor: '3', armordivisor: '2.5' };
    expect(
      convert(withBlocks(BODY, blocks)).customArmorDamageDivisor,
    ).toStrictEqual(new Float(2.5));
    expect(
      convert(withBlocks(BODY, { InfantryArmor: '3' }))
        .customArmorDamageDivisor,
    ).toBe(3);
    for (const armordivisor of ['NaN', '0'])
      expectRejected({ ...blocks, armordivisor });
  });

  it.each([
    ['Clan Armor Kit (All)', 2],
    ['ComStar Infantry Kit', 2],
    ['Clothing, Fatigues/Civilian/Non-Armored', 1],
    ['Ballistic Plate, Standard', 2],
    // Aliases, and the deprecated kits that have no generated divisor.
    ['HeatSuit', 1],
    ['MyomerSuit', 2],
    ['Vintage Bomb Suit', 1],
    ['BulletproofVest', 1],
  ])('takes the divisor %#: %s from the kit', (kit, divisor) => {
    const unit = convert(setBlock(BODY, 'Troopers Equipment', kit));
    expect(unit.damageDivisor).toStrictEqual(new Float(divisor));
    expect(unit.armorKit).not.toBeNull();
  });

  it('puts the legacy kit before the kit of the troopers', () => {
    const blocks = {
      armorKit: 'MyomerSuit',
      'Troopers Equipment': 'BulletproofVest',
    };
    const { armorKit } = convert(
      withBlocks(BODY, { ...blocks, 'Troopers Equipment': '' }),
    );
    expect(convert(withBlocks(BODY, blocks))).toMatchObject({
      armorKit,
      damageDivisor: new Float(2),
    });
  });

  it('takes every generated kit divisor from the catalog', () => {
    const kits = registry.items.flatMap((item) =>
      'damageDivisor' in item && typeof item.damageDivisor === 'number'
        ? [[item.name, item.damageDivisor] as const]
        : [],
    );
    expect(kits).toHaveLength(57);
    for (const [name, divisor] of kits)
      expect(convert(setBlock(BODY, 'Troopers Equipment', name))).toMatchObject(
        { armorKit: name, damageDivisor: new Float(divisor) },
      );
  });

  it('applies augmentations and the mount to the divisor', () => {
    const bare = setBlock(BODY, 'Troopers Equipment', '');
    for (const [augmentation, divisor] of [
      ['tsm_implant', 0.5],
      ['tsm_implant\ndermal_armor', 1.5],
      ['tsm_implant\ndermal_camo_armor', 1],
    ] as const)
      expect(
        convert(setBlock(bare, 'augmentation', augmentation)).damageDivisor,
      ).toStrictEqual(new Float(divisor));
    for (const [mount, divisor] of [
      ['Beast:Elephant', 2],
      ['Beast:Hipposaur', 4],
    ] as const)
      expect(
        convert(setBlock(bare, 'motion_type', mount)).damageDivisor,
      ).toStrictEqual(new Float(divisor));
  });

  it('reports the flags of the kit and rejects unknown equipment', () => {
    const unit = convert(
      setBlock(BODY, 'Troopers Equipment', 'Environment Suit, Marine'),
    );
    expect(unit.effectiveArmorFlags).toStrictEqual(['spacesuit']);
    expectRejected({ armorKit: 'Combat Kit Typo' });
    for (const tag of ['Field Guns Equipment', 'Troopers Equipment'])
      expectRejected({ [tag]: 'Unknown Equipment' });
  });

  it('keeps every prosthetic slot and its count', () => {
    const body = fixtureWith('prostheticEnhancement1');
    expect(convert(body)).toMatchObject({
      prostheticEnhancements: {
        prostheticEnhancement1: 'BALLISTIC',
        prostheticEnhancement2: 'GRAPPLER',
      },
      prostheticEnhancementCounts: {
        prostheticEnhancement1: 2,
        prostheticEnhancement2: 2,
      },
    });
  });

  it('writes mount quirks, and no empty fields without them', () => {
    // BLKFile.java:218-230.
    const plain = withBlocks(BODY, { quirks: null, weaponQuirks: null });
    expect(convert(plain).quirks).toBeUndefined();
    expect(convert(plain).weaponQuirks).toBeUndefined();
    const unit = convert(
      withBlocks(plain, {
        quirks: 'easy_maintain',
        weaponQuirks: 'accurate:LWG:0:Medium Laser',
      }),
    );
    expect(unit.quirks).toStrictEqual(['easy_maintain']);
    expect(unit.weaponQuirks).toStrictEqual(
      new Map([['LWG:0:Medium Laser', ['accurate']]]),
    );
  });

  it('states the chassis side of a Mixed platoon and no armor side', () => {
    const fixture = mixedFixtures.find((item) => item.family === 'infantry');
    if (!fixture) throw new Error('No Mixed infantry fixture');
    const body = fixture.body.replaceAll('\r\n', '\n');
    for (const [chassis, side] of [
      ['IS', 'INNER_SPHERE'],
      ['Clan', 'CLAN'],
    ] as const) {
      const type = `Mixed (${chassis} Chassis) Advanced`;
      const unit = convert(setBlock(body, 'type', type));
      expect(unit.componentTechBases).toStrictEqual({
        chassis: side,
        armor: undefined,
      });
      expect(Object.keys(unit).at(-1)).toBe('componentTechBases');
    }
    expect(
      convert(setBlock(body, 'type', 'IS Level 2')).componentTechBases,
    ).toBeUndefined();
  });

  it.each(mixedFixtures.filter((item) => item.family === 'infantry'))(
    'appends the field to $path without changing the bytes before it',
    (fixture) => {
      const unit = convert(fixture.body.replaceAll('\r\n', '\n'));
      const { componentTechBases, ...rest } = unit;
      expect(componentTechBases).toBeDefined();
      const before = writeJson(rest, { indent: 2 });
      expect(createHash('sha256').update(before).digest('hex')).toBe(
        fixture.previousOutputSha256,
      );
    },
  );

  it('gives no unit for another unit type', () => {
    const body = setBlock(BODY, 'UnitType', 'BattleArmor');
    expect(infantry.convert(blkFile(body))).toBeUndefined();
  });
});
