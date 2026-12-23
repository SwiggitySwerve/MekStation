import {
  clusterRackSize,
  damageForProjectiles,
  isMissileClusterWeapon,
  isStreakLauncher,
  lookupClusterHits,
  projectileDamageGroups,
  rollClusterParts,
  countClusterHits,
  missileRackSize,
  weaponClusterModifier,
} from '@/utils/gameplay/clusterWeapons';
import { weaponTypeText } from '@/utils/gameplay/weaponTypeText';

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
  pilotClusterModifier,
  type IMissileClusterModifierContext,
} from './weaponAttackClusterModifiers';
import { isClusterSlugMode } from './weaponAttackFiringModeClassifiers';

export interface IResolvedShotWeapon {
  readonly weapon: IWeapon;
  readonly projectileCount?: number;
  /** Damage of each group of projectiles, when they strike separately. */
  readonly damageGroups?: readonly number[];
  readonly amsInterception?: IResolvedAMSInterception;
}

function landedShot(
  baseWeapon: IWeapon,
  shotWeapon: IWeapon,
  rackSize: number,
  projectileCount: number,
): IResolvedShotWeapon {
  const damage = damageForProjectiles(
    shotWeapon.damage,
    rackSize,
    projectileCount,
  );
  return {
    weapon: { ...shotWeapon, damage },
    projectileCount,
    damageGroups: projectileDamageGroups({
      weaponId: baseWeapon.id,
      weaponName: baseWeapon.name,
      perProjectile: shotWeapon.damage / rackSize,
      landedDamage: damage,
    }),
  };
}

function clusterSizeForLBX(weapon: IWeapon): number {
  const match = weaponTypeText(weapon.id, weapon.name).match(/lb[\s-](\d+)-x/i);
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
    pilotClusterModifier(baseWeapon, clusterContext) +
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
    // One pellet per location (WeaponHandler.calculateNumCluster,
    // which LBXHandler.java keeps).
    damageGroups: Array.from({ length: projectileCount }, () => 1),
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
      pilotClusterModifier(weapon, clusterContext) +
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
  const rackSize = clusterRackSize(baseWeapon.id, baseWeapon.name);
  if (rackSize === undefined) return { weapon: shotWeapon };

  const clusterDice: number[] = [];
  const parts = rollClusterParts(rackSize, () => {
    const a = d6Roller(),
      b = d6Roller();
    clusterDice.push(a, b);
    return a + b;
  });
  const clusterRoll = parts[0].roll;
  const clusterModifier =
    weaponClusterModifier(
      baseWeapon.id,
      baseWeapon.name,
      clusterContext?.attackRange,
    ) + missileClusterModifier({ weapon: baseWeapon, context: clusterContext });
  const clusterHits = countClusterHits(parts, clusterModifier);
  const amsInterception = isMissileClusterWeapon(baseWeapon.id, baseWeapon.name)
    ? resolveAMSInterception({
        parts,
        incomingProjectiles: clusterHits,
        rackSize,
        clusterRoll,
        clusterModifier,
        clusterDice,
        ...amsContextFromCluster(clusterContext),
      })
    : undefined;
  const projectileCount = amsInterception?.projectilesRemaining ?? clusterHits;

  return {
    ...landedShot(baseWeapon, shotWeapon, rackSize, projectileCount),
    ...(amsInterception !== undefined ? { amsInterception } : {}),
  };
}

function resolveStreakModeHit(options: {
  baseWeapon: IWeapon;
  shotWeapon: IWeapon;
  clusterContext?: IMissileClusterModifierContext;
}): IResolvedShotWeapon {
  const { baseWeapon, clusterContext, shotWeapon } = options;
  if (
    clusterContext?.streakLockBroken ||
    !isStreakLauncher(baseWeapon.id, baseWeapon.name)
  )
    return { weapon: shotWeapon };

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
    ...landedShot(
      baseWeapon,
      shotWeapon,
      projectileCount,
      remainingProjectiles,
    ),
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
