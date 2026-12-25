import type { IPhysicalAttackInput, PhysicalHitTable } from './types';

import { isPhysicalWeaponAttack } from './carriedWeapons';
import { PHYSICAL_CLUSTER_SIZE } from './constants';

export function splitPhysicalDamageIntoClusters(
  totalDamage: number,
): readonly number[] {
  if (totalDamage <= 0) return [];
  const clusters: number[] = [];
  let remaining = totalDamage;
  while (remaining > 0) {
    const size = Math.min(PHYSICAL_CLUSTER_SIZE, remaining);
    clusters.push(size);
    remaining -= size;
  }
  return clusters;
}

const MEK_TARGET_TYPES = new Set([
  'battlemech',
  'mek',
  'mech',
  'omnimech',
  'industrialmech',
]);

function representedMekTarget(unitType: string | undefined): boolean {
  const canonical = unitType?.toLowerCase().replace(/[^a-z0-9]/g, '');
  return canonical === undefined || MEK_TARGET_TYPES.has(canonical);
}

export function selectPhysicalHitTable(
  input: IPhysicalAttackInput,
): PhysicalHitTable {
  if (input.hitTableOverride) return input.hitTableOverride;
  // Punches, kicks and hand weapons reach only the upper body of a QuadVee on
  // its tracks or wheels (PunchAttackAction.java:346, KickAttackAction.java:340,
  // ClubAttackAction.java:572-583).
  if (
    input.targetIsDrivingQuadVee &&
    (input.attackType === 'punch' ||
      input.attackType === 'kick' ||
      isPhysicalWeaponAttack(input.attackType))
  )
    return 'punch';
  // Picking a club up strikes nothing, so the order records no table.
  if (input.attackType === 'find-club') return 'normal';
  if (input.attackType === 'leg-attack') return 'kick';
  if (input.attackType === 'kick') return kickHitTable(input);
  // ProtoMekPhysicalAttackAction.java:245-248.
  if (input.attackType === 'frenzy')
    return !input.targetProne && representedMekTarget(input.targetUnitType)
      ? 'kick'
      : 'normal';
  // ChargeAttackAction.java:364-381 and DfaAttackAction.java:398-406 (48fcb2f64).
  if (input.attackType === 'charge') {
    if (
      (input.targetWaterDepth ?? input.terrainContext?.targetWaterDepth) ===
        1 &&
      !input.targetProne &&
      representedMekTarget(input.targetUnitType)
    )
      return 'punch';
    return (input.attackerHeight ?? 1) < (input.targetHeight ?? 1)
      ? 'kick'
      : 'normal';
  }
  if (
    input.attackType === 'dfa' &&
    (input.targetProne || /tank|vehicle/i.test(input.targetUnitType ?? ''))
  )
    return 'normal';

  if (input.attackType === 'punch') return punchHitTable(input);

  if (isPhysicalWeaponAttack(input.attackType)) return weaponHitTable(input);

  return 'punch';
}

/**
 * A foot below the target's top strikes its legs. One level with it or above
 * strikes the upper body, or anywhere on a target without height, such as a
 * prone Mek (KickAttackAction.java:338-350).
 */
function kickHitTable(input: IPhysicalAttackInput): PhysicalHitTable {
  const context = input.elevationContext;
  const height = context
    ? context.targetTopElevation - context.targetBaseElevation
    : input.targetProne
      ? 0
      : (input.targetHeight ?? 1);
  const foot = context
    ? context.attackerBaseElevation - context.targetBaseElevation
    : 0;
  if (foot < height) return 'kick';
  return height > 0 ? 'punch' : 'normal';
}

/**
 * A target whose base is level with the arms is struck on the legs, or anywhere
 * when it has no height; a hull-down attacker level with it or below strikes the
 * legs. The table reads the arms before hull down lowers them
 * (PunchAttackAction.java:237, 339-364).
 */
function punchHitTable(input: IPhysicalAttackInput): PhysicalHitTable {
  const context = input.elevationContext;
  if (!context) return 'punch';
  const { attackerArmElevation: arm, targetBaseElevation: base } = context;
  if (input.attackerHullDown) return arm > base ? 'punch' : 'kick';
  if (arm !== base) return 'punch';
  return context.targetTopElevation === base ? 'normal' : 'kick';
}

/**
 * Hand weapons with MegaMek's default, the clubs-punch option off
 * (ClubAttackAction.java:577-597): the whole body at the same level, the legs
 * from below, the upper body from above.
 */
function weaponHitTable(input: IPhysicalAttackInput): PhysicalHitTable {
  const context = input.elevationContext;
  const difference =
    input.elevationDifference ??
    (context ? context.targetBaseElevation - context.attackerBaseElevation : 0);
  if (difference < 0) return 'punch';
  if (difference === 0) return 'normal';
  return (input.targetHeight ?? 1) === 0 ? 'normal' : 'kick';
}
