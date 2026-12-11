import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import { mapStructureType } from './MTFParser.mapping';
import {
  parseField,
  parseMtfInteger,
  parseRawField,
  requireMtfField,
} from './MTFParser.types';

export function parseEngine(lines: string[]): { type: string; rating: number } {
  // MtfFile.java:399 reads the rating up to the first space of the line.
  const raw = requireMtfField(parseRawField(lines, 'engine'), 'engine');
  const space = raw.indexOf(' ');
  const rating = parseMtfInteger(
    raw,
    'engine',
    space < 0 ? '' : raw.slice(0, space),
  );
  return { rating, type: raw.slice(space + 1).trim() };
}

export function parseHeatSinks(lines: string[]): {
  type: string;
  count: number;
} {
  // MtfFile.java:369 reads the count from the two characters after the colon.
  const raw = requireMtfField(parseRawField(lines, 'heat sinks'), 'heat sinks');
  const count = parseMtfInteger(
    raw,
    'heat sinks',
    raw.length < 2 ? '' : raw.slice(0, 2).trim(),
  );
  const type =
    raw
      .trim()
      .match(/^\d+\s+(.+)$/)?.[1]
      .trim() ?? 'Single';
  return { count, type };
}

/** MTF location codes for mek body locations (armor and structure lines). */
const MTF_LOCATION_CODES: Readonly<Record<string, string>> = {
  LA: 'LEFT_ARM',
  RA: 'RIGHT_ARM',
  LT: 'LEFT_TORSO',
  RT: 'RIGHT_TORSO',
  CT: 'CENTER_TORSO',
  HD: 'HEAD',
  LL: 'LEFT_LEG',
  RL: 'RIGHT_LEG',
  FLL: 'FRONT_LEFT_LEG',
  FRL: 'FRONT_RIGHT_LEG',
  RLL: 'REAR_LEFT_LEG',
  RRL: 'REAR_RIGHT_LEG',
  CL: 'CENTER_LEG',
};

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
    const value = parseField(lines, `${code} structure`);
    if (!value) continue;
    const raw = hybrid || value.includes(':') ? value.split(':').pop() : value;
    if (!/^\s*\d+\s*$/.test(raw ?? ''))
      throw new Error(
        `Invalid FrankenMek structure tonnage for ${code}: ${raw}`,
      );
    tonnage[location] = Number(raw);
    const split = value.lastIndexOf(':');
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

export function parseFrankenStructureTonnage(
  lines: string[],
  config: string,
  structure: string,
): Record<string, number> | undefined {
  return parseStructure(lines, config, structure).locationTonnage;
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

export function parseArmor(
  lines: string[],
  config: string,
): {
  type: string;
  allocation: Record<string, number | { front: number; rear: number }>;
} {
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
      requireMtfField(undefined, `${codes[0]} armor`);
  }

  const frontValues: Record<string, number> = {};
  const rearValues: Record<string, number> = {};

  for (const [field, location] of Object.entries(armorFields)) {
    const value = parseRawField(lines, field);
    if (value === undefined) continue;
    if (location.endsWith('_REAR')) {
      // MtfFile.java:530 parses the whole rear value.
      rearValues[location.replace('_REAR', '')] = parseMtfInteger(value, field);
    } else {
      // MtfFile.java:478 parses the text after the last colon.
      frontValues[location] = parseMtfInteger(
        value.slice(value.lastIndexOf(':') + 1),
        field,
      );
    }
  }

  for (const [location, front] of Object.entries(frontValues)) {
    if (['LEFT_TORSO', 'RIGHT_TORSO', 'CENTER_TORSO'].includes(location)) {
      allocation[location] = { front, rear: rearValues[location] };
    } else {
      allocation[location] = front;
    }
  }

  return { type: armorType, allocation };
}
