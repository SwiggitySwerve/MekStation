/** The location names of an MTF file and the keys MekStation stores them under. */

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
