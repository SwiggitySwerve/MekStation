import type { MechLocation } from '../src/utils/construction/battleValueCalculations';

import { mapMechLocation } from '../src/services/units/unitLoaderService/componentMappers';
import { getLocationAbbreviation } from '../src/types/construction/mechConfigHelpers';

/** Keep physical locations distinct when joining saved, native and editor facts. */
export function mechBVLocationCode(key: string): string {
  const location = mapMechLocation(key);
  return location === undefined ? key : getLocationAbbreviation(location);
}

/** The explosive-penalty model treats quad front/rear legs as arms/legs. */
export function toMechLoc(key: string): MechLocation | null {
  const code = mechBVLocationCode(key);
  switch (code) {
    case 'FLL':
      return 'LA';
    case 'FRL':
      return 'RA';
    case 'RLL':
      return 'LL';
    case 'RRL':
      return 'RL';
    case 'HD':
    case 'CT':
    case 'LT':
    case 'RT':
    case 'LA':
    case 'RA':
    case 'LL':
    case 'RL':
      return code;
    default:
      return null;
  }
}
export function isRearLoc(l: string): boolean {
  const lo = l.toLowerCase();
  return lo.includes('rear') || lo.includes('(r)');
}

export function normalizeCritName(s: string): string {
  return (
    s
      .replace(/\s*\(R\)/g, '')
      .replace(/\s*\(T\)/g, '')
      .replace(/\s*\(omnipod\)/gi, '')
      .trim()
      .toLowerCase()
      // Match the whole tech label before its abbreviation (CLMG.java:59,
      // CLLightMG.java:60, CLHeavyMG.java:60 at 48fcb2f64). CLAnti… is CL + Anti….
      .replace(/^(?:clan\b|is|cl)\s*/, '')
      .replace(/[^a-z0-9]/g, '')
  );
}

export function normalizeEquipId(s: string): string {
  return s
    .replace(/^\d+-/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}
