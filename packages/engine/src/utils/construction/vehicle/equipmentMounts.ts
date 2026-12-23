/**
 * Vehicle Equipment Mounting Rules
 *
 * Enforces legal mounting arcs for weapons and equipment on combat vehicles.
 *
 * Rules (TechManual):
 * - Sponson turrets fire forward-side arcs only (Front + Left or Front + Right)
 *   → equipment cannot be mounted in a Rear-arc sponson
 * - Standard turret: 360° arc, any combat vehicle with a turret
 * - Chin turret: VTOL only
 * - Rear-mounted weapons fire the rear arc
 * - Body location: internal components only (no weapons)
 * - Rotor: VTOL only, no weapons (structural component)
 * - Pod-mounted flag for OmniVehicles
 */

import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { IBlkDocument } from '@/types/formats/BlkFormat';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  IVehicleMountedEquipment,
  ITurretConfiguration,
  TurretType,
} from '@/types/unit/VehicleInterfaces';

/**
 * A Clan CASE source identity in any spelling (`CLCASE`, `clcase`,
 * `Clan CASE:OMNI`). The catalog carries only the IS item, which these resolve
 * to (MiscType.java:4709-4715 IS 0.5 t; :4774-4780 Clan 0 t at 48fcb2f6).
 */
export function isClanCaseSourceId(sourceId: string): boolean {
  return /^cl(?:an)?[- ]?case(?::omni)?$/i.test(sourceId);
}

/** A source token expires when the resolved equipment ID is replaced. */
export function getVehicleSourceIdentity(
  mount: Pick<IVehicleMountedEquipment, 'equipmentId' | 'sourceIdentity'>,
): IVehicleMountedEquipment['sourceIdentity'] {
  const source = mount.sourceIdentity;
  return source && source.resolvedId === mount.equipmentId ? source : undefined;
}

/** Combat-vehicle mount flags from a BLK location label, including sponsons. */
export function getVehicleMountFlags(
  locationKey: string,
  equipmentName = '',
  chinTurret = false,
): {
  isRearMounted: boolean;
  isTurretMounted: boolean;
  isSponsonMounted: boolean;
  isChinTurretMounted: boolean;
  isPintleTurretMounted: boolean;
  isOmniPodMounted: boolean;
} {
  const label = locationKey.toLowerCase();
  // BLKFile.java:289-300,1487-1509: decorators describe a mount, not its ID.
  const mountToken = equipmentName.split(/:size:|:shots/i)[0].trim();
  const token = mountToken.replace(/:omni$/i, '').trim();
  const isTurretMounted = label.includes('turret') || label.includes('chin');
  return {
    // Rear Turret is the rear turret, not a rear-facing mount (Tank.java:127-130).
    isRearMounted:
      (label.includes('rear') && !label.includes('turret')) ||
      /^\(r\)\s*/i.test(token) ||
      /^r-/i.test(token),
    isTurretMounted,
    isSponsonMounted: label.includes('sponson') || /\(st\)$|-st$/i.test(token),
    isChinTurretMounted:
      isTurretMounted && (chinTurret || label.includes('chin')),
    isPintleTurretMounted: /\(pt\)$|-pt$/i.test(token),
    isOmniPodMounted: /:omni$/i.test(mountToken),
  };
}

/**
 * Nonempty primary blocks, a Turret armor value in the source layout, or an
 * explicit type install a primary turret; a Turret 2 armor value makes it dual
 * (BLKTankFile.java:185-186,191-192).
 */
export function getPrimaryVehicleTurretType(
  occupiedLocations: readonly string[],
  explicitType?: string,
  armorLayout?: { hasTurret: boolean; hasSecondTurret: boolean },
): TurretType | undefined {
  const hasPrimary =
    armorLayout?.hasTurret === true ||
    occupiedLocations.some(
      (location) => location === 'Turret' || location === 'Turret Equipment',
    );
  if (!hasPrimary && !explicitType) return undefined;
  if (armorLayout?.hasSecondTurret || explicitType?.toLowerCase() === 'dual')
    return TurretType.DUAL;
  if (explicitType?.toLowerCase() === 'chin') return TurretType.CHIN;
  return TurretType.SINGLE;
}

/** Shared imported turret configuration; no capacity cap (owner ruling 5). */
export function getPrimaryVehicleTurretConfiguration(
  source: Pick<IBlkDocument, 'tonnage' | 'equipmentByLocation'>,
  explicitType?: string,
  layoutArmor?: Readonly<Record<string, number>>,
  chinTurret = false,
): ITurretConfiguration | undefined {
  const type = getPrimaryVehicleTurretType(
    Object.keys(source.equipmentByLocation)
      .filter((location) => source.equipmentByLocation[location]?.length > 0)
      .map((location) =>
        chinTurret && location === 'Chin' ? 'Turret' : location,
      ),
    explicitType,
    {
      hasTurret: layoutArmor?.[VehicleLocation.TURRET] !== undefined,
      hasSecondTurret: layoutArmor?.[VehicleLocation.TURRET_2] !== undefined,
    },
  );
  if (type === undefined) return undefined;
  return {
    type: chinTurret ? TurretType.CHIN : type,
    rotationArc: chinTurret ? 180 : 360,
  };
}

/** Only an accepted second armor slot installs a separate secondary turret. */
export function getSecondaryVehicleTurretConfiguration(
  primary: ITurretConfiguration | undefined,
  layoutArmor?: Readonly<Record<string, number>>,
): ITurretConfiguration | undefined {
  return primary && layoutArmor?.[VehicleLocation.TURRET_2] !== undefined
    ? { type: TurretType.SINGLE, rotationArc: primary.rotationArc }
    : undefined;
}

// =============================================================================
// Mount Result
// =============================================================================

export interface MountResult {
  success: boolean;
  errors: Array<{ ruleId: string; message: string }>;
}

// =============================================================================
// Location Legality
// =============================================================================

/**
 * Return the set of locations that are valid for weapon/equipment mounting
 * given the vehicle's current configuration.
 */
export function getLegalMountingLocations(
  motionType: GroundMotionType,
  turretType: TurretType,
  _isOmni: boolean,
): Array<VehicleLocation | VTOLLocation> {
  const isVTOL = motionType === GroundMotionType.VTOL;
  const locations: Array<VehicleLocation | VTOLLocation> = [
    VehicleLocation.FRONT,
    VehicleLocation.LEFT,
    VehicleLocation.RIGHT,
    VehicleLocation.REAR,
    VehicleLocation.BODY,
  ];

  // Turret location only exists when a turret is configured
  if (turretType !== TurretType.NONE) {
    locations.push(VehicleLocation.TURRET);
  }

  // Rotor is a VTOL-only structural location — no weapons allowed there
  if (isVTOL) {
    locations.push(VTOLLocation.ROTOR);
  }

  return locations;
}

/**
 * Check whether a sponson mount in a given location is legal.
 *
 * Sponsons fire forward-side arcs: Left sponson = Front+Left, Right sponson = Front+Right.
 * Equipment cannot be mounted in a Rear arc from a sponson.
 */
export function isSponsonMountLegal(
  location: VehicleLocation | VTOLLocation,
  turretType: TurretType,
): boolean {
  const isSponson =
    turretType === TurretType.SPONSON_LEFT ||
    turretType === TurretType.SPONSON_RIGHT;

  if (!isSponson) return true; // Not a sponson — rule doesn't apply

  // Sponsons cannot mount equipment in the Rear arc
  if (location === VehicleLocation.REAR) {
    return false;
  }

  return true;
}

// =============================================================================
// Mount Validation
// =============================================================================

/**
 * Validate a single equipment mount attempt.
 *
 * Checks:
 * 1. Location is valid for this vehicle configuration
 * 2. Sponson arc legality (no Rear mounts on sponsons)
 * 3. Rotor is structural-only (no weapons)
 * 4. Body is for internal components (no turret-mounted body equipment)
 */
export function validateEquipmentMount(
  location: VehicleLocation | VTOLLocation,
  motionType: GroundMotionType,
  turretType: TurretType,
  isTurretMounted: boolean,
  isWeapon: boolean,
): MountResult {
  const errors: Array<{ ruleId: string; message: string }> = [];

  // Rule: Rotor is structural — no weapons allowed
  if (location === VTOLLocation.ROTOR && isWeapon) {
    errors.push({
      ruleId: 'VAL-VEHICLE-MOUNT',
      message:
        'Weapons cannot be mounted on the Rotor (structural component only)',
    });
  }

  // Rule: Chin turret only valid on VTOLs
  if (
    isTurretMounted &&
    turretType === TurretType.CHIN &&
    motionType !== GroundMotionType.VTOL
  ) {
    errors.push({
      ruleId: 'VAL-VEHICLE-MOUNT',
      message: 'Chin turret is only available on VTOL vehicles',
    });
  }

  // Rule: Sponson arc — no Rear mounts
  if (!isSponsonMountLegal(location, turretType)) {
    errors.push({
      ruleId: 'VAL-VEHICLE-MOUNT',
      message: `Sponson turrets fire forward-side arcs only — equipment cannot be mounted in the ${location} arc`,
    });
  }

  // Rule: Turret location only valid when turret is configured
  if (
    (location === VehicleLocation.TURRET || isTurretMounted) &&
    turretType === TurretType.NONE
  ) {
    errors.push({
      ruleId: 'VAL-VEHICLE-MOUNT',
      message:
        'Cannot mount equipment in Turret — no turret configured on this vehicle',
    });
  }

  return {
    success: errors.length === 0,
    errors,
  };
}

// =============================================================================
// Equipment Weight Helpers
// =============================================================================

/**
 * Compute total weight of equipment mounted in the turret location.
 * Used to derive turret structure weight.
 */
export function computeTurretEquipmentWeight(
  equipment: ReadonlyArray<{ isTurretMounted: boolean; weight?: number }>,
): number {
  return equipment
    .filter((e) => e.isTurretMounted)
    .reduce((sum, e) => sum + (e.weight ?? 0), 0);
}
