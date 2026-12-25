import type {
  FiringArc,
  IAmmoSlotState,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';

import { isEnergyWeapon } from '@/utils/gameplay/ammoTracking';
import {
  getEligibleReactiveAMSMounts,
  resolveAMSAmmoWeaponType,
  usableAMSAmmoState,
} from '@/utils/gameplay/amsEligibility';
import {
  assignAMSToMissileHits,
  isAMSInterceptable,
  isSingleMissileWeapon,
} from '@/utils/gameplay/amsEligibilityAssignment';
import {
  countClusterHits,
  rollClusterParts,
} from '@/utils/gameplay/clusterWeapons';
import {
  hasGunneryAptitude,
  rollSkillDice,
} from '@/utils/gameplay/naturalAptitude';
import { entryAt } from '@/utils/indexed';

import type { IWeapon } from '../../ai/types';
import type { IDeclaredWeaponShot } from './weaponAttackShots';

import { weaponTypeFromMountId } from './weaponAttackHelpers';

export interface IReactiveAMSRunnerOptions {
  readonly incomingAttackArc?: FiringArc;
  readonly targetWeapons?: readonly IWeapon[];
  readonly targetAmmoState?: Record<string, IAmmoSlotState>;
  readonly targetState?: IUnitGameState;
  readonly unavailableAMSWeaponIds?: readonly string[];
  readonly optionalRules?: readonly string[];
  readonly selectedAMSWeaponId?: string;
}

export interface IResolvedAMSInterception {
  readonly resolution: 'cluster-table' | 'single-missile' | 'attack-value';
  readonly amsWeaponId: string;
  readonly ammoWeaponType: string;
  readonly incomingProjectiles: number;
  readonly projectilesIntercepted: number;
  readonly projectilesRemaining: number;
  readonly ammoConsumed: number;
  readonly roll: readonly number[];
  readonly clusterRoll?: number;
  readonly clusterModifier?: number;
  readonly modifiedClusterRoll?: number;
}

/**
 * Before the volley resolves: rolls the attack of every missile shot at a unit
 * with a ready anti-missile system, then lets those systems choose among the
 * hits, by the rule every battle shares (amsEligibilityAssignment.ts). A shot
 * whose declaration already names a system keeps it.
 */
export function assignRunnerAMS(
  state: IGameState,
  shots: readonly IDeclaredWeaponShot[],
): readonly IDeclaredWeaponShot[] {
  const defender = (targetId: string) => {
    const shot = shots.find((candidate) => candidate.targetId === targetId);
    const unit = entryAt(state.units, targetId);
    const manifest = shot?.manifestsByUnit?.get(targetId);
    return {
      state: manifest ? { ...unit, criticalSlotManifest: manifest } : unit,
      mounts: shot?.weaponsByUnit?.get(targetId),
      unavailableAMSWeaponIds: shots.flatMap((other) =>
        other.targetId === targetId && other.selectedAMSWeaponId
          ? [other.selectedAMSWeaponId]
          : [],
      ),
    };
  };
  const rolled = shots.map((shot) => {
    if (
      shot.selectedAMSWeaponId !== undefined ||
      !isAMSInterceptable(shot.baseWeapon.id, shot.baseWeapon.name)
    )
      return shot;
    const { state: unit, mounts } = defender(shot.targetId);
    const ready = getEligibleReactiveAMSMounts({
      mounts,
      targetState: unit,
    });
    return ready.length === 0
      ? shot
      : {
          ...shot,
          attackRoll: rollSkillDice(
            shot.d6Roller,
            hasGunneryAptitude(state.units[shot.attackerId]?.abilities),
          ).total,
        };
  });
  const assigned = assignAMSToMissileHits({
    hits: rolled.flatMap((shot, index) =>
      shot.attackRoll !== undefined &&
      shot.attackRoll >= shot.declaredAttack.toHitNumber
        ? [
            {
              key: String(index),
              targetId: shot.targetId,
              weaponId: shot.weaponId,
              weaponName: shot.baseWeapon.name,
              damage: shot.baseWeapon.damage,
              range: shot.distance,
              arc: shot.firingArc,
              from: state.units[shot.attackerId]?.position,
            },
          ]
        : [],
    ),
    defender,
    optionalRules: shots[0]?.optionalRules,
    events: shots[0]?.events ?? [],
    turn: state.turn,
  });
  return rolled.map((shot, index) => {
    const mount = assigned.get(String(index));
    return mount ? { ...shot, selectedAMSWeaponId: mount.id } : shot;
  });
}

/**
 * Mirror MegaMek `Entity.assignAMS` + `MissileWeaponHandler.getAMSHitsMod`
 * through the shared reactive AMS eligibility owner (`amsEligibility.ts`).
 *
 * When `targetState` is provided, live defender operability (on-field and not
 * shut down, preserving MegaMek's unconscious-pilot exception), live mount
 * legality (`getLiveWeaponLegality` + manifest destroyed slots), and usable
 * ammo bins (excluding destroyed locations/crit slots) are all enforced.
 * Explicit `selectedAMSWeaponId` never falls back to automatic assignment.
 */
function findOperationalAMS(
  options: IReactiveAMSRunnerOptions,
): IWeapon | undefined {
  const eligibleAMS = getEligibleReactiveAMSMounts({
    mounts: options.targetWeapons,
    targetState: options.targetState,
    targetAmmoState: options.targetAmmoState,
    incomingAttackArc: options.incomingAttackArc,
    unavailableAMSWeaponIds: options.unavailableAMSWeaponIds,
    optionalRules: options.optionalRules,
  });

  if (options.selectedAMSWeaponId !== undefined) {
    return eligibleAMS.find(
      (weapon) => weapon.id === options.selectedAMSWeaponId,
    );
  }

  return eligibleAMS[0];
}

function resolvedAMSAmmoWeaponType(
  amsWeapon: IWeapon,
  options: IReactiveAMSRunnerOptions,
): string {
  if (amsWeapon.ammoWeaponType !== undefined) {
    return amsWeapon.ammoWeaponType;
  }
  if (isEnergyWeapon(amsWeapon.name)) {
    return weaponTypeFromMountId(amsWeapon.id);
  }
  const usableAmmo = usableAMSAmmoState(
    options.targetAmmoState ?? options.targetState?.ammoState,
    options.targetState,
  );
  return resolveAMSAmmoWeaponType(amsWeapon.id, amsWeapon.name, usableAmmo);
}

export function resolveAMSInterception(
  options: IReactiveAMSRunnerOptions & {
    readonly parts?: ReturnType<typeof rollClusterParts>;
    readonly incomingProjectiles: number;
    readonly rackSize: number;
    readonly clusterRoll: number;
    readonly clusterModifier: number;
    readonly clusterDice: readonly number[];
  },
): IResolvedAMSInterception | undefined {
  const {
    clusterDice,
    clusterModifier,
    clusterRoll,
    incomingProjectiles,
    rackSize,
  } = options;
  const amsWeapon = findOperationalAMS(options);
  if (amsWeapon === undefined) {
    return undefined;
  }

  const amsClusterModifier = -4;
  const modifiedClusterRoll = Math.max(
    2,
    clusterRoll + clusterModifier + amsClusterModifier,
  );
  const projectilesRemaining = countClusterHits(
    options.parts ?? rollClusterParts(rackSize, () => clusterRoll),
    clusterModifier + amsClusterModifier,
  );
  return {
    resolution: 'cluster-table',
    amsWeaponId: amsWeapon.id,
    ammoWeaponType: resolvedAMSAmmoWeaponType(amsWeapon, options),
    incomingProjectiles,
    projectilesIntercepted: Math.max(
      0,
      incomingProjectiles - projectilesRemaining,
    ),
    projectilesRemaining,
    ammoConsumed: isEnergyWeapon(amsWeapon.name) ? 0 : 1,
    roll: clusterDice,
    clusterRoll,
    clusterModifier: amsClusterModifier,
    modifiedClusterRoll,
  };
}

export function resolveSingleMissileAMSInterception(
  options: IReactiveAMSRunnerOptions & {
    readonly d6Roller: () => number;
  },
): IResolvedAMSInterception | undefined {
  const amsWeapon = findOperationalAMS(options);
  if (amsWeapon === undefined) {
    return undefined;
  }

  const roll = options.d6Roller();
  const destroyed = roll <= 3;
  return {
    resolution: 'single-missile',
    amsWeaponId: amsWeapon.id,
    ammoWeaponType: resolvedAMSAmmoWeaponType(amsWeapon, options),
    incomingProjectiles: 1,
    projectilesIntercepted: destroyed ? 1 : 0,
    projectilesRemaining: destroyed ? 0 : 1,
    ammoConsumed: isEnergyWeapon(amsWeapon.name) ? 0 : 1,
    roll: [roll],
  };
}

/** A point of the attack value for each pip (MissileWeaponHandler.java:923-931). */
function resolveAttackValueAMSInterception(
  damage: number,
  options: IReactiveAMSRunnerOptions & { readonly d6Roller: () => number },
): IResolvedAMSInterception | undefined {
  const amsWeapon = findOperationalAMS(options);
  if (amsWeapon === undefined) return undefined;
  const roll = options.d6Roller();
  const projectilesRemaining = Math.max(0, damage - roll);
  return {
    resolution: 'attack-value',
    amsWeaponId: amsWeapon.id,
    ammoWeaponType: resolvedAMSAmmoWeaponType(amsWeapon, options),
    incomingProjectiles: damage,
    projectilesIntercepted: damage - projectilesRemaining,
    projectilesRemaining,
    ammoConsumed: isEnergyWeapon(amsWeapon.name) ? 0 : 1,
    roll: [roll],
  };
}

/** What an anti-missile system leaves of `damage`, an attack value of the air. */
export function resolveAttackValueAMS(
  weapon: IWeapon,
  damage: number,
  options: IReactiveAMSRunnerOptions & { readonly d6Roller: () => number },
): {
  readonly damage: number;
  readonly amsInterception?: IResolvedAMSInterception;
} {
  if (!isAMSInterceptable(weapon.id, weapon.name)) return { damage };
  const single = isSingleMissileWeapon(weapon.id, weapon.name);
  const amsInterception = single
    ? resolveSingleMissileAMSInterception(options)
    : resolveAttackValueAMSInterception(damage, options);
  if (!amsInterception) return { damage };
  const left = amsInterception.projectilesRemaining;
  return { damage: single ? damage * left : left, amsInterception };
}

export function resolveSingleMissileAMSWeaponHit(
  options: IReactiveAMSRunnerOptions & {
    readonly baseWeapon: IWeapon;
    readonly shotWeapon: IWeapon;
    readonly d6Roller: () => number;
  },
): {
  readonly weapon: IWeapon;
  readonly projectileCount?: number;
  readonly amsInterception?: IResolvedAMSInterception;
} {
  const { baseWeapon, shotWeapon } = options;
  if (!isSingleMissileWeapon(baseWeapon.id, baseWeapon.name)) {
    return { weapon: shotWeapon };
  }

  const amsInterception = resolveSingleMissileAMSInterception(options);
  if (amsInterception === undefined) {
    return { weapon: shotWeapon };
  }

  const projectileCount = amsInterception.projectilesRemaining;
  return {
    weapon: {
      ...shotWeapon,
      damage: projectileCount === 0 ? 0 : shotWeapon.damage,
    },
    projectileCount,
    amsInterception,
  };
}
