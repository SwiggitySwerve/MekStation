/**
 * Vehicle source facts: qualifiers, tech types, unit types and tech sides.
 */
import { createHash } from 'node:crypto';

import mixed from '../../__tests__/fixtures/blk_mixed_chassis.json';
import sources from '../../__tests__/fixtures/vehicle_source_qualifiers.json';
import { vehicle } from '../families/vehicle';
import { vehicleQualifiers } from '../families/vehicle-qualifiers';
import { writeJson } from '../json';
import { SourceError } from '../python-values';
import { validate } from '../schema';
import { blkFile, setBlock } from './helpers';
import { convertVehicle, vehicleText } from './vehicle-helpers';

const problems = (unit: object) => validate('unit', unit as never);
const convert = (blocks: Parameters<typeof vehicleText>[0]) =>
  convertVehicle(vehicleText(blocks));

/** The qualifiers of exactly these blocks, without the unset ones. */
function qualifiers(blocks: Readonly<Record<string, string>>) {
  const body = Object.entries(blocks).reduce(
    (text, [name, value]) => setBlock(text, name, value),
    '',
  );
  return JSON.parse(writeJson(vehicleQualifiers(blkFile(body).tags))) as object;
}

describe('Vehicle source qualifiers', () => {
  it.each(sources.fixtures)('keeps all of $source', (fixture) => {
    const { blk, sha256 } = fixture;
    expect(createHash('sha256').update(blk).digest('hex')).toBe(sha256);
    // The recorded units are older than hasNoControlSystems.
    const added = blk.includes('<hasNoControlSystems>')
      ? { hasNoControlSystems: true }
      : {};
    const unit = convertVehicle(blk);
    expect(unit).toMatchObject({ ...fixture.qualifiers, ...added });
    expect(unit).toStrictEqual({ ...fixture.unit, ...added });
    expect(problems(unit)).toStrictEqual([]);
  });

  it('writes the qualifiers in their order, behind the equipment', () => {
    const trailer = sources.fixtures.find(
      ({ qualifiers: facts }) => 'isTrailer' in facts,
    );
    if (!trailer) throw new Error('No trailer fixture');
    const unit = convertVehicle(
      `${trailer.blk}\n<omni>\nfalse\n</omni>\n<clan_engine>\nfalse\n</clan_engine>\n`,
    );
    expect(unit).toMatchObject({ isOmni: true, clanEngine: false });
    expect(Object.keys(unit).join(' ')).toBe(
      'id chassis model unitType techBase rulesLevel era year tonnage weightClass motionType movement engine armor equipment isOmni isTrailer hasNoControlSystems clanEngine armorTechRating transporters mulId role source fluff',
    );
  });

  it.each(['1', '0', 'false', ''])(
    'takes hasNoControlSystems from the block, whatever its %j',
    (value) => {
      for (const name of ['hasNoControlSystems', 'hasnocontrolsystems'])
        expect(qualifiers({ [name]: value })).toStrictEqual({
          hasNoControlSystems: true,
        });
    },
  );

  it('reads hasNoControlSystems only where a loader does', () => {
    expect(qualifiers({ trailer: '1' })).toStrictEqual({ isTrailer: true });
    for (const UnitType of [
      'Tank',
      'Naval',
      'Surface',
      'Hydrofoil',
      'LargeSupportTank',
      'SupportVTOL',
    ])
      expect(qualifiers({ UnitType, hasNoControlSystems: '1' })).toStrictEqual({
        hasNoControlSystems: true,
      });
    for (const UnitType of ['VTOL', 'SupportTank'])
      expect(qualifiers({ UnitType, hasNoControlSystems: '1' })).toStrictEqual(
        {},
      );
  });

  it.each([
    ['clan_engine', 'maybe'],
    ['fuel', 'nan'],
    ['fuel', 'inf'],
    ['fuel', 'ten'],
    ['structural_tech_rating', '2.5'],
    ['engine_tech_rating', '2.5'],
    ['armor_tech_rating', '2.5'],
    ['internal_type', 'x'],
  ])('rejects %s = %s', (name, value) => {
    expect(() => qualifiers({ [name]: value })).toThrow(SourceError);
  });

  it('writes ratings as whole numbers and tons as floats', () => {
    const body = vehicleText({
      structural_tech_rating: 2,
      engine_tech_rating: 4,
      armor_tech_rating: 3,
      internal_type: -1,
      fuel: 2,
      clan_engine: 'FALSE',
    });
    expect(writeJson(vehicleQualifiers(blkFile(body).tags))).toBe(
      '{"clanEngine": false, "fuel": 2.0, "structuralTechRating": 2, "engineTechRating": 4, "armorTechRating": 3, "internalType": -1}',
    );
  });
});

const TECH_TYPES: readonly (readonly [string, string, string])[] = [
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
  ...['IS', 'Clan'].flatMap((chassis) =>
    ['', ' Advanced', ' Experimental', ' Unofficial'].map(
      (suffix) =>
        [
          `Mixed (${chassis} Chassis)${suffix}`,
          'MIXED',
          (suffix.trim() || 'Standard').toUpperCase(),
        ] as const,
    ),
  ),
];

describe('Vehicle tech types', () => {
  it.each(TECH_TYPES)('reads %j', (type, techBase, rulesLevel) => {
    expect(convert({ type })).toMatchObject({ techBase, rulesLevel });
  });

  it('takes the old IS as introductory in 3025 only', () => {
    for (const [year, rulesLevel] of [
      [3024, 'STANDARD'],
      [3025, 'INTRODUCTORY'],
      [3026, 'STANDARD'],
    ] as const)
      expect(convert({ type: 'IS', year }).rulesLevel).toBe(rulesLevel);
  });

  it.each([
    'Level 4',
    'Clan Level 1',
    'Clan Level 6',
    'Mixed',
    'Inner Sphere',
    'clan level 3',
    'IS Level 2 extra',
    'nonsense',
    '',
  ])('rejects %j', (type) => {
    expect(() => convert({ type })).toThrow('BLK tech type');
  });
});

describe('Vehicle unit and engine types', () => {
  it.each([
    ['Tank', 'Tracked', 'Vehicle'],
    ['VTOL', 'VTOL', 'VTOL'],
    ['SupportTank', 'Tracked', 'Support Vehicle'],
    ['SupportVTOL', 'VTOL', 'Support Vehicle'],
  ])('converts a %s (%s) to a %s', (UnitType, motion_type, unitType) => {
    const unit = convert({ UnitType, motion_type, armor: '1\n1\n1\n1\n1' });
    expect(unit).toMatchObject({ unitType, motionType: motion_type });
    expect(problems(unit)).toStrictEqual([]);
  });

  it('takes VTOL from the unit type or from the movement', () => {
    const armor = '1\n1\n1\n1\n1';
    expect(
      convert({ UnitType: 'VTOL', motion_type: null, armor }),
    ).toMatchObject({ unitType: 'VTOL', motionType: 'VTOL' });
    expect(convert({ motion_type: 'VTOL' }).unitType).toBe('VTOL');
    expect(convert({ motion_type: 'Jump' })).toMatchObject({
      unitType: 'VTOL',
      motionType: 'VTOL',
    });
    expect(convert({ motion_type: 'Leg' }).motionType).toBe('Tracked');
  });

  it('accepts no engine and a steam engine', () => {
    for (const [engine_type, type] of [
      [8, 'NONE'],
      [10, 'STEAM'],
    ] as const) {
      const unit = convert({ UnitType: 'SupportTank', engine_type });
      expect(unit.engine.type).toBe(type);
      expect(problems(unit)).toStrictEqual([]);
    }
  });

  it('gives no unit for another unit type or without a name or a number', () => {
    const cases: Parameters<typeof vehicleText>[0][] = [
      { UnitType: 'ProtoMek' },
      { UnitType: 'DropShip' },
      { UnitType: null },
      { Name: null },
      { year: 'soon' },
      { tonnage: null },
    ];
    for (const blocks of cases)
      expect(
        vehicle.convert(blkFile(vehicleText(blocks)), () => {}),
      ).toBeUndefined();
  });
});

describe('Mixed vehicles', () => {
  const fixtures = mixed.filter(({ family }) => family === 'vehicles');
  // The armor side of the fixtures that state one.
  const ARMOR_SIDE: ReadonlySet<string> = new Set([
    'vehicles/3150/Bardiche Heavy Strike Tank C.blk',
    'vehicles/XTRs/Pirates/Anhur P-Stealth.blk',
  ]);

  it.each(fixtures)('adds only the tech sides to $path', (fixture) => {
    const body = fixture.body.replaceAll('\r\n', '\n');
    expect(createHash('sha256').update(body).digest('hex')).toBe(
      fixture.sha256,
    );
    const unit = vehicle.convert(blkFile(body), () => {});
    if (!unit) throw new Error('The converter gave no unit');
    expect(Object.keys(unit).at(-1)).toBe('componentTechBases');
    const { componentTechBases, clanEngine, ...rest } = unit;
    expect(componentTechBases).toStrictEqual({
      chassis: fixture.chassis,
      armor: ARMOR_SIDE.has(fixture.path) ? 'INNER_SPHERE' : undefined,
    });
    const untagged = !body.includes('<clan_engine>');
    if (untagged) expect(clanEngine).toBe(fixture.chassis === 'CLAN');
    const before = untagged ? rest : { ...rest, clanEngine };
    // The key order of the file, so the engine side goes back to its place.
    const ordered = Object.fromEntries(
      Object.keys(unit)
        .filter((key) => key in before)
        .map((key) => [key, unit[key]]),
    );
    expect(
      createHash('sha256')
        .update(writeJson(ordered, { indent: 2 }))
        .digest('hex'),
    ).toBe(fixture.previousOutputSha256);
  });

  it('gives an unstated engine the chassis side', () => {
    for (const UnitType of ['Tank', 'Naval'])
      for (const [chassis, clanEngine] of [
        ['Clan', true],
        ['IS', false],
      ] as const)
        expect(
          convert({ UnitType, type: `Mixed (${chassis} Chassis)` }),
        ).toMatchObject({ clanEngine });
    expect(convert({ type: 'Clan Level 3' })).not.toHaveProperty('clanEngine');
  });

  it('states the opposite armor side of a unit that is not Mixed', () => {
    const unit = convert({
      type: 'Clan Level 2',
      armor_type: 1,
      armor_tech_level: -1,
    });
    expect(unit.componentTechBases).toStrictEqual({ armor: 'INNER_SPHERE' });
    expect(Object.keys(unit).at(-1)).toBe('componentTechBases');
  });
});

describe('Vehicle quirks and fluff', () => {
  it('writes unit and mount quirks', () => {
    const unit = convert({
      quirks: 'easy_maintain',
      weaponQuirks: 'accurate:FR:0:Medium Laser',
    });
    expect(unit.quirks).toStrictEqual(['easy_maintain']);
    expect(unit.weaponQuirks).toStrictEqual({
      'FR:0:Medium Laser': ['accurate'],
    });
    expect(problems(unit)).toStrictEqual([]);
    const plain = convert({});
    expect(plain).not.toHaveProperty('quirks');
    expect(plain).not.toHaveProperty('weaponQuirks');
    expect(plain).not.toHaveProperty('fluff');
  });

  it('keeps system manufacturers, also without any other text', () => {
    expect(
      convert({ systemManufacturers: 'ENGINE: GM\nno maker' }).fluff,
    ).toStrictEqual({ systemManufacturer: { ENGINE: 'GM' } });
  });

  it('replaces the characters Windows refuses in a file name', () => {
    expect(vehicle.fileName('A/B "C": D?')).toBe('A-B -C-- D-');
  });
});

describe('Extra crew seats', () => {
  // BLKTankFile.java:135-137 reads the block; the support loaders do not.
  it('keeps extra_seats of a combat vehicle', () => {
    expect(qualifiers({ UnitType: 'Tank', extra_seats: '2' })).toStrictEqual({
      extraCrewSeats: 2,
    });
    expect(
      qualifiers({ UnitType: 'SupportTank', extra_seats: '2' }),
    ).toStrictEqual({});
    expect(convertVehicle(vehicleText({ extra_seats: 2 })).extraCrewSeats).toBe(
      2,
    );
  });
});
