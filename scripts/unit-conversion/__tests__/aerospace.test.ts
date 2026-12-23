/**
 * Aircraft source facts. Port of test_blk_aerospace_armor.py, _cockpit.py,
 * _heatsinks.py, _si.py and _weight_class.py, and of the aircraft cases of
 * test_blk_converter_fidelity.py, test_blk_unit_vocabulary.py,
 * test_blk_engine_codes.py, test_blk_mixed_chassis.py,
 * test_mixed_tech_sides.py and test_weapon_quirk_conversion.py.
 */
import { createHash } from 'node:crypto';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import cockpits from '../../../src/services/units/handlers/__tests__/fixtures/aerospace-cockpit-source.json';
import fidelity from '../../__tests__/fixtures/blk_converter_fidelity.json';
import mixed from '../../__tests__/fixtures/blk_mixed_chassis.json';
import { aerospace, cockpitType } from '../families/aerospace';
import { SourceError } from '../python-values';
import { validate } from '../schema';
import { aircraft, convert, written } from './aerospace-helpers';
import { blkFile, setBlock } from './helpers';

const AIRCRAFT = fidelity.fixtures.filter((row) => row.family === 'aerospace');
const FIGHTERS = ['Aero', 'AeroSpaceFighter', 'ConvFighter'];
const ALL = [...FIGHTERS, 'FixedWingSupport', 'SmallCraft'];

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function armorOf(unitType: string, changes: Record<string, string> = {}) {
  const unit = convert(
    aircraft(unitType, { armor: '100\n201\n302\n400', ...changes }),
  );
  expect(validate('unit', unit)).toStrictEqual([]);
  return written(unit.armor ?? null);
}

describe('aircraft armor', () => {
  it.each(ALL)('reads the second arc of %s as the right side', (unitType) => {
    const side = unitType === 'SmallCraft' ? 'SIDE' : 'WING';
    expect(armorOf(unitType).byArc).toStrictEqual({
      NOSE: 100,
      [`RIGHT_${side}`]: 201,
      [`LEFT_${side}`]: 302,
      AFT: 400,
    });
  });

  it('keeps the codes of the pinned sources', () => {
    for (const row of AIRCRAFT) {
      expect(sha256(row.blk)).toBe(row.sha256);
      const unit = convert(row.blk);
      expect(validate('unit', unit)).toStrictEqual([]);
    }
    const starfire = AIRCRAFT.find((row) =>
      row.path.endsWith('Starfire SF-1X (Prototype).blk'),
    );
    const armor = written(convert(starfire?.blk ?? '').armor ?? null);
    expect(armor.type).toBe('FERRO_ALUMINUM_PROTO');
    expect(
      Object.values<number>(armor.byArc).reduce((sum, points) => sum + points),
    ).toBe(125);
  });

  it.each([
    [19, 'FERRO_ALUMINUM'],
    [20, 'HEAVY_FERRO_ALUMINUM'],
    [22, 'STEALTH'],
    [25, 'IMPACT_RESISTANT'],
    [27, 'FERRO_ALUMINUM_PROTO'],
    [39, 'PRIMITIVE'],
    [40, 'PRIMITIVE_AERO'],
    [41, 'AEROSPACE'],
  ])('names the armor code %d %s', (code, type) => {
    expect(armorOf('AeroSpaceFighter', { armor_type: String(code) }).type).toBe(
      type,
    );
  });

  it('reads no code and 0 as aerospace armor on a Small Craft only', () => {
    for (const unitType of ALL) {
      const type = unitType === 'SmallCraft' ? 'AEROSPACE' : 'STANDARD';
      expect(armorOf(unitType).type).toBe(type);
      expect(armorOf(unitType, { armor_type: '0' }).type).toBe(type);
    }
  });

  it.each(['-1', '52', '999', '22.5', 'nan', 'inf', 'junk', ''])(
    'rejects the armor code %j',
    (code) => {
      const body = aircraft('AeroSpaceFighter', { armor_type: code });
      expect(() => convert(body)).toThrow(SourceError);
      expect(() => convert(body)).toThrow('armor_type');
    },
  );

  it('keeps patchwork codes on their arc', () => {
    const changes = {
      armor_type: '7',
      'Left Wing_armor_type': '19',
      'Right Wing_armor_type': '20',
    };
    expect(armorOf('AeroSpaceFighter', changes)).toStrictEqual({
      type: 'PATCHWORK',
      typeByArc: { LEFT_WING: 19, RIGHT_WING: 20 },
      byArc: { NOSE: 100, RIGHT_WING: 201, LEFT_WING: 302, AFT: 400 },
    });
  });

  it('decodes every arc code but that of the fuselage', () => {
    for (const code of ['999', '-1'])
      expect(() =>
        convert(aircraft('AeroSpaceFighter', { Nose_armor_type: code })),
      ).toThrow('armor_type');
    expect(
      armorOf('AeroSpaceFighter', {
        armor_type: '7',
        Fuselage_armor_type: '-1',
      }).typeByArc,
    ).toStrictEqual({ FUSELAGE: -1 });
  });
});

describe('cockpits', () => {
  it.each([
    ['0', 'STANDARD'],
    ['1', 'SMALL'],
    ['2', 'COMMAND_CONSOLE'],
    ['3', 'PRIMITIVE'],
    ['4', 'STANDARD_AERO'],
    ['5', 'PRIMITIVE_AERO'],
    ['6', 'CLAN'],
    [undefined, 'STANDARD'],
    ['99', 'STANDARD'],
    ['bad', 'STANDARD'],
    ['nan', 'STANDARD'],
  ])('reads the code %s as %s', (code, expected) => {
    expect(cockpitType(code)).toBe(expected);
  });

  it('keeps the cockpit of the pinned sources', () => {
    expect(cockpits.fixtures).toHaveLength(12);
    for (const row of cockpits.fixtures) {
      expect(sha256(row.blk)).toBe(row.sha256);
      expect(convert(row.blk).cockpit).toBe(row.cockpitType);
    }
  });
});

describe('heat sinks', () => {
  it.each(FIGHTERS)('requires both heat sink blocks of %s', (unitType) => {
    for (const name of ['heatsinks', 'sink_type'])
      expect(() => convert(aircraft(unitType, { [name]: undefined }))).toThrow(
        `unit.blk: missing required <${name}> tag`,
      );
  });

  it('accepts the other spellings and requires neither block of the other loaders', () => {
    for (const unitType of FIGHTERS) {
      const body = aircraft(unitType, {
        heatsinks: undefined,
        sink_type: undefined,
        Heatsinks: '13',
        heat_sinks: '1',
      });
      expect(convert(body).heatSinks).toStrictEqual({
        type: 'DOUBLE',
        count: 13,
      });
    }
    const none = { heatsinks: undefined, sink_type: undefined };
    for (const unitType of ['FixedWingSupport', 'SmallCraft'])
      expect(convert(aircraft(unitType, none)).heatSinks).toStrictEqual({
        type: 'SINGLE',
        count: 0,
      });
    const stated = { heatsinks: '7', sink_type: '1' };
    expect(convert(aircraft('SmallCraft', stated)).heatSinks).toStrictEqual({
      type: 'DOUBLE',
      count: 7,
    });
  });

  it.each([
    'IS Level 2',
    'Clan Level 2',
    'Mixed (Clan Chassis) Advanced',
    'Mixed (IS Chassis) Advanced',
  ])('takes the sink type of a %s unit from sink_type alone', (type) => {
    for (const [code, expected] of [
      ['0', 'SINGLE'],
      ['1', 'DOUBLE'],
    ] as const) {
      const body = aircraft('AeroSpaceFighter', {
        type,
        heatsinks: '16',
        sink_type: code,
        heatsinktype: 'Double',
      });
      expect(convert(body).heatSinks).toStrictEqual({
        type: expected,
        count: 16,
      });
    }
  });
});

describe('structure, thrust and movement', () => {
  it.each([
    ['AeroSpaceFighter', '45.0', '5', 5],
    ['AeroSpaceFighter', '100.0', '3', 10],
    ['Aero', '45.0', '5', 5],
    ['ConvFighter', '20.0', '9', 9],
    ['ConvFighter', '100.0', '4', 10],
    ['ConvFighter', '19.9', '1', 1],
    ['FixedWingSupport', '75.0', '4', 4],
  ])('gives %s of %s tons and thrust %s', (unitType, tonnage, thrust, si) => {
    const body = aircraft(unitType, { tonnage, SafeThrust: thrust });
    expect(convert(body).structuralIntegrity).toBe(si);
  });

  it('keeps the structure a Small Craft states', () => {
    const body = aircraft('SmallCraft', {
      tonnage: '200',
      structural_integrity: '11',
    });
    expect(convert(body).structuralIntegrity).toBe(11);
  });

  it.each([
    ['0', 0],
    ['1', 2],
    ['2', 3],
    ['3', 5],
    ['9', 14],
    ['-1', -1],
    ['bad', 0],
    ['', 0],
  ])('gives the thrust %j the maximum %d', (thrust, maximum) => {
    const body = aircraft('AeroSpaceFighter', { SafeThrust: thrust });
    expect(convert(body).movement).toMatchObject({ maxThrust: maximum });
  });

  it.each(['Spheroid', 'spheroid', 'SPHEROID', 'Aerodyne', 'unknown'])(
    'reads the motion %s without case',
    (motion) => {
      const body = aircraft('SmallCraft', { motion_type: motion });
      expect(convert(body).motionType).toBe(
        motion.toLowerCase() === 'spheroid' ? 'SPHEROID' : 'AERODYNE',
      );
    },
  );
});

describe('weight classes and unit types', () => {
  it.each([
    ['AeroSpaceFighter', '45', 'LIGHT'],
    ['Aero', '45.5', 'MEDIUM'],
    ['ConvFighter', '70', 'MEDIUM'],
    ['ConvFighter', '70.5', 'HEAVY'],
    ['AeroSpaceFighter', '105', 'HEAVY'],
    ['FixedWingSupport', '4.999', 'SMALL_SUPPORT'],
    ['FixedWingSupport', '5', 'MEDIUM_SUPPORT'],
    ['FixedWingSupport', '100', 'MEDIUM_SUPPORT'],
    ['FixedWingSupport', '100.5', 'LARGE_SUPPORT'],
    ['SmallCraft', '5', 'SMALL_CRAFT'],
    ['SmallCraft', '200', 'SMALL_CRAFT'],
  ])('weighs %s of %s tons as %s', (unitType, tonnage, expected) => {
    expect(convert(aircraft(unitType, { tonnage })).weightClass).toBe(expected);
  });

  it.each([
    ['Aero', 'Aerospace', 'AerospaceFighter'],
    ['ConvFighter', 'Conventional Fighter', 'ConventionalFighter'],
    ['FixedWingSupport', 'Conventional Fighter', 'FixedWingSupport'],
    ['SmallCraft', 'Small Craft', 'SmallCraft'],
  ])('names %s %s', (source, unitType, subType) => {
    expect(convert(aircraft(source))).toMatchObject({ unitType, subType });
    expect(Object.values<string>(UnitType)).toContain(unitType);
  });

  it('has no unit for another unit type or a file without a name', () => {
    const warnings: string[] = [];
    const none = (body: string) =>
      aerospace.convert(blkFile(body), (text) => warnings.push(text));
    expect(none(aircraft('Dropship'))).toBeUndefined();
    expect(none(aircraft('Tank'))).toBeUndefined();
    expect(warnings).toStrictEqual([]);
    for (const name of ['Name', 'year', 'tonnage'])
      expect(none(aircraft('Aero', { [name]: undefined }))).toBeUndefined();
    expect(warnings).toStrictEqual(
      ['Name', 'year', 'tonnage'].map(
        (name) => `Skipping unit.blk: missing ${name} tag`,
      ),
    );
  });
});

describe('technology, engines, equipment and quirks', () => {
  const [base] = AIRCRAFT;
  const BODY = base?.blk ?? '';

  it('reads the bare type IS as introductory in 3025 only', () => {
    for (const [year, rulesLevel] of [
      ['3025', 'INTRODUCTORY'],
      ['3024', 'STANDARD'],
      ['3026', 'STANDARD'],
    ] as const) {
      const body = setBlock(setBlock(BODY, 'type', 'IS'), 'year', year);
      expect(convert(body).rulesLevel).toBe(rulesLevel);
    }
  });

  it.each(['Clan Level 1', 'Inner Sphere', 'clan level 3', 'nonsense', ''])(
    'rejects the tech type %j',
    (type) => {
      expect(() => convert(setBlock(BODY, 'type', type))).toThrow(
        'BLK tech type',
      );
    },
  );

  it('decodes the engine code, and ignores that of a Small Craft', () => {
    expect(convert(aircraft('Aero')).engine).toStrictEqual({ type: 'FUSION' });
    expect(
      convert(aircraft('Aero', { engine_type: '2' })).engine,
    ).toStrictEqual({ type: 'XL' });
    expect(() => convert(aircraft('Aero', { engine_type: '99' }))).toThrow(
      "Unsupported BLK engine_type code: '99'",
    );
    const warnings: string[] = [];
    const craft = aircraft('SmallCraft', { engine_type: '99' });
    expect(convert(craft, (text) => warnings.push(text)).engine).toStrictEqual({
      type: 'ICE',
    });
    expect(warnings).toStrictEqual([
      "unit.blk: ignored raw engine_type='99'; upstream SmallCraft ICE placeholder",
    ]);
  });

  it('counts only the registered bomb bay', () => {
    for (const [name, bays] of [
      ['Bomb Bay', 1],
      ['bomb bay', 1],
      ['ISBombastLaser', 0],
      ['HE Bomb', 0],
      ['Bomb Bay fake', 0],
    ] as const) {
      const body = aircraft('Aero', { 'Nose Equipment': name, bombcount: '5' });
      expect(convert(body)).toMatchObject({
        hasBombBay: bays > 0,
        bombCapacity: bays,
      });
    }
  });

  it('keeps the hull equipment of the pinned Small Craft', () => {
    const rows = AIRCRAFT.flatMap((row) =>
      'hullEquipment' in row ? [row] : [],
    );
    expect(rows).toHaveLength(6);
    let mounts = 0;
    for (const row of rows) {
      const hull = written(convert(row.blk).equipment ?? null)
        .filter((item: { location: string }) => item.location === 'HULL')
        .map((item: { name: string }) => item.name);
      expect(hull).toStrictEqual(row.hullEquipment);
      mounts += hull.length;
    }
    expect(mounts).toBe(11);
  });

  it('reads the wings of a Small Craft as its sides', () => {
    const body = aircraft('SmallCraft', {
      'Left Wing Equipment': 'ISMediumLaser',
      'Right Wing Equipment': 'ISLargeLaser',
    });
    expect(convert(body).equipment).toMatchObject([
      { name: 'ISMediumLaser', location: 'LEFT_SIDE' },
      { name: 'ISLargeLaser', location: 'RIGHT_SIDE' },
    ]);
  });

  it('states both sides of a Mixed unit', () => {
    const rows = mixed.filter((row) => row.family === 'aerospace');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const unit = convert(row.body);
      const side = row.path.endsWith('Goth D.blk') ? 'CLAN' : 'INNER_SPHERE';
      expect(unit.componentTechBases).toStrictEqual({
        chassis: row.chassis,
        armor: side,
      });
    }
  });

  it('writes unit and weapon quirks', () => {
    const entries =
      'mod_weapons:LWG:0:Medium Laser\naccurate:LWG:0:Medium Laser';
    const unit = convert(
      aircraft('Aero', { quirks: 'easy_maintain', weaponQuirks: entries }),
    );
    expect(unit.quirks).toStrictEqual(['easy_maintain']);
    expect(unit.weaponQuirks).toStrictEqual(
      new Map([['LWG:0:Medium Laser', ['mod_weapons', 'accurate']]]),
    );
    expect(validate('unit', unit)).toStrictEqual([]);
  });
});
