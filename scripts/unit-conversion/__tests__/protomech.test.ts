/**
 * ProtoMech source facts, from the pinned files. Port of test_blk_protomech.py
 * and of the ProtoMech cases of test_blk_engine_codes.py and
 * test_weapon_quirk_conversion.py.
 */
import { createHash } from 'node:crypto';

import fixtures from '../../__tests__/fixtures/protomechs.pinned.json';
import { protomech } from '../families/protomech';
import { SourceError } from '../python-values';
import { validate } from '../schema';
import { blkFile, setBlock } from './helpers';

const [centaur] = fixtures;
if (!centaur) throw new Error('No ProtoMech fixture');
const BODY = centaur.blk;

function convert(body: string, warn: (message: string) => void = () => {}) {
  const unit = protomech.convert(blkFile(body), warn);
  if (!unit) throw new Error('The converter gave no unit');
  return unit;
}

function expectRejected(name: string, value: string | null): void {
  expect(() => convert(setBlock(BODY, name, value))).toThrow(SourceError);
}

describe('ProtoMech conversion', () => {
  it('reads the right arm before the left arm', () => {
    const body = setBlock(BODY, 'armor', '1\n2\n3\n4\n5');
    expect(convert(body).armor).toMatchObject({
      byLocation: { HEAD: 1, TORSO: 2, RIGHT_ARM: 3, LEFT_ARM: 4, LEGS: 5 },
    });
  });

  it.each(fixtures)('keeps all armor and equipment of $path', (fixture) => {
    const hash = createHash('sha256').update(fixture.blk).digest('hex');
    expect(hash).toBe(fixture.sha256);

    const { tags } = blkFile(fixture.blk);
    const unit = convert(fixture.blk);
    const armor = String(tags.get('armor')).split('\n').map(Number);
    const hasMainGun = armor.length === 6;
    const locations = [
      'HEAD',
      'TORSO',
      'RIGHT_ARM',
      'LEFT_ARM',
      'LEGS',
      'MAIN_GUN',
    ].slice(0, armor.length);
    expect(unit.armor).toStrictEqual({
      type:
        tags.get('armor_type') === '18'
          ? 'ELECTRIC_DISCHARGE'
          : 'STANDARD_PROTOMEK',
      byLocation: Object.fromEntries(
        locations.map((location, index) => [location, armor[index]]),
      ),
      sourceTechLevel: Number(tags.get('armor_tech_level')),
    });
    expect(unit.hasMainGun).toBe(hasMainGun);
    expect(protomech.manifestEntry(unit).hasMainGun).toBe(hasMainGun);

    const equipment = [...tags].flatMap(([name, items]) =>
      typeof items === 'string' ||
      (name === 'Main Gun Equipment' && !hasMainGun)
        ? []
        : items.map((item) => ({
            name: item,
            location: name
              .replace(' Equipment', '')
              .toUpperCase()
              .replace(' ', '_'),
          })),
    );
    expect(unit.equipment).toHaveLength(equipment.length);
    expect(unit.equipment).toEqual(
      expect.arrayContaining(
        equipment.map((item) => expect.objectContaining(item)),
      ),
    );
    expect(validate('unit', unit)).toStrictEqual([]);
  });

  it.each([
    ['2', 'LIGHT'],
    ['3', 'LIGHT'],
    ['4', 'MEDIUM'],
    ['5', 'MEDIUM'],
    ['6', 'HEAVY'],
    ['7', 'HEAVY'],
    ['8', 'ASSAULT'],
    ['9', 'ASSAULT'],
    ['10', 'ULTRAHEAVY'],
    ['15', 'ULTRAHEAVY'],
  ])('weighs %s tons as %s', (tons, expected) => {
    const unit = convert(setBlock(BODY, 'tonnage', tons));
    expect(unit).toMatchObject({
      tonnage: Number(tons),
      weightClass: expected,
    });
  });

  it.each([
    'Name',
    'year',
    'tonnage',
    'type',
    'motion_type',
    'cruiseMP',
    'armor',
  ])('rejects a source without <%s>', (name) => {
    expectRejected(name, null);
    expectRejected(name, '');
  });

  it.each(['year', 'cruiseMP', 'jumpingMP', 'armor_tech_level'])(
    'never cuts or defaults <%s>',
    (name) => {
      for (const value of ['bad', 'nan', 'inf', '2.5', ''])
        expectRejected(name, value);
    },
  );

  it.each(['nan', 'inf', 'bad', '-1', '0'])('rejects %s tons', (value) => {
    expectRejected('tonnage', value);
  });

  it.each([
    '1\n2\n3\n4',
    '1\n2\n3\n4\n5\n6\n7',
    '1\n2\nbad\n4\n5',
    '1\n2\n3.5\n4\n5',
  ])('rejects the armor %j', (value) => {
    expectRejected('armor', value);
  });

  it('rejects unknown armor codes and reads none and 0 as standard', () => {
    for (const code of ['999', '22.5', 'bad', ''])
      expectRejected('armor_type', code);
    for (const code of [null, '0'])
      expect(convert(setBlock(BODY, 'armor_type', code))).toMatchObject({
        armor: { type: 'STANDARD_PROTOMEK' },
      });
  });

  it.each([
    ['biped', 'BIPED', false, false],
    ['Quad', 'QUAD', false, true],
    ['Glider', 'WIGE', true, false],
    ['WiGE', 'WIGE', true, false],
    ['UMU', 'INF_UMU', false, false],
  ])('reads the motion %s as %s', (mode, motionType, isGlider, isQuad) => {
    const unit = convert(setBlock(BODY, 'motion_type', mode));
    expect(unit).toMatchObject({ motionType, isGlider, isQuad });
  });

  it.each(['None', 'bad', ''])('rejects the motion %j', (mode) => {
    expectRejected('motion_type', mode);
  });

  it('takes the main gun and movement from the source alone', () => {
    const body = setBlock(
      setBlock(BODY, 'armor', '1\n2\n3\n4\n5\n0'),
      'Main Gun Equipment',
      '',
    );
    expect(protomech.manifestEntry(convert(body)).hasMainGun).toBe(true);
    expect(convert(setBlock(body, 'jumpingMP', null))).toMatchObject({
      movement: { jumpMP: 0 },
    });
    // MegaMek counts UMU equipment and does not read this block.
    expect(convert(setBlock(body, 'umuMP', '99')).movement).toStrictEqual({
      cruiseMP: 6,
      jumpMP: 0,
    });
  });

  it('prefers armor_tech_level and leaves out what the source leaves out', () => {
    let body = setBlock(BODY, 'armor_tech_level', null);
    body = setBlock(setBlock(body, 'armor_tech', '8'), 'Model', null);
    expect(convert(body)).toMatchObject({
      model: '',
      armor: { sourceTechLevel: 8 },
    });
    expect(convert(setBlock(body, 'armor_tech_level', '2'))).toMatchObject({
      armor: { sourceTechLevel: 2 },
    });

    body = setBlock(body, 'armor', '1\n2\n3\n4\n5');
    body = setBlock(body, 'Main Gun Equipment', 'CLERMediumLaser');
    body = setBlock(body, 'Body Equipment', 'ProtoMechUMU\nProtoMechUMU');
    const unit = convert(body);
    expect(unit.mainGun).toBeUndefined();
    const umu = { id: 'protomechumu', name: 'ProtoMechUMU', location: 'BODY' };
    expect(unit.equipment).toStrictEqual([
      { id: 'clsrm2', name: 'CLSRM2', location: 'TORSO' },
      umu,
      umu,
    ]);
  });

  it.each([
    ['IS', 'INNER_SPHERE', 'STANDARD'],
    ['IS Level 1', 'INNER_SPHERE', 'INTRODUCTORY'],
    ['IS Level 2', 'INNER_SPHERE', 'STANDARD'],
    ['IS Level 3', 'INNER_SPHERE', 'ADVANCED'],
    ['IS Level 4', 'INNER_SPHERE', 'EXPERIMENTAL'],
    ['IS Level 5', 'INNER_SPHERE', 'UNOFFICIAL'],
    ['Clan', 'CLAN', 'STANDARD'],
    ['Clan Level 2', 'CLAN', 'STANDARD'],
    ['Clan Level 3', 'CLAN', 'ADVANCED'],
    ['Clan Level 4', 'CLAN', 'EXPERIMENTAL'],
    ['Clan Level 5', 'CLAN', 'UNOFFICIAL'],
    ['Mixed (IS Chassis)', 'MIXED', 'STANDARD'],
    ['Mixed (IS Chassis) Advanced', 'MIXED', 'ADVANCED'],
    ['Mixed (IS Chassis) Experimental', 'MIXED', 'EXPERIMENTAL'],
    ['Mixed (IS Chassis) Unofficial', 'MIXED', 'UNOFFICIAL'],
    ['Mixed (Clan Chassis)', 'MIXED', 'STANDARD'],
    ['Mixed (Clan Chassis) Advanced', 'MIXED', 'ADVANCED'],
    ['Mixed (Clan Chassis) Experimental', 'MIXED', 'EXPERIMENTAL'],
    ['Mixed (Clan Chassis) Unofficial', 'MIXED', 'UNOFFICIAL'],
  ])('decodes the tech type %s', (type, techBase, rulesLevel) => {
    const unit = convert(setBlock(BODY, 'type', type));
    expect(unit).toMatchObject({ techBase, rulesLevel });
  });

  it.each(['nonsense', 'Clan Level 1', ''])(
    'rejects the tech type %j',
    (type) => {
      expectRejected('type', type);
    },
  );

  it('always builds a fusion engine and reports another code', () => {
    // BLKProtoMekFile.java:93-95.
    for (const code of [null, ...Array(14).keys(), 99, '', 'Fusion']) {
      const body = setBlock(
        BODY,
        'engine_type',
        code === null ? null : String(code),
      );
      expect(convert(body).engine).toStrictEqual({ type: 'FUSION' });
    }
    const warnings: string[] = [];
    convert(setBlock(BODY, 'engine_type', '99'), (text) => warnings.push(text));
    expect(warnings).toStrictEqual([
      "unit.blk: ignored raw engine_type='99'; ProtoMek loader uses fusion",
    ]);
  });

  it('writes unit and mount quirks, and no empty fields without them', () => {
    // BLKFile.java:218-230.
    const plain = setBlock(
      setBlock(BODY, 'quirks', null),
      'weaponQuirks',
      null,
    );
    expect(convert(plain).quirks).toBeUndefined();
    expect(convert(plain).weaponQuirks).toBeUndefined();

    const entries = [
      'mod_weapons:LWG:0:Medium Laser',
      'accurate:LWG:0:Medium Laser',
      'mod_weapons:LWG:0:Medium Laser',
      'mod_weapons:LWG:1:Medium Laser',
    ].join('\n');
    const unit = convert(
      setBlock(
        setBlock(plain, 'quirks', 'easy_maintain'),
        'weaponQuirks',
        entries,
      ),
    );
    expect(unit.quirks).toStrictEqual(['easy_maintain']);
    expect(unit.weaponQuirks).toStrictEqual(
      new Map([
        ['LWG:0:Medium Laser', ['mod_weapons', 'accurate', 'mod_weapons']],
        ['LWG:1:Medium Laser', ['mod_weapons']],
      ]),
    );
    expect(validate('unit', unit)).toStrictEqual([]);
  });
});
