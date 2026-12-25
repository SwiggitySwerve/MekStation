#!/usr/bin/env node
/**
 * Writes partTechnology.json, what a campaign asks about a catalog item's
 * technology, from the source files of the pinned MegaMek; --check is
 * read-only. --source=<megamek/common directory> reads a local checkout of the
 * pinned revision instead of downloading it. Catalog files are not changed.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { format } from 'oxfmt';

import { matchSource } from './availability/matching.mjs';
import {
  loadSources,
  parseSources,
  revision,
} from './availability/sources.mjs';
import {
  loadMekhqSources,
  mekhqSource,
  systemRecords,
} from './system-technology.mjs';

const root = new URL('../', import.meta.url);
const catalog = new URL('../public/data/equipment/official/', root);
const output = new URL(
  '../packages/engine/src/utils/construction/partTechnology.json',
  root,
);
/** TechAdvancement.java:95: an approximate year is this much kinder. */
const APPROXIMATE_MARGIN = 5;
const [PROTOTYPE, PRODUCTION, COMMON, EXTINCT, REINTRODUCED] = [0, 1, 2, 3, 4];

/** TechAdvancement.java getDate: 0 when the side has no such year. */
function year(record, side, phase) {
  const date = record.advancements[side]?.[phase];
  if (date == null || date <= 0) return 0;
  if (!record.approximates?.[side]?.[phase]) return date;
  return date + (phase === EXTINCT ? APPROXIMATE_MARGIN : -APPROXIMATE_MARGIN);
}

/** The Java text that sets one record up, the parent classes' text first. */
function javaOf(record, sources) {
  if (record.java !== undefined) return record.java;
  const java = sources[record.path];
  if (/^equipment\//.test(record.path)) {
    const start = java.search(
      new RegExp(
        `static \\w+ ${record.key}\\(\\)|MunitionMutator ${record.key} =`,
      ),
    );
    const rest = java.slice(start + 1);
    const end = rest.search(
      /\b(?:public|private|protected) (?:static )?[\w<>[\]]+ \w+\(|MunitionMutator \w+ =/,
    );
    return rest.slice(0, end < 0 ? undefined : end);
  }
  const parent = java.match(/\bclass\s+\w+\s+extends\s+(\w+)/)?.[1];
  const file = Object.keys(sources).find((one) =>
    one.endsWith(`/${parent}.java`),
  );
  return (file ? javaOf({ path: file }, sources) : '') + java;
}

/**
 * The four era codes, `''` where the source sets none. F* (one past F) rolls as
 * X does but is not barred as X is (MekHQ parts/Availability.java:66-72).
 */
function availabilityOf(record, sources) {
  const codes = [
    ...javaOf(record, sources).matchAll(
      /\.setAvailability\(\s*AvailabilityValue\.(\w+),\s*AvailabilityValue\.(\w+),\s*AvailabilityValue\.(\w+),\s*AvailabilityValue\.(\w+)\s*\)/g,
    ),
  ].at(-1);
  return (
    codes
      ?.slice(1)
      .map((code) => (code === 'F_STAR' ? '*' : code))
      .join('') ?? ''
  );
}

/** SimpleTechLevel's order. */
const LEVELS = ['INTRO', 'STANDARD', 'ADVANCED', 'EXPERIMENTAL', 'UNOFFICIAL'];

/** The static rules level; Standard where none is set (TechAdvancement.java:113). */
function levelOf(record, sources) {
  const set = [
    ...javaOf(record, sources).matchAll(
      /\.setStaticTechLevel\(\s*SimpleTechLevel\.(\w+)\s*\)/g,
    ),
  ].at(-1)?.[1];
  return LEVELS.indexOf(set ?? 'STANDARD');
}

/** MegaMek's faction constants by the codes MekHQ and the star map use. */
function factionCodes(sources) {
  const java = sources['enums/Faction.java'] ?? '';
  return new Map(
    Array.from(
      java.matchAll(
        /\b([A-Z]+)\(\d+, FactionAffiliation\.\w+, "\w+", "(\w+)"\)/g,
      ),
      ([, constant, code]) => [constant, code],
    ),
  );
}

/**
 * Who had the prototype, the production and the reintroduction, as code lists
 * split by `|`; `''` where the source names nobody for any of them.
 */
function factionsOf(record, sources) {
  const codes = factionCodes(sources);
  const java = javaOf(record, sources);
  const lists = ['Prototype', 'Production', 'Reintroduction'].map((phase) => {
    const named = [
      ...java.matchAll(new RegExp(`\\.set${phase}Factions\\(([^)]*)\\)`, 'g')),
    ].at(-1)?.[1];
    return [...(named ?? '').matchAll(/Faction\.(\w+)/g)]
      .map(([, constant]) => {
        const code = codes.get(constant);
        if (!code) throw new Error(`Unknown faction ${constant}`);
        return code;
      })
      .join(',');
  });
  return lists.some(Boolean) ? lists.join('|') : '';
}

/**
 * [tech base I, C or A, availability, static rules level, the prototype,
 * production and common years of the Inner Sphere and then of the Clans, Inner
 * Sphere extinct, reintroduced, Clan extinct, reintroduced], then the factions
 * where some are named.
 */
export function factsOf(record, sources) {
  const factions = factionsOf(record, sources);
  return [
    { IS: 'I', CLAN: 'C' }[record.tech] ?? 'A',
    availabilityOf(record, sources),
    levelOf(record, sources),
    ...['IS', 'Clan'].flatMap((side) =>
      [PROTOTYPE, PRODUCTION, COMMON].map((phase) => year(record, side, phase)),
    ),
    year(record, 'IS', EXTINCT),
    year(record, 'IS', REINTRODUCED),
    year(record, 'Clan', EXTINCT),
    year(record, 'Clan', REINTRODUCED),
    ...(factions ? [factions] : []),
  ];
}

/** An entry made from the Java registry names its own file and native name. */
function registrySource(item, records) {
  const named = item.special
    ?.map((line) => /\/megamek\/common\/(\S+?\.java): (.+)$/.exec(line))
    .find(Boolean);
  if (!named) return undefined;
  const inFile = records.filter((record) => record.path === named[1]);
  const exact = inFile.filter((record) => record.names.includes(named[2]));
  const found = exact.length ? exact : inFile;
  return found.length === 1 ? found[0] : undefined;
}

function localSources(directory) {
  return Object.fromEntries(
    readdirSync(directory, { recursive: true })
      .filter((file) => file.endsWith('.java'))
      .map((file) => [
        file.replaceAll('\\', '/'),
        readFileSync(path.join(directory, file), 'utf8'),
      ]),
  );
}

export async function partTechnology(sources) {
  const records = parseSources(sources);
  const read = (file) => JSON.parse(readFileSync(new URL(file, catalog)));
  const { files } = read('index.json');
  const tables = { parts: {}, ammunition: {} };
  // The catalog loader keeps the last weapon of an id, else the first entry
  // (catalogLoader.ts loadEquipmentCatalog); ammunition has its own ids.
  for (const [group, names] of Object.entries(files)) {
    const table = tables[group === 'ammunition' ? 'ammunition' : 'parts'];
    for (const file of Object.values(names))
      for (const item of read(file).items) {
        if (group !== 'weapons' && table[item.id]) continue;
        const source =
          registrySource(item, records) ??
          matchSource(item, file, records).source;
        if (source) table[item.id] = factsOf(source, sources);
      }
  }
  const sorted = (table) =>
    Object.fromEntries(
      Object.entries(table).sort(([a], [b]) => (a < b ? -1 : 1)),
    );
  return {
    source: `Generated by scripts/equipment-catalog/part-technology.mjs from the equipment source files of MegaMek ${revision} (megamek/src/megamek/common: equipment/MiscType.java, AmmoType.java, ArmorType.java, weapons/**, Engine.java, EquipmentType.java; units/Mek.java; enums/Faction.java), https://github.com/MegaMek/megamek, and of ${mekhqSource}. Do not edit.`,
    columns:
      'tech base, availability (SL SW Clan DA), static level (0 Introductory to 4 unofficial), IS prototype, IS production, IS common, Clan prototype, Clan production, Clan common, IS extinct, IS reintroduced, Clan extinct, Clan reintroduced; years, 0 is none; then, where MegaMek names any, the factions of the prototype | production | reintroduction',
    parts: sorted(tables.parts),
    ammunition: sorted(tables.ammunition),
    systems: Object.fromEntries(
      systemRecords(sources).map((record) => {
        const [base, availability, ...rest] = factsOf(record, sources);
        // Where the source sets none it is A (TechAdvancement.java:125).
        return [record.key, [base, availability || 'AAAA', ...rest]];
      }),
    ),
  };
}

async function main() {
  const given = (name) =>
    process.argv
      .find((argument) => argument.startsWith(`--${name}=`))
      ?.slice(name.length + 3);
  const local = given('source');
  const table = await partTechnology({
    ...(local ? localSources(local) : await loadSources(root)),
    ...(await loadMekhqSources(root, given('mekhq'))),
  });
  const options = JSON.parse(
    readFileSync(new URL('../.oxfmtrc.json', root), 'utf8'),
  );
  const { code } = await format(
    'partTechnology.json',
    JSON.stringify(table),
    options,
  );
  if (process.argv.includes('--check')) {
    if (code !== readFileSync(output, 'utf8'))
      throw new Error('partTechnology.json differs from the pinned source');
  } else writeFileSync(output, code);
  console.log(
    JSON.stringify({
      revision,
      parts: Object.keys(table.parts).length,
      ammunition: Object.keys(table.ammunition).length,
      systems: Object.keys(table.systems).length,
    }),
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  await main();
