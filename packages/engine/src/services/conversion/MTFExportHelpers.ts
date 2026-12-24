export { formatEngineType, formatArmorType } from './MTFVocabulary';

import type {
  ISerializedFluff,
  ISerializedStructure,
  ISerializedUnit,
} from '@/types/unit/UnitSerialization';

import {
  CockpitType,
  getNativeCockpitType,
  getCockpitDefinition,
} from '@/types/construction/CockpitType';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';
import { defaultFrankenTonnage } from '@/utils/construction/structureCalculations';
import { itemAt } from '@/utils/indexed';
import { parseNativeWeaponQuirkKey } from '@/utils/serialization/weaponQuirkParsing';

import { MTF_LOCATION_CODES, normalizeLocation } from './MTFParser.mapping';
import { formatPatchworkArmor } from './MTFVocabulary';

const BIPED_LOCATION_ORDER = [
  'LEFT_ARM',
  'RIGHT_ARM',
  'LEFT_TORSO',
  'RIGHT_TORSO',
  'CENTER_TORSO',
  'HEAD',
  'LEFT_LEG',
  'RIGHT_LEG',
];

const QUAD_LOCATION_ORDER = [
  'FRONT_LEFT_LEG',
  'FRONT_RIGHT_LEG',
  'LEFT_TORSO',
  'RIGHT_TORSO',
  'CENTER_TORSO',
  'HEAD',
  'REAR_LEFT_LEG',
  'REAR_RIGHT_LEG',
];

const TRIPOD_LOCATION_ORDER = [
  'LEFT_ARM',
  'RIGHT_ARM',
  'LEFT_TORSO',
  'RIGHT_TORSO',
  'CENTER_TORSO',
  'HEAD',
  'LEFT_LEG',
  'RIGHT_LEG',
  'CENTER_LEG',
];

const LOCATION_NAMES: Record<string, string> = {
  LEFT_ARM: 'Left Arm',
  RIGHT_ARM: 'Right Arm',
  LEFT_TORSO: 'Left Torso',
  RIGHT_TORSO: 'Right Torso',
  CENTER_TORSO: 'Center Torso',
  HEAD: 'Head',
  LEFT_LEG: 'Left Leg',
  RIGHT_LEG: 'Right Leg',
  FRONT_LEFT_LEG: 'Front Left Leg',
  FRONT_RIGHT_LEG: 'Front Right Leg',
  REAR_LEFT_LEG: 'Rear Left Leg',
  REAR_RIGHT_LEG: 'Rear Right Leg',
  CENTER_LEG: 'Center Leg',
};

export const MTF_SLOTS_PER_LOCATION = 12;

export function writeLicenseHeader(lines: string[]): void {
  lines.push(
    '# MegaMek Data (C) 2025 by The MegaMek Team is licensed under CC BY-NC-SA 4.0.',
  );
  lines.push(
    '# To view a copy of this license, visit https://creativecommons.org/licenses/by-nc-sa/4.0/',
  );
  lines.push('#');
  lines.push(
    '# NOTICE: The MegaMek organization is a non-profit group of volunteers',
  );
  lines.push('# creating free software for the BattleTech community.');
  lines.push('#');
  lines.push(
    '# MechWarrior, BattleMech, `Mech and AeroTech are registered trademarks',
  );
  lines.push('# of The Topps Company, Inc. All Rights Reserved.');
  lines.push('#');
  lines.push(
    '# Catalyst Game Labs and the Catalyst Game Labs logo are trademarks of',
  );
  lines.push('# InMediaRes Productions, LLC.');
  lines.push('#');
  lines.push(
    '# MechWarrior Copyright Microsoft Corporation. MegaMek Data was created under',
  );
  lines.push('# Microsoft\'s "Game Content Usage Rules"');
  lines.push(
    '# <https://www.xbox.com/en-US/developers/rules> and it is not endorsed by or',
  );
  lines.push('# affiliated with Microsoft.');
  lines.push('');
}

export function formatConfig(
  config: string,
  isOmni?: boolean,
  isFrankenMek?: boolean,
): string {
  const configMap: Record<string, string> = {
    BIPED: 'Biped',
    QUAD: 'Quad',
    TRIPOD: 'Tripod',
    LAM: 'LAM',
    QUADVEE: 'QuadVee',
  };
  const baseConfig = configMap[config] || config;
  if (isOmni) {
    return `${baseConfig} Omnimech`;
  }
  if (isFrankenMek) return `${baseConfig} FrankenMek`;
  return baseConfig;
}

export function formatTechBase(
  techBase: string,
  chassisTechBase?: NonNullable<
    ISerializedUnit['componentTechBases']
  >['chassis'],
): string {
  if (techBase === 'CLAN') return 'Clan';
  if (techBase === 'MIXED') {
    // MegaMek 48fcb2f64: MtfFile.java:867-906; Mek.java:5184-5190.
    // MML 62bf193: BasicInfoView.java:638-655; BMStructureTab.java:773-802.
    if (chassisTechBase === 'INNER_SPHERE') return 'Mixed (IS Chassis)';
    if (chassisTechBase === 'CLAN') return 'Mixed (Clan Chassis)';
    throw new Error(
      'Cannot export MIXED: missing or invalid chassis-tech-context (typed current IS or Clan chassis base)',
    );
  }
  return 'Inner Sphere';
}

/** Native MTF cockpit name; omit only the complete Standard pair. */
export function formatCockpitType(
  cockpit: ISerializedUnit['cockpit'],
  gyroType: ISerializedUnit['gyro']['type'],
): string | undefined {
  const type =
    typeof cockpit === 'string' ? getNativeCockpitType(cockpit) : undefined;
  const definition = type ? getCockpitDefinition(type) : undefined;
  if (!definition)
    throw new Error(`Cannot export cockpit identity: ${cockpit}`);

  // MegaMek 48fcb2f64 Mek.java:5152-5153,5312-5318. MML 62bf193
  // UnitUtil.java:2001-2003 delegates to this writer. The gyro context is its
  // canonical serialized token, never a loader's fallback-to-Standard guess.
  if (type === CockpitType.STANDARD && gyroType === 'STANDARD')
    return undefined;
  return definition.name;
}

/** Mek.GYRO_STRING (MegaMek 48fcb2f64 Mek.java:185-186): the full names the
 * writer emits (Mek.java:5316-5318), read back by MtfFile.java:252-259. */
export function formatGyroType(
  gyroType: ISerializedUnit['gyro']['type'],
): string {
  const name = Object.entries(vocabulary.gyro).find(
    ([full, type]) =>
      type === gyroType && (full.endsWith(' Gyro') || full === 'None'),
  )?.[0];
  if (!name) throw new Error(`Cannot export gyro identity: ${gyroType}`);
  return name;
}

/** Native `LOCATION:SLOT:WEAPON` keys as Mek.java:5241-5247 writes them,
 * read back by MtfFile.java:645-649. A legacy name key has no slot to place
 * it, so it is not written (the saved-design download reports it). */
export function formatWeaponQuirkLines(
  weaponQuirks: ISerializedUnit['weaponQuirks'],
): string[] {
  const lines: string[] = [];
  for (const [key, quirks] of Object.entries(weaponQuirks ?? {})) {
    const native = parseNativeWeaponQuirkKey(key);
    if (!native) continue;
    for (const quirk of quirks) {
      lines.push(
        `weaponquirk:${quirk}:${native.location}:${native.slot}:${native.weapon}`,
      );
    }
  }
  return lines;
}

export function formatRulesLevel(rulesLevel: string): string {
  const level = Object.entries(vocabulary.rulesLevel).find(
    ([, name]) => name === rulesLevel,
  );
  return level?.[0] ?? '2';
}

export function formatStructureType(structureType: string): string {
  const typeMap: Record<string, string> = {
    STANDARD: 'IS Standard',
    ENDO_STEEL: 'IS Endo Steel',
    ENDO_STEEL_IS: 'IS Endo Steel',
    ENDO_STEEL_CLAN: 'Clan Endo Steel',
    ENDO_COMPOSITE: 'Endo-Composite',
    REINFORCED: 'Reinforced',
    COMPOSITE: 'Composite',
    INDUSTRIAL: 'Industrial',
  };
  return typeMap[structureType] || 'IS Standard';
}

/** Whether the locations come from different 'Mechs (a FrankenMek). */
export function isFrankenStructure(structure: ISerializedStructure): boolean {
  return (
    structure.locationTonnage !== undefined ||
    structure.typeByLocation !== undefined
  );
}

/**
 * The structure lines (Mek.java:5262-5287). A FrankenMek also states the
 * tonnage each location was built for, and its type when they differ, which
 * makes the whole structure `Hybrid`.
 */
export function formatStructureLines(
  { structure, tonnage }: Pick<ISerializedUnit, 'structure' | 'tonnage'>,
  locationOrder: readonly string[],
): string[] {
  if (!isFrankenStructure(structure)) {
    return [`structure:${formatStructureType(structure.type)}`];
  }
  const locations = locationOrder.map((location) => ({
    code: Object.entries(MTF_LOCATION_CODES).find(
      ([, name]) => name === location,
    )?.[0],
    type: formatStructureType(
      structure.typeByLocation?.[location] ?? structure.type,
    ),
    tonnage:
      structure.locationTonnage?.[location] ?? defaultFrankenTonnage(tonnage),
  }));
  const hybrid = locations.some(
    ({ type }) => type !== itemAt(locations, 0).type,
  );
  return [
    `structure:${hybrid ? 'Hybrid' : itemAt(locations, 0).type}`,
    ...locations.map(
      (entry) =>
        `${entry.code} structure:${hybrid ? `${entry.type}:` : ''}${entry.tonnage}`,
    ),
  ];
}

/** The heat sink name Mek.java:5337-5362 writes. A Clan unit's plain DOUBLE is
 * a Clan double heat sink, as the loader reads it (MtfFile.java:574-592). */
export function formatHeatSinkType(hsType: string, techBase: string): string {
  const type =
    hsType === 'DOUBLE_IS'
      ? 'DOUBLE'
      : hsType === 'DOUBLE' && techBase === 'CLAN'
        ? 'DOUBLE_CLAN'
        : hsType;
  const name = Object.entries(vocabulary.heatSink).find(
    ([, identity]) => identity === type,
  );
  return name?.[0] ?? 'Single';
}

export function getLocationOrder(configuration: string): string[] {
  const config = configuration.toUpperCase();
  if (config.startsWith('QUAD') || config === 'QUADVEE') {
    return QUAD_LOCATION_ORDER;
  }
  if (config.startsWith('TRIPOD')) {
    return TRIPOD_LOCATION_ORDER;
  }
  return BIPED_LOCATION_ORDER;
}

export function getLocationDisplayName(location: string): string {
  return LOCATION_NAMES[location] || location;
}

/** Each Patchwork location's armor name (Mek.java:5385-5403), or undefined for
 * uniform armor. A location with no stated side takes the unit's own. */
export function patchworkArmorNames(
  unit: Pick<ISerializedUnit, 'armor' | 'techBase' | 'componentTechBases'>,
): ((location: string) => string) | undefined {
  if (unit.armor.type !== 'PATCHWORK') return undefined;
  const byLocation = <T>(map: Readonly<Record<string, T>> | undefined) =>
    new Map(
      Object.entries(map ?? {}).map(([key, value]) => [
        normalizeLocation(key),
        value,
      ]),
    );
  const types = byLocation(unit.armor.typeByLocation);
  const sides = byLocation(unit.armor.techBaseByLocation);
  const own =
    (unit.techBase === 'MIXED'
      ? unit.componentTechBases?.chassis
      : unit.techBase) === 'CLAN'
      ? 'CLAN'
      : 'INNER_SPHERE';
  const nameOf = (location: string): string => {
    const code = types.get(location);
    if (code === undefined)
      throw new Error(`Patchwork armor has no type for ${location}`);
    return formatPatchworkArmor(code, sides.get(location) ?? own);
  };
  Object.keys(unit.armor.allocation).map(normalizeLocation).forEach(nameOf);
  return nameOf;
}

export function writeArmorValues(
  lines: string[],
  allocation: Record<string, number | { front: number; rear: number }>,
  configuration: string,
  /** The armor name a Patchwork unit writes before a location's points. */
  patchwork?: (location: string) => string,
): void {
  const config = configuration.toUpperCase();
  const isQuad = config.startsWith('QUAD') || config === 'QUADVEE';

  const fieldMap: Record<string, string> = isQuad
    ? {
        FRONT_LEFT_LEG: 'FLL armor',
        FRONT_RIGHT_LEG: 'FRL armor',
        LEFT_TORSO: 'LT armor',
        RIGHT_TORSO: 'RT armor',
        CENTER_TORSO: 'CT armor',
        HEAD: 'HD armor',
        REAR_LEFT_LEG: 'RLL armor',
        REAR_RIGHT_LEG: 'RRL armor',
      }
    : {
        LEFT_ARM: 'LA armor',
        RIGHT_ARM: 'RA armor',
        LEFT_TORSO: 'LT armor',
        RIGHT_TORSO: 'RT armor',
        CENTER_TORSO: 'CT armor',
        HEAD: 'HD armor',
        LEFT_LEG: 'LL armor',
        RIGHT_LEG: 'RL armor',
      };

  if (config.startsWith('TRIPOD')) {
    fieldMap['CENTER_LEG'] = 'CL armor';
  }

  // An editor save keys the allocation by location name ("Left Arm"), and
  // catalog Quad and QuadVee JSON key the legs by MTF code ("FLL").
  const values = Object.fromEntries(
    Object.entries(allocation).map(([location, value]) => [
      normalizeLocation(location),
      value,
    ]),
  );

  for (const [location, field] of Object.entries(fieldMap)) {
    const value = values[location];
    if (value !== undefined) {
      const points = typeof value === 'number' ? value : value.front;
      const material = patchwork ? `${patchwork(location)}:` : '';
      lines.push(`${field}:${material}${points}`);
    }
  }

  const rearFieldMap: Record<string, string> = {
    LEFT_TORSO: 'RTL armor',
    RIGHT_TORSO: 'RTR armor',
    CENTER_TORSO: 'RTC armor',
  };

  for (const [location, field] of Object.entries(rearFieldMap)) {
    const value = values[location];
    if (value !== undefined && typeof value === 'object') {
      lines.push(`${field}:${value.rear}`);
    }
  }
}

export function formatEquipmentName(id: string): string {
  const nameMap: Record<string, string> = {
    'medium-laser': 'Medium Laser',
    'small-laser': 'Small Laser',
    'large-laser': 'Large Laser',
    'er-medium-laser': 'ER Medium Laser',
    'er-small-laser': 'ER Small Laser',
    'er-large-laser': 'ER Large Laser',
    ppc: 'PPC',
    'er-ppc': 'ER PPC',
    'lrm-5': 'LRM 5',
    'lrm-10': 'LRM 10',
    'lrm-15': 'LRM 15',
    'lrm-20': 'LRM 20',
    'srm-2': 'SRM 2',
    'srm-4': 'SRM 4',
    'srm-6': 'SRM 6',
    'ac-2': 'AC/2',
    'ac-5': 'AC/5',
    'ac-10': 'AC/10',
    'ac-20': 'AC/20',
    'machine-gun': 'Machine Gun',
    flamer: 'Flamer',
    'gauss-rifle': 'Gauss Rifle',
    'landing-gear': 'Landing Gear',
    avionics: 'Avionics',
  };

  if (nameMap[id]) {
    return nameMap[id];
  }

  return id
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function writeFluff(lines: string[], fluff: ISerializedFluff): void {
  if (fluff.overview) {
    lines.push(`overview:${fluff.overview}`);
    lines.push('');
  }
  if (fluff.capabilities) {
    lines.push(`capabilities:${fluff.capabilities}`);
    lines.push('');
  }
  if (fluff.deployment) {
    lines.push(`deployment:${fluff.deployment}`);
    lines.push('');
  }
  if (fluff.history) {
    lines.push(`history:${fluff.history}`);
    lines.push('');
  }
  if (fluff.manufacturer) {
    lines.push(`manufacturer:${fluff.manufacturer}`);
  }
  if (fluff.primaryFactory) {
    lines.push(`primaryfactory:${fluff.primaryFactory}`);
  }
  if (fluff.systemManufacturer) {
    for (const [system, manufacturer] of Object.entries(
      fluff.systemManufacturer,
    )) {
      lines.push(`systemmanufacturer:${system}:${manufacturer}`);
    }
  }
}
