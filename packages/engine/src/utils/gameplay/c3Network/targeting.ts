import { type IHexCoordinate, RangeBracket } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type {
  IC3NetworkState,
  IC3NetworkUnit,
  IC3TargetingOptions,
  IC3TargetingResult,
} from './types';

import {
  getWeaponRangeBracket,
  type IWeaponRangeProfile,
  isBetterBracket,
  nextBracketOut,
} from '../range';
import { isDropShipUnit } from '../unitFootprint';
import { weaponAttackDistance } from '../weaponAttackDistance';
import { getUnitNetwork } from './state';

/**
 * Get the best range bracket to a target from all operational, non-ECM-disrupted
 * units in the attacker's C3 network.
 *
 * This is the core C3 targeting mechanic: the attacker uses the best range bracket
 * among all operational networked units.
 *
 * @param attackerEntityId - The attacking unit's entity ID
 * @param targetPosition - Target hex position
 * @param weaponRangeProfile - The weapon's range profile
 * @param c3State - Battlefield C3 network state
 * @param attackerEcmDisrupted - Whether the attacker is ECM-disrupted
 *   (overrides the per-unit flag; for callers who compute ECM externally)
 * @returns C3 targeting result with best bracket and spotter info
 */
export function getC3TargetingBenefit(
  attackerEntityId: string,
  targetPosition: IHexCoordinate,
  weaponRangeProfile: IWeaponRangeProfile,
  c3State: IC3NetworkState,
  attackerEcmDisrupted?: boolean,
  options?: IC3TargetingOptions,
): IC3TargetingResult {
  const benefit = benefitWithin(
    attackerEntityId,
    targetPosition,
    weaponRangeProfile,
    c3State,
    attackerEcmDisrupted,
    options,
  );
  if (!c3State.withoutEcm) return benefit;
  // The Core house rule: a jammed spotter still helps when it is in a better
  // bracket than every clear one, but only if it sees the target
  // (CoreRulesC3.getC3RangeToUse, ComputeC3Spotter.java:140-170).
  const jammed = benefitWithin(
    attackerEntityId,
    targetPosition,
    weaponRangeProfile,
    { networks: c3State.withoutEcm },
    false,
    { ...options, requireSpotterTargetLineOfSight: true },
  );
  return jammed.benefitApplied &&
    (!benefit.benefitApplied ||
      isBetterBracket(jammed.bestBracket, benefit.bestBracket))
    ? { ...jammed, underEcm: true }
    : benefit;
}

/** What the working links of these networks give the shot. */
function benefitWithin(
  attackerEntityId: string,
  targetPosition: IHexCoordinate,
  weaponRangeProfile: IWeaponRangeProfile,
  c3State: IC3NetworkState,
  attackerEcmDisrupted?: boolean,
  options?: IC3TargetingOptions,
): IC3TargetingResult {
  const noBenefit = (reason: string): IC3TargetingResult => ({
    benefitApplied: false,
    bestBracket: RangeBracket.OutOfRange,
    spotterId: null,
    spotterRange: null,
    denialReason: reason,
  });

  // Find the attacker's network
  const network = getUnitNetwork(c3State, attackerEntityId);
  if (!network) {
    return noBenefit('Unit is not in a C3 network');
  }

  const attackerUnit = network.members.find(
    (m) => m.entityId === attackerEntityId,
  );
  if (!attackerUnit || !attackerUnit.operational) {
    return noBenefit('Attacker unit is not operational');
  }

  // MegaMek 48fcb2f64a1b, ComputeC3Spotter.java:221-229 and
  // Entity.java:15421-15422. These are ground-map attacks.
  const attacker = options?.units?.[attackerEntityId];
  if (attacker && isDropShipUnit(attacker)) {
    return noBenefit('A DropShip cannot use C3 on a ground map');
  }

  // Check ECM disruption on the attacker
  const isDisrupted =
    attackerEcmDisrupted !== undefined
      ? attackerEcmDisrupted
      : attackerUnit.ecmDisrupted;

  if (isDisrupted) {
    return noBenefit('C3 Network disrupted by ECM');
  }

  // The shooter's effective ECM status was checked above. An external
  // assessment can supersede a stale network snapshot in either direction.
  const activeMembers = network.members.filter(
    (m) =>
      m.operational && (m.entityId === attackerEntityId || !m.ecmDisrupted),
  );

  // ComputeC3Spotter.java:186-193 and Compute.java:1570-1587 measure
  // every candidate and the shooter's own bracket by effective distance.
  const target = options?.targetId
    ? options.units?.[options.targetId]
    : undefined;
  const distanceTo = (member: IC3NetworkUnit): number =>
    weaponAttackDistance(
      options?.units?.[member.entityId] ?? member,
      target ?? { position: targetPosition },
      targetPosition,
      member.position,
    );
  const candidateMembers = filterMembersBySpotterLineOfSight(
    membersInTouch(activeMembers, attackerEntityId, distanceTo),
    attackerEntityId,
    options,
  );

  if (candidateMembers.length < 2) {
    if (options?.requireSpotterTargetLineOfSight && activeMembers.length >= 2) {
      return noBenefit('No C3 spotter has target line of sight');
    }
    return noBenefit('Not enough active units in network');
  }

  // Find the best range bracket among all active network members
  let bestBracket: RangeBracket = RangeBracket.OutOfRange;
  let bestDistance = Infinity;
  let spotterId: string | null = null;

  let attackerBracket = RangeBracket.OutOfRange;
  for (const member of candidateMembers) {
    const distance = distanceTo(member);
    const bracket = getWeaponRangeBracket(distance, weaponRangeProfile);
    if (member.entityId === attackerEntityId) attackerBracket = bracket;

    if (isBetterBracket(bracket, bestBracket)) {
      bestBracket = bracket;
      bestDistance = distance;
      spotterId = member.entityId;
    } else if (bracket === bestBracket && distance < bestDistance) {
      // Same bracket but closer — prefer closer spotter
      bestDistance = distance;
      spotterId = member.entityId;
    }
  }

  if (bestBracket === RangeBracket.OutOfRange) {
    return noBenefit('No networked unit has target in range');
  }

  // MegaMek 48fcb2f64, Compute.java:1579-1587 (TacOps Extreme Range, p. 85):
  // when the attacker's own bracket is Extreme, C3 uses the next bracket out.
  const usableBracket =
    attackerBracket === RangeBracket.Extreme
      ? nextBracketOut(bestBracket)
      : bestBracket;

  if (!isBetterBracket(usableBracket, attackerBracket)) {
    return {
      benefitApplied: false,
      bestBracket: attackerBracket,
      spotterId: null,
      spotterRange: null,
      denialReason: null,
    };
  }

  return {
    benefitApplied: true,
    bestBracket: usableBracket,
    spotterId,
    spotterRange: bestDistance,
    denialReason: null,
  };
}

/**
 * The members whose data reaches the shooter. Enemy ECM anywhere on the line
 * between two of them cuts it, not only at its ends (Total Warfare:
 * TWRulesEquipment.java:158-160); a spotter cut off from the shooter passes its
 * data on through members farther from the target (ComputeC3Spotter.java:261-319,
 * MegaMek 48fcb2f64a1b).
 */
function membersInTouch(
  members: readonly IC3NetworkUnit[],
  attackerEntityId: string,
  distanceTo: (member: IC3NetworkUnit) => number,
): readonly IC3NetworkUnit[] {
  if (!members.some((member) => member.cutFrom)) return members;
  const spotters = members
    .filter((member) => member.entityId !== attackerEntityId)
    .sort((a, b) => distanceTo(a) - distanceTo(b));
  const reaches = (from: number): boolean => {
    const { cutFrom = [] } = itemAt(spotters, from);
    return (
      !cutFrom.includes(attackerEntityId) ||
      spotters.some(
        ({ entityId }, relay) =>
          relay > from && !cutFrom.includes(entityId) && reaches(relay),
      )
    );
  };
  return members.filter((member) => {
    const index = spotters.indexOf(member);
    return index < 0 || reaches(index);
  });
}

function filterMembersBySpotterLineOfSight(
  members: readonly IC3NetworkUnit[],
  attackerEntityId: string,
  options?: IC3TargetingOptions,
): readonly IC3NetworkUnit[] {
  if (!options?.requireSpotterTargetLineOfSight) {
    return members;
  }

  return members.filter((member) => {
    if (member.entityId === attackerEntityId) {
      return true;
    }

    return options.spotterHasTargetLineOfSight?.(member) === true;
  });
}

export { isBetterBracket } from '../range';
