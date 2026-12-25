import type { IHexCoordinate } from '@/types/gameplay';

import type { IECMSuite, IElectronicWarfareState } from './types';

import { hexLineWithPerpendicularNudge } from '../lineOfSight.geometry';
import { calculateECCMCountering } from './countering';
import {
  getEnemyECMSources,
  getFriendlyECCMSources,
  getFriendlyECMSources,
} from './ecmSources';

/** The enemy ECM on a hex that the team's ECCM there does not counter. */
function uncounteredOn(
  hex: IHexCoordinate,
  teamId: string,
  ewState: IElectronicWarfareState,
): readonly IECMSuite[] {
  return calculateECCMCountering(
    getEnemyECMSources(hex, teamId, ewState),
    getFriendlyECCMSources(hex, teamId, ewState),
  ).uncounteredEnemyECMs;
}

/** Whether enemy ECM jams the team's electronics on this hex. */
export function isECMDisrupted(
  position: IHexCoordinate,
  teamId: string,
  ewState: IElectronicWarfareState,
): boolean {
  return uncounteredOn(position, teamId, ewState).length > 0;
}

/**
 * Whether the target's side has ECM on the target's hex that the attacker's
 * side does not counter. ECCM counts where it reaches the hex in question,
 * wherever the shooter is (ComputeECM.java:520-575, MegaMek 48fcb2f64a1b).
 * Active probes cancel nothing: ECM shuts them off instead
 * (CoreRulesEquipment.java:182).
 */
export function getECMProtectedFlag(
  targetPosition: IHexCoordinate,
  targetTeamId: string,
  attackerTeamId: string,
  ewState: IElectronicWarfareState,
): boolean {
  return (
    calculateECCMCountering(
      getFriendlyECMSources(targetPosition, targetTeamId, ewState),
      getFriendlyECCMSources(targetPosition, attackerTeamId, ewState),
    ).uncounteredEnemyECMs.length > 0
  );
}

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
  return hexes.some((hex) => uncounteredOn(hex, teamId, ewState).some(counts));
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
    const hasINarcECMPod =
      member.iNarcPods?.some((pod) => pod.podType === 'ecm') === true;
    result.set(
      member.entityId,
      hasINarcECMPod || isECMDisrupted(member.position, member.teamId, ewState),
    );
  }

  return result;
}
