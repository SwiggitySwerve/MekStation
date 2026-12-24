import type { IHexCoordinate } from '@/types/gameplay';

import type { IECMStatus, IECMSuite, IElectronicWarfareState } from './types';

import { hexLineWithPerpendicularNudge } from '../lineOfSight.geometry';
import { calculateECCMCountering } from './countering';
import {
  getEnemyECMSources,
  getFriendlyECCMSources,
  getFriendlyECMSources,
} from './ecmSources';

export function resolveECMStatus(
  position: IHexCoordinate,
  teamId: string,
  _entityId: string,
  ewState: IElectronicWarfareState,
): IECMStatus {
  const friendlyECMs = getFriendlyECMSources(position, teamId, ewState);
  const enemyECMs = getEnemyECMSources(position, teamId, ewState);
  const friendlyECCMs = getFriendlyECCMSources(position, teamId, ewState);

  const { uncounteredEnemyECMs } = calculateECCMCountering(
    enemyECMs,
    friendlyECCMs,
  );

  const ecmProtected = friendlyECMs.length > 0;
  const ecmDisrupted = uncounteredEnemyECMs.length > 0;
  const electronicsNullified = ecmDisrupted;

  return {
    ecmProtected,
    ecmDisrupted,
    electronicsNullified,
    friendlyECMSources: friendlyECMs.map((ecm) => ecm.entityId),
    enemyECMSources: uncounteredEnemyECMs.map((ecm) => ecm.entityId),
    eccmSources: friendlyECCMs.map((ecm) => ecm.entityId),
  };
}

type AttackECMProtectionArgs = readonly [
  attackerPosition: IHexCoordinate,
  attackerTeamId: string,
  attackerEntityId: string,
  targetPosition: IHexCoordinate,
  targetTeamId: string,
  targetEntityId: string,
  ewState: IElectronicWarfareState,
];

interface IAttackECMProtectionContext {
  readonly attackerPosition: IHexCoordinate;
  readonly attackerTeamId: string;
  readonly targetPosition: IHexCoordinate;
  readonly targetTeamId: string;
  readonly ewState: IElectronicWarfareState;
}

function toAttackECMProtectionContext(
  args: AttackECMProtectionArgs,
): IAttackECMProtectionContext {
  const [
    attackerPosition,
    attackerTeamId,
    ,
    targetPosition,
    targetTeamId,
    ,
    ewState,
  ] = args;

  return {
    attackerPosition,
    attackerTeamId,
    targetPosition,
    targetTeamId,
    ewState,
  };
}

function resolveAttackECMProtection(
  context: IAttackECMProtectionContext,
): boolean {
  const targetFriendlyECMs = getFriendlyECMSources(
    context.targetPosition,
    context.targetTeamId,
    context.ewState,
  );

  if (targetFriendlyECMs.length === 0) {
    return false;
  }

  // ECCM counts where it reaches the hex in question, wherever the shooter is
  // (ComputeECM.java:520-575, MegaMek 48fcb2f64a1b).
  const attackerECCMs = getFriendlyECCMSources(
    context.targetPosition,
    context.attackerTeamId,
    context.ewState,
  );

  const { uncounteredEnemyECMs } = calculateECCMCountering(
    targetFriendlyECMs,
    attackerECCMs,
  );

  if (uncounteredEnemyECMs.length === 0) {
    return false;
  }

  // Active probes cancel nothing: ECM shuts them off instead
  // (MegaMek 48fcb2f64a1b CoreRulesEquipment.java:182).
  return uncounteredEnemyECMs.length > 0;
}

export const isAttackECMProtected = (
  ...args: AttackECMProtectionArgs
): boolean => resolveAttackECMProtection(toAttackECMProtectionContext(args));

export const getECMProtectedFlag = (
  ...args: AttackECMProtectionArgs
): boolean => isAttackECMProtected(...args);

/**
 * Whether an enemy ECM field that the line's team does not counter with ECCM
 * covers a hex that counts for this line: every hex from one end to the other,
 * both included, and both hexes where the line runs between two
 * (ComputeECM.java:544-575, MegaMek 48fcb2f64a1b). With `endsOnly`, the two
 * ends alone. ECCM counts hex by hex. The one answer for Artemis, ATM, Streak
 * and C3; what asks about a single hex does not come here.
 */
function isLineCovered(
  from: IHexCoordinate,
  teamId: string,
  to: IHexCoordinate,
  ewState: IElectronicWarfareState,
  endsOnly: boolean,
  counts: (ecm: IECMSuite) => boolean,
): boolean {
  const hexes = endsOnly
    ? [from, to]
    : ([-1, 1] as const).flatMap((side) =>
        hexLineWithPerpendicularNudge(from, to, side),
      );
  return hexes.some((hex) =>
    calculateECCMCountering(
      getEnemyECMSources(hex, teamId, ewState),
      getFriendlyECCMSources(hex, teamId, ewState),
    ).uncounteredEnemyECMs.some(counts),
  );
}

/** Any enemy ECM on the line (ComputeECM.java:74-93). */
export function isLineUnderECM(
  from: IHexCoordinate,
  teamId: string,
  to: IHexCoordinate,
  ewState: IElectronicWarfareState,
  endsOnly = false,
): boolean {
  return isLineCovered(from, teamId, to, ewState, endsOnly, () => true);
}

/** An Angel field on the line, which no lesser ECCM meets
 * (ComputeECM.java:107-124). */
export function isLineUnderAngelECM(
  from: IHexCoordinate,
  teamId: string,
  to: IHexCoordinate,
  ewState: IElectronicWarfareState,
  endsOnly = false,
): boolean {
  return isLineCovered(
    from,
    teamId,
    to,
    ewState,
    endsOnly,
    (ecm) => ecm.type === 'angel',
  );
}

export function resolveC3ECMDisruption(
  members: readonly {
    readonly entityId: string;
    readonly teamId: string;
    readonly position: IHexCoordinate;
    readonly iNarcPods?: readonly {
      readonly teamId?: string;
      readonly podType: string;
    }[];
  }[],
  ewState: IElectronicWarfareState,
): ReadonlyMap<string, boolean> {
  const result = new Map<string, boolean>();

  for (const member of members) {
    const status = resolveECMStatus(
      member.position,
      member.teamId,
      member.entityId,
      ewState,
    );
    const hasINarcECMPod =
      member.iNarcPods?.some((pod) => pod.podType === 'ecm') === true;
    result.set(member.entityId, status.ecmDisrupted || hasINarcECMPod);
  }

  return result;
}
