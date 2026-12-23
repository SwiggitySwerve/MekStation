import type {
  FiringArc,
  IAmmoSlotState,
  IUnitGameState,
} from '@/types/gameplay';

import { isEnergyWeapon } from '@/utils/gameplay/ammoTracking';
import {
  getEligibleReactiveAMSMounts,
  resolveAMSAmmoWeaponType,
  usableAMSAmmoState,
} from '@/utils/gameplay/amsEligibility';
import {
  countClusterHits,
  rollClusterParts,
} from '@/utils/gameplay/clusterWeapons';
import { isNarc } from '@/utils/gameplay/specialWeaponMechanics';
import { weaponTypeText } from '@/utils/gameplay/weaponTypeText';

import type { IWeapon } from '../../ai/types';

import { weaponTypeFromMountId } from './weaponAttackHelpers';

export interface IReactiveAMSRunnerOptions {
  readonly incomingAttackArc?: FiringArc;
  readonly targetWeapons?: readonly IWeapon[];
  readonly targetWeaponRoster?: readonly IWeapon[];
  readonly targetAmmoState?: Record<string, IAmmoSlotState>;
  readonly targetState?: IUnitGameState;
  readonly unavailableAMSWeaponIds?: readonly string[];
  readonly optionalRules?: readonly string[];
  readonly selectedAMSWeaponId?: string;
}

export interface IResolvedAMSInterception {
  readonly resolution: 'cluster-table' | 'single-missile';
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

function isSingleMissileAMSWeaponMount(weapon: IWeapon): boolean {
  const text = weaponTypeText(weapon.id, weapon.name);
  return isNarc(text) || /thunderbolt/i.test(text);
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
    roster:
      options.targetWeaponRoster && options.targetWeaponRoster.length > 0
        ? options.targetWeaponRoster
        : undefined,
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
  if (!isSingleMissileAMSWeaponMount(baseWeapon)) {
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
