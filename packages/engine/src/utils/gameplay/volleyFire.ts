/**
 * Which weapons a unit may fire together in one turn: a prone 'Mech props
 * itself up on an arm, a ProtoMech fires its main gun or its arms, and battle
 * armor lays its pop-up mines alone. The player's screens, the declaration, the simulator and the computer all ask
 * here.
 */
import type { IWeaponIdentityCandidate } from './criticalWeaponManifestStatus';

import {
  popUpMineGroups,
  popUpMinesAloneReason,
} from './battlearmor/popUpMines';
import {
  type IProneFireContext,
  proneFireBlockedReason,
  type ProneShooter,
  proneWeaponChoice,
} from './proneFire';
import {
  protoFireBlockedReason,
  protoWeaponChoice,
} from './protomech/weaponMounts';

export type IVolleyFireContext = IProneFireContext;

/** Why this weapon may not fire with what the unit already fires, if so. */
export function volleyFireBlockedReason(
  unit: ProneShooter | undefined,
  weapon: IWeaponIdentityCandidate,
  context: IVolleyFireContext = {},
): string | undefined {
  const alone = popUpMinesAloneReason(
    weapon,
    context.declaredWeaponIds,
    context.roster,
  );
  if (alone) return alone;
  return unit?.combatState?.kind === 'proto'
    ? protoFireBlockedReason(unit, weapon, context)
    : proneFireBlockedReason(unit, weapon, context);
}

/**
 * The weapons the computer may still pick from, and the group of each where
 * only one group fires.
 */
export function volleyWeaponChoice<T extends IWeaponIdentityCandidate>(
  unit: ProneShooter,
  weapons: readonly T[],
  context: IVolleyFireContext,
): {
  readonly weapons: readonly T[];
  readonly groupByWeapon?: ReadonlyMap<string, string>;
} {
  if (unit.combatState?.kind === 'proto')
    return protoWeaponChoice(unit, weapons);
  if (unit.combatState?.kind === 'squad')
    return { weapons, groupByWeapon: popUpMineGroups(weapons) };
  const { armByWeapon, ...choice } = proneWeaponChoice(unit, weapons, context);
  return { ...choice, ...(armByWeapon && { groupByWeapon: armByWeapon }) };
}
