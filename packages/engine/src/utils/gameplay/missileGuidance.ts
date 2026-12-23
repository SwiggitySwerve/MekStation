import type { IGameState, IINarcPodState } from '@/types/gameplay';

import {
  ECM_RADIUS,
  getECMProtectedFlag,
  electronicWarfareFromUnits,
  resolveECMStatus,
} from './electronicWarfare';
import { hexDistance } from './hexMath';
import { hasLowProfile } from './quirkModifiers';
import { getClusterHitterBonus } from './spaModifiers';
import {
  calculateClusterModifiers,
  type IWeaponEquipmentFlags,
} from './specialWeaponMechanics';

export function isAttackerStealthArmorActive(
  attacker: IGameState['units'][string],
  state: IGameState,
): boolean {
  if (attacker.hasStealthArmor !== true || attacker.shutdown === true) {
    return false;
  }

  return electronicWarfareFromUnits(state.units).ecmSuites.some(
    (suite) =>
      suite.teamId === attacker.side &&
      suite.mode === 'ecm' &&
      suite.operational &&
      suite.entityId.startsWith(`${attacker.id}:`) &&
      hexDistance(attacker.position, suite.position) <= ECM_RADIUS,
  );
}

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
    attackerTeamId: attacker.side,
    targetNarcedBy: target.narcedBy,
    targetINarcedBy: iNarcHomingTeams(target),
    targetEcmProtected,
    flightPathEcmAffected:
      targetEcmProtected ||
      attackerEcmAffected ||
      isFlightPathAffectedByINarcECM(attacker),
    attackerStealthActive: isAttackerStealthArmorActive(attacker, state),
    targetLowProfile: hasLowProfile(target.unitQuirks ?? []),
    attackRoll,
    toHitNumber,
    clusterHitterSPA: getClusterHitterBonus(attacker.abilities ?? []) > 0,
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
  readonly clusterHitterSPA?: boolean;
  readonly ammoBinId?: string;
}

export function missileHitModifier(
  weaponType: string,
  weapon: IWeaponEquipmentFlags,
  context?: IMissileShotContext,
  sandblaster = 0,
): number {
  // Hydrated bin ids end with the catalog ammo id (UnitHydrationAmmo).
  // Legacy opaque bins carry no variant. Retain their hydrated eligibility.
  const ammo = context?.ammoBinId?.toLowerCase();
  const known =
    ammo !== undefined && /(?:^|-)ammo-(?:lrm|srm|mml|mrm|atm)-/.test(ammo);
  const artemisIV = !known || ammo.includes('artemis-capable');
  const artemisV = !known || ammo.includes('artemis-v-capable');
  const narcCapable = !known || ammo.includes('narc-capable');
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
    context?.clusterHitterSPA ?? false,
    sandblaster,
  ).total;
}
