import type { IGameState, IINarcPodState } from '@/types/gameplay';
import type { GuidedMunition } from '@/types/gameplay/AmmoTypes';

import {
  getECMProtectedFlag,
  electronicWarfareFromUnits,
  isStealthArmorActive,
  resolveECMStatus,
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
    .filter((pod) => pod.podType === 'homing')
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

export function hasINarcPodType(
  unit: IGameState['units'][string] | undefined,
  podType: IINarcPodState['podType'],
): boolean {
  return (unit?.iNarcPods ?? []).some((pod) => pod.podType === podType);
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
  const attacker = state.units[attackerId];
  const target = state.units[targetId];
  const ew = electronicWarfareFromUnits(state.units);
  const targetEcmProtected = getECMProtectedFlag(
    attacker.position,
    attacker.side,
    attackerId,
    target.position,
    target.side,
    targetId,
    ew,
  );
  // Narc asks about the target's hex alone (MissileWeaponHandler.java:224);
  // Artemis and ATM also lose out when enemy ECM covers the shooter
  // (MissileWeaponHandler.java:141, LRMHandler.java:244, MegaMek 48fcb2f64a1b).
  const attackerEcmAffected = resolveECMStatus(
    attacker.position,
    attacker.side,
    attackerId,
    ew,
  ).ecmDisrupted;
  return {
    ammoBinId,
    munition: ammoBinId ? attacker.ammoState?.[ammoBinId]?.munition : undefined,
    attackerTeamId: attacker.side,
    targetNarcedBy: target.narcedBy,
    targetINarcedBy: iNarcHomingTeams(target),
    targetEcmProtected,
    flightPathEcmAffected:
      targetEcmProtected ||
      attackerEcmAffected ||
      isFlightPathAffectedByINarcECM(attacker),
    attackerStealthActive: isStealthArmorActive(attacker),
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
  readonly targetLowProfile?: boolean;
  /** Final attack roll of the hit, for Low Profile glancing eligibility. */
  readonly attackRoll?: number;
  /** Final to-hit target number of the hit. */
  readonly toHitNumber?: number;
  readonly attackerAbilities?: readonly string[];
  readonly designatedClusterWeaponType?: string;
  readonly ammoBinId?: string;
  readonly munition?: GuidedMunition;
}

export function missileHitModifier(
  weaponType: string,
  weapon: IWeaponEquipmentFlags,
  context?: IMissileShotContext,
  pilotBonus = 0,
): number {
  // A bin says which guidance its rounds take. Bins of older battles carry it
  // in their id, if at all; an opaque id keeps every bonus of its launcher.
  const id = context?.ammoBinId?.toLowerCase();
  const known =
    context?.munition !== undefined ||
    (id !== undefined &&
      /(?:^|-)ammo-(?:lrm|srm|mml|mrm|atm|[ls]rtorpedo)-/.test(id));
  const takes = (munition: GuidedMunition): boolean =>
    !known || context?.munition === munition || id?.includes(munition) === true;
  const artemisIV = takes('artemis-capable');
  const artemisV = takes('artemis-v-capable');
  const narcCapable = takes('narc-capable');
  const targetNarcedBy = context?.targetNarcedBy ?? [];
  const targetINarcedBy = context?.targetINarcedBy ?? [];
  const attackerTeamId = context?.attackerTeamId;
  const narcedTarget =
    attackerTeamId !== undefined &&
    narcCapable &&
    (targetNarcedBy.includes(attackerTeamId) ||
      targetINarcedBy.includes(attackerTeamId));

  return calculateClusterModifiers(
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
}
