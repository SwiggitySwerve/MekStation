/**
 * The one owner of spikes: what they take off a blow, what they do to whoever
 * struck them, what they add to their wearer's charge and when they break.
 */
import type { CombatLocation } from '@/types/gameplay';

import type {
  CriticalSlotManifest,
  ICriticalSlotEntry,
} from '../criticalHitResolution/types';

import { isPhysicalWeaponAttack, slotKey } from './carriedWeapons';
import { PHYSICAL_CLUSTER_SIZE } from './constants';
import {
  type IPhysicalAttackInput,
  type IPhysicalDamageResult,
  type PhysicalAttackLimb,
  type PhysicalAttackType,
} from './types';

/** The working spike slots of a location (`center_torso`, `left_arm`, ...). */
export function workingSpikeSlots(
  manifest: CriticalSlotManifest | undefined,
  location: string,
): readonly ICriticalSlotEntry[] {
  return (manifest?.[location] ?? []).filter(
    (slot) =>
      slotKey(slot.componentName) === 'spikes' &&
      !slot.destroyed &&
      !slot.missing &&
      !slot.breached,
  );
}

export function hasWorkingSpikes(
  manifest: CriticalSlotManifest | undefined,
): boolean {
  return Object.keys(manifest ?? {}).some(
    (location) => workingSpikeSlots(manifest, location).length > 0,
  );
}

/** 2 more charge damage for each torso location with working spikes
 * (TWGameManager.java:16167-16185). */
export function spikeChargeDamage(
  manifest: CriticalSlotManifest | undefined,
): number {
  return (
    2 *
    ['center_torso', 'left_torso', 'right_torso'].filter(
      (location) => workingSpikeSlots(manifest, location).length > 0,
    ).length
  );
}

const LIMB_LOCATION: Readonly<Partial<Record<PhysicalAttackLimb, string>>> = {
  leftArm: 'left_arm',
  rightArm: 'right_arm',
  leftLeg: 'left_leg',
  rightLeg: 'right_leg',
};

/**
 * Where spikes hurt the striker: the punching arm, the kicking leg, a charger's
 * centre torso, both legs of a death from above, both arms of a push. A hand
 * weapon hurts nobody (TWGameManager.java:12559, :12856, :14591, :14928,
 * :16153, :16256, :17136).
 */
function strikingLocations(
  attackType: PhysicalAttackType,
  limb: PhysicalAttackLimb | undefined,
): readonly string[] | undefined {
  switch (attackType) {
    case 'punch':
      return [LIMB_LOCATION[limb ?? 'rightArm'] ?? 'right_arm'];
    case 'kick':
      return [LIMB_LOCATION[limb ?? 'rightLeg'] ?? 'right_leg'];
    case 'charge':
      return ['center_torso'];
    case 'dfa':
      return ['left_leg', 'right_leg'];
    case 'push':
      return ['left_arm', 'right_arm'];
    default:
      return isPhysicalWeaponAttack(attackType) ? [] : undefined;
  }
}

export interface ISpikedBlow {
  /** What still reaches the spiked unit. */
  readonly damage: number;
  /** What the spikes do to the striker, before the blow lands. */
  readonly retaliation: readonly {
    readonly location: CombatLocation;
    readonly damage: number;
  }[];
}

/**
 * The damage as a preview shows it: with what a blow does to a location of the
 * hit table that has working spikes, when the target has one. A charge or death
 * from above is reduced a cluster at a time, so it says what is left of a
 * cluster.
 */
export function withDamageOnSpikes(
  input: IPhysicalAttackInput,
  damage: IPhysicalDamageResult,
): IPhysicalDamageResult {
  const { attackType, limb, targetCriticalSlots } = input;
  const inClusters = attackType === 'charge' || attackType === 'dfa';
  const oneBlow =
    attackType === 'punch' ||
    attackType === 'kick' ||
    isPhysicalWeaponAttack(attackType);
  const location = Object.keys(targetCriticalSlots ?? {}).find(
    (at) =>
      (damage.hitTable === 'normal' ||
        at.endsWith('leg') === (damage.hitTable === 'kick')) &&
      workingSpikeSlots(targetCriticalSlots, at).length > 0,
  );
  if ((!oneBlow && !inClusters) || !location || damage.targetDamage <= 0)
    return damage;
  const struck = inClusters
    ? Math.min(damage.targetDamage, PHYSICAL_CLUSTER_SIZE)
    : damage.targetDamage;
  const blow = spikedBlow({
    attackType,
    limb,
    location,
    damage: struck,
    wearer: targetCriticalSlots,
    striker: input.attackerCriticalSlots,
  });
  return {
    ...damage,
    damageOnSpikes: blow.damage,
    ...(inClusters && { spikesPerCluster: struck }),
  };
}

/**
 * One blow against a location of `wearer`. Working spikes there take 4 off it,
 * to no less than 1, and do 2 damage to the striker (split 1 and 1 over two
 * limbs) unless the striker's own spikes are where it strikes from
 * (TWGameManager.java:16388-16450). A charger is also a wearer: pass its
 * manifest as `wearer` for the damage it takes back.
 */
export function spikedBlow(options: {
  readonly attackType: PhysicalAttackType;
  readonly wearer: CriticalSlotManifest | undefined;
  /** A rear torso location counts as its torso. */
  readonly location: string;
  readonly damage: number;
  readonly striker: CriticalSlotManifest | undefined;
  readonly limb?: PhysicalAttackLimb;
}): ISpikedBlow {
  const location = options.location.replace(/_rear$/, '');
  const from = strikingLocations(options.attackType, options.limb);
  if (!from || workingSpikeSlots(options.wearer, location).length === 0) {
    return { damage: options.damage, retaliation: [] };
  }
  const [striking] = from;
  const guarded =
    !striking || workingSpikeSlots(options.striker, striking).length > 0;
  return {
    damage: Math.max(1, options.damage - 4),
    retaliation: guarded
      ? []
      : from.map((at) => ({
          location: at as CombatLocation,
          damage: 2 / from.length,
        })),
  };
}
