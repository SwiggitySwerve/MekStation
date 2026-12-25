/**
 * What a ProtoMech's arms do to the weapons they carry or steady (MegaMek
 * 48fcb2f64 Compute.java:2513-2550, ComputeToHitIsImpossible.java:1888-1905).
 */
import type { IUnitGameState } from '@/types/gameplay';

import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import {
  candidateWeaponId,
  type IWeaponIdentityCandidate,
} from '../criticalWeaponManifestStatus';
import { normalizeWeaponMountLocation } from '../hullDownRestrictions';
import { protoCriticals } from './criticalHits';

type ProtoShooter = Partial<
  Pick<
    IUnitGameState,
    'combatState' | 'destroyedLocations' | 'weaponLocationById'
  >
>;

/** Weapons in an arm and the main gun; torso weapons belong to neither. */
type MountGroup = 'arms' | 'main_gun';

const PROTO_ARMS: Readonly<Record<string, ProtoLocation>> = {
  left_arm: ProtoLocation.LEFT_ARM,
  right_arm: ProtoLocation.RIGHT_ARM,
};

function mountGroup(location: string | undefined): MountGroup | undefined {
  const place = normalizeWeaponMountLocation(location) ?? '';
  if (place === 'main_gun') return 'main_gun';
  return place in PROTO_ARMS ? 'arms' : undefined;
}

function armCriticals(unit: ProtoShooter, arm: ProtoLocation): number {
  return protoCriticals(
    {
      combatState: unit.combatState,
      destroyedLocations: unit.destroyedLocations ?? [],
    },
    arm,
  );
}

/**
 * +1 for each critical on the arm a weapon sits in. The main gun needs both
 * arms to aim, so it takes the criticals of both.
 */
export function protoArmCriticalsByWeapon(
  unit: ProtoShooter,
  weapon?: { readonly id: string; readonly location?: string },
): Readonly<Record<string, number>> {
  const left = armCriticals(unit, ProtoLocation.LEFT_ARM);
  const right = armCriticals(unit, ProtoLocation.RIGHT_ARM);
  const criticals: Readonly<Record<string, number>> = {
    left_arm: left,
    right_arm: right,
    main_gun: left + right,
  };
  return Object.fromEntries(
    Object.entries({
      ...unit.weaponLocationById,
      ...(weapon?.location ? { [weapon.id]: weapon.location } : {}),
    }).flatMap(([id, location]) => {
      const hits = criticals[normalizeWeaponMountLocation(location) ?? ''];
      return hits ? [[id, hits]] : [];
    }),
  );
}

interface IProtoFireContext {
  /** Every weapon the unit declares this turn, in order. */
  readonly declaredWeaponIds?: readonly string[];
  readonly roster?: readonly IWeaponIdentityCandidate[];
}

/**
 * Why a ProtoMech may not fire this weapon with what it already fires: arm
 * weapons and the main gun never fire in one turn, and the main gun needs an
 * arm to aim it. Only declarations before the weapon asked about count.
 */
export function protoFireBlockedReason(
  unit: ProtoShooter,
  weapon: IWeaponIdentityCandidate,
  { declaredWeaponIds = [], roster }: IProtoFireContext = {},
): string | undefined {
  const groupOf = (mount: IWeaponIdentityCandidate) =>
    mountGroup(
      mount.location ?? unit.weaponLocationById?.[candidateWeaponId(mount)],
    );
  const group = groupOf(weapon);
  if (!group) return undefined;
  if (
    group === 'main_gun' &&
    armCriticals(unit, ProtoLocation.LEFT_ARM) +
      armCriticals(unit, ProtoLocation.RIGHT_ARM) >=
      4
  )
    return 'A ProtoMech without arms cannot fire its main gun';
  const own = declaredWeaponIds.indexOf(candidateWeaponId(weapon));
  const before = own < 0 ? declaredWeaponIds : declaredWeaponIds.slice(0, own);
  const otherFires = before.some((id) => {
    const other = groupOf(
      roster?.find((mount) => candidateWeaponId(mount) === id) ?? { id },
    );
    return other !== undefined && other !== group;
  });
  return otherFires
    ? 'A ProtoMech fires its main gun or its arm weapons in a turn, not both'
    : undefined;
}

/**
 * The weapons a computer-run ProtoMech may pick from, and for each arm weapon
 * and main gun the group of which only one fires.
 */
export function protoWeaponChoice<T extends IWeaponIdentityCandidate>(
  unit: ProtoShooter,
  weapons: readonly T[],
): {
  readonly weapons: readonly T[];
  readonly groupByWeapon: ReadonlyMap<string, string>;
} {
  const usable = weapons.filter(
    (weapon) => !protoFireBlockedReason(unit, weapon),
  );
  return {
    weapons: usable,
    groupByWeapon: new Map(
      usable.flatMap((weapon) => {
        const id = candidateWeaponId(weapon);
        const group = mountGroup(
          weapon.location ?? unit.weaponLocationById?.[id],
        );
        return group ? [[id, group] as const] : [];
      }),
    ),
  };
}
