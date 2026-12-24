/** Turns stored quirk ids and weapon quirk keys into words for a player. */
import { mapLocation } from '@/services/conversion/LocationMappings';
import { findQuirk } from '@/utils/gameplay/quirkModifiers/catalog';
import { parseNativeWeaponQuirkKey } from '@/utils/serialization/weaponQuirkParsing';

/** Codes of the other unit families, which mapLocation does not hold. */
const OTHER_LOCATIONS: Readonly<Record<string, string>> = {
  NOS: 'Nose',
  AFT: 'Aft',
  LWG: 'Left Wing',
  RWG: 'Right Wing',
  FR: 'Front',
  RR: 'Rear',
  LS: 'Left Side',
  RS: 'Right Side',
  TU: 'Turret',
  Squad: 'Squad',
  Point: 'Point',
};

const locationName = (code: string): string =>
  mapLocation(code) ?? OTHER_LOCATIONS[code] ?? code;

export interface IQuirkWords {
  readonly name: string;
  /** Undefined for an id the quirk list does not hold. */
  readonly isPositive?: boolean;
  readonly effect: string;
}

/** Obsolete's years take turns: production stops, then starts again. */
const obsoleteYear = (year: string, at: number): string =>
  at === 0 ? year : `${at % 2 === 1 ? 'Made Again' : 'Stopped Again'} ${year}`;

/** A unit or weapon quirk id; a suffix names locations or a year. */
export function describeQuirk(id: string): IQuirkWords {
  const entry = findQuirk(id);
  if (!entry) return { name: id, effect: 'Not a quirk MekStation knows' };
  const [, ...suffix] = id.split(':');
  const parts = suffix.join(' ').split(/[ ,]+/).filter(Boolean);
  const detail =
    entry.id === 'obsolete' ? parts.map(obsoleteYear) : parts.map(locationName);
  return {
    name:
      detail.length > 0 ? `${entry.name} (${detail.join(', ')})` : entry.name,
    isPositive: entry.isPositive,
    effect: entry.combatEffect,
  };
}

/** "CLERMediumLaser" reads "Clan ER Medium Laser"; a plain name is kept. */
function weaponName(token: string): string {
  const internal = /^(IS|CL)(?=[A-Z])(.*)$/.exec(token);
  if (!internal) return token;
  const words = internal[2]
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/^ER(?=[A-Z])/, 'ER ');
  return internal[1] === 'CL' ? `Clan ${words}` : words;
}

/**
 * The weapon and location of a native `LOCATION:SLOT:WEAPON` key. A key saved
 * without a slot is the weapon's name and is shown as it stands.
 */
export function describeWeaponKey(key: string): string {
  const native = parseNativeWeaponQuirkKey(key);
  return native
    ? `${weaponName(native.weapon)} — ${locationName(native.location)}`
    : key;
}
