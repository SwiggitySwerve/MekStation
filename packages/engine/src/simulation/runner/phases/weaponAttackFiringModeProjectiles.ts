import {
  attackValueGroups,
  type airAttackValue,
} from '@/utils/gameplay/aerospace/airDamage';
import {
  clusterRackSize,
  damageForProjectiles,
  isMissileClusterWeapon,
  isStreakLauncher,
  projectileDamageGroups,
  rollClusterParts,
  countClusterHits,
  missileRackSize,
  weaponClusterModifier,
} from '@/utils/gameplay/clusterWeapons';
import { autocannonDamageGroups } from '@/utils/gameplay/clusterWeapons/autocannonFire';
import { resolveLowProfileGlancingHit } from '@/utils/gameplay/quirkModifiers';
import { itemAt } from '@/utils/indexed';

import type { IWeapon, IWeaponFiringMode } from '../../ai/types';

import {
  resolveAMSInterception,
  resolveAttackValueAMS,
  resolveSingleMissileAMSWeaponHit,
  type IReactiveAMSRunnerOptions,
  type IResolvedAMSInterception,
} from './weaponAttackAMS';
import {
  missileClusterModifier,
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
  optionalRules: readonly string[] | undefined,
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
      optionalRules,
    }),
  };
}

export function resolveClusterModeHit(options: {
  baseWeapon: IWeapon;
  shotWeapon: IWeapon;
  selectedMode: IWeaponFiringMode | undefined;
  d6Roller: () => number;
  clusterContext?: IMissileClusterModifierContext;
  targetIsPlatoon?: boolean;
}): IResolvedShotWeapon {
  const { baseWeapon, clusterContext, d6Roller, selectedMode, shotWeapon } =
    options;
  if (!isClusterSlugMode(baseWeapon, selectedMode))
    return { weapon: shotWeapon };

  const damageGroups = autocannonDamageGroups({
    weapon: { ...baseWeapon, damage: shotWeapon.damage },
    shotsFired: 1,
    clusterRound: true,
    targetIsPlatoon: options.targetIsPlatoon === true,
    d6Roller,
    clusterContext: clusterContext ?? {},
  });
  const damage = damageGroups.reduce((sum, group) => sum + group, 0);

  return {
    weapon: { ...shotWeapon, damage },
    projectileCount: damage,
    damageGroups,
  };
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
  const rackSize = clusterRackSize(
    baseWeapon.id,
    baseWeapon.name,
    clusterContext?.attackRange,
  );
  if (rackSize === undefined) return { weapon: shotWeapon };

  const clusterDice: number[] = [];
  const parts = rollClusterParts(rackSize, () => {
    const a = d6Roller(),
      b = d6Roller();
    clusterDice.push(a, b);
    return a + b;
  });
  const clusterRoll = itemAt(parts, 0).roll;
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
    ...landedShot(
      baseWeapon,
      shotWeapon,
      rackSize,
      projectileCount,
      clusterContext?.optionalRules,
    ),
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
      clusterContext?.optionalRules,
    ),
    ...(amsInterception !== undefined ? { amsInterception } : {}),
  };
}

/**
 * A hit for the attack value of a gun in the air, which a Low Profile target
 * halves before an anti-missile system takes points off it.
 */
export function resolveAirHit(options: {
  readonly shotWeapon: IWeapon;
  readonly inAir: NonNullable<ReturnType<typeof airAttackValue>>;
  readonly d6Roller: () => number;
  readonly clusterContext: IMissileClusterModifierContext;
  readonly attackRoll: number;
  readonly toHitNumber: number;
}): IResolvedShotWeapon {
  const { clusterContext, d6Roller, inAir, shotWeapon } = options;
  const glancing = resolveLowProfileGlancingHit({
    targetQuirks: clusterContext.targetState?.unitQuirks,
    attackRoll: options.attackRoll,
    toHitNumber: options.toHitNumber,
    damage: inAir.value,
    projectileResolved: false,
  });
  const { amsInterception, damage } = resolveAttackValueAMS(
    shotWeapon,
    glancing.damage,
    { ...amsContextFromCluster(clusterContext), d6Roller },
  );
  const groups = attackValueGroups(damage, inAir.groups);
  return {
    weapon: { ...shotWeapon, damage },
    projectileCount: groups.length,
    damageGroups: groups.length > 0 ? groups : [0],
    ...(amsInterception ? { amsInterception } : {}),
  };
}

export function resolveSpecialProjectileHit(options: {
  baseWeapon: IWeapon;
  shotWeapon: IWeapon;
  selectedMode: IWeaponFiringMode | undefined;
  d6Roller: () => number;
  clusterContext?: IMissileClusterModifierContext;
  targetIsPlatoon?: boolean;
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
