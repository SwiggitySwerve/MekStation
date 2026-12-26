import type {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import type { CombatLocation } from '@/types/gameplay/CombatLocationTypes';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { TokenUnitType } from '@/types/gameplay';
import { getFrontCombatLocation } from '@/types/gameplay/CombatLocationHelpers';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

export const HULL_DOWN_LEG_WEAPON_BLOCKED_REASON =
  'Hull-down Meks cannot fire leg-mounted weapons';

export const HULL_DOWN_FRONT_WEAPON_BLOCKED_REASON =
  'Nearby terrain blocks front weapons.';

export const HULL_DOWN_KICK_BLOCKED_REASON = 'Attacker is hull down';

interface IWeaponWithMountLocation {
  readonly location?: string | null;
}

interface IWeaponWithVehicleMountLocation {
  readonly mode?: WeaponFireMode;
  readonly vehicleMountLocation?:
    | VehicleLocation
    | VTOLLocation
    | string
    | null;
}

interface IRepresentedVehicleAttackerInput {
  readonly unitType?: UnitType | string | null;
  readonly tokenUnitType?: TokenUnitType | null;
  readonly combatStateKind?: string | null;
}

const REPRESENTED_VEHICLE_UNIT_TYPE_KEYS: ReadonlySet<string> = new Set([
  'vehicle',
  'combatvehicle',
  'tank',
  'vtol',
  'supportvtol',
  'supportvehicle',
  'supporttank',
  'largesupporttank',
  'largesupportvehicle',
]);

function normalizeVehicleUnitTypeKey(
  unitType: UnitType | string | null | undefined,
): string | undefined {
  if (!unitType) return undefined;
  const key = unitType.toLowerCase().replace(/[^a-z0-9]/g, '');
  return key.length > 0 ? key : undefined;
}

export function isRepresentedVehicleAttacker({
  unitType,
  tokenUnitType,
  combatStateKind,
}: IRepresentedVehicleAttackerInput): boolean {
  if (
    combatStateKind === 'vehicle' ||
    tokenUnitType === TokenUnitType.Vehicle ||
    unitType === UnitType.VEHICLE ||
    unitType === UnitType.VTOL ||
    unitType === UnitType.SUPPORT_VEHICLE
  ) {
    return true;
  }
  const normalizedUnitType = normalizeVehicleUnitTypeKey(unitType);
  return (
    normalizedUnitType !== undefined &&
    REPRESENTED_VEHICLE_UNIT_TYPE_KEYS.has(normalizedUnitType)
  );
}

const MOUNT_LOCATION_ALIASES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    hd: 'head',
    h: 'head',
    ct: 'center_torso',
    c_torso: 'center_torso',
    center_torso: 'center_torso',
    lt: 'left_torso',
    l_torso: 'left_torso',
    left_torso: 'left_torso',
    rt: 'right_torso',
    r_torso: 'right_torso',
    right_torso: 'right_torso',
    la: 'left_arm',
    l_arm: 'left_arm',
    left_arm: 'left_arm',
    ra: 'right_arm',
    r_arm: 'right_arm',
    right_arm: 'right_arm',
    ll: 'left_leg',
    lleg: 'left_leg',
    l_leg: 'left_leg',
    left_leg: 'left_leg',
    rl: 'right_leg',
    rleg: 'right_leg',
    r_leg: 'right_leg',
    right_leg: 'right_leg',
    cl: 'center_leg',
    cleg: 'center_leg',
    c_leg: 'center_leg',
    center_leg: 'center_leg',
    fll: 'front_left_leg',
    front_left_leg: 'front_left_leg',
    fl_leg: 'front_left_leg',
    frl: 'front_right_leg',
    front_right_leg: 'front_right_leg',
    fr_leg: 'front_right_leg',
    rll: 'rear_left_leg',
    rear_left_leg: 'rear_left_leg',
    rr_leg: 'rear_right_leg',
    rrl: 'rear_right_leg',
    rear_right_leg: 'rear_right_leg',
  }),
);

export function normalizeWeaponMountLocation(
  location: string | null | undefined,
): string | undefined {
  if (!location) return undefined;
  // Unit states and rosters hold these names already, in either case.
  const known = MOUNT_LOCATION_ALIASES.get(location.toLowerCase());
  if (known) return known;

  const normalized = location
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!normalized) return undefined;

  return MOUNT_LOCATION_ALIASES.get(normalized) ?? normalized;
}

const REAR_TORSO_SHORTHAND: Readonly<Record<string, string>> = {
  ctr: 'center_torso',
  ltr: 'left_torso',
  rtr: 'right_torso',
};

/** The normalized name, and that of the front for the rear of a torso. */
export function canonicalWeaponMountLocation(
  location: string | null | undefined,
): string | undefined {
  const normalized = normalizeWeaponMountLocation(location);
  if (!normalized) return undefined;
  const expanded = REAR_TORSO_SHORTHAND[normalized] ?? normalized;
  return getFrontCombatLocation(expanded as CombatLocation);
}

export function isLegMountedWeaponLocation(
  location: string | null | undefined,
): boolean {
  const normalized = normalizeWeaponMountLocation(location);
  if (!normalized) return false;
  return normalized === 'leg' || normalized.endsWith('_leg');
}

function isFrontVehicleWeaponLocation(
  location: VehicleLocation | VTOLLocation | string | null | undefined,
): boolean {
  return normalizeWeaponMountLocation(location) === 'front';
}

export function hullDownLegWeaponBlockedReason(
  attackerHullDown: boolean | undefined,
  weapon: IWeaponWithMountLocation,
): string | undefined {
  if (attackerHullDown !== true) return undefined;
  return isLegMountedWeaponLocation(weapon.location)
    ? HULL_DOWN_LEG_WEAPON_BLOCKED_REASON
    : undefined;
}

export function hullDownVehicleFrontWeaponBlockedReason(
  attackerHullDown: boolean | undefined,
  attackerIsVehicle: boolean | undefined,
  weapon: IWeaponWithVehicleMountLocation,
): string | undefined {
  if (attackerHullDown !== true) return undefined;
  if (weapon.mode === 'Indirect') return undefined;
  const weaponCarriesVehicleMount = weapon.vehicleMountLocation !== undefined;
  if (attackerIsVehicle !== true && !weaponCarriesVehicleMount) {
    return undefined;
  }
  return isFrontVehicleWeaponLocation(weapon.vehicleMountLocation)
    ? HULL_DOWN_FRONT_WEAPON_BLOCKED_REASON
    : undefined;
}
