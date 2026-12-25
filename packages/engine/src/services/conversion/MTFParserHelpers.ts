import type { ISerializedFluff } from '@/types/unit/UnitSerialization';

import { itemAt } from '@/utils/indexed';

import { normalizeLocation } from './MTFLocations';
import { normalizeEquipmentId } from './MTFParser.mapping';
import {
  findMtfLine,
  javaTrim,
  parseField,
  parseMtfInteger,
} from './MTFParser.types';

export {
  parseEngine,
  parseHeatSinks,
  parseArmor,
} from './MTFParser.components';
export {
  mapEraFromYear,
  mapTechBase,
  mapRulesLevel,
  mapEngineType,
  mapArmorType,
  mapGyroType,
  mapCockpitType,
  mapHeatSinkType,
  generateUnitId,
} from './MTFParser.mapping';
export { parseField } from './MTFParser.types';
export { parseMtfWeaponQuirkLines as parseWeaponQuirks } from '@/utils/serialization/weaponQuirkParsing';

const LOCATION_HEADERS: Record<string, string> = {
  'Left Arm:': 'LEFT_ARM',
  'Right Arm:': 'RIGHT_ARM',
  'Left Torso:': 'LEFT_TORSO',
  'Right Torso:': 'RIGHT_TORSO',
  'Center Torso:': 'CENTER_TORSO',
  'Head:': 'HEAD',
  'Left Leg:': 'LEFT_LEG',
  'Right Leg:': 'RIGHT_LEG',
  'Front Left Leg:': 'FRONT_LEFT_LEG',
  'Front Right Leg:': 'FRONT_RIGHT_LEG',
  'Rear Left Leg:': 'REAR_LEFT_LEG',
  'Rear Right Leg:': 'REAR_RIGHT_LEG',
  'Center Leg:': 'CENTER_LEG',
};

const SLOT_COUNTS: Record<string, number> = {
  HEAD: 6,
  CENTER_TORSO: 12,
  LEFT_TORSO: 12,
  RIGHT_TORSO: 12,
  LEFT_ARM: 12,
  RIGHT_ARM: 12,
  LEFT_LEG: 6,
  RIGHT_LEG: 6,
  FRONT_LEFT_LEG: 6,
  FRONT_RIGHT_LEG: 6,
  REAR_LEFT_LEG: 6,
  REAR_RIGHT_LEG: 6,
  CENTER_LEG: 6,
};

export interface ParsedMTFHeader {
  chassis: string;
  model: string;
  config: string;
  techBase: string;
  year: number;
  /** Positive parsed `original era:` year (MtfFile.java:161,335-341,1690-1693). */
  originalBuildYear?: number;
  rulesLevel: string;
  mulId?: number;
  role?: string;
  source?: string;
  clanname?: string;
  isOmni: boolean;
  baseChassisHeatSinks?: number;
}

export function parseHeader(lines: string[]): ParsedMTFHeader {
  const chassis = parseField(lines, 'chassis') || '';
  const model = parseField(lines, 'model');
  const clanname = parseField(lines, 'clanname');
  const config = parseField(lines, 'Config') || 'Biped';

  const isOmni = /\bomni(?:mek|mech)\b/i.test(config);
  // A missing line is Java's "-1" default (MtfFile.java:98); a present one
  // must parse (MtfFile.java:370-371).
  const baseHS = findMtfLine(lines, 'Base Chassis Heat Sinks');
  const baseChassisHeatSinks =
    baseHS === undefined
      ? undefined
      : parseMtfInteger(baseHS, 'Base Chassis Heat Sinks', baseHS.value.trim());
  // MtfFile.java:1823 parses `mul id:` untrimmed; a missing line is -1.
  const mulIdLine = findMtfLine(lines, 'mul id');
  const mulId =
    mulIdLine === undefined
      ? undefined
      : parseMtfInteger(mulIdLine, 'mul id') || undefined;
  // Read `bv:` only to refuse what Java refuses (MtfFile.java:1808).
  const bv = findMtfLine(lines, 'bv');
  if (bv !== undefined) parseMtfInteger(bv, 'bv');
  // MtfFile.java:161,335-341,1690-1693: blank is skipped, non-integer throws,
  // and only positive values set Entity.originalBuildYear.
  const originalEra = findMtfLine(lines, 'original era');
  let originalBuildYear: number | undefined;
  if (originalEra?.value.trim()) {
    const parsedOriginalYear = parseMtfInteger(
      originalEra,
      'original era',
      originalEra.value.trim(),
    );
    if (parsedOriginalYear > 0) {
      originalBuildYear = parsedOriginalYear;
    }
  }
  const era = findMtfLine(lines, 'era');
  const rulesLevel = findMtfLine(lines, 'rules level');

  return {
    chassis,
    model: model || '',
    config,
    techBase: parseField(lines, 'techbase') || 'Inner Sphere',
    year: parseMtfInteger(era, 'era', era?.value.trim()),
    ...(originalBuildYear !== undefined ? { originalBuildYear } : {}),
    // MtfFile.java:831 parses the trimmed level.
    rulesLevel: String(
      parseMtfInteger(rulesLevel, 'rules level', rulesLevel?.value.trim()),
    ),
    mulId,
    role: parseField(lines, 'role') || undefined,
    source: parseField(lines, 'source') || undefined,
    clanname,
    isOmni,
    baseChassisHeatSinks,
  };
}

export function parseWeapons(
  lines: string[],
): Array<{ id: string; location: string; isOmniPodMounted?: boolean }> {
  const weapons: Array<{
    id: string;
    location: string;
    isOmniPodMounted?: boolean;
  }> = [];

  let inWeaponsSection = false;
  let _weaponCount = 0;

  for (const [index, line] of lines.entries()) {
    // MtfFile.java:737 trims the line; 1885 parses the count after the colon.
    const text = javaTrim(line);
    if (text.startsWith('Weapons:')) {
      _weaponCount = parseMtfInteger(
        { number: index + 1, text, value: text.slice('Weapons:'.length) },
        'Weapons',
      );
      inWeaponsSection = true;
      continue;
    }

    if (inWeaponsSection) {
      if (line.trim() === '' || line.endsWith(':')) {
        break;
      }

      const match = line.match(/^(.+),\s*(.+)$/);
      if (match) {
        let weaponName = itemAt(match, 1).trim();
        const location = normalizeLocation(itemAt(match, 2).trim());

        const isOmniPodMounted = weaponName.toLowerCase().includes('(omnipod)');
        if (isOmniPodMounted) {
          weaponName = weaponName.replace(/\s*\(omnipod\)\s*/i, '').trim();
        }

        weapons.push({
          id: normalizeEquipmentId(weaponName),
          location,
          ...(isOmniPodMounted && { isOmniPodMounted: true }),
        });
      }
    }
  }

  return weapons;
}

function padSlots(
  slots: (string | null)[],
  location: string,
): (string | null)[] {
  const expectedCount = SLOT_COUNTS[location] || 12;
  const result = [...slots];

  if (result.length > expectedCount) {
    return result.slice(0, expectedCount);
  }

  while (result.length < expectedCount) {
    result.push(null);
  }

  return result;
}

export function parseCriticalSlots(
  lines: string[],
): Record<string, (string | null)[]> {
  const criticalSlots: Record<string, (string | null)[]> = {};

  let currentLocation: string | null = null;
  let currentSlots: (string | null)[] = [];

  for (const line of lines) {
    for (const [header, location] of Object.entries(LOCATION_HEADERS)) {
      if (line.trim() === header) {
        if (currentLocation) {
          criticalSlots[currentLocation] = padSlots(
            currentSlots,
            currentLocation,
          );
        }
        currentLocation = location;
        currentSlots = [];
        break;
      }
    }

    // MegaMek trims every line before reading it (MtfFile.java:737).
    if (currentLocation && !line.trim().endsWith(':') && line.trim() !== '') {
      const slotContent = line.trim();

      if (slotContent.startsWith('#')) {
        continue;
      }

      if (
        /^nocrit:/i.test(slotContent) ||
        (slotContent.includes(':') &&
          !/:SIZE:/i.test(slotContent) &&
          !slotContent.startsWith('-') &&
          !slotContent.includes('('))
      ) {
        if (currentLocation) {
          criticalSlots[currentLocation] = padSlots(
            currentSlots,
            currentLocation,
          );
        }
        currentLocation = null;
        continue;
      }

      if (slotContent === '-Empty-') {
        currentSlots.push(null);
      } else {
        currentSlots.push(slotContent);
      }
    }
  }

  if (currentLocation) {
    criticalSlots[currentLocation] = padSlots(currentSlots, currentLocation);
  }

  return criticalSlots;
}

export function parseQuirks(lines: string[]): string[] {
  const quirks: string[] = [];

  for (const line of lines) {
    if (line.startsWith('quirk:')) {
      const quirk = line.substring(6).trim();
      if (quirk) {
        quirks.push(quirk);
      }
    }
  }

  return quirks;
}

export function parseFluff(lines: string[]): ISerializedFluff {
  const fluff: Record<string, string | Record<string, string>> = {};

  const fluffFields = [
    'overview',
    'capabilities',
    'history',
    'deployment',
    'manufacturer',
    'primaryfactory',
  ];

  for (const field of fluffFields) {
    const value = parseField(lines, field);
    if (value) {
      const key = field === 'primaryfactory' ? 'primaryFactory' : field;
      fluff[key] = value;
    }
  }

  const systemManufacturer: Record<string, string> = {};
  for (const line of lines) {
    if (line.startsWith('systemmanufacturer:')) {
      const content = line.substring(19).trim();
      const match = content.match(/^([A-Z_]+):(.+)$/);
      if (match) {
        systemManufacturer[itemAt(match, 1)] = itemAt(match, 2).trim();
      }
    }
  }

  if (Object.keys(systemManufacturer).length > 0) {
    fluff.systemManufacturer = systemManufacturer;
  }

  return fluff as ISerializedFluff;
}
