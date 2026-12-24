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

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  type IVehicleMountedEquipment,
  type ITurretConfiguration,
  TurretType,
} from '@/types/unit/VehicleInterfaces';
import { itemAt } from '@/utils/indexed';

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
  const mountToken = itemAt(equipmentName.split(/:size:|:shots/i), 0).trim();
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
    Object.entries(source.equipmentByLocation)
      .filter(([, mounts]) => mounts?.length > 0)
      .map(([location]) =>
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

// =============================================================================
// Location Legality
// =============================================================================

// =============================================================================
// Mount Validation
// =============================================================================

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
