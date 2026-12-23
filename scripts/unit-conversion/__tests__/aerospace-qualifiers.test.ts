/**
 * Facts an aircraft file states itself. Port of test_blk_aerospace_qualifiers.py
 * and _support_and_vstol.py, and of the BAR cases of
 * test_blk_unit_vocabulary.py.
 */
import { createHash } from 'node:crypto';

import fixtures from '../../__tests__/fixtures/aerospace_source_qualifiers.json';
import { aerospaceArmor } from '../families/aerospace/armor';
import { aerospaceQualifiers } from '../families/aerospace/qualifiers';
import { Float } from '../json';
import { SourceError } from '../python-values';
import { validate } from '../schema';
import { aircraft, convert, written } from './aerospace-helpers';

function tags(values: Readonly<Record<string, string>>) {
  return new Map(Object.entries(values));
}

function qualifiers(values: Readonly<Record<string, string>>) {
  return written(aerospaceQualifiers(tags(values)));
}

function armor(values: Readonly<Record<string, string>>, reads?: boolean) {
  return written(aerospaceArmor(tags(values), reads));
}

const SUPPORT = 'FixedWingSupport';

describe('pinned sources', () => {
  it.each(fixtures.fixtures)('converts $source', (fixture) => {
    const hash = createHash('sha256').update(fixture.blk).digest('hex');
    expect(hash).toBe(fixture.sha256);
    // The recorded units are older: they lack the support tech ratings of the
    // Boomerang and the armor side of the Bus.
    const added = {
      ...(fixture.source.endsWith('Boomerang Spotter Plane.blk')
        ? {
            structuralTechRating: 3,
            engineTechRating: 3,
            armorTechRating: 3,
          }
        : {}),
      ...(fixture.source.endsWith('Bus S-7AC.blk')
        ? { componentTechBases: { armor: 'INNER_SPHERE' } }
        : {}),
    };
    const unit = convert(fixture.blk);
    expect(written(unit)).toStrictEqual({ ...fixture.unit, ...added });
    expect(written(unit)).toMatchObject(fixture.qualifiers);
    expect(validate('unit', unit)).toStrictEqual([]);
  });
});

describe('stated facts', () => {
  it('keeps zero, false and empty apart from absent', () => {
    expect(qualifiers({})).toStrictEqual({});
    expect(
      qualifiers({
        omni: 'false',
        omnipodheatsinks: '0',
        clan_engine: 'false',
        transporters: '',
      }),
    ).toStrictEqual({
      isOmni: true,
      clanEngine: false,
      transporters: [],
      omniPodHeatSinks: 0,
    });
    expect(
      qualifiers({ transporters: 'troopspace:2.0\n\n   \ncargobay:10.0:1' }),
    ).toStrictEqual({
      transporters: ['troopspace:2.0', 'cargobay:10.0:1'],
    });
  });

  it.each(['Clan Level 2', 'IS Level 2', 'Mixed (Clan Chassis) Experimental'])(
    'keeps the source tech type %s',
    (type) => {
      expect(qualifiers({ type })).toStrictEqual({ sourceTechType: type });
    },
  );

  it('keeps the support tech ratings and fire control weight', () => {
    const result = aerospaceQualifiers(
      tags({
        UnitType: SUPPORT,
        Structural_Tech_Rating: '0',
        ENGINE_TECH_RATING: '5',
        armor_tech_rating: '2',
        basechassisfireconweight: '0',
      }),
    );
    expect(result).toMatchObject({
      structuralTechRating: 0,
      engineTechRating: 5,
      armorTechRating: 2,
      baseChassisFireConWeight: new Float(0),
    });
    expect(qualifiers({ UnitType: SUPPORT })).toStrictEqual({});
    expect(
      qualifiers({ UnitType: SUPPORT, structural_tech_rating: '3' }),
    ).toStrictEqual({ structuralTechRating: 3 });
  });

  it.each([
    ['structural_tech_rating', '-1'],
    ['structural_tech_rating', '6'],
    ['structural_tech_rating', '2.5'],
    ['structural_tech_rating', ''],
    ['engine_tech_rating', '6'],
    ['armor_tech_rating', 'inf'],
    ['baseChassisFireConWeight', '-0.5'],
    ['baseChassisFireConWeight', 'nan'],
    ['baseChassisFireConWeight', 'heavy'],
  ])('rejects the support value %s = %j', (name, value) => {
    expect(() => qualifiers({ UnitType: SUPPORT, [name]: value })).toThrow(
      SourceError,
    );
  });

  it.each(['Aero', 'AeroSpaceFighter', 'ConvFighter', 'SmallCraft'])(
    'reads no support rating of %s',
    (UnitType) => {
      expect(
        qualifiers({
          UnitType,
          structural_tech_rating: '3',
          armor_tech_rating: '0',
          baseChassisFireConWeight: '5.5',
        }),
      ).toStrictEqual({});
    },
  );

  it('reads VSTOL from the block of a conventional fighter only', () => {
    for (const [name, value] of [
      ['vstol', '0'],
      ['vstol', 'false'],
      ['vstol', ''],
      ['VSTOL', '1'],
    ] as const)
      expect(
        qualifiers({ UnitType: 'ConvFighter', [name]: value }),
      ).toStrictEqual({ vstol: true });
    for (const UnitType of ['Aero', 'AeroSpaceFighter', SUPPORT, 'SmallCraft'])
      expect(qualifiers({ UnitType, vstol: '1' })).toStrictEqual({});
    expect(convert(aircraft('ConvFighter')).vstol).toBeUndefined();
  });
});

describe('BAR armor', () => {
  it.each([43, 44, 45, 46, 47, 48, 49, 50, 51])(
    'takes the rating of code %d from barrating alone',
    (code) => {
      const armor_type = String(code);
      const material = code - 41;
      expect(armor({ armor_type, barrating: '4' })).toStrictEqual({
        type: 'BAR',
        barRating: 4,
        ...(material === 4 ? {} : { barMaterialRating: material }),
      });
      expect(armor({ armor_type })).toStrictEqual({
        type: 'BAR',
        barMaterialRating: material,
      });
    },
  );

  it('reads no rating that is not positive, and none for a fighter', () => {
    for (const barrating of ['-1', '0'])
      expect(armor({ armor_type: '47', barrating })).toStrictEqual({
        type: 'BAR',
        barMaterialRating: 6,
      });
    expect(armor({ armor_type: '47', barrating: '7' }, false)).toStrictEqual({
      type: 'BAR',
    });
    const changes = { armor_type: '47', barrating: '6' };
    expect(
      written(convert(aircraft('AeroSpaceFighter', changes)).armor ?? null),
    ).not.toHaveProperty('barRating');
    expect(
      written(convert(aircraft(SUPPORT, changes)).armor ?? null),
    ).toHaveProperty('barRating', 6);
  });
});

describe('Small Craft fields', () => {
  it('adds up the cargo bays and reads the crew', () => {
    const unit = convert(
      aircraft('SmallCraft', {
        transporters:
          'cargobay:10.125:1\ncargobay:2.5\ncargobay:bad:1\ntroopspace:4',
        crew: '5',
        passengers: '3',
        escape_pods: '2',
        lifeboats: '1',
      }),
    );
    expect(unit).toMatchObject({
      crew: 5,
      passengers: 3,
      cargoCapacity: new Float(12.62),
      escapePods: 2,
      lifeBoats: 1,
    });
  });

  it.each(['inf', 'nan', '1e300', '0.0001'])(
    'rejects only the unit with a cargo bay of %s tons',
    (tons) => {
      const body = aircraft('SmallCraft', { transporters: `cargobay:${tons}` });
      expect(() => convert(body)).toThrow(SourceError);
    },
  );
});
