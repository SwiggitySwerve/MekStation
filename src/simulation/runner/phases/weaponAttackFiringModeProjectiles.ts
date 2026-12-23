import {
  damageForProjectiles,
  isMissileClusterWeapon,
  lookupClusterHits,
  rollClusterParts,
  countClusterHits,
  missileRackSize,
} from '@/utils/gameplay/clusterWeapons';

import type { IWeapon, IWeaponFiringMode } from '../../ai/types';

import {
  resolveAMSInterception,
  resolveSingleMissileAMSWeaponHit,
  type IReactiveAMSRunnerOptions,
  type IResolvedAMSInterception,
} from './weaponAttackAMS';
import {
  lowProfileClusterModifier,
  missileClusterModifier,
  sandblasterClusterModifier,
  type IMissileClusterModifierContext,
} from './weaponAttackClusterModifiers';
import {
  isClusterSlugMode,
  isStreakWeaponMount,
} from './weaponAttackFiringModeClassifiers';
import { weaponTypeFromMountId } from './weaponAttackHelpers';

export interface IResolvedShotWeapon {
  readonly weapon: IWeapon;
  readonly projectileCount?: number;
  readonly amsInterception?: IResolvedAMSInterception;
}

function clusterSizeForLBX(weapon: IWeapon): number {
  const baseId = weaponTypeFromMountId(weapon.id);
  const match = baseId.match(/lb-(\d+)-x(?:-ac)?/i);
  if (match) {
    return parseInt(match[1], 10);
  }
  return Math.max(1, Math.round(weapon.damage));
}

export function resolveClusterModeHit(options: {
  baseWeapon: IWeapon;
  shotWeapon: IWeapon;
  selectedMode: IWeaponFiringMode | undefined;
  d6Roller: () => number;
  clusterContext?: IMissileClusterModifierContext;
}): IResolvedShotWeapon {
  const { baseWeapon, clusterContext, d6Roller, selectedMode, shotWeapon } =
    options;
  if (!isClusterSlugMode(baseWeapon, selectedMode))
    return { weapon: shotWeapon };

  const clusterRoll = d6Roller() + d6Roller();
  const clusterModifier =
    sandblasterClusterModifier(baseWeapon, clusterContext) +
    lowProfileClusterModifier(clusterContext);
  const projectileCount = lookupClusterHits(
    clusterRoll + clusterModifier,
    clusterSizeForLBX(baseWeapon),
  );

  return {
    weapon: {
      ...shotWeapon,
      damage: projectileCount,
    },
    projectileCount,
  };
}

/**
 * Shots that hit when an Ultra, Rotary or rapid-fire autocannon hits: one shot
 * always lands, more roll on the cluster table (UltraWeaponHandler.java:92-111,
 * MegaMek's default; its two-roll Ultra rule is an option that is off).
 */
export function rateOfFireHits(options: {
  readonly weapon: IWeapon;
  readonly shotsFired: number;
  readonly d6Roller: () => number;
  readonly clusterContext: IMissileClusterModifierContext;
}): number {
  const { clusterContext, d6Roller, shotsFired, weapon } = options;
  if (shotsFired <= 1) return 1;
  return lookupClusterHits(
    d6Roller() +
      d6Roller() +
      sandblasterClusterModifier(weapon, clusterContext) +
      lowProfileClusterModifier(clusterContext),
    shotsFired,
  );
}

function amsContextFromCluster(
  clusterContext: IMissileClusterModifierContext | undefined,
): IReactiveAMSRunnerOptions {
  return {
    incomingAttackArc: clusterContext?.incomingAttackArc,
    targetWeapons: clusterContext?.targetWeapons,
    targetAmmoState: clusterContext?.targetAmmoState,
    targetState: clusterContext?.targetState,
    unavailableAMSWeaponIds: clusterContext?.unavailableAMSWeaponIds,
    selectedAMSWeaponId: clusterContext?.selectedAMSWeaponId,
    optionalRules: clusterContext?.optionalRules,
  };
}

function resolveMissileClusterHit(options: {
  baseWeapon: IWeapon;
  shotWeapon: IWeapon;
  d6Roller: () => number;
  clusterContext?: IMissileClusterModifierContext;
}): IResolvedShotWeapon {
  const { baseWeapon, clusterContext, d6Roller, shotWeapon } = options;
  if (!isMissileClusterWeapon(baseWeapon.id, baseWeapon.name))
    return { weapon: shotWeapon };

  const rackSize = missileRackSize(baseWeapon.id, baseWeapon.name);
  if (rackSize === undefined) return { weapon: shotWeapon };

  const clusterDice: number[] = [];
  const parts = rollClusterParts(rackSize, () => {
    const a = d6Roller(),
      b = d6Roller();
    clusterDice.push(a, b);
    return a + b;
  });
  const clusterRoll = parts[0].roll;
  const clusterModifier = missileClusterModifier({
    weapon: baseWeapon,
    context: clusterContext,
  });
  const clusterHits = countClusterHits(parts, clusterModifier);
  const amsInterception = resolveAMSInterception({
    parts,
    incomingProjectiles: clusterHits,
    rackSize,
    clusterRoll,
    clusterModifier,
    clusterDice,
    ...amsContextFromCluster(clusterContext),
  });
  const projectileCount = amsInterception?.projectilesRemaining ?? clusterHits;

  return {
    weapon: {
      ...shotWeapon,
      damage: damageForProjectiles(
        shotWeapon.damage,
        rackSize,
        projectileCount,
      ),
    },
    projectileCount,
    ...(amsInterception !== undefined ? { amsInterception } : {}),
  };
}

function resolveStreakModeHit(options: {
  baseWeapon: IWeapon;
  shotWeapon: IWeapon;
  clusterContext?: IMissileClusterModifierContext;
}): IResolvedShotWeapon {
  const { baseWeapon, clusterContext, shotWeapon } = options;
  if (!isStreakWeaponMount(baseWeapon)) return { weapon: shotWeapon };

  const projectileCount = missileRackSize(baseWeapon.id, baseWeapon.name);
  if (projectileCount === undefined) {
    return { weapon: shotWeapon };
  }

  const amsInterception = resolveAMSInterception({
    incomingProjectiles: projectileCount,
    rackSize: projectileCount,
    clusterRoll: 11,
    clusterModifier: 0,
    clusterDice: [11],
    ...amsContextFromCluster(clusterContext),
  });
  const remainingProjectiles =
    amsInterception?.projectilesRemaining ?? projectileCount;

  return {
    weapon: {
      ...shotWeapon,
      damage: damageForProjectiles(
        shotWeapon.damage,
        projectileCount,
        remainingProjectiles,
      ),
    },
    projectileCount: remainingProjectiles,
    ...(amsInterception !== undefined ? { amsInterception } : {}),
  };
}

export function resolveSpecialProjectileHit(options: {
  baseWeapon: IWeapon;
  shotWeapon: IWeapon;
  selectedMode: IWeaponFiringMode | undefined;
  d6Roller: () => number;
  clusterContext?: IMissileClusterModifierContext;
}): IResolvedShotWeapon {
  const clusterResult = resolveClusterModeHit(options);
  if (clusterResult.projectileCount !== undefined) {
    return clusterResult;
  }

  const singleMissileAMSResult = resolveSingleMissileAMSWeaponHit({
    baseWeapon: options.baseWeapon,
    shotWeapon: options.shotWeapon,
    d6Roller: options.d6Roller,
    ...amsContextFromCluster(options.clusterContext),
  });
  if (singleMissileAMSResult.amsInterception !== undefined) {
    return singleMissileAMSResult;
  }

  const streakResult = resolveStreakModeHit({
    baseWeapon: options.baseWeapon,
    shotWeapon: options.shotWeapon,
    clusterContext: options.clusterContext,
  });
  if (streakResult.projectileCount !== undefined) {
    return streakResult;
  }

  return resolveMissileClusterHit({
    baseWeapon: options.baseWeapon,
    shotWeapon: options.shotWeapon,
    d6Roller: options.d6Roller,
    clusterContext: options.clusterContext,
  });
}
