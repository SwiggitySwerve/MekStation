/** The location names of an MTF file and the keys MekStation stores them under. */

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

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

/** The location name of each enum key an MTF file can have. */
export const MTF_LOCATION_NAMES: Readonly<Record<string, string>> =
  Object.fromEntries(
    Object.values(MTF_LOCATION_CODES).map((key) => [
      key,
      MechLocation[key as keyof typeof MechLocation],
    ]),
  );

/** A mek location key as an enum key: an MTF code (`FLL`, as catalog Quad
 * JSON keys armor), a location name (`Front Left Leg`, as an editor save
 * keys it) or an enum key, which is returned as it is. */
export function normalizeLocation(location: string): string {
  const code = MTF_LOCATION_CODES[location];
  return code || location.toUpperCase().replace(/\s+/g, '_');
}
