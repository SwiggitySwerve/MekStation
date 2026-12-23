/**
 * What a TAG, a Narc beacon or an iNarc launcher leaves on its target, and what
 * that mark does. The one owner for the player's battle, the simulator and the
 * computer player. MegaMek 48fcb2f64a1b: TAGHandler.java, NarcHandler.java,
 * NarcPod.java, INarcPod.java.
 */
import type {
  IAmmoSlotState,
  IDesignatorMarkerAppliedPayload,
  IINarcPodState,
  IToHitModifierDetail,
  IUnitGameState,
} from '@/types/gameplay';

import { findAvailableAmmoBin } from './ammoTracking/state';
import {
  electronicWarfareFromUnits,
  getECMProtectedFlag,
} from './electronicWarfare';
import { isAirborneGameUnit } from './groundToGround';
import { iNarcHomingTeams, missileRoundsTake } from './missileGuidance';
import {
  isNarc,
  isNarcCompatibleMissileWeapon,
  isTAG,
} from './specialWeaponMechanics';
import { weaponTypeText } from './weaponTypeText';

interface IMarkingWeapon {
  readonly id: string;
  readonly name?: string;
}

const textOf = (weapon: IMarkingWeapon): string =>
  weaponTypeText(weapon.id, weapon.name).toLowerCase();

export function isTagDesignatorWeapon(weapon: IMarkingWeapon): boolean {
  return isTAG(textOf(weapon));
}

export function isINarcBeaconWeapon(weapon: IMarkingWeapon): boolean {
  return /\bi[-\s]?narc\b/.test(textOf(weapon));
}

export function isNarcBeaconWeapon(weapon: IMarkingWeapon): boolean {
  return !isINarcBeaconWeapon(weapon) && isNarc(textOf(weapon));
}

const ammoWords = (ammoType: string | undefined): string =>
  (ammoType ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-');

export function iNarcPodTypeFromAmmoWeaponType(
  ammoWeaponType: string | undefined,
): IINarcPodState['podType'] | undefined {
  const normalized = ammoWords(ammoWeaponType);

  if (/(?:^|-)ecm(?:-|$)/.test(normalized)) return 'ecm';
  if (/(?:^|-)haywire(?:-|$)/.test(normalized)) return 'haywire';
  if (/(?:^|-)nemesis(?:-|$)/.test(normalized)) return 'nemesis';
  if (/(?:^|-)explosive(?:-|$)/.test(normalized)) return undefined;
  return /(?:^|-)(?:homing|i?narc)(?:-|$)/.test(normalized)
    ? 'homing'
    : undefined;
}

export function isINarcExplosiveAmmoWeaponType(
  ammoWeaponType: string | undefined,
): boolean {
  const normalized = ammoWords(ammoWeaponType);
  return (
    /(?:^|-)i?narc(?:-|$)/.test(normalized) &&
    /(?:^|-)explosive(?:-|$)/.test(normalized)
  );
}

export interface IDesignatorHit {
  readonly attackerId: string;
  readonly targetId: string;
  readonly weapon: IMarkingWeapon;
  /** Names the rounds fired: an ammunition type or a bin id. */
  readonly ammo?: string;
  readonly teamId?: string;
  readonly location?: string;
  readonly turn: number;
}

/** The mark a hit leaves; undefined when the weapon or its rounds leave none. */
export function designatorMarkerPayload(
  hit: IDesignatorHit,
): IDesignatorMarkerAppliedPayload | undefined {
  const { weapon, teamId, location, turn } = hit;
  const base = {
    attackerId: hit.attackerId,
    targetId: hit.targetId,
    weaponId: weapon.id,
  };
  const where = location !== undefined ? { location } : {};
  if (isTagDesignatorWeapon(weapon)) {
    return { ...base, marker: 'tag', persistent: false, turn, ...where };
  }
  const inarc =
    isINarcBeaconWeapon(weapon) && !isINarcExplosiveAmmoWeaponType(hit.ammo);
  if (!teamId || !(inarc || isNarcBeaconWeapon(weapon))) return undefined;
  const pod = {
    persistent: true,
    turn,
    ...where,
    teamId,
    // Entity.java:8555-8567: a pod is pending until the next turn.
    fromNextTurn: true,
  };
  if (!inarc) return { ...base, marker: 'narc', ...pod };
  const podType = iNarcPodTypeFromAmmoWeaponType(hit.ammo ?? 'inarc');
  return podType && { ...base, marker: 'inarc', podType, ...pod };
}

/** Where each location's pod goes once it is gone (NarcHandler.java:165-205). */
const INWARD: Readonly<Record<string, string>> = {
  head: 'center_torso',
  left_arm: 'left_torso',
  left_leg: 'left_torso',
  right_arm: 'right_torso',
  right_leg: 'right_torso',
  left_torso: 'center_torso',
  right_torso: 'center_torso',
};

export function podAttachLocation(
  destroyedLocations: readonly string[],
  rolled: string,
): string {
  let location = rolled.replace(/_rear$/, '');
  while (destroyedLocations.includes(location) && INWARD[location]) {
    location = INWARD[location];
  }
  return location;
}

/** Hold a pod until the turn ends. */
export function addPendingPod(
  target: IUnitGameState,
  payload: IDesignatorMarkerAppliedPayload,
): IUnitGameState {
  const { marker, teamId, podType, location } = payload;
  if (marker === 'tag' || !teamId) return target;
  return {
    ...target,
    pendingPods: [
      ...(target.pendingPods ?? []),
      {
        marker,
        teamId,
        ...(podType !== undefined ? { podType } : {}),
        ...(location !== undefined ? { location } : {}),
      },
    ],
  };
}

/** A new turn: the pending pods are on the unit (Entity.java:8134-8147). */
export function attachPendingPods(unit: IUnitGameState): IUnitGameState {
  if (!unit.pendingPods?.length) return unit;
  let narcedBy = unit.narcedBy ?? [];
  let narcPods = unit.narcPods ?? [];
  let iNarcPods = unit.iNarcPods ?? [];
  for (const { marker, teamId, podType, location } of unit.pendingPods) {
    const where = location !== undefined ? { location } : {};
    if (marker === 'narc') {
      if (!narcedBy.includes(teamId)) narcedBy = [...narcedBy, teamId];
      narcPods = [...narcPods, { teamId, ...where }];
    } else {
      iNarcPods = [
        ...iNarcPods,
        {
          teamId,
          podType: podType ?? 'homing',
          ...where,
          shedsWithLocation: true,
        },
      ];
    }
  }
  return { ...unit, pendingPods: [], narcedBy, narcPods, iNarcPods };
}

/**
 * Why TAG cannot be aimed at this target (ComputeToHitIsImpossible.java:
 * 1907-1917): an airborne aircraft, or infantry and battle armor.
 */
export function tagTargetBlockedReason(
  target: IUnitGameState | undefined,
  weapon: {
    readonly weaponId?: string;
    readonly id?: string;
    readonly weaponName?: string;
    readonly name?: string;
  },
): string | undefined {
  const id = weapon.weaponId ?? weapon.id ?? '';
  const name = weapon.weaponName ?? weapon.name;
  if (!target || !isTagDesignatorWeapon({ id, name })) return undefined;
  if (isAirborneGameUnit(target)) return 'TAG cannot target airborne aircraft';
  const kind = target.combatState?.kind;
  return kind === 'squad' || kind === 'platoon'
    ? 'TAG cannot target infantry or battle armor'
    : undefined;
}

/**
 * -1 for Narc-capable missiles homing on the team's iNarc pod
 * (ComputeToHit.java:340-354 and 965-968).
 */
export function iNarcHomingModifier(shot: {
  readonly attackerTeamId?: string;
  readonly homingTeams: readonly string[];
  readonly targetEcmProtected?: boolean;
  readonly weapon: IMarkingWeapon & { readonly ammoWeaponType?: string };
  readonly ammoState?: Readonly<Record<string, IAmmoSlotState>>;
}): IToHitModifierDetail | null {
  const { attackerTeamId, weapon, ammoState } = shot;
  if (
    attackerTeamId === undefined ||
    shot.targetEcmProtected === true ||
    !shot.homingTeams.includes(attackerTeamId) ||
    !isNarcCompatibleMissileWeapon(textOf(weapon))
  ) {
    return null;
  }
  const bin =
    ammoState &&
    findAvailableAmmoBin(
      ammoState,
      weapon.ammoWeaponType ?? weapon.name ?? weapon.id,
      weapon.id,
    );
  if (bin && !missileRoundsTake(bin.binId, bin.munition, 'narc-capable'))
    return null;
  return { name: 'iNARC Homing', value: -1, source: 'equipment' };
}

/** The iNarc -1 of one shot on a session's board, as to-hit modifiers. */
export function boardINarcHomingModifiers(
  units: Readonly<Record<string, IUnitGameState>>,
  attackerId: string,
  targetId: string,
  weapon: IMarkingWeapon,
): IToHitModifierDetail[] {
  const attacker = units[attackerId];
  const target = units[targetId];
  if (!attacker || !target?.iNarcPods?.length) return [];
  const modifier = iNarcHomingModifier({
    attackerTeamId: attacker.side,
    homingTeams: iNarcHomingTeams(target),
    targetEcmProtected: getECMProtectedFlag(
      attacker.position,
      attacker.side,
      attackerId,
      target.position,
      target.side,
      targetId,
      electronicWarfareFromUnits(units),
    ),
    weapon,
    ammoState: attacker.ammoState,
  });
  return modifier ? [modifier] : [];
}
