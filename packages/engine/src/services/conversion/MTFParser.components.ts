import type {
  ISerializedArmor,
  ISerializedStructure,
} from '@/types/unit/UnitSerialization';

import { entryAt, itemAt } from '@/utils/indexed';

import { MTF_LOCATION_CODES } from './MTFLocations';
import { mapArmorType, mapStructureType } from './MTFParser.mapping';
import {
  findMtfLine,
  javaTrim,
  parseField,
  parseMtfInteger,
  parseRawField,
  requireMtfLine,
} from './MTFParser.types';
import { armorCodeOfType } from './MTFVocabulary';

export function parseEngine(lines: string[]): { type: string; rating: number } {
  // MtfFile.java:399 reads the rating up to the first space of the line.
  const line = requireMtfLine(findMtfLine(lines, 'engine'), 'engine');
  const raw = line.value;
  const space = raw.indexOf(' ');
  const rating = parseMtfInteger(
    line,
    'engine',
    space < 0 ? '' : raw.slice(0, space),
    'engine rating must be a whole number followed by a space and the engine type',
  );
  return { rating, type: raw.slice(space + 1).trim() };
}

export function parseHeatSinks(lines: string[]): {
  type: string;
  count: number;
} {
  // MtfFile.java:369 reads the count from the two characters after the colon.
  const line = requireMtfLine(findMtfLine(lines, 'heat sinks'), 'heat sinks');
  const raw = line.value;
  const count = parseMtfInteger(
    line,
    'heat sinks',
    raw.length < 2 ? '' : javaTrim(raw.slice(0, 2)),
    'heat sink count must be a whole number in the two characters after the colon',
  );
  const typed = raw.trim().match(/^\d+\s+(.+)$/);
  const type = typed ? itemAt(typed, 1).trim() : 'Single';
  return { count, type };
}

/** FrankenMek structure tonnage per location (MtfFile.java:362-411,669-702).
 * Hybrid structure, or a value with its own type, is `<type>:<tonnage>`;
 * otherwise the value is the tonnage. Internal points come from
 * calcTotalStructure, the single owner of the per-location table.
 */
export function parseStructure(
  lines: string[],
  config: string,
  structure: string,
): ISerializedStructure {
  const type = mapStructureType(structure);
  if (!config.includes('FrankenMek')) return { type };
  const hybrid = structure.trim().toLowerCase() === 'hybrid';
  const tonnage: Record<string, number> = {};
  const typeByLocation: Record<string, string> = {};
  const clan = /^(?:Clan|Mixed\s*\(Clan Chassis\))$/i.test(
    parseField(lines, 'techbase') ?? '',
  );
  for (const [code, location] of Object.entries(MTF_LOCATION_CODES)) {
    const line = findMtfLine(lines, `${code} structure`);
    const value = line?.value.trim();
    if (!line || !value) continue;
    const split = value.lastIndexOf(':');
    // MtfFile.java:693-701 reads the tonnage with Integer.parseInt.
    tonnage[location] = parseMtfInteger(
      line,
      `${code} structure`,
      javaTrim(value.slice(split + 1)),
      `${code} structure tonnage must be a whole number`,
    );
    // Java ignores scalar Hybrid entries and initializes missing donors to Standard.
    if (split >= 0 || !hybrid) {
      const name = split >= 0 ? value.slice(0, split).trim() : structure.trim();
      typeByLocation[location] = mapStructureType(name, code, clan);
    }
  }
  return {
    type,
    ...(Object.keys(tonnage).length ? { locationTonnage: tonnage } : {}),
    typeByLocation,
  };
}

/** Armor lines the pinned loader reads for every mek (MtfFile.java:474-532);
 * a missing one refuses the file. A quad may write a front slot with its leg
 * code or the biped code (MtfFile.java:1536-1551); a tripod adds CL. */
function requiredArmorLines(config: string): string[][] {
  const quad = config.includes('Quad');
  return [
    quad ? ['FLL', 'LA'] : ['LA', 'FLL'],
    quad ? ['FRL', 'RA'] : ['RA', 'FRL'],
    ['LT'],
    ['RT'],
    ['CT'],
    ['HD'],
    quad ? ['RLL', 'LL'] : ['LL', 'RLL'],
    quad ? ['RRL', 'RL'] : ['RL', 'RRL'],
    ...(config.includes('Tripod') ? [['CL']] : []),
    ['RTL'],
    ['RTR'],
    ['RTC'],
  ];
}

/** Each location's armor in a Patchwork file: `LA armor:IS Reactive(Inner
 * Sphere):26` (MtfFile.java:478-525). A line without a side states none. */
function parsePatchwork(
  lines: string[],
): Pick<ISerializedArmor, 'typeByLocation' | 'techBaseByLocation'> {
  const types: Record<string, number> = {};
  const sides: Record<string, 'CLAN' | 'INNER_SPHERE'> = {};
  for (const [code, location] of Object.entries(MTF_LOCATION_CODES)) {
    const line = findMtfLine(lines, `${code} armor`);
    const cut = line?.value.lastIndexOf(':') ?? -1;
    if (!line || cut < 0) continue;
    const name = line.value.slice(0, cut).trim();
    const type = armorCodeOfType(mapArmorType(name));
    if (type === undefined)
      throw new Error(`Unsupported MTF armor for ${code}: ${name}`);
    types[location] = type;
    const lower = name.toLowerCase();
    if (lower.includes('clan')) sides[location] = 'CLAN';
    else if (lower.includes('inner sphere')) sides[location] = 'INNER_SPHERE';
  }
  return {
    ...(Object.keys(types).length ? { typeByLocation: types } : {}),
    ...(Object.keys(sides).length ? { techBaseByLocation: sides } : {}),
  };
}

export function parseArmor(
  lines: string[],
  config: string,
): {
  type: string;
  allocation: Record<string, number | { front: number; rear: number }>;
} & Pick<ISerializedArmor, 'typeByLocation' | 'techBaseByLocation'> {
  const armorType = parseField(lines, 'armor') || 'Standard(Inner Sphere)';
  const allocation: Record<string, number | { front: number; rear: number }> =
    {};

  const armorFields: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(MTF_LOCATION_CODES).map(([code, location]) => [
        `${code} armor`,
        location,
      ]),
    ),
    'RTL armor': 'LEFT_TORSO_REAR',
    'RTR armor': 'RIGHT_TORSO_REAR',
    'RTC armor': 'CENTER_TORSO_REAR',
  };

  for (const codes of requiredArmorLines(config)) {
    if (
      codes.every((code) => parseRawField(lines, `${code} armor`) === undefined)
    )
      requireMtfLine(undefined, `${codes[0]} armor`);
  }

  const frontValues: Record<string, number> = {};
  const rearValues: Record<string, number> = {};

  for (const [field, location] of Object.entries(armorFields)) {
    const line = findMtfLine(lines, field);
    if (line === undefined) continue;
    if (location.endsWith('_REAR')) {
      // MtfFile.java:530 parses the whole rear value.
      rearValues[location.replace('_REAR', '')] = parseMtfInteger(line, field);
    } else {
      // MtfFile.java:478 parses the text after the last colon.
      frontValues[location] = parseMtfInteger(
        line,
        field,
        line.value.slice(line.value.lastIndexOf(':') + 1),
      );
    }
  }

  for (const [location, front] of Object.entries(frontValues)) {
    if (['LEFT_TORSO', 'RIGHT_TORSO', 'CENTER_TORSO'].includes(location)) {
      allocation[location] = { front, rear: entryAt(rearValues, location) };
    } else {
      allocation[location] = front;
    }
  }

  return {
    type: armorType,
    allocation,
    ...(armorType.toLowerCase() === 'patchwork' ? parsePatchwork(lines) : {}),
  };
}
