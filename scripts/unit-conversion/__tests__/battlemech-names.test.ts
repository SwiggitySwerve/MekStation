/**
 * Names in MTF files. Port of test_mtf_component_vocabulary.py,
 * test_mtf_armor_types.py, test_armor_identity_owner.py,
 * test_armor_accepted_names.py and of the name cases of test_mtf_tripod.py,
 * test_mtf_rules_level.py, test_blk_engine_codes.py and
 * test_mtf_catalog_regeneration.py.
 *
 * The rows of the armor table itself are checked by
 * src/types/formats/__tests__/armorIdentity.test.ts.
 */
import { ARMOR_IDENTITY_ROWS } from '@/types/formats/ArmorIdentity';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';

import acceptedNames from '../../../src/types/formats/__tests__/fixtures/armor-accepted-names.json';
import {
  armorCode,
  armorType,
  chassisSide,
  cockpitType,
  configuration,
  engineType,
  gyroType,
  heatSinkType,
  mechLocation,
  rulesLevel,
  structureType,
  techBase,
} from '../families/battlemech/names';
import { SourceError } from '../python-values';
import { equipmentId } from '../tables';

type Table = Readonly<Record<string, string>>;

/** What a reader gives for every name of a table. */
function readAll(read: (name: string) => string, table: Table): Table {
  return Object.fromEntries(
    Object.keys(table).map((name) => [name, read(name)]),
  );
}

const GYROS: Table = {
  'Standard Gyro': 'STANDARD',
  Standard: 'STANDARD',
  'XL Gyro': 'XL',
  XL: 'XL',
  'Extra-Light Gyro': 'XL',
  'Compact Gyro': 'COMPACT',
  Compact: 'COMPACT',
  'Heavy Duty Gyro': 'HEAVY_DUTY',
  'Heavy Duty': 'HEAVY_DUTY',
  'Heavy-Duty Gyro': 'HEAVY_DUTY',
  'Superheavy Gyro': 'SUPERHEAVY',
  Superheavy: 'SUPERHEAVY',
  'Super Heavy Gyro': 'SUPERHEAVY',
  None: 'NONE',
  '0': 'STANDARD',
  '1': 'XL',
  '2': 'COMPACT',
  '3': 'HEAVY_DUTY',
  '4': 'SUPERHEAVY',
};

// Mek.java:202-230: every cockpit has an identity of its own.
const COCKPITS: Table = {
  'Standard Cockpit': 'STANDARD',
  Standard: 'STANDARD',
  'Small Cockpit': 'SMALL',
  Small: 'SMALL',
  'Command Console': 'COMMAND_CONSOLE',
  'Torso-Mounted Cockpit': 'TORSO_MOUNTED',
  'Torso Mounted': 'TORSO_MOUNTED',
  'Torso Cockpit': 'TORSO_MOUNTED',
  'Dual Cockpit': 'DUAL',
  Dual: 'DUAL',
  'Industrial Cockpit': 'INDUSTRIAL',
  Industrial: 'INDUSTRIAL',
  'Primitive Cockpit': 'PRIMITIVE',
  Primitive: 'PRIMITIVE',
  'Primitive Industrial Cockpit': 'PRIMITIVE_INDUSTRIAL',
  'Primitive Industrial': 'PRIMITIVE_INDUSTRIAL',
  'Superheavy Cockpit': 'SUPERHEAVY',
  Superheavy: 'SUPERHEAVY',
  'Superheavy Tripod Cockpit': 'SUPERHEAVY_TRIPOD',
  'Superheavy Tripod': 'SUPERHEAVY_TRIPOD',
  'Tripod Cockpit': 'TRIPOD',
  Tripod: 'TRIPOD',
  'Interface Cockpit': 'INTERFACE',
  Interface: 'INTERFACE',
  'Virtual Reality Piloting Pod': 'VRRP',
  VRPP: 'VRRP',
  VRRP: 'VRRP',
  'QuadVee Cockpit': 'QUADVEE',
  Quadvee: 'QUADVEE',
  'Superheavy Industrial Cockpit': 'SUPERHEAVY_INDUSTRIAL',
  'Superheavy Industrial': 'SUPERHEAVY_INDUSTRIAL',
  'Superheavy Command Console': 'SUPERHEAVY_COMMAND_CONSOLE',
  'Superheavy Command': 'SUPERHEAVY_COMMAND_CONSOLE',
  'Small Command Console': 'SMALL_COMMAND_CONSOLE',
  'Small Command': 'SMALL_COMMAND_CONSOLE',
  'Tripod Industrial Cockpit': 'TRIPOD_INDUSTRIAL',
  'Tripod Industrial': 'TRIPOD_INDUSTRIAL',
  'Superheavy Tripod Industrial Cockpit': 'SUPERHEAVY_TRIPOD_INDUSTRIAL',
  'Superheavy Tripod Industrial': 'SUPERHEAVY_TRIPOD_INDUSTRIAL',
};

const HEAT_SINKS: Table = {
  Single: 'SINGLE',
  'Single Heat Sink': 'SINGLE',
  'Single Heat Sinks': 'SINGLE',
  Double: 'DOUBLE',
  'IS Double': 'DOUBLE',
  'Double Heat Sink': 'DOUBLE',
  'Double Heat Sinks': 'DOUBLE',
  'Double (IS)': 'DOUBLE',
  'Clan Double': 'DOUBLE_CLAN',
  'Double (Clan)': 'DOUBLE_CLAN',
  'Clan Double Heat Sink': 'DOUBLE_CLAN',
  Compact: 'COMPACT',
  'Compact Heat Sink': 'COMPACT',
  Laser: 'LASER',
  'Laser Heat Sink': 'LASER',
};

const RULES_LEVELS: Table = {
  '0': 'INTRODUCTORY',
  '1': 'INTRODUCTORY',
  '2': 'STANDARD',
  '3': 'ADVANCED',
  '4': 'EXPERIMENTAL',
  '5': 'UNOFFICIAL',
  Introductory: 'INTRODUCTORY',
  Standard: 'STANDARD',
  Advanced: 'ADVANCED',
  Experimental: 'EXPERIMENTAL',
  Unofficial: 'UNOFFICIAL',
  'IS Level 1': 'INTRODUCTORY',
  'IS Level 2': 'STANDARD',
  'IS Level 3': 'ADVANCED',
  'IS Level 4': 'EXPERIMENTAL',
  'Clan Level 2': 'STANDARD',
  'Clan Level 3': 'ADVANCED',
  'Level 3': 'ADVANCED',
  '': 'STANDARD',
  '99': 'STANDARD',
};

describe('MTF component names', () => {
  it('gives every known name its identity', () => {
    expect(readAll(gyroType, GYROS)).toStrictEqual(GYROS);
    expect(readAll(cockpitType, COCKPITS)).toStrictEqual(COCKPITS);
    expect(readAll(heatSinkType, HEAT_SINKS)).toStrictEqual(HEAT_SINKS);
    expect(readAll(rulesLevel, RULES_LEVELS)).toStrictEqual(RULES_LEVELS);
  });

  it('knows every name of the shared vocabulary', () => {
    expect(GYROS).toMatchObject(vocabulary.gyro);
    expect(COCKPITS).toMatchObject(vocabulary.cockpit);
    expect(HEAT_SINKS).toMatchObject(vocabulary.heatSink);
    expect(RULES_LEVELS).toMatchObject(vocabulary.rulesLevel);
  });

  it('keeps the cockpits in the order of the pinned Java index', () => {
    // Mek.java:214-229. The app's parser takes the first name that fits.
    const order = vocabulary.cockpitOrder;
    expect(order).toHaveLength(19);
    expect(order.slice(0, 3).map(([name]) => name)).toStrictEqual([
      'Standard Cockpit',
      'Small Cockpit',
      'Command Console',
    ]);
    expect(order[10]).toStrictEqual(['Tripod Cockpit', 'Tripod']);
    expect(order[18]).toStrictEqual([
      'Superheavy Tripod Industrial Cockpit',
      'Superheavy Tripod Industrial',
    ]);
    expect(new Set(order.flat())).toStrictEqual(
      new Set(Object.keys(vocabulary.cockpit)),
    );
    expect(new Set(Object.values(vocabulary.cockpit)).size).toBe(19);
  });

  it.each(['', '  '])('reads the blank name %j as the default', (name) => {
    // MtfFile.java:252-269.
    expect(gyroType(name)).toBe('STANDARD');
    expect(cockpitType(name)).toBe('STANDARD');
    expect(heatSinkType(name)).toBe('SINGLE');
  });

  it.each([
    [gyroType, 'GYRO', 'Mystery Gyro'],
    [gyroType, 'GYRO', 'Super heavy gyro'],
    [gyroType, 'GYRO', 'Light XL Gyro'],
    [gyroType, 'GYRO', 'xl gyro'],
    [cockpitType, 'COCKPIT', 'standard cockpit'],
    [cockpitType, 'COCKPIT', 'Unknown'],
    [cockpitType, 'COCKPIT', 'Tripod Cockpit (prototype)'],
    [heatSinkType, 'HEAT_SINK', 'DOUBLE clan'],
    [heatSinkType, 'HEAT_SINK', 'Dissipators'],
    [heatSinkType, 'HEAT_SINK', 'Double Clan'],
  ])('never guesses: %p rejects %s %s', (read, part, name) => {
    expect(() => read(name)).toThrow(
      new SourceError(`UNSUPPORTED_${part}: '${name}'`),
    );
  });

  it.each([
    ['0', 'FUSION'],
    ['1', 'XL'],
    ['2', 'LIGHT'],
    ['3', 'COMPACT'],
    ['4', 'CLAN_XL'],
    ['5', 'XXL'],
    ['Fusion Engine', 'FUSION'],
    ['XL Engine', 'XL'],
    ['XL Engine(Clan)', 'CLAN_XL'],
    ['XL (Clan) Engine', 'CLAN_XL'],
    ['Extra-Light Engine', 'XL'],
    ['ICE Engine', 'ICE'],
    ['Internal Combustion Engine', 'ICE'],
    ['Fuel Cell Engine', 'FUEL_CELL'],
    ['Fission Engine', 'FISSION'],
    ['Light Engine(IS)', 'LIGHT'],
    ['Compact Engine', 'COMPACT'],
    ['XXL Engine(Clan)', 'CLAN_XXL'],
    // The spelling of the pinned files loses the Clan side.
    ['XXL (Clan) Engine', 'XXL'],
  ])('reads the engine %s as %s', (name, type) => {
    expect(engineType(name)).toBe(type);
  });

  it.each([
    ['Inner Sphere', 'INNER_SPHERE'],
    ['Clan', 'CLAN'],
    ['CLAN', 'CLAN'],
    ['CL', 'CLAN'],
    ['cl', 'INNER_SPHERE'],
    ['Mixed (IS Chassis)', 'MIXED'],
    ['Mixed (Clan Chassis)', 'MIXED'],
    ['mixed (clan chassis)', 'MIXED'],
    // Python's `title()` makes "Is" of "is", which no table has.
    ['mixed (is chassis)', 'INNER_SPHERE'],
    ['Both', 'BOTH'],
    ['unknown', 'INNER_SPHERE'],
  ])('reads the tech base %s as %s', (name, type) => {
    expect(techBase(name)).toBe(type);
  });

  it('reads the chassis side of a Mixed unit alone', () => {
    expect(chassisSide(' mixed(is  chassis) ')).toBe('INNER_SPHERE');
    expect(chassisSide('Mixed (Clan Chassis)')).toBe('CLAN');
    for (const name of ['Mixed', 'Clan', 'Mixed (Clan Chassis) x'])
      expect(chassisSide(name)).toBeUndefined();
  });

  it.each([
    // Every `Config:` value of the 4,263 pinned files.
    ['Biped', 'Biped'],
    ['Biped OmniMek', 'Biped'],
    ['Biped FrankenMek', 'Biped'],
    ['Quad', 'Quad'],
    ['Quad OmniMek', 'Quad'],
    ['QuadVee', 'QuadVee'],
    ['QuadVee OmniMek', 'QuadVee'],
    ['LAM', 'LAM'],
    ['Tripod', 'Tripod'],
    ['Tripod OmniMek', 'Tripod'],
    // Java's contains() minds the letter case, but not the rest of the text.
    ['Tripod omnimek', 'Tripod'],
    ['QuadVee omnimek', 'QuadVee'],
    ['tripod omnimek', 'Biped'],
    ['quadvee omnimek', 'Biped'],
    ['QUADVEE', 'Biped'],
    ['tripod', 'Biped'],
    ['quad', 'Biped'],
    ['Hexapod', 'Biped'],
    ['', 'Biped'],
  ])('reads the configuration %j as %s', (text, expected) => {
    expect(configuration(text)).toBe(expected);
  });

  it.each([
    ['CL', 'CENTER_LEG'],
    ['cl armor', 'CENTER_LEG'],
    [' Center Leg ', 'CENTER_LEG'],
    ['RTC', 'CENTER_TORSO_REAR'],
    ['CTR', 'CENTER_TORSO_REAR'],
    ['ctr', 'CTR'],
    ['rtr', 'RIGHT_TORSO_REAR'],
    ['Left Torso (Rear)', 'LEFT_TORSO_REAR'],
    ['RRL', 'REAR_RIGHT_LEG'],
    ['rrl', 'RRL'],
    ['front left leg', 'FRONT_LEFT_LEG'],
    ['Unknown', 'UNKNOWN'],
  ])('reads the location %j as %s', (text, expected) => {
    expect(mechLocation(text)).toBe(expected);
  });

  it('reports an unknown structure of one location only', () => {
    expect(structureType('Unknown Alloy')).toBe('STANDARD');
    expect(() => structureType('Unknown Alloy', 'la')).toThrow(
      new SourceError('Unknown structure type for la: Unknown Alloy'),
    );
  });

  it.each([
    ['Improved ATM 9', 'iatm-9'],
    ['Prototype ER Medium Laser (CP)', 'prototype-er-medium-laser'],
    ['Prototype ER Small Laser (CP)', 'prototype-er-small-laser'],
    ['Prototype Rocket Launcher 10', 'clrocketlauncher10prototype'],
    ['Prototype Rocket Launcher 15', 'clrocketlauncher15prototype'],
    ['Primitive Prototype Autocannon/10', 'ac-10p'],
  ])('keeps the catalog id of %s', (name, id) => {
    expect(equipmentId(name)).toBe(id);
  });
});

/** The type of an armor name, or `UNSUPPORTED` for a name that is rejected. */
function resolveArmor(name: string): string {
  try {
    return armorType(name);
  } catch (error) {
    if (error instanceof SourceError) return 'UNSUPPORTED';
    throw error;
  }
}

describe('MTF armor names', () => {
  it('accepts exactly the spellings of the shared table', () => {
    const table = Object.fromEntries(
      ARMOR_IDENTITY_ROWS.flatMap(({ tag, mtf }) =>
        (mtf?.spellings ?? []).map((name) => [name, tag]),
      ),
    );
    expect(Object.keys(table).length).toBeGreaterThan(50);
    expect(readAll(armorType, table)).toStrictEqual(table);
    expect(readAll((name) => armorType(`  ${name}  `), table)).toStrictEqual(
      table,
    );
  });

  it('gives the pinned answer for every pinned candidate', () => {
    const expected: Table = acceptedNames.python;
    expect(Object.keys(expected).sort()).toStrictEqual(
      [...acceptedNames.candidates].sort(),
    );
    expect(readAll(resolveArmor, expected)).toStrictEqual(expected);
  });

  it.each([
    // The names of the pinned files whose answer is not obvious.
    ['Ferro-Fibrous Prototype(Inner Sphere)', 'FERRO_FIBROUS_PROTO', 9],
    ['Ferro-Fibrous(Clan)', 'FERRO_FIBROUS_CLAN', 1],
    ['Ferro-Lamellor(Clan)', 'FERRO_LAMELLOR', 16],
    ['Heat-Dissipating(Clan)', 'HEAT_DISSIPATING', 24],
    ['Reactive(Clan)', 'REACTIVE', 2],
    ['Reflective(Clan)', 'REFLECTIVE', 3],
    ['Laser-Reflective', 'REFLECTIVE', 3],
    ['Clan Standard(Clan)', 'STANDARD', 0],
    ['IS Hardened(Inner Sphere)', 'HARDENED', 4],
    ['IS Heavy Industrial(Inner Sphere)', 'HEAVY_INDUSTRIAL', 15],
    ['Stealth(Inner Sphere)', 'STEALTH', 8],
  ])('reads %s as %s with code %i', (name, type, code) => {
    // EquipmentType.java:85-112.
    expect(armorType(name)).toBe(type);
    expect(armorCode(name)).toBe(code);
  });

  it.each([
    'Unobtanium',
    'Unknown Ferro Armor',
    'Unknown Clan Ferro',
    'Unknown Ferro-Fibrous Prototype(Inner Sphere)',
    'Unknown Hardened Armor',
    'Unknown Reactive Armor',
    'Unknown Reflective Armor',
    'Standard-but-misspelled',
    'Standard(Mixed)',
    'standard',
    'STANDARD',
    'Bogus',
    '',
  ])('rejects %j and names it', (name) => {
    expect(() => armorType(name)).toThrow(
      new SourceError(`UNSUPPORTED_ARMOR: '${name}'`),
    );
  });
});
