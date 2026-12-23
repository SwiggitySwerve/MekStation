/**
 * Capital ship source facts. Port of test_blk_capital_converter.py,
 * test_blk_capital_extended.py, test_blk_capital_mixed_tech.py and the capital
 * case of test_weapon_quirk_conversion.py.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import sources from '../../__tests__/fixtures/capital-sources.json';
import { buildIndex } from '../catalog';
import { capital, capitalFamily } from '../families/capital';
import { parseJson, writeJson } from '../json';
import { SourceError } from '../python-values';
import { validate } from '../schema';
import { blkFile, setBlock, withFiles } from './helpers';

const REPO = path.resolve(__dirname, '../../..');

const UNION = [
  ['UnitType', 'Dropship'],
  ['Name', 'Union'],
  ['Model', '(3070)'],
  ['mul id:', '5512'],
  ['year', '3070'],
  ['originalBuildYear', '3055'],
  ['type', 'IS Level 2'],
  ['role', 'None'],
  ['motion_type', 'Spheroid'],
  ['tonnage', '3600.0'],
  [
    'transporters',
    'mekbay:4.0:2:-1::-1:0\nasfbay:2.0:2:3::-1:0\ncargobay:75.0:1:6::-1:0',
  ],
  ['SafeThrust', '3'],
  ['structural_integrity', '11'],
  ['heatsinks', '80'],
  ['sink_type', '1'],
  ['fuel', '6450'],
  ['engine_type', '1'],
  ['armor_type', '41'],
  ['armor', '180\n170\n160\n120'],
  ['crew', '42'],
  ['officers', '7'],
  ['gunners', '18'],
  ['passengers', '10'],
  ['battlearmor', '12'],
  ['marines', '8'],
  ['otherpassenger', '2'],
  ['life_boat', '2'],
  ['escape_pod', '4'],
  ['designtype', '1'],
  ['Nose Equipment', '(B) ISERPPC\n(B) ISGaussRifle\nIS Gauss Ammo:24'],
  ['Left Side Equipment', '(R) (B) ISERLargeLaser'],
  ['Right Side Equipment', 'ISArtemisIV'],
  ['Aft Equipment', 'ISAntiMissileSystem'],
  ['Hull Equipment', 'ISCASE'],
]
  .map(([name, value]) => `<${name}>\n${value}\n</${name}>\n`)
  .join('');

const { comitatus, liberty, aegis, aquilla, crucible } = sources;

/** The body with the given blocks set, or removed for `null`. */
function edit(body: string, blocks: Record<string, string | null>): string {
  return Object.entries(blocks).reduce(
    (text, [name, value]) => setBlock(text, name, value),
    body,
  );
}

function convert(body: string, warn: (message: string) => void = () => {}) {
  const unit = capital.convert(blkFile(body), warn);
  if (!unit) throw new Error('The converter gave no unit');
  return unit;
}

function expectRejected(body: string, message: RegExp = /./): void {
  expect(() => convert(body)).toThrow(SourceError);
  expect(() => convert(body)).toThrow(message);
}

describe('DropShip conversion', () => {
  it('keeps every source fact of a Union', () => {
    const unit = convert(UNION);
    expect(validate('unit', unit)).toStrictEqual([]);
    expect(unit).toMatchObject({
      id: 'union-3070',
      chassis: 'Union',
      model: '(3070)',
      unitType: 'DropShip',
      subType: 'DropShip',
      tonnage: 3600,
      year: 3070,
      originalBuildYear: 3055,
      mulId: 5512,
      motionType: 'SPHEROID',
      movement: { safeThrust: 3, maxThrust: 5 },
      structuralIntegrity: 11,
      fuel: 6450,
      heatSinks: { type: 'DOUBLE', count: 80 },
      designType: 'MILITARY',
      crew: 42,
      officers: 7,
      gunners: 18,
      passengers: 10,
      battleArmor: 12,
      marines: 8,
      otherPassengers: 2,
      escapePods: 4,
      lifeBoats: 2,
      transporters: [
        'mekbay:4.0:2:-1::-1:0',
        'asfbay:2.0:2:3::-1:0',
        'cargobay:75.0:1:6::-1:0',
      ],
      // BLKDropshipFile.java:196-199: armor index 1 is the right side.
      armor: {
        byArc: { NOSE: 180, RIGHT_SIDE: 170, LEFT_SIDE: 160, AFT: 120 },
      },
      // BLKDropshipFile never reads engine_type.
      engine: { type: 'ICE' },
    });
  });

  it('keeps every mount with its location and source name', () => {
    const equipment = convert(UNION).equipment;
    expect(
      (equipment as { location: string; name: string }[]).map((item) => [
        item.location,
        item.name,
      ]),
    ).toStrictEqual([
      ['NOSE', '(B) ISERPPC'],
      ['NOSE', '(B) ISGaussRifle'],
      ['NOSE', 'IS Gauss Ammo:24'],
      ['LEFT_SIDE', '(R) (B) ISERLargeLaser'],
      ['RIGHT_SIDE', 'ISArtemisIV'],
      ['AFT', 'ISAntiMissileSystem'],
      ['HULL', 'ISCASE'],
    ]);
  });

  it.each([
    'IS Level 2',
    'Clan Level 2',
    'Mixed (Clan Chassis) Advanced',
    'Mixed (IS Chassis) Advanced',
  ])('takes the sink type from sink_type alone for %s', (type) => {
    for (const [code, sink] of [
      ['0', 'SINGLE'],
      ['1', 'DOUBLE'],
    ] as const)
      expect(
        convert(edit(UNION, { type, sink_type: code })).heatSinks,
      ).toStrictEqual({ type: sink, count: 80 });
  });

  it.each([
    ['41', 'AEROSPACE'],
    ['0', 'AEROSPACE'],
    ['19', 'FERRO_ALUMINUM'],
    ['20', 'HEAVY_FERRO_ALUMINUM'],
    ['40', 'PRIMITIVE_AERO'],
  ])('reads the armor code %s as %s', (code, type) => {
    const unit = convert(edit(UNION, { armor_type: code }));
    expect(unit.armor).toMatchObject({ type });
    expect(validate('unit', unit)).toStrictEqual([]);
  });

  it('reads a heavy ferro-aluminum aerodyne with civilian design', () => {
    const unit = convert(
      edit(UNION, {
        armor_type: '20',
        motion_type: 'Aerodyne',
        type: 'IS Level 3',
        SafeThrust: '9',
        designtype: '0',
      }),
    );
    expect(unit).toMatchObject({
      motionType: 'AERODYNE',
      rulesLevel: 'ADVANCED',
      designType: 'CIVILIAN',
      movement: { safeThrust: 9, maxThrust: 14 },
    });
    expect(validate('unit', unit)).toStrictEqual([]);
  });

  it('defaults the collar type to standard', () => {
    // Dropship.java:134.
    expect(convert(UNION).collarType).toBe(0);
    expect(convert(edit(UNION, { collartype: '2' })).collarType).toBe(2);
  });

  it('accepts a tonnage far above the BattleMech limit', () => {
    const unit = convert(edit(UNION, { tonnage: '100000.0' }));
    expect(unit.tonnage).toBe(100000);
    expect(validate('unit', unit)).toStrictEqual([]);
  });

  it.each(['Name', 'year', 'tonnage', 'type'])(
    'rejects a source without <%s>',
    (name) => {
      expectRejected(edit(UNION, { [name]: null }), new RegExp(name));
    },
  );

  it.each(['Unknown', 'Mixed', 'IS Level 99', 'Clan Level 1'])(
    'rejects the technology %s',
    (type) => {
      expectRejected(edit(UNION, { type }), /tech/);
    },
  );

  it.each([
    'IS',
    'Clan',
    ...[1, 2, 3, 4, 5].map((level) => `IS Level ${level}`),
    ...[2, 3, 4, 5].map((level) => `Clan Level ${level}`),
  ])('accepts the technology %s', (type) => {
    expect(convert(edit(UNION, { type })).unitType).toBe('DropShip');
  });

  it.each([
    ['Spheroid', 'SPHEROID'],
    ['spheroid', 'SPHEROID'],
    ['SPHEROID', 'SPHEROID'],
    ['Aerodyne', 'AERODYNE'],
    ['unknown', 'AERODYNE'],
  ])('reads the motion %s as %s', (motion, motionType) => {
    expect(convert(edit(UNION, { motion_type: motion })).motionType).toBe(
      motionType,
    );
  });

  it('needs a thrust value but accepts zero', () => {
    expect(convert(edit(UNION, { SafeThrust: '0' })).movement).toStrictEqual({
      safeThrust: 0,
      maxThrust: 0,
    });
    expectRejected(edit(UNION, { SafeThrust: null }), /SafeThrust/);
  });

  it.each([
    'crew',
    'life_boat',
    'escape_pod',
    'structural_integrity',
    'fuel',
    'heatsinks',
    'sink_type',
    'motion_type',
  ])('rejects a source without <%s>', (name) => {
    expectRejected(edit(UNION, { [name]: null }), new RegExp(name));
  });

  it.each(['180\n170\n160', '180\n170\n160\n120\n100'])(
    'rejects the armor %j',
    (armor) => {
      expectRejected(edit(UNION, { armor }), /armor values/);
    },
  );

  it('skips other unit types', () => {
    const body = edit(UNION, { UnitType: 'SmallCraft' });
    expect(capital.convert(blkFile(body), () => {})).toBeUndefined();
  });

  it('reports a source without a unit type and an ignored engine code', () => {
    const warnings: string[] = [];
    capital.convert(blkFile(edit(UNION, { UnitType: null })), (text) =>
      warnings.push(text),
    );
    convert(UNION, (text) => warnings.push(text));
    expect(warnings).toStrictEqual([
      'Skipping unit.blk: missing UnitType tag',
      "unit.blk: ignored raw engine_type='1'; upstream capital ICE placeholder",
    ]);
  });

  it.each(['Name', 'year', 'tonnage', 'type'])(
    'reports a batch with one source without <%s>',
    (tag) => {
      const files = Object.fromEntries(
        ['Union', 'Leopard', 'Overlord', 'Behemoth'].map((name) => [
          `dropships/${name}.blk`,
          edit(UNION, { Name: name }),
        ]),
      );
      files['dropships/damaged.blk'] = edit(UNION, { [tag]: null });
      for (const folder of ['jumpships', 'warship', 'spacestation'])
        files[`${folder}/.keep`] = '';
      withFiles(files, (mekfiles) => {
        const { errors } = capitalFamily.buildCatalog({
          mekfiles,
          output: 'out',
          generatedAt: '2026-12-22T00:00:00',
          warn: () => {},
        });
        expect(errors).toContainEqual(expect.stringContaining('damaged.blk'));
      });
    },
  );
});

describe('the larger capital classes', () => {
  it.each([
    ['comitatus', 'JumpShip', comitatus],
    ['liberty', 'JumpShip', liberty],
    ['aegis', 'WarShip', aegis],
    ['aquilla', 'WarShip', aquilla],
    ['crucible', 'Space Station', crucible],
  ])('converts %s as a %s', (_name, unitType, { content }) => {
    const unit = convert(content);
    expect(unit.unitType).toBe(unitType);
    expect(validate('unit', unit)).toStrictEqual([]);
  });

  it.each([comitatus, aegis, crucible])(
    'reads six armor values in Java location order ($source)',
    ({ content }) => {
      const unit = convert(
        edit(content, { armor: '101\n202\n303\n404\n505\n606' }),
      );
      expect(unit.armor).toMatchObject({
        byArc: {
          NOSE: 101,
          FRONT_LEFT_SIDE: 202,
          FRONT_RIGHT_SIDE: 303,
          AFT: 404,
          AFT_LEFT_SIDE: 505,
          AFT_RIGHT_SIDE: 606,
        },
      });
    },
  );

  it('keeps broadsides as equipment locations and not as armor', () => {
    const unit = convert(aegis.content);
    const locations = (unit.equipment as { location: string }[]).map(
      (item) => item.location,
    );
    expect(locations).toContain('LEFT_BROADSIDE');
    expect(locations).toContain('RIGHT_BROADSIDE');
    expect(Object.keys((unit.armor as { byArc: object }).byArc)).not.toContain(
      'LEFT_BROADSIDE',
    );
    expect(unit.engine).toStrictEqual({ type: 'ICE' });
  });

  it.each([comitatus, crucible])(
    'ignores thrust and motion of a station keeper ($source)',
    ({ content }) => {
      const tagged = convert(
        edit(content, { SafeThrust: '7', motion_type: 'Spheroid' }),
      );
      expect(tagged.movement).toStrictEqual({ safeThrust: 0, maxThrust: 0 });
      expect(tagged.motionType).toBe('AERODYNE');
      const bare = convert(
        edit(content, { SafeThrust: null, motion_type: null }),
      );
      expect(bare.movement).toMatchObject({ safeThrust: 0 });
    },
  );

  it('needs the thrust of a WarShip and rounds it up', () => {
    expect(
      convert(edit(aegis.content, { SafeThrust: '3' })).movement,
    ).toStrictEqual({ safeThrust: 3, maxThrust: 5 });
    expectRejected(edit(aegis.content, { SafeThrust: null }), /SafeThrust/);
  });

  it.each([comitatus, aegis, crucible])(
    'rejects missing blocks and unknown armor ($source)',
    ({ content }) => {
      for (const name of [
        'Name',
        'year',
        'type',
        'tonnage',
        'crew',
        'passengers',
        'life_boat',
        'escape_pod',
        'structural_integrity',
        'heatsinks',
        'sink_type',
        'fuel',
        'armor',
      ])
        expectRejected(edit(content, { [name]: null }));
      expectRejected(edit(content, { armor_type: '99' }));
    },
  );

  it.each([
    [comitatus, 'CIVILIAN'],
    [crucible, 'CIVILIAN'],
    [aegis, 'MILITARY'],
  ])('defaults the design type as its loader does', ({ content }, design) => {
    expect(convert(edit(content, { designtype: null })).designType).toBe(
      design,
    );
  });

  it('rejects a design type outside the two', () => {
    expectRejected(
      edit(UNION, { designtype: '2' }),
      /unsupported designtype 2/,
    );
  });

  it.each([
    ['11', 'FERRO_CARBIDE'],
    ['12', 'LAMELLOR_FERRO_CARBIDE'],
    ['13', 'IMPROVED_FERRO_ALUMINUM'],
  ])('reads the capital armor code %s', (code, type) => {
    const unit = convert(edit(aegis.content, { armor_type: code }));
    expect(unit.armor).toMatchObject({ type });
    expect(validate('unit', unit)).toStrictEqual([]);
  });

  it.each(['11.5', '99', 'unknown', 'nan', 'inf'])(
    'rejects the armor code %s',
    (code) => {
      expectRejected(edit(aegis.content, { armor_type: code }), /armor_type/);
    },
  );

  it('reads core, sail, battery, decks and crew', () => {
    expect(convert(aquilla.content)).toMatchObject({
      driveCoreType: 4,
      jumpRange: 15,
      hasSail: false,
    });
    const silent = { kf_core: null, jump_range: null, sail: null };
    for (const [body, driveCoreType, hasSail] of [
      [comitatus.content, 0, true],
      [aegis.content, 1, true],
      [crucible.content, 3, false],
    ] as const)
      expect(convert(edit(body, silent))).toMatchObject({
        driveCoreType,
        jumpRange: 30,
        hasSail,
      });
    expect(convert(liberty.content)).toMatchObject({
      gravDecks: [45],
      dockingCollars: 4,
      crew: 55,
      passengers: 22,
    });
    // The battery block counts by its presence, as in Java.
    expect(
      convert(
        edit(comitatus.content, { 'lithium-fusion': '0', other_crew: '7' }),
      ),
    ).toMatchObject({ hasLFBattery: true, otherCrew: 7 });
  });

  it('adds legacy decks first and reads the location aliases', () => {
    const unit = convert(
      edit(aegis.content, {
        grav_decks: '99\n251',
        grav_deck: '1',
        grav_deck_large: '1',
        grav_deck_huge: '1',
        'Front Right Side Equipment': 'ISMediumLaser',
        'Right Broadside Equipment': 'ISLargeLaser',
      }),
    );
    expect(unit.gravDecks).toStrictEqual([50, 175, 375, 99, 251]);
    expect(unit.equipment).toContainEqual({
      id: 'ismediumlaser',
      name: 'ISMediumLaser',
      location: 'FRONT_RIGHT_SIDE',
    });
    expect(unit.equipment).toContainEqual({
      id: 'islargelaser',
      name: 'ISLargeLaser',
      location: 'RIGHT_BROADSIDE',
    });
    expectRejected(
      edit(aegis.content, { grav_decks: '99\n\n251' }),
      /invalid literal/,
    );
  });

  it('writes unit and mount quirks', () => {
    // BLKFile.java:218-230.
    const unit = convert(
      edit(comitatus.content, {
        quirks: 'easy_maintain',
        weaponQuirks: 'accurate:NOS:0:Medium Laser',
      }),
    );
    expect(unit.quirks).toStrictEqual(['easy_maintain']);
    expect(unit.weaponQuirks).toStrictEqual(
      new Map([['NOS:0:Medium Laser', ['accurate']]]),
    );
    expect(validate('unit', unit)).toStrictEqual([]);
  });
});

describe('capital technology', () => {
  const bodies = [
    ['DropShip', UNION],
    ['JumpShip', comitatus.content],
    ['WarShip', aegis.content],
    ['Space Station', crucible.content],
  ] as const;
  const headers = (['IS', 'Clan'] as const).flatMap((chassis) =>
    ['', ' Advanced', ' Experimental', ' Unofficial'].map(
      (suffix) =>
        [
          `Mixed (${chassis} Chassis)${suffix}`,
          chassis === 'IS' ? 'INNER_SPHERE' : 'CLAN',
          suffix.trim().toUpperCase() || 'STANDARD',
        ] as const,
    ),
  );

  it.each(bodies)('states both sides of a Mixed %s last', (_family, body) => {
    const clean = edit(body, { armor_tech_level: null, armor_tech: null });
    for (const [type, side, rulesLevel] of headers) {
      const unit = convert(edit(clean, { type }));
      expect(unit).toMatchObject({
        techBase: 'MIXED',
        rulesLevel,
        sourceTechType: type,
        componentTechBases: { chassis: side, armor: side },
      });
      expect(Object.keys(unit).at(-1)).toBe('componentTechBases');
      expect(validate('unit', unit)).toStrictEqual([]);
    }
  });

  const mixed = edit(UNION, { type: 'Mixed (Clan Chassis) Advanced' });

  it.each([
    ['-1', 'INNER_SPHERE'],
    ['0', 'INNER_SPHERE'],
    ['1', 'INNER_SPHERE'],
    ['2', 'CLAN'],
    ['5', 'INNER_SPHERE'],
    ['6', 'CLAN'],
    ['7', 'INNER_SPHERE'],
    ['8', 'CLAN'],
    ['9', 'INNER_SPHERE'],
    ['10', 'CLAN'],
    ['12', 'CLAN'],
  ])('weighs armor level %s as %s', (level, armor) => {
    // TechConstants.isClan:394-399.
    expect(
      convert(edit(mixed, { armor_tech_level: level })).componentTechBases,
    ).toStrictEqual({ chassis: 'CLAN', armor });
  });

  it('prefers armor_tech_level, whatever its case', () => {
    const legacy = edit(mixed, { armor_tech: '1' });
    const sides = (body: string) => convert(body).componentTechBases;
    expect(sides(legacy)).toMatchObject({ armor: 'INNER_SPHERE' });
    expect(sides(edit(legacy, { armor_tech_level: '2' }))).toMatchObject({
      armor: 'CLAN',
    });
    expect(sides(edit(mixed, { Armor_Tech_Level: '1' }))).toMatchObject({
      armor: 'INNER_SPHERE',
    });
    for (const [name, value] of [
      ['armor_tech_level', 'bad'],
      ['armor_tech_level', '1.5'],
      ['armor_tech', 'nan'],
    ] as const)
      expectRejected(edit(mixed, { [name]: value }));
  });

  it.each([
    ['IS Level 2', '41', null],
    ['IS Level 2', '41', '1'],
    ['Clan Level 2', '41', null],
    ['Clan Level 2', '41', '2'],
    ['Clan Level 3', '19', '6'],
    ['Clan Level 2', '20', '1'],
    ['IS Level 3', '20', '2'],
    ['Clan Level 2', '40', '1'],
    ['IS Level 2', '40', '2'],
  ])('states no side for %s, armor %s, level %s', (type, code, level) => {
    const unit = convert(
      edit(UNION, { type, armor_type: code, armor_tech_level: level }),
    );
    expect(unit.sourceTechType).toBeUndefined();
    expect(unit.componentTechBases).toBeUndefined();
  });

  it.each([
    [UNION, 'Clan Level 2', '41', '1', 'INNER_SPHERE'],
    [UNION, 'Clan Level 2', '0', '1', 'INNER_SPHERE'],
    [UNION, 'Clan Level 2', null, '1', 'INNER_SPHERE'],
    [UNION, 'IS Level 2', '19', '2', 'CLAN'],
    [aegis.content, 'IS Level 3', '11', '6', 'CLAN'],
    [aegis.content, 'IS Level 3', '12', '6', 'CLAN'],
    [aegis.content, 'Clan Level 3', '13', '5', 'INNER_SPHERE'],
    [aegis.content, 'Clan Level 2', null, '1', 'INNER_SPHERE'],
  ])(
    'states only the opposite armor side (case %#)',
    (body, type, code, level, armor) => {
      const unit = convert(
        edit(body, { type, armor_type: code, armor_tech_level: level }),
      );
      expect(unit.sourceTechType).toBeUndefined();
      expect(unit.componentTechBases).toStrictEqual({ armor });
      expect(Object.keys(unit).at(-1)).toBe('componentTechBases');
      expect(validate('unit', unit)).toStrictEqual([]);
    },
  );

  it('reads bare IS by year and states no single side for patchwork', () => {
    for (const [year, rulesLevel] of [
      ['3025', 'INTRODUCTORY'],
      ['3050', 'STANDARD'],
    ] as const) {
      const unit = convert(edit(UNION, { type: 'IS', year }));
      expect(unit).toMatchObject({ techBase: 'INNER_SPHERE', rulesLevel });
      expect(unit.componentTechBases).toBeUndefined();
    }
    const patchwork = { armor_tech_level: '1', Nose_armor_type: '41' };
    expect(convert(edit(mixed, patchwork)).componentTechBases).toEqual({
      chassis: 'CLAN',
    });
    expect(
      convert(edit(UNION, { type: 'Clan Level 2', ...patchwork }))
        .componentTechBases,
    ).toBeUndefined();
  });
});

describe('committed capital data', () => {
  const read = (file: string) =>
    parseJson(readFileSync(path.join(REPO, file), 'utf8'));

  it.each([
    'union-3070',
    'dragau-ii-assault-interceptor',
    'lee-cargo-carrier',
    'vulture-2312',
    'behemoth-c-arcship',
  ])('keeps the contract fixture of %s schema-valid', (name) => {
    const fixture = read(
      `src/types/contracts/__tests__/fixtures/dropship-${name}.json`,
    );
    expect(validate('unit', fixture)).toStrictEqual([]);
  });

  it.each([
    ['Confederate C (3048)', 'ADVANCED', 'Clan', 'CLAN', 'INNER_SPHERE'],
    ['Lion (3005) (WD)', 'ADVANCED', 'Clan', 'CLAN', 'CLAN'],
    ['Nagasawa', 'EXPERIMENTAL', 'Clan', 'CLAN', 'CLAN'],
    ['Polaris', 'EXPERIMENTAL', 'Clan', 'CLAN', 'CLAN'],
    [
      'Claymore Interceptor',
      'EXPERIMENTAL',
      'IS',
      'INNER_SPHERE',
      'INNER_SPHERE',
    ],
  ])(
    'holds the Mixed facts of %s in its unit and index row',
    (name, rulesLevel, side, chassis, armor) => {
      const file = `${name}.json`;
      const unit = JSON.parse(
        readFileSync(
          path.join(REPO, 'public/data/units/capital', file),
          'utf8',
        ),
      );
      expect(unit).toMatchObject({
        techBase: 'MIXED',
        rulesLevel,
        sourceTechType: `Mixed (${side} Chassis) ${rulesLevel.charAt(0)}${rulesLevel.slice(1).toLowerCase()}`,
        componentTechBases: { chassis, armor },
      });
      const index = JSON.parse(
        readFileSync(
          path.join(REPO, 'public/data/units/capital/index.json'),
          'utf8',
        ),
      );
      const built = buildIndex([[file, unit]], index.generatedAt);
      expect(
        index.units.find((row: { path: string }) => row.path === file),
      ).toStrictEqual(JSON.parse(writeJson(built)).units[0]);
    },
  );
});
