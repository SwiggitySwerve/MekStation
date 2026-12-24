/**
 * Building and handheld weapon source facts. The fixture holds the 138 pinned
 * source files (mm-data 50f7efef) without their comments and description texts,
 * which the converters do not read.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import sources from '../../__tests__/fixtures/look-up-sources.json';
import { building, buildingFamily } from '../families/building';
import { handheld, handheldFamily } from '../families/handheld';
import { SourceError } from '../python-values';
import { blkUnit, setBlock, withFiles } from './helpers';

const REPO = path.resolve(__dirname, '../../..');
const committed = (family: string, file: string): unknown =>
  JSON.parse(
    readFileSync(
      path.join(REPO, 'public/data/units', family, `${file}.json`),
      'utf8',
    ),
  );

it.each([
  [handheldFamily, 32],
  [buildingFamily, 106],
])('rebuilds the committed %# catalog from its sources', (family, count) => {
  const { generatedAt } = committed(family.name, 'index') as {
    generatedAt: string;
  };
  const { files, errors } = withFiles(sources, (mekfiles) =>
    family.buildCatalog({
      mekfiles,
      output: family.name,
      generatedAt,
      warn: () => undefined,
    }),
  );
  expect(errors).toEqual([]);
  // The manifest is not committed.
  const built = [...files.keys()].filter(
    (file) => file !== 'units-manifest.json',
  );
  expect(built.sort()).toEqual(
    readdirSync(path.join(REPO, 'public/data/units', family.name)).sort(),
  );
  expect(built).toHaveLength(count + 1);
  for (const file of built)
    expect(JSON.parse(files.get(file)!)).toStrictEqual(
      committed(family.name, file.replace(/\.json$/, '')),
    );
});

/** `name x count` per mount, in the order of the file. */
function mounts(unit: unknown): string[] {
  const counts = new Map<string, number>();
  for (const { name } of (unit as { equipment: { name: string }[] }).equipment)
    counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => `${name} x${count}`);
}

// Every value below was read from the source file of the design.
it.each([
  [
    'Light Laser Weapon',
    { year: 3055, tonnage: 6, armorPoints: 32, source: 'TR:Proto' },
    ['Medium Laser x1'],
  ],
  [
    'Nail-Rivet Gun Tool',
    { year: 3055, tonnage: 1, armorPoints: 0, source: 'TR:I' },
    ['Nail/Rivet Gun x1', 'IS Ammo Nail/Rivet - Full:Shots150# x1'],
  ],
  [
    'MML Weapon',
    { year: 3067, tonnage: 6.5, armorPoints: 16, source: 'TR:Proto' },
    ['ISMML7 x1', 'IS Ammo MML-7 LRM:Shots17# x1'],
  ],
])('keeps what %s states', (file, facts, guns) => {
  const unit = committed('handheld', file);
  expect(unit).toMatchObject({
    ...facts,
    unitType: 'Handheld Weapon',
    techBase: 'INNER_SPHERE',
    sourceTechType: 'IS Level 4',
  });
  expect(mounts(unit)).toEqual(guns);
  expect(unit).not.toHaveProperty('fluff');
  expect(unit).not.toHaveProperty('heatSinks');
});

it.each([
  [
    'Assault Air Defense Missile Emplacement (3075) (External)',
    {
      year: 3075,
      sourceTechType: 'IS Level 3',
      buildingType: 'Hardened',
      constructionFactor: 150,
      armorPoints: 150,
    },
    [
      'ISArrowIV(ST) x2',
      'ISERLargeLaser(ST) x1',
      'Searchlight(ST) x1',
      'ISArrowIVAir-Defense Arrow (ADA) MissilesAmmo x10',
      'EXTERNAL PowerGenerator:SIZE:16.0 x1',
    ],
  ],
  [
    'Heavy Missile Gun Emplacement (3039) (Fusion)',
    {
      year: 3039,
      sourceTechType: 'IS Level 2',
      buildingType: 'Heavy',
      constructionFactor: 120,
      armorPoints: 80,
    },
    [
      'LRM 5(ST) x2',
      'ISArtemisIV(ST) x4',
      'LRM 10(ST) x2',
      'Machine Gun(ST) x2',
      'Searchlight(ST) x1',
      'IS Ammo MG - Full x1',
      'IS Ammo LRM-5 Artemis-capable x3',
      'IS Ammo LRM-10 Artemis-capable x4',
      'FUSION PowerGenerator:SIZE:13.0 x1',
    ],
  ],
  [
    'Medium Laser Gun Emplacement (3039) (Fusion)',
    {
      year: 3039,
      sourceTechType: 'IS Level 2',
      buildingType: 'Medium',
      constructionFactor: 90,
      armorPoints: 60,
    },
    [
      'ISERLargeLaser(ST) x1',
      'Medium Laser(ST) x2',
      'Small Laser(ST) x2',
      'Searchlight(ST) x1',
      'FUSION PowerGenerator:SIZE:10.0 x1',
    ],
  ],
])('keeps what %s states', (file, facts, guns) => {
  const unit = committed('buildings', file);
  expect(unit).toMatchObject({
    ...facts,
    unitType: 'Building',
    techBase: 'INNER_SPHERE',
    buildingClass: 'Gun Emplacement',
    height: 1,
    tonnage: 0,
  });
  expect(mounts(unit)).toEqual(guns);
  expect(unit).not.toHaveProperty('fluff');
});

const text = (file: keyof typeof sources): string => sources[file];
const LASER = text('handheld/Light Laser Weapon.blk');
const BUILDING = text(
  'advancedbuildings/Migrated Gun Emplacements/Medium Turrets/Medium Laser Gun Emplacement Fusion 3039.blk',
);

it('gives a mount the id of its name without the source suffixes', () => {
  const unit = blkUnit(
    handheld,
    setBlock(LASER, 'Gun Equipment', 'CLAPGaussRifle Ammo:Shots40#'),
  );
  expect(unit.equipment).toEqual([
    {
      id: 'clapgaussrifle-ammo',
      name: 'CLAPGaussRifle Ammo:Shots40#',
      location: 'GUN',
      shots: 40,
    },
  ]);
});

it('refuses a missing fact, an unknown type and unread equipment', () => {
  for (const [family, source, tag, value] of [
    [handheld, LASER, 'armor', null],
    [handheld, LASER, 'tonnage', null],
    [handheld, LASER, 'Body Equipment', 'PPC'],
    [building, BUILDING, 'cf', null],
    [building, BUILDING, 'building_type', '9'],
    [building, BUILDING, 'Level 1 0.0,0.0,0.0 Equipment', 'PPC'],
  ] as const)
    expect(() => blkUnit(family, setBlock(source, tag, value))).toThrow(
      SourceError,
    );
});
