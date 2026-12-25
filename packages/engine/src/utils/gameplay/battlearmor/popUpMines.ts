/**
 * Pop-up mines, the mine launcher of battle armor (MegaMek 48fcb2f64a1b): a
 * squad lays one to six of them under a unit in its own hex. One owner for the
 * declaration, a player's battle, the simulator and the screens.
 */
import type {
  FiringArc,
  IHitLocationResult,
  IUnitGameState,
  IVehicleHitLocationResult,
} from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { getTotalAmmo } from '../ammoTracking/state';
import {
  candidateWeaponId,
  type IWeaponIdentityCandidate,
} from '../criticalWeaponManifestStatus';
import {
  type AirborneGameUnitInput,
  isAirborneGameUnit,
} from '../groundToGround';
import { weaponTypeText } from '../weaponTypeText';

const LAUNCHER = /\bpop-?up mine|baminelauncher/i;
const AMMUNITION = 'baminelauncher-registry';

/** Its own base to-hit number, in place of gunnery (ComputeToHit.java:627-629). */
export const POP_UP_MINE_TO_HIT = 8;

/** Damage of one mine (PopUpMineLauncherHandler.java:139). */
export const POP_UP_MINE_DAMAGE = 4;

/** "1 Mine", "2 Mines" and so on (ISBAPopUpMineLauncher.java, its modes). */
const MODES: readonly WeaponFireMode[] = [
  'Direct',
  'Burst2',
  'Burst3',
  'Burst4',
  'Burst5',
  'Burst6',
];

export function isPopUpMineLauncher(
  id: string | null | undefined,
  name?: string | null,
): boolean {
  return LAUNCHER.test(weaponTypeText(id ?? '', name ?? undefined));
}

/** One mode for each number of mines the squad has left, up to six. */
export function popUpMineFireModes(
  id: string,
  name: string | undefined,
  ammoState: IUnitGameState['ammoState'],
): readonly WeaponFireMode[] | undefined {
  if (!isPopUpMineLauncher(id, name)) return undefined;
  const left = getTotalAmmo(ammoState ?? {}, AMMUNITION, id);
  return MODES.slice(0, Math.max(1, left));
}

export function popUpMineModeLabel(
  mode: WeaponFireMode,
  id: string,
  name?: string,
): string | undefined {
  const mines = MODES.indexOf(mode) + 1;
  if (mines === 0 || !isPopUpMineLauncher(id, name)) return undefined;
  return mines === 1 ? '1 Mine' : `${mines} Mines`;
}

/** A mine strikes a 'Mech at the center torso (:120-122): nothing is rolled. */
export function popUpMineMekHit(arc: FiringArc): IHitLocationResult {
  return {
    roll: { dice: [0, 0], total: 0, isSnakeEyes: false, isBoxcars: false },
    arc,
    location: 'center_torso',
    isCritical: true,
  };
}

/** It strikes a vehicle at the front, with no motive roll (:125-127). */
export const POP_UP_MINE_VEHICLE_HIT: IVehicleHitLocationResult = {
  dice: [0, 0],
  roll: 0,
  direction: 'front',
  location: 'front',
  isTAC: false,
};

/**
 * Why the mines cannot be laid under this target: only a 'Mech, a vehicle or
 * an aircraft on the ground sets them off (ComputeToHitIsImpossible.java:
 * 1290-1299).
 */
export function popUpMineTargetBlockedReason(
  target: AirborneGameUnitInput | undefined,
  weapon: IWeaponIdentityCandidate,
): string | undefined {
  if (
    !target ||
    !isPopUpMineLauncher(
      candidateWeaponId(weapon),
      weapon.name ?? weapon.weaponName,
    )
  )
    return undefined;
  const kind = target.combatState?.kind;
  return kind === undefined ||
    kind === 'vehicle' ||
    (kind === 'aero' && !isAirborneGameUnit(target))
    ? undefined
    : "Pop-up mines only work on 'Mechs, vehicles and grounded aircraft";
}

/**
 * Pop-up mines are fired alone: neither with a weapon declared before them nor
 * before another weapon (ComputeToHitIsImpossible.java:1849-1886).
 */
export function popUpMinesAloneReason(
  weapon: IWeaponIdentityCandidate,
  declaredWeaponIds: readonly string[] = [],
  roster: readonly IWeaponIdentityCandidate[] = [],
): string | undefined {
  const own = candidateWeaponId(weapon);
  const at = declaredWeaponIds.indexOf(own);
  const before = (
    at < 0 ? declaredWeaponIds : declaredWeaponIds.slice(0, at)
  ).filter((id) => id !== own);
  if (before.length === 0) return undefined;
  const isLauncher = (mount: IWeaponIdentityCandidate) =>
    isPopUpMineLauncher(
      candidateWeaponId(mount),
      mount.name ?? mount.weaponName,
    );
  const launcherFires = before.some((id) =>
    isLauncher(
      roster.find((mount) => candidateWeaponId(mount) === id) ?? { id },
    ),
  );
  return launcherFires || isLauncher(weapon)
    ? 'Pop-up mines are fired without any other weapon'
    : undefined;
}

/** For the computer: the mines are one group, all other weapons the other. */
export function popUpMineGroups(
  weapons: readonly IWeaponIdentityCandidate[],
): ReadonlyMap<string, string> | undefined {
  const groups = weapons.map((weapon) => {
    const id = candidateWeaponId(weapon);
    const mines = isPopUpMineLauncher(id, weapon.name ?? weapon.weaponName);
    return [id, mines ? 'mines' : 'other'] as const;
  });
  return groups.some(([, group]) => group === 'mines')
    ? new Map(groups)
    : undefined;
}
