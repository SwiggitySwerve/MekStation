/**
 * Armor layout, armor identity and weight class of vehicles. Port of
 * test_blk_vehicle_locations.py and test_blk_vehicle_weight_class.py, of the
 * patchwork cases of test_blk_vehicle_qualifiers.py, and of the vehicle cases
 * of test_blk_converter_fidelity.py and test_blk_unit_vocabulary.py.
 */
import { createHash } from 'node:crypto';

import armorCodes from '@/types/formats/blk-armor-codes.json';
import supportSizeClass from '@/utils/construction/vehicle/supportSizeClass.json';

import sources from '../../__tests__/fixtures/vehicle_source_qualifiers.json';
import { validate } from '../schema';
import { armorValues, convertVehicle, vehicleText } from './vehicle-helpers';

type Blocks = Parameters<typeof vehicleText>[0];

const convert = (blocks: Blocks) => convertVehicle(vehicleText(blocks));
const problems = (unit: object) => validate('unit', unit as never);

const STANDARD = ['FRONT', 'RIGHT', 'LEFT', 'REAR', 'TURRET', 'TURRET_2'];
const SIX_SIDE = [
  'FRONT',
  'FRONT_RIGHT',
  'FRONT_LEFT',
  'REAR_RIGHT',
  'REAR_LEFT',
  'REAR',
  'TURRET',
  'TURRET_2',
];

function locations(UnitType: string, blocks: Blocks, count: number) {
  return Object.entries(
    convert({ UnitType, armor: armorValues(count), ...blocks }).armor
      .byLocation,
  );
}

const numbered = (keys: readonly string[]) =>
  keys.map((key, index) => [key, index + 1]);

describe('Vehicle armor layout', () => {
  it.each(
    sources.locationFixtures.filter(
      ({ family }) => family !== 'FixedWingSupport',
    ),
  )('matches Java for $source', ({ blk, sha256, armor }) => {
    expect(createHash('sha256').update(blk).digest('hex')).toBe(sha256);
    const unit = convertVehicle(blk);
    expect(unit.armor.byLocation).toStrictEqual(armor);
    expect(problems(unit)).toStrictEqual([]);
  });

  it.each([
    ['Hover', 50],
    ['Wheeled', 80],
    ['WiGE', 80],
    ['Glider', 80],
    ['Tracked', 100],
    ['Naval', 300],
    ['Submarine', 300],
  ])('gives a %s tank above %i tons six sides', (motion_type, limit) => {
    for (const type of ['Tank', 'Naval']) {
      expect(locations(type, { motion_type, tonnage: limit }, 6)).toStrictEqual(
        numbered(STANDARD),
      );
      expect(
        locations(type, { motion_type, tonnage: limit + 0.1 }, 8),
      ).toStrictEqual(numbered(SIX_SIDE));
    }
  });

  it('decides support layouts by unit type and a Hydrofoil like a Tank', () => {
    expect(locations('SupportTank', { tonnage: 150 }, 6)).toStrictEqual(
      numbered(STANDARD),
    );
    expect(
      locations('LargeSupportTank', { motion_type: 'Hover', tonnage: 40 }, 8),
    ).toStrictEqual(numbered(SIX_SIDE));
    for (const count of [4, 5])
      expect(
        locations(
          'Hydrofoil',
          { motion_type: 'Hydrofoil', tonnage: 50 },
          count,
        ),
      ).toStrictEqual(numbered(STANDARD.slice(0, count)));
  });

  it.each([
    ['Tank', 'Tracked', 50, 4, 6],
    ['Tank', 'Hover', 51, 6, 8],
    ['LargeSupportTank', 'Tracked', 200, 6, 8],
    ['VTOL', 'VTOL', 20, 5, 6],
    ['SupportTank', 'Tracked', 150, 4, 6],
    ['SupportVTOL', 'VTOL', 20, 5, 6],
  ])(
    'refuses the array lengths a %s loader refuses (%s, %i t)',
    (UnitType, motion_type, tonnage, minimum, maximum) => {
      for (let count = 0; count < 10; count += 1) {
        const run = () => locations(UnitType, { motion_type, tonnage }, count);
        if (count >= minimum && count <= maximum)
          expect(run()).toHaveLength(count);
        else
          expect(run).toThrow(
            `unit.blk: Incorrect armor array length for ${UnitType}: ${count} (expected ${minimum}..${maximum})`,
          );
      }
    },
  );

  it('refuses a unit type that has no layout', () => {
    expect(() => convert({ UnitType: 'Hover' })).toThrow(
      'unit.blk: Unsupported BLK vehicle armor layout: Hover',
    );
  });

  it('names equipment locations like the armor locations', () => {
    const blocks = {
      FRONT_RIGHT: 'Front Right',
      FRONT_LEFT: 'Front Left',
      REAR_RIGHT: 'Rear Right',
      REAR_LEFT: 'Rear Left',
      TURRET: 'Rear Turret',
      TURRET_2: 'Front Turret',
      ROTOR: 'Rotor',
    };
    const unit = convert({
      tonnage: 150,
      armor: armorValues(8),
      ...Object.fromEntries(
        Object.values(blocks).map((name) => [
          `${name} Equipment`,
          `${name} fixture`,
        ]),
      ),
    });
    expect(
      Object.fromEntries(
        unit.equipment.map(({ location, name }) => [location, name]),
      ),
    ).toStrictEqual(
      Object.fromEntries(
        Object.entries(blocks).map(([key, name]) => [key, `${name} fixture`]),
      ),
    );
  });
});

const PATCHWORK = { Front: 3, Right: 4, Left: 0, Rear: 16, Turret: 26 };

function patchwork(missing?: string): Blocks {
  return {
    armor_type: 7,
    ...Object.fromEntries(
      Object.entries(PATCHWORK)
        .filter(([location]) => location !== missing)
        .map(([location, code]) => [`${location}_armor_type`, code]),
    ),
    armor: armorValues(5),
  };
}

describe('Vehicle armor identity', () => {
  it.each(Object.entries(armorCodes))('reads code %s as %s', (code, name) => {
    const unit = convert(code === '7' ? patchwork() : { armor_type: code });
    expect(unit.armor.type).toBe(name);
    expect(problems(unit)).toStrictEqual([]);
  });

  it('rejects codes that are unknown or no whole number', () => {
    for (const code of ['-1', '52', '999', '22.5', 'nan', 'inf', 'junk', ''])
      expect(() => convert({ armor_type: code })).toThrow('armor_type');
  });

  it('takes the type of every location of patchwork armor', () => {
    const unit = convert(patchwork());
    expect(unit.armor.typeByLocation).toStrictEqual({
      FRONT: 3,
      RIGHT: 4,
      LEFT: 0,
      REAR: 16,
      TURRET: 26,
    });
    expect(unit.armor.barRatingByLocation).toBeUndefined();
    expect(problems(unit)).toStrictEqual([]);
  });

  it.each(Object.keys(PATCHWORK))(
    'refuses patchwork armor without a %s type',
    (location) => {
      expect(() => convert(patchwork(location))).toThrow(
        `Missing patchwork armor type for ${location}: <${location}_armor_type>`,
      );
    },
  );

  it('rates patchwork armor of a support vehicle', () => {
    const unit = convert({
      ...patchwork(),
      UnitType: 'SupportTank',
      Front_barrating: 6,
    });
    expect(unit.armor.typeByLocation).toMatchObject({ FRONT: 47, TURRET: 26 });
    expect(unit.armor.barRatingByLocation).toMatchObject({
      FRONT: 6,
      RIGHT: 10,
    });
    expect(problems(unit)).toStrictEqual([]);
    expect(() =>
      convert({
        ...patchwork(),
        UnitType: 'SupportTank',
        Front_barrating: 11,
      }),
    ).toThrow('Invalid patchwork BAR: 11');
  });

  it('names two turrets rear and front', () => {
    const { armor } = convert({
      ...patchwork('Turret'),
      armor: armorValues(6),
      'Rear Turret_armor_type': 1,
      'Front Turret_armor_type': 2,
    });
    expect(armor.typeByLocation).toMatchObject({ TURRET: 1, TURRET_2: 2 });
  });
});

describe('BAR armor', () => {
  const bar = (UnitType: string, blocks: Blocks) =>
    convert({ UnitType, ...blocks }).armor;

  it.each([2, 3, 4, 5, 6, 7, 8, 9, 10])(
    'takes rating %i with its armor code',
    (rating) => {
      expect(
        bar('SupportTank', { armor_type: 41 + rating, barrating: rating }),
      ).toMatchObject({ type: 'BAR', barRating: rating });
    },
  );

  it('takes the rating from barrating and the material from the code', () => {
    expect(bar('SupportTank', { armor_type: 43, barrating: 7 })).toMatchObject({
      type: 'BAR',
      barRating: 7,
      barMaterialRating: 2,
    });
  });

  it.each([null, '0', '-1'])('has no rating with barrating %s', (barrating) => {
    const armor = bar('SupportTank', { armor_type: 47, barrating });
    expect(armor).toMatchObject({ type: 'BAR', barMaterialRating: 6 });
    expect(armor.barRating).toBeUndefined();
  });

  it('is rated only by the support loaders', () => {
    expect(
      bar('Tank', { armor_type: 47, barrating: 6 }).barRating,
    ).toBeUndefined();
    expect(
      bar('LargeSupportTank', {
        armor_type: 47,
        barrating: 6,
        armor: armorValues(6),
      }).barRating,
    ).toBe(6);
    expect(bar('Tank', { armor_type: 1 })).toStrictEqual({
      type: 'FERRO_FIBROUS',
      byLocation: { FRONT: 10, RIGHT: 10, LEFT: 10, REAR: 10 },
    });
  });
});

describe('Vehicle weight class', () => {
  it.each([
    [39, 'LIGHT'],
    [40, 'MEDIUM'],
    [59, 'MEDIUM'],
    [60, 'HEAVY'],
    [79, 'HEAVY'],
    [80, 'ASSAULT'],
    [100, 'ASSAULT'],
    [100.5, 'SUPERHEAVY'],
  ])('puts %s tons in the %s tank band', (tonnage, expected) => {
    const count = tonnage > 100 ? 6 : 4;
    const armor = armorValues(count);
    expect(convert({ tonnage, armor }).weightClass).toBe(expected);
    expect(
      convert({ UnitType: 'VTOL', tonnage, armor: armorValues(5) }).weightClass,
    ).toBe(expected);
  });

  it('calls a superheavy hover tank of 90 tons assault', () => {
    const unit = convert({
      tonnage: 90,
      motion_type: 'Hover',
      armor: armorValues(6),
    });
    expect(unit.armor.byLocation).toHaveProperty('FRONT_RIGHT');
    expect(unit.weightClass).toBe('ASSAULT');
  });

  const support = (tonnage: number, motion_type: string) =>
    convert({ UnitType: 'SupportTank', tonnage, motion_type }).weightClass;

  it('calls a support vehicle under 5 tons small', () => {
    expect(support(4.999, 'Wheeled')).toBe('SMALL_SUPPORT');
    expect(support(5, 'Wheeled')).toBe('MEDIUM_SUPPORT');
  });

  it.each(Object.entries(supportSizeClass.mediumMaxTons))(
    'puts the medium ceiling of %s at %i tons',
    (motion, ceiling) => {
      expect(support(ceiling, motion)).toBe('MEDIUM_SUPPORT');
      expect(support(ceiling + 0.5, motion)).toBe('LARGE_SUPPORT');
    },
  );

  it('does not guess the class of an unknown support movement', () => {
    for (const tonnage of [4, 10])
      expect(() => support(tonnage, 'Airship')).toThrow(
        "support vehicle motion_type 'Airship' has no pinned size table",
      );
  });
});
