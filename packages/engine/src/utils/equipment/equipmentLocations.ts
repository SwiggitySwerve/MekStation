/**
 * Native inventory location abbreviations from MegaMek 48fcb2f6
 * Tank, SuperHeavyTank, Aero and SmallCraft.getLocationAbbreviations().
 * Tank.java:174-177,206-210,1607-1615 and SmallCraft.java:75-78.
 * Dual turrets use RT and FT. Older TU anchors are normalized in the renderer.
 */
const VEHICLE_LOCATIONS: Readonly<Record<string, string>> = {
  Front: 'FR',
  Left: 'LS',
  Right: 'RS',
  Rear: 'RR',
  Body: 'BD',
  'Front Left': 'FRLS',
  'Front Right': 'FRRS',
  'Rear Left': 'RRLS',
  'Rear Right': 'RRRS',
  Turret: 'TU',
  'Turret 2': 'FT',
  Rotor: 'RO',
  Chin: 'TU',
};
const AEROSPACE_LOCATIONS: Readonly<Record<string, string>> = {
  NOSE: 'NOS',
  LEFT_WING: 'LWG',
  RIGHT_WING: 'RWG',
  AFT: 'AFT',
  WINGS: 'WNG',
  FUSELAGE: 'FSLG',
  LEFT_SIDE: 'LS',
  RIGHT_SIDE: 'RS',
  HULL: 'HULL',
};

export function getVehicleEquipmentLocationAbbr(
  location: string,
  dualTurret: boolean,
): string {
  return location === 'Turret' && dualTurret
    ? 'RT'
    : (VEHICLE_LOCATIONS[location] ?? location);
}

/** Takes the contract arc returned by the public editor/contract arc mapper. */
export function getAerospaceEquipmentLocationAbbr(contractArc: string): string {
  return AEROSPACE_LOCATIONS[contractArc] ?? contractArc;
}

/**
 * Whether a unit file's location abbreviation names the contract location
 * ("TU" and "TURRET", "NOS" and "NOSE"). The dual turret codes are
 * Tank.java:177: RT is the rear turret, FT the front one.
 */
export function isEquipmentLocationCode(
  code: string,
  location: string,
): boolean {
  // The digit stays: "TURRET_2" is the front turret of two.
  const plain = (value: string) =>
    value.replace(/[^a-z0-9]/gi, '').toUpperCase();
  const tag = plain(location);
  if (code === 'RT') return tag === 'TURRET';
  if (code === 'FT') return tag === 'TURRET2';
  return [VEHICLE_LOCATIONS, AEROSPACE_LOCATIONS].some((table) =>
    Object.entries(table).some(
      ([name, abbr]) => abbr === code && plain(name) === tag,
    ),
  );
}
