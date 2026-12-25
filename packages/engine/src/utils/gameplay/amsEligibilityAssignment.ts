/**
 * Which incoming missile attack each anti-missile system engages, for every
 * battle. MegaMek assigns them itself (auto AMS, GameOptions.java:92) after all
 * attacks are declared and before any resolves (TWPhaseEndManager.java:200,
 * TWGameManager.java:10654-10815), among the attacks whose roll hits.
 */
import type {
  FiringArc,
  IGameEvent,
  IHexCoordinate,
  IUnitGameState,
} from '@/types/gameplay';

import { isAirToAirMissile } from './aerospace/podWeapons';
import {
  getEligibleReactiveAMSMounts,
  type IReactiveAMSMountCandidate,
} from './amsEligibility';
import {
  amsMaxShotsPerPhase,
  countPriorAMSUsesThisTurn,
} from './amsEligibilityUsage';
import { isMissileClusterWeapon, missileRackSize } from './clusterWeapons';
import { clusterHitStats } from './damage/expectedDamage';
import { isNarc } from './specialWeaponMechanics/missileMechanics';
import { weaponMountCoversTargetArc } from './weaponMountArcs';
import { incomingArcOnMount } from './weaponMountFiringArc';
import { weaponTypeText } from './weaponTypeText';

/**
 * A launcher of one missile or pod (ThunderBoltWeaponHandler, NarcHandler).
 * An air-to-air missile is a Thunderbolt too (CapitalRangeBombMissileWeapon).
 */
export function isSingleMissileWeapon(
  weaponId: string,
  weaponName: string,
): boolean {
  const text = weaponTypeText(weaponId, weaponName);
  return isNarc(text) || /thunderbolt/i.test(text) || isAirToAirMissile(text);
}

export function isAMSInterceptable(
  weaponId: string,
  weaponName: string,
): boolean {
  return (
    isMissileClusterWeapon(weaponId, weaponName) ||
    isSingleMissileWeapon(weaponId, weaponName)
  );
}

/** A missile attack whose roll hits, before anything resolves. */
export interface IIncomingMissileHit {
  readonly key: string;
  readonly targetId: string;
  readonly weaponId: string;
  readonly weaponName: string;
  /** Damage of the whole launcher. */
  readonly damage: number;
  readonly range: number;
  /** The side of the target the attack comes from. */
  readonly arc: FiringArc;
  /** Where it is fired from, for a system that sits in a turret. */
  readonly from?: IHexCoordinate;
}

interface IAMSDefender<TMount> {
  readonly state: IUnitGameState;
  readonly mounts: readonly TMount[] | undefined;
  /** Mounts a declaration has already named this turn. */
  readonly unavailableAMSWeaponIds?: readonly string[];
}

/** Mean damage if it hits (Compute.getExpectedDamage with assumeHit). */
function threat(hit: IIncomingMissileHit): number {
  const rack = missileRackSize(hit.weaponId, hit.weaponName);
  if (rack === undefined) return hit.damage;
  const { mean } = clusterHitStats(
    { id: hit.weaponId, name: hit.weaponName },
    hit.range,
  );
  return (hit.damage * mean) / rack;
}

/**
 * Each working system takes the most dangerous attack in its arc that no other
 * system has taken, in mount order; a tie keeps the one declared first
 * (Entity.java:8470-8539, Compute.java:3457-3468).
 */
export function assignAMSToMissileHits<
  TMount extends IReactiveAMSMountCandidate,
>(input: {
  readonly hits: readonly IIncomingMissileHit[];
  readonly defender: (targetId: string) => IAMSDefender<TMount>;
  readonly optionalRules: readonly string[] | undefined;
  readonly events: readonly IGameEvent[];
  readonly turn: number;
}): ReadonlyMap<string, TMount> {
  const { events, hits, optionalRules, turn } = input;
  const assigned = new Map<string, TMount>();
  for (const targetId of new Set(hits.map((hit) => hit.targetId))) {
    const { mounts, state, unavailableAMSWeaponIds } = input.defender(targetId);
    const incoming = hits
      .filter((hit) => hit.targetId === targetId)
      .sort((a, b) => threat(b) - threat(a));
    for (const mount of getEligibleReactiveAMSMounts({
      mounts,
      targetState: state,
      unavailableAMSWeaponIds,
      optionalRules,
      events,
      turn,
    })) {
      const shots =
        amsMaxShotsPerPhase(mount, optionalRules) -
        countPriorAMSUsesThisTurn({
          weaponId: mount.weaponId ?? mount.id ?? '',
          weaponsFiredThisTurn: state.weaponsFiredThisTurn,
          unavailableWeaponIds: unavailableAMSWeaponIds,
          events,
          turn,
          defenderId: targetId,
          includeDeclaredSelections: true,
        });
      incoming
        .filter(
          (hit) =>
            !assigned.has(hit.key) &&
            weaponMountCoversTargetArc(
              mount,
              incomingArcOnMount(state, mount, hit.from, hit.arc),
            ),
        )
        .slice(0, Math.max(0, shots))
        .forEach((hit) => assigned.set(hit.key, mount));
    }
  }
  return assigned;
}
