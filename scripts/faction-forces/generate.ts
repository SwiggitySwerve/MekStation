/**
 * Writes which faction fields which 'Mech, vehicle, infantry, battle armor and
 * aircraft in which year, how many tons of troops a vehicle carries, and which factions a
 * player may fight, from MegaMek's data repository (mm-data) and our
 * unit catalog:
 *
 *   node --import tsx scripts/faction-forces/generate.ts \
 *     --source <mm-data checkout> [--check] [--unmatched]
 *
 * The checkout must be at the mm-data commit in `goalPins`. `--check` writes
 * nothing and fails when a committed file differs. `--unmatched` lists every
 * design of the source that our catalog does not hold.
 */
import { DOMParser, type Element } from '@xmldom/xmldom';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';

import type {
  FactionForcesDesignRow,
  IFactionForcesFile,
  IFactionForcesTables,
  IRatedForcesFile,
  ITroopSpaceFile,
  IWholeForcesFile,
} from '../../packages/engine/src/constants/scenario/rats/factionForcesFile';
import type { IEnemyFactionsFile } from '../../packages/engine/src/constants/scenario/rats/ratTypes';
import type { IFullUnit } from '../../packages/engine/src/services/units/CanonicalUnitService';
import type { IStarMapFile } from '../../packages/play/src/lib/starmap/starMapFile';

import { airDoom } from '../../packages/engine/src/engine/adapters/CompendiumAdapter.air';
import { calculateUnitBV } from '../../packages/engine/src/utils/construction/bvAdapter';
import { computeInfantryCarryingWeightFromContract } from '../../packages/engine/src/utils/construction/infantry/carryingWeight';
import { buildFactionForces, type IForceFaction } from './build-faction-forces';
import { createUnitMatcher, type ICatalogUnit } from './match-units';
import {
  AIRCRAFT_WEIGHTS,
  MECH_WEIGHTS,
  TROOP_WEIGHTS,
  VEHICLE_WEIGHTS,
} from './rat-generator';
import {
  readEra,
  readFaction,
  type ISourceFaction,
  type TableKind,
} from './read-source';

const REPO = path.resolve(__dirname, '../..');
const SEED = path.join(
  REPO,
  'packages/engine/src/constants/scenario/rats/seed',
);
const OUTPUT = path.join(SEED, 'faction-forces.json');
const RATED_OUTPUT = path.join(SEED, 'faction-forces-rated.json');
const VEHICLES_OUTPUT = path.join(SEED, 'faction-forces-vehicles.json');
const INFANTRY_OUTPUT = path.join(SEED, 'faction-forces-infantry.json');
const BATTLE_ARMOR_OUTPUT = path.join(SEED, 'faction-forces-battle-armor.json');
const AIRCRAFT_OUTPUT = path.join(SEED, 'faction-forces-aircraft.json');
const TROOP_SPACE_OUTPUT = path.join(SEED, 'troop-space.json');
const ENEMIES_OUTPUT = path.join(SEED, 'enemy-factions.json');
const CATALOG = path.join(REPO, 'public/data/units');
const EQUIPMENT = path.join(REPO, 'public/data/equipment/official');
const FIRST_YEAR = 2750;

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

function readYaml<T>(file: string): T {
  // MegaMek reads YAML 1.1.
  return parse(readFileSync(file, 'utf8'), { schema: 'yaml-1.1' }) as T;
}

/** Ids of the equipment our catalog rates introductory. */
function introductoryEquipment(): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const folder of [
    'ammunition',
    'electronics',
    'miscellaneous',
    'weapons',
  ]) {
    for (const name of readdirSync(path.join(EQUIPMENT, folder))) {
      const { items } = readJson<{
        items?: readonly { id: string; rulesLevel?: string }[];
      }>(path.join(EQUIPMENT, folder, name));
      for (const item of items ?? []) {
        if (item.rulesLevel === 'INTRODUCTORY') ids.add(item.id);
      }
    }
  }
  return ids;
}

/** One design and one weight row on each line, so a new version shows why. */
function format(
  file: IFactionForcesFile | IRatedForcesFile | IWholeForcesFile,
): string {
  const lines = (rows: readonly unknown[]): string =>
    rows.map((row) => JSON.stringify(row)).join(',\n');
  const factions = (tables: IFactionForcesTables): string =>
    `{\n${Object.entries(tables)
      .map(
        ([code, value]) =>
          `${JSON.stringify(code)}: ${
            typeof value === 'string'
              ? JSON.stringify(value)
              : `[\n${lines(value)}\n]`
          }`,
      )
      .join(',\n')}\n}`;
  return `{
"notice": ${JSON.stringify(file.notice)},
"source": ${JSON.stringify(file.source)},
"years": ${JSON.stringify(file.years)},
"designs": [
${lines(file.designs)}
],
${[
  ...('factions' in file ? [`"factions": ${factions(file.factions)}`] : []),
  ...('ratings' in file
    ? [`"ratings": [\n${file.ratings.map(factions).join(',\n')}\n]`]
    : []),
].join(',\n')}
}
`;
}

/** A faction file of data/universe, with what names it. */
type IFactionFile = ISourceFaction & {
  readonly name: string;
  readonly nameChanges?: Readonly<Record<string, string>>;
};

/**
 * The lowest rating `contractEnemyEquipment` (enemySkill.ts) gives a faction: a
 * Clan starts two steps above C and loses one at most, unless it is also one of
 * those who field worse.
 */
const leastRatingOf = (tags: readonly string[]): number =>
  tags.includes('CLAN') &&
  !tags.some((tag) => ['PIRATE', 'REBEL', 'MINOR'].includes(tag))
    ? 3
    : 0;

/** A platoon's file states no tons; a squad weighs one for each trooper. */
function platoonTons(unit: ICatalogUnit): number {
  const weight = computeInfantryCarryingWeightFromContract(
    readJson(path.join(CATALOG, 'infantry', unit.path)),
  );
  // One nobody can weigh is never carried.
  return weight.available ? weight.weightDesign : Infinity;
}

/**
 * The tons of each troop space of the vehicles in `forces` that have one. A
 * VTOL or WiGE is left out: it carries nobody in a battle (`carriesNobody`).
 */
function troopSpaceOf(forces: IWholeForcesFile): ITroopSpaceFile['vehicles'] {
  const { units } = readJson<{ units: readonly ICatalogUnit[] }>(
    path.join(CATALOG, 'vehicles', 'index.json'),
  );
  const paths = new Map(
    units.map((unit) => [`vehicles:${unit.id}`, unit.path]),
  );
  return Object.fromEntries(
    forces.designs.flatMap(([id]) => {
      const { transporters = [], motionType } = readJson<{
        transporters?: readonly string[];
        motionType: string;
      }>(path.join(CATALOG, 'vehicles', paths.get(id)!));
      if (['VTOL', 'WiGE'].includes(motionType)) return [];
      const tons = transporters.flatMap((line) => {
        const [kind = '', size] = line.toLowerCase().split(':');
        return kind === 'troopspace' ? [Number(size)] : [];
      });
      return tons.length > 0 ? [[id, tons]] : [];
    }),
  );
}

/** The playable factions that have a table, by code. */
function enemyFactionsOf(
  sources: readonly IFactionFile[],
  tables: IFactionForcesFile['factions'],
): IEnemyFactionsFile['factions'] {
  return sources
    .filter(
      ({ key, tags }) =>
        tags?.includes('PLAYABLE') && Object.hasOwn(tables, key),
    )
    .map(({ key, name, nameChanges, yearsActive }) => ({
      code: key,
      name,
      nameChanges: Object.entries(nameChanges ?? {})
        .map(([year, to]) => ({ year: Number(year), name: to }))
        .sort((a, b) => a.year - b.year),
      yearsActive: yearsActive ?? [],
    }))
    .sort((a, b) => (a.code < b.code ? -1 : 1));
}

function main(): void {
  const { values } = parseArgs({
    options: {
      source: { type: 'string' },
      check: { type: 'boolean' },
      unmatched: { type: 'boolean' },
    },
  });
  const checkout = values.source;
  if (!checkout) throw new Error('Name the mm-data checkout: --source');
  const pin = readYaml<{ goalPins: Record<string, string> }>(
    path.join(REPO, 'config/reference-policy/derivation.json'),
  ).goalPins['mm-data'];
  const git = (...args: string[]): string =>
    execFileSync('git', ['-C', checkout, ...args], {
      encoding: 'utf8',
      maxBuffer: 1 << 26,
    });
  const commit = git('rev-parse', 'HEAD').trim();
  if (commit !== pin) {
    throw new Error(`${checkout} is at ${commit}; the pin is ${pin}`);
  }
  const data = path.join(checkout, 'data');

  // Factions2: factions and commands are both factions of the generator.
  const sourcesIn = (folder: string): IFactionFile[] =>
    (readdirSync(path.join(data, folder), { recursive: true }) as string[])
      .filter((name) => name.endsWith('.yml'))
      .sort()
      .map((name) => readYaml<IFactionFile>(path.join(data, folder, name)));
  const factionSources = sourcesIn('universe/factions');
  const factions = [...factionSources, ...sourcesIn('universe/commands')].map(
    readFaction,
  );

  const starMap = readJson<IStarMapFile>(
    path.join(REPO, 'packages/play/src/lib/starmap/seed/star-map.json'),
  );
  const tags = new Map(factions.map((f) => [f.faction.key, f.tags]));
  // Every holder of a system, pirates, mercenaries, the bandit caste, rebels,
  // and the three general tables. Factions.getFactionRecordOrFallback names
  // the general table of a faction with no record.
  const codes = new Set([
    ...starMap.factions.flatMap(([code, , , kind]) =>
      kind === 'nobody' ? [] : [code],
    ),
    ...['PIR', 'MERC', 'BAN', 'REB', 'IS', 'CLAN', 'Periphery'],
  ]);
  const wanted: IForceFaction[] = Array.from(codes, (code) => ({
    code,
    fallback: tags.get(code)?.includes('PERIPHERY')
      ? 'Periphery'
      : tags.get(code)?.includes('CLAN')
        ? 'CLAN'
        : 'IS',
    leastRating: leastRatingOf(tags.get(code) ?? []),
  }));

  const generatorFolder = path.join(data, 'forcegenerator');
  const notice = readFileSync(path.join(generatorFolder, '3049.xml'), 'utf8')
    .split('<!--')[1]!
    .split('-->')[0]!
    .trim()
    .split('\n')
    .map((line) => line.replace(/^# ?/, '').trimEnd());

  // Not in a sparse checkout, so it is read from the commit.
  const nameChanges = git('show', `${pin}:data/mekfiles/name_changes.txt`);
  const introductory = introductoryEquipment();
  const files = readdirSync(generatorFolder)
    .filter((name) => /^\d+\.xml$/.test(name))
    .sort();
  const documents = files.map((name) => {
    const document = new DOMParser().parseFromString(
      readFileSync(path.join(generatorFolder, name), 'utf8'),
      'text/xml',
    );
    return [
      Number(name.slice(0, -4)),
      document.documentElement as Element,
    ] as const;
  });
  const unmatched = values.unmatched ? Infinity : 25;

  /** The tables of the units in one folder of the catalog. */
  function forcesOf(
    kind: TableKind,
    folder: string,
    label: string,
    classWeights: readonly number[],
    mostTons?: number,
  ) {
    const catalog = readJson<{ units: readonly ICatalogUnit[] }>(
      path.join(CATALOG, folder, 'index.json'),
    ).units.map((unit) => ({
      ...unit,
      // A battle's name for it (`formatUnitReference`).
      id: kind === 'mechs' ? unit.id : `${folder}:${unit.id}`,
      tonnage: kind === 'infantry' ? platoonTons(unit) : unit.tonnage,
    }));
    const byId = new Map(catalog.map((unit) => [unit.id, unit]));
    const matcher = createUnitMatcher({
      catalog,
      nameChanges,
      readUnit: (unit) => readJson(path.join(CATALOG, folder, unit.path)),
      introductory,
      kind: label,
      mostTons,
    });
    const eras = documents.map(([year, root]) =>
      readEra(year, root, matcher.match, kind),
    );
    const design = (id: string): FactionForcesDesignRow => {
      const unit = byId.get(id);
      if (!unit) throw new Error(`No catalog unit ${id}`);
      const file = readJson<IFullUnit>(path.join(CATALOG, folder, unit.path));
      const row = [
        id,
        unit.chassis,
        unit.model,
        unit.tonnage,
        calculateUnitBV(file),
        unit.year,
      ] as const;
      return kind === 'mechs' && airDoom(file).vacuumDoom ? [...row, 1] : row;
    };
    const forces = buildFactionForces({
      commit,
      notice,
      source: { factions: factions.map((f) => f.faction), eras },
      factions: wanted,
      firstYear: FIRST_YEAR,
      design,
      classWeights,
    });
    matcher.report(unmatched);
    return forces;
  }

  const { ordinary, rated } = forcesOf(
    'mechs',
    'battlemechs',
    "'Mech",
    MECH_WEIGHTS,
  );
  const { whole: vehicles } = forcesOf(
    'vehicles',
    'vehicles',
    'Vehicle',
    VEHICLE_WEIGHTS,
  );
  const troopSpace = troopSpaceOf(vehicles);
  const mostTons = Math.max(...Object.values(troopSpace).flat());
  const { whole: infantry } = forcesOf(
    'infantry',
    'infantry',
    'Infantry',
    TROOP_WEIGHTS,
    mostTons,
  );
  const { whole: battleArmor } = forcesOf(
    'battleArmor',
    'battlearmor',
    'Battle armor',
    TROOP_WEIGHTS,
    mostTons,
  );
  const { whole: aircraft } = forcesOf(
    'aircraft',
    'aerospace',
    'Aircraft',
    AIRCRAFT_WEIGHTS,
  );
  const outputs: readonly (readonly [string, string])[] = [
    [OUTPUT, format(ordinary)],
    [RATED_OUTPUT, format(rated)],
    [VEHICLES_OUTPUT, format(vehicles)],
    [INFANTRY_OUTPUT, format(infantry)],
    [BATTLE_ARMOR_OUTPUT, format(battleArmor)],
    [AIRCRAFT_OUTPUT, format(aircraft)],
    [
      TROOP_SPACE_OUTPUT,
      `{\n"vehicles": {\n${Object.entries(troopSpace)
        .map(([id, tons]) => `${JSON.stringify(id)}: ${JSON.stringify(tons)}`)
        .join(',\n')}\n}\n}\n`,
    ],
    [
      ENEMIES_OUTPUT,
      // Indented as oxfmt would leave it.
      `${JSON.stringify(
        {
          notice,
          source: ordinary.source,
          tableYears: { first: FIRST_YEAR, last: Math.max(...ordinary.years) },
          factions: enemyFactionsOf(factionSources, ordinary.factions),
        } satisfies IEnemyFactionsFile,
        null,
        2,
      )}\n`,
    ],
  ];
  if (values.check) {
    if (outputs.some(([file, text]) => readFileSync(file, 'utf8') !== text)) {
      throw new Error(
        'The faction forces differ from their source. Generate them.',
      );
    }
    process.stdout.write('The faction forces match their source.\n');
    return;
  }
  for (const [file, text] of outputs) {
    writeFileSync(file, text);
    process.stdout.write(`Wrote ${file} (${Buffer.byteLength(text)} bytes)\n`);
  }
}

main();
