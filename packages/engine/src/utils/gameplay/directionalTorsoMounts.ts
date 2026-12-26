import type { IEquipmentOrder, IUnitGameState } from '@/types/gameplay';

/**
 * Directional Torso Mounts: which of a 'Mech's weapons can be turned, and the
 * orders that turn them. A mount holds every such weapon of one location, so
 * they turn together; a two-way mount faces front or rear, a four-legged
 * 'Mech's 360 mount any hexside (DirectionalTorsoMountRules.java:118-195,
 * TurretFacing.java:76-78,141-145). MegaMek 48fcb2f64.
 *
 * A hit can jam a mount (`mountJamRoll`).
 */
import { itemAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';

/** The `weaponId` of a mount order: `mount:<location>[:<facing>]`. */
const ORDER_PREFIX = 'mount:';

const LOCATION_CODE: Readonly<Record<string, readonly string[]>> = {
  head: ['H', 'HD', 'HEAD'],
  center_torso: ['CT'],
  left_torso: ['LT'],
  right_torso: ['RT'],
};

const LOCATION_LABEL: Readonly<Record<string, string>> = {
  head: 'Head',
  center_torso: 'Center Torso',
  left_torso: 'Left Torso',
  right_torso: 'Right Torso',
  left_arm: 'Left Arm',
  right_arm: 'Right Arm',
};

const FACING_LABEL = [
  'Front',
  'Front Right',
  'Rear Right',
  'Rear',
  'Rear Left',
  'Front Left',
] as const;

type Carrier = Pick<
  IUnitGameState,
  | 'criticalSlotManifest'
  | 'unitQuirks'
  | 'weaponQuirks'
  | 'isQuad'
  | 'mountFacings'
  | 'jammedMounts'
>;

interface IDirectionalWeapon {
  readonly weaponId: string;
  readonly location: string;
  /** Turns to any hexside, not only front and rear. */
  readonly allRound: boolean;
}

/**
 * The locations a chassis quirk makes mounts of. A bare quirk is the older
 * two-way form and covers all three torsos (Entity.java:17222-17229).
 */
function chassisMounts(unit: Carrier, quirk: string): readonly string[] {
  const value = (unit.unitQuirks ?? []).find(
    (entry) => entry === quirk || entry.startsWith(`${quirk}:`),
  );
  if (value === undefined) return [];
  const listed =
    value === 'directional_torso_mount'
      ? 'LT RT CT'
      : value.slice(quirk.length + 1);
  const codes = listed.toUpperCase().split(/[ ,]+/);
  return Object.entries(LOCATION_CODE)
    .filter(([, aliases]) => aliases.some((code) => codes.includes(code)))
    .map(([location]) => location);
}

/**
 * The weapons in a directional mount (Mounted.java:1752-1801). A weapon split
 * over two locations and a Heavy Gauss Rifle never are (WeaponQuirks.java:252).
 */
function directionalWeapons(unit: Carrier): readonly IDirectionalWeapon[] {
  const carried = new Map<string, { name: string; locations: Set<string> }>();
  for (const [location, slots] of Object.entries(
    unit.criticalSlotManifest ?? {},
  )) {
    for (const slot of slots) {
      if (slot.componentType !== 'weapon' || !slot.weaponId) continue;
      const weapon = carried.get(slot.weaponId) ?? {
        name: slot.componentName,
        locations: new Set<string>(),
      };
      weapon.locations.add(location);
      carried.set(slot.weaponId, weapon);
    }
  }
  const twoWay = chassisMounts(unit, 'directional_torso_mount');
  const allRound = unit.isQuad
    ? chassisMounts(unit, 'directional_torso_mount_360')
    : [];
  return Array.from(carried).flatMap(([weaponId, { name, locations }]) => {
    const [location, ...others] = locations;
    if (location === undefined || others.length > 0) return [];
    if (/heavy\s*gauss/i.test(name)) return [];
    const quirks = unit.weaponQuirks?.[weaponId] ?? [];
    const all =
      allRound.includes(location) ||
      (unit.isQuad === true && quirks.includes('direct_torso_mount_quad'));
    return all ||
      twoWay.includes(location) ||
      quirks.includes('direct_torso_mount')
      ? [{ weaponId, location, allRound: all }]
      : [];
  });
}

/** A jam roll this high leaves the mount as it is for good. */
const JAM_TARGET = 9;

/**
 * The 2d6 a hit on this location makes against its mount, if it holds one that
 * still turns (DirectionalTorsoMountRules.java:64-107, TWDamageManager.java:494).
 */
export function mountJamRoll(
  unit: Carrier | undefined,
  hit: { readonly location: string; readonly damage: number },
  d6Roller: D6Roller,
): { readonly mountJamRoll?: number } {
  return unit &&
    hit.damage > 0 &&
    !unit.jammedMounts?.includes(hit.location) &&
    directionalWeapons(unit).some(({ location }) => location === hit.location)
    ? { mountJamRoll: d6Roller() + d6Roller() }
    : {};
}

export function mountJams(roll: number | undefined): boolean {
  return roll !== undefined && roll >= JAM_TARGET;
}

/** The unit's jammed mounts after a hit with this jam roll. */
export function withMountJam(
  unit: Pick<IUnitGameState, 'jammedMounts'>,
  location: string,
  roll: number | undefined,
): Pick<IUnitGameState, 'jammedMounts'> {
  return mountJams(roll)
    ? { jammedMounts: [...(unit.jammedMounts ?? []), location] }
    : {};
}

export function isMountOrder(weaponId: string): boolean {
  return weaponId.startsWith(ORDER_PREFIX);
}

/**
 * Every turn the unit's mounts may be given. `declared` holds the weapons that
 * already have a target this turn; their mount stays as it is.
 */
export function mountOrders(
  unit: Carrier,
  declared: readonly string[],
): readonly IEquipmentOrder[] {
  const weapons = directionalWeapons(unit);
  const locations = Array.from(new Set(weapons.map((w) => w.location)));
  return locations.flatMap((location): IEquipmentOrder[] => {
    if (unit.jammedMounts?.includes(location)) return [];
    const mount = weapons.filter((w) => w.location === location);
    if (mount.some((w) => declared.includes(w.weaponId))) return [];
    const allRound = mount.find((w) => w.allRound);
    // A two-way weapon stays behind when the others turn to a side.
    const turned = allRound ?? itemAt(mount, 0);
    const present = unit.mountFacings?.[turned.weaponId] ?? 0;
    const facings = (allRound ? [0, 1, 2, 3, 4, 5] : [0, 3]).filter(
      (facing) => facing !== present,
    );
    return facings.map((facing) => ({
      weaponId: `${ORDER_PREFIX}${location}${allRound ? `:${facing}` : ''}`,
      on: facing !== 0,
      label: `Turn Mount ${FACING_LABEL[facing]} (${LOCATION_LABEL[location] ?? location})`,
      detail:
        'Every weapon in this directional mount fires that way until turned again.',
    }));
  });
}

/** Each weapon's facing after a mount order, as the order's event records it. */
export function mountFacingsAfter(
  unit: Carrier,
  order: string,
  on: boolean,
): Readonly<Record<string, number>> {
  const [location, chosen] = order.slice(ORDER_PREFIX.length).split(':');
  const facings: Record<string, number> = { ...unit.mountFacings };
  for (const weapon of directionalWeapons(unit)) {
    if (weapon.location !== location) continue;
    const facing = chosen === undefined ? (on ? 3 : 0) : Number(chosen);
    // A two-way weapon sharing a 360 mount takes only front and rear.
    if (!weapon.allRound && facing !== 0 && facing !== 3) continue;
    facings[weapon.weaponId] = facing;
  }
  return facings;
}

/** One turn a mount may be given, and what its weapons then face. */
export interface IMountTurn {
  readonly weaponId: string;
  readonly on: boolean;
  readonly location: string;
  /** The new facing of each weapon in this mount. */
  readonly facings: Readonly<Record<string, number>>;
}

/** Every turn open to a unit that has declared no fire. */
export function mountTurns(unit: Carrier): readonly IMountTurn[] {
  if (!unit.unitQuirks?.length && !unit.weaponQuirks) return [];
  const weapons = directionalWeapons(unit);
  return mountOrders(unit, []).flatMap(({ weaponId = '', on }) => {
    const location = weaponId.split(':')[1] ?? '';
    const after = mountFacingsAfter(unit, weaponId, on);
    const facings = Object.fromEntries(
      weapons
        .filter((weapon) => weapon.location === location)
        .map((weapon) => [weapon.weaponId, after[weapon.weaponId] ?? 0]),
    );
    return [{ weaponId, on, location, facings }];
  });
}

/** What an order reads as in the event log. */
export function mountOrderText(order: string, on: boolean): string {
  const parts = order.slice(ORDER_PREFIX.length).split(':');
  const location = itemAt(parts, 0);
  const chosen = parts[1];
  const facing = FACING_LABEL[Number(chosen ?? (on ? 3 : 0))] ?? 'Front';
  return `turns its ${(LOCATION_LABEL[location] ?? location).toLowerCase()} mount to the ${facing.toLowerCase()}`;
}
