import type {
  ICombatWeaponImpact,
  ICombatWeaponRangeOption,
  IHexCoordinate,
  IHexGrid,
  IWeaponStatus,
} from '@/types/gameplay';

import { RangeBracket } from '@/types/gameplay';

import { roundsPerShot } from './clusterWeapons';
import {
  minimumRangePenaltyForWeapon,
  weaponBracketAtDistance,
  weaponCanCoverTargetArc,
} from './combatProjection.targeting';
import { damageAtRange } from './damage/rangeDamage';
import { determineArc, firingArcProjectionLabel } from './firingArcs';
import { representedWaterAttackInvalidStateForWeapon } from './underwaterAttacks';
import { zeroRangeAttackDetails } from './weaponAttackDistance';
import {
  type IAttackerArcContext,
  evaluateWeaponMountArc,
} from './weaponMountFiringArc';

/** What one shot costs and does, over `distance` hexes when that is known. */
export function weaponImpactForStatus(
  weapon: IWeaponStatus,
  distance?: number,
): ICombatWeaponImpact {
  const ammoRemaining = weapon.ammoRemaining;
  return {
    weaponId: weapon.id,
    weaponName: weapon.name,
    heat: weapon.heat,
    damage: damageAtRange(weapon.name, weaponDamageValue(weapon), distance),
    ammoConsumed:
      ammoRemaining === undefined ? 0 : roundsPerShot(weapon.id, weapon.name),
    ammoRemaining,
  };
}

function weaponDamageValue(weapon: IWeaponStatus): number {
  if (typeof weapon.damage === 'number') return weapon.damage;
  const parsed = Number.parseFloat(weapon.damage);
  return Number.isFinite(parsed) ? parsed : 0;
}

import type { SensorRangeCheck } from './weaponAttackRange';

interface IWeaponRangeOptions {
  readonly targetFootprint?: readonly IHexCoordinate[];
  readonly sensorCheck?: SensorRangeCheck;
  readonly weapons: readonly IWeaponStatus[];
  readonly distance: number;
  readonly grid: IHexGrid;
  readonly attackerPosition: IHexCoordinate;
  readonly targetPosition: IHexCoordinate;
  readonly minimumRangeApplies: boolean;
  readonly weaponRuleBlockedReason?: (
    weapon: IWeaponStatus,
  ) => string | undefined;
}

export function deriveCombatWeaponRangeOptions(
  input: IWeaponRangeOptions &
    (
      | { readonly attacker: IAttackerArcContext }
      | { readonly targetArc: ReturnType<typeof determineArc>['arc'] | null }
    ),
): readonly ICombatWeaponRangeOption[] {
  return input.weapons.map((weapon) => {
    const arc =
      'attacker' in input
        ? evaluateWeaponMountArc(
            input.attacker,
            weapon,
            input.targetPosition,
            input.distance,
            input.targetFootprint,
          )
        : {
            targetArc: input.targetArc,
            inArc: weaponCanCoverTargetArc(weapon, input.targetArc),
          };
    return weaponRangeOptionForStatus({ ...input, weapon, ...arc });
  });
}

function weaponRangeOptionForStatus({
  weapon,
  distance,
  targetArc,
  inArc,
  grid,
  attackerPosition,
  targetPosition,
  minimumRangeApplies,
  weaponRuleBlockedReason,
  sensorCheck,
}: {
  readonly sensorCheck?: SensorRangeCheck;
  readonly weapon: IWeaponStatus;
  readonly distance: number;
  readonly targetArc: ReturnType<typeof determineArc>['arc'] | null;
  readonly inArc: boolean;
  readonly grid: IHexGrid;
  readonly attackerPosition: IHexCoordinate;
  readonly targetPosition: IHexCoordinate;
  readonly minimumRangeApplies: boolean;
  readonly weaponRuleBlockedReason?: (
    weapon: IWeaponStatus,
  ) => string | undefined;
}): ICombatWeaponRangeOption {
  const rangeBracket = weaponBracketAtDistance(weapon, distance);
  const sensorBlock = sensorCheck?.(
    weapon.ranges,
    distance,
    weapon.mode === 'Indirect',
  );
  const inRange = rangeBracket !== RangeBracket.OutOfRange && !sensorBlock;
  const readinessBlockedReason = weaponReadinessBlockedReason(weapon);
  const environmentInvalidState =
    inRange && inArc
      ? representedWaterAttackInvalidStateForWeapon({
          grid,
          attackerPosition,
          targetPosition,
          weapon,
        })
      : undefined;
  const environmentLegal = environmentInvalidState === undefined;
  const ruleBlockedReason =
    inRange && inArc && environmentLegal && !readinessBlockedReason
      ? weaponRuleBlockedReason?.(weapon)
      : undefined;
  const minimumRangePenalty = minimumRangePenaltyForWeapon(
    weapon,
    distance,
    minimumRangeApplies,
  );

  return {
    ...weaponImpactForStatus(weapon, distance),
    rangeBracket,
    inRange,
    inArc,
    environmentLegal,
    available:
      inRange &&
      inArc &&
      environmentLegal &&
      !readinessBlockedReason &&
      !ruleBlockedReason,
    minimumRangePenalty:
      minimumRangePenalty > 0 ? minimumRangePenalty : undefined,
    blockedReason:
      distance === 0 && targetArc === null
        ? zeroRangeAttackDetails(attackerPosition, targetPosition)
        : (sensorBlock ??
          weaponOptionBlockedReason({
            inRange,
            inArc,
            environmentInvalidDetails: environmentInvalidState?.details,
            readinessBlockedReason,
            ruleBlockedReason,
            targetArc,
          })),
  };
}

function weaponReadinessBlockedReason(
  weapon: IWeaponStatus,
): string | undefined {
  if (weapon.destroyed) return `${weapon.name} is destroyed`;
  if (weapon.jammed) return `${weapon.name} is jammed`;
  if (weapon.ammoRemaining !== undefined && weapon.ammoRemaining <= 0) {
    return `No matching non-empty ammo bin for "${weapon.name}"`;
  }
  return undefined;
}

function weaponOptionBlockedReason({
  inRange,
  inArc,
  environmentInvalidDetails,
  readinessBlockedReason,
  ruleBlockedReason,
  targetArc,
}: {
  readonly inRange: boolean;
  readonly inArc: boolean;
  readonly environmentInvalidDetails?: string;
  readonly readinessBlockedReason?: string;
  readonly ruleBlockedReason?: string;
  readonly targetArc: ReturnType<typeof determineArc>['arc'] | null;
}): string | undefined {
  if (!inRange) return 'out of range';
  if (!inArc)
    return targetArc
      ? `out of ${firingArcProjectionLabel(targetArc)} arc`
      : 'no firing arc';
  return (
    environmentInvalidDetails ?? readinessBlockedReason ?? ruleBlockedReason
  );
}
