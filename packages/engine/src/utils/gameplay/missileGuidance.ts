import type { IGameState, IINarcPodState } from '@/types/gameplay';
import type { AmmoMunition } from '@/types/gameplay/AmmoTypes';

import { entryAt } from '@/utils/indexed';

import { ANTI_ARMOR_CLUSTER_MODIFIER } from './antiArmorMissiles';
import { isImprovedATM } from './clusterWeapons/streak';
import {
  getECMProtectedFlag,
  electronicWarfareFromUnits,
  isLineUnderAngelECM,
  isLineUnderECM,
  isStealthArmorActive,
} from './electronicWarfare';
import { hasLowProfile } from './quirkModifiers';
import {
  calculateClusterModifiers,
  type IWeaponEquipmentFlags,
} from './specialWeaponMechanics';

export function isFlightPathAffectedByINarcECM(
  attacker: IGameState['units'][string] | undefined,
): boolean {
  return hasINarcPodType(attacker, 'ecm');
}

export function iNarcHomingTeams(
  unit: IGameState['units'][string] | undefined,
): readonly string[] {
  if (!unit) return [];
  const homingPodTeams = (unit.iNarcPods ?? [])
    .filter(
      (pod) =>
        pod.podType === 'homing' &&
        !(pod.shedsWithLocation && lostLocation(unit, pod.location)),
    )
    .map((pod) => pod.teamId);

  const legacyTeams =
    (
      unit as IGameState['units'][string] & {
        readonly iNarcMarkedByTeams?: readonly string[];
      }
    ).iNarcMarkedByTeams ?? [];

  const teams: string[] = [];
  for (const teamId of [...homingPodTeams, ...legacyTeams]) {
    if (!teams.includes(teamId)) {
      teams.push(teamId);
    }
  }

  return teams;
}

function lostLocation(
  unit: IGameState['units'][string],
  location: string | undefined,
): boolean {
  return (
    location !== undefined &&
    unit.destroyedLocations.includes(location as never)
  );
}

/** The teams whose Narc pod is still on the unit: a pod leaves with its
 * location (Entity.java:13955-13961, MegaMek 48fcb2f64a1b). */
export function narcMarkedTeams(
  unit: IGameState['units'][string],
): readonly string[] {
  return (unit.narcedBy ?? []).filter((team) => {
    const pods = (unit.narcPods ?? []).filter((pod) => pod.teamId === team);
    return (
      pods.length === 0 || pods.some((pod) => !lostLocation(unit, pod.location))
    );
  });
}

/** The teams with a Narc or a homing iNarc pod on the unit. */
export function narcPodTeams(
  unit: IGameState['units'][string],
): readonly string[] {
  return [...narcMarkedTeams(unit), ...iNarcHomingTeams(unit)];
}

export function hasINarcPodType(
  unit: IGameState['units'][string] | undefined,
  podType: IINarcPodState['podType'],
): boolean {
  return (unit?.iNarcPods ?? []).some(
    (pod) =>
      pod.podType === podType &&
      !(pod.shedsWithLocation && lostLocation(unit!, pod.location)),
  );
}

/**
 * Whether these rounds follow that guidance. A bin says which its rounds take;
 * bins of older battles carry it in their id, if at all, and an opaque id keeps
 * every bonus of its launcher.
 */
export function missileRoundsTake(
  binId: string | undefined,
  munition: AmmoMunition | undefined,
  wanted: AmmoMunition,
): boolean {
  const id = binId?.toLowerCase();
  const known =
    munition !== undefined ||
    (id !== undefined &&
      /(?:^|-)ammo-(?:lrm|srm|mml|mrm|atm|[ls]rtorpedo)-/.test(id));
  return !known || munition === wanted || id?.includes(wanted) === true;
}

/** Build the environmental and pilot facts at the instant of the shot. */
export function missileShotContext(
  state: IGameState,
  attackerId: string,
  targetId: string,
  attackRoll: number,
  toHitNumber: number,
  ammoBinId?: string,
): IMissileShotContext {
  const attacker = entryAt(state.units, attackerId);
  const target = entryAt(state.units, targetId);
  const ew = electronicWarfareFromUnits(state.units);
  // Narc asks about the target's hex alone (MissileWeaponHandler.java:224);
  // Artemis and ATM about the line of fire (MissileWeaponHandler.java:141,
  // ATMHandler.java:213, LRMHandler.java:244, MegaMek 48fcb2f64a1b).
  const targetEcmProtected = getECMProtectedFlag(
    attacker.position,
    attacker.side,
    attackerId,
    target.position,
    target.side,
    targetId,
    ew,
  );
  return {
    ammoBinId,
    munition: ammoBinId ? attacker.ammoState?.[ammoBinId]?.munition : undefined,
    attackerTeamId: attacker.side,
    targetNarcedBy: narcMarkedTeams(target),
    targetINarcedBy: iNarcHomingTeams(target),
    targetEcmProtected,
    flightPathEcmAffected:
      isLineUnderECM(
        attacker.position,
        attacker.side,
        target.position,
        ew,
        state.ecmLineEndsOnly,
      ) || isFlightPathAffectedByINarcECM(attacker),
    attackerStealthActive: isStealthArmorActive(attacker),
    // A Streak, or an improved ATM, then rolls on the cluster table
    // (StreakHandler.java:201, CLIATMHandler.java:418).
    streakLockBroken: isLineUnderAngelECM(
      attacker.position,
      attacker.side,
      target.position,
      ew,
      state.ecmLineEndsOnly,
    ),
    targetLowProfile: hasLowProfile(target.unitQuirks ?? []),
    attackRoll,
    toHitNumber,
    attackerAbilities: attacker.abilities,
    designatedClusterWeaponType: attacker.designatedClusterWeaponType,
  };
}

export interface IMissileShotContext {
  readonly attackerTeamId?: string;
  readonly targetNarcedBy?: readonly string[];
  readonly targetINarcedBy?: readonly string[];
  readonly targetEcmProtected?: boolean;
  readonly flightPathEcmAffected?: boolean;
  readonly hasArtemisIV?: boolean;
  readonly hasPrototypeArtemisIV?: boolean;
  readonly hasArtemisV?: boolean;
  readonly isIndirectFire?: boolean;
  readonly attackerStealthActive?: boolean;
  /** Angel ECM denies the all-missiles hit of a Streak or improved ATM. */
  readonly streakLockBroken?: boolean;
  readonly targetLowProfile?: boolean;
  /** Final attack roll of the hit, for Low Profile glancing eligibility. */
  readonly attackRoll?: number;
  /** Final to-hit target number of the hit. */
  readonly toHitNumber?: number;
  readonly attackerAbilities?: readonly string[];
  readonly designatedClusterWeaponType?: string;
  readonly ammoBinId?: string;
  readonly munition?: AmmoMunition;
}

export function missileHitModifier(
  weaponType: string,
  weapon: IWeaponEquipmentFlags,
  context?: IMissileShotContext,
  pilotBonus = 0,
): number {
  const takes = (wanted: AmmoMunition): boolean =>
    missileRoundsTake(context?.ammoBinId, context?.munition, wanted);
  const artemisIV = takes('artemis-capable');
  const artemisV = takes('artemis-v-capable');
  // No improved ATM round homes on a Narc pod (AmmoType.java createCLIATM3Ammo).
  const narcCapable = takes('narc-capable') && !isImprovedATM(weaponType);
  const targetNarcedBy = context?.targetNarcedBy ?? [];
  const targetINarcedBy = context?.targetINarcedBy ?? [];
  const attackerTeamId = context?.attackerTeamId;
  const narcedTarget =
    attackerTeamId !== undefined &&
    narcCapable &&
    (targetNarcedBy.includes(attackerTeamId) ||
      targetINarcedBy.includes(attackerTeamId));

  // Every player, hosted, simulated and hex shot sums its modifiers here.
  const roundModifier =
    context?.munition === 'anti-armor' ? ANTI_ARMOR_CLUSTER_MODIFIER : 0;
  const guidance = calculateClusterModifiers(
    weaponType,
    {
      hasArtemisIV: artemisIV && (context?.hasArtemisIV ?? weapon.hasArtemisIV),
      hasPrototypeArtemisIV:
        artemisIV &&
        (context?.hasPrototypeArtemisIV ?? weapon.hasPrototypeArtemisIV),
      hasArtemisV: artemisV && (context?.hasArtemisV ?? weapon.hasArtemisV),
      hasApollo: weapon.hasApollo,
    },
    {
      narcedTarget,
      ecmProtected: context?.targetEcmProtected,
      flightPathEcmAffected: context?.flightPathEcmAffected,
      isIndirectFire: context?.isIndirectFire,
      attackerStealthActive: context?.attackerStealthActive,
      lowProfile: context?.targetLowProfile,
      attackRoll: context?.attackRoll,
      toHitNumber: context?.toHitNumber,
    },
    pilotBonus,
  ).total;
  return guidance + roundModifier;
}
