export {
  mapEngineType,
  mapArmorType,
  mapGyroType,
  mapCockpitType,
  mapHeatSinkType,
  mapRulesLevel,
} from './MTFVocabulary';

import { normalizeEquipmentId as normalizeCatalogEquipmentId } from '@/utils/construction/equipmentBV/normalization';

export function mapEraFromYear(year: number): string {
  if (year < 2005) return 'EARLY_SPACEFLIGHT';
  if (year < 2570) return 'AGE_OF_WAR';
  if (year < 2781) return 'STAR_LEAGUE';
  if (year < 2901) return 'EARLY_SUCCESSION_WARS';
  if (year < 3020) return 'LATE_SUCCESSION_WARS';
  if (year < 3050) return 'RENAISSANCE';
  if (year < 3061) return 'CLAN_INVASION';
  if (year < 3068) return 'CIVIL_WAR';
  if (year < 3081) return 'JIHAD';
  if (year < 3151) return 'DARK_AGE';
  return 'IL_CLAN';
}

export function mapTechBase(techBase: string): string {
  const lower = techBase.toLowerCase();
  if (lower.includes('mixed')) return 'MIXED';
  if (lower.includes('clan')) return 'CLAN';
  return 'INNER_SPHERE';
}

export function mapStructureType(
  structure: string,
  nativeLocation?: string,
  clanDefault = false,
): string {
  if (
    nativeLocation !== undefined &&
    !/^(?:(?:IS|Clan) )?(?:Standard|Endo[ -]Steel|Endo[ -]Composite|Reinforced|Composite|Industrial)(?: Structure)?$/i.test(
      structure.trim(),
    )
  ) {
    throw new Error(
      `Unknown structure type for ${nativeLocation}: ${structure}`,
    );
  }
  const lower = (
    nativeLocation !== undefined &&
    clanDefault &&
    !/^(?:IS|Clan) /i.test(structure.trim())
      ? `Clan ${structure}`
      : structure
  ).toLowerCase();
  if (lower.includes('endo') && lower.includes('composite'))
    return nativeLocation !== undefined && lower.includes('clan')
      ? 'ENDO_COMPOSITE_CLAN'
      : 'ENDO_COMPOSITE';
  if (lower.includes('endo') && lower.includes('clan'))
    return 'ENDO_STEEL_CLAN';
  if (lower.includes('endo')) return 'ENDO_STEEL';
  if (lower.includes('reinforced')) return 'REINFORCED';
  if (lower.includes('composite')) return 'COMPOSITE';
  if (lower.includes('industrial')) return 'INDUSTRIAL';
  return 'STANDARD';
}

export function mapConfiguration(configuration: string): string {
  // Only the recognized Omni suffix is removable. FrankenMek carries location
  // structure/source-mass rules absent from the current serialized model.
  return configuration.replace(
    /^(Biped|Quad|Tripod|LAM|QuadVee)\s+omni(?:mek|mech)$/i,
    '$1',
  );
}

function slugEquipmentId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[()]/g, '')
    .replace(/\//g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function normalizeEquipmentId(name: string): string {
  const normalized = normalizeCatalogEquipmentId(name);
  return /[\s()]/.test(normalized) ? slugEquipmentId(normalized) : normalized;
}

/** MTF location codes for mek body locations (armor and structure lines). */
export const MTF_LOCATION_CODES: Readonly<Record<string, string>> = {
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

/** A mek location key as an enum key: an MTF code (`FLL`, as catalog Quad
 * JSON keys armor), a location name (`Front Left Leg`, as an editor save
 * keys it) or an enum key, which is returned as it is. */
export function normalizeLocation(location: string): string {
  const code = MTF_LOCATION_CODES[location];
  if (code) return code;
  const locationMap: Record<string, string> = {
    'Left Arm': 'LEFT_ARM',
    'Right Arm': 'RIGHT_ARM',
    'Left Torso': 'LEFT_TORSO',
    'Right Torso': 'RIGHT_TORSO',
    'Center Torso': 'CENTER_TORSO',
    Head: 'HEAD',
    'Left Leg': 'LEFT_LEG',
    'Right Leg': 'RIGHT_LEG',
    'Front Left Leg': 'FRONT_LEFT_LEG',
    'Front Right Leg': 'FRONT_RIGHT_LEG',
    'Rear Left Leg': 'REAR_LEFT_LEG',
    'Rear Right Leg': 'REAR_RIGHT_LEG',
  };

  return locationMap[location] || location.toUpperCase().replace(/\s+/g, '_');
}

export function generateUnitId(chassis: string, model: string): string {
  return `${chassis}-${model}`
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[()]/g, '')
    .replace(/\//g, '-');
}
