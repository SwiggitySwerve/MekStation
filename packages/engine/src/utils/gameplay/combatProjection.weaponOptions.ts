import type {
  ICombatWeaponImpact,
  ICombatWeaponRangeOption,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';

import { RangeBracket } from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import { airAttackValue, attackValueGroups } from './aerospace/airDamage';
import { findAvailableAmmoBin } from './ammoTracking/state';
import { shotsOfMode } from './autocannonModes';
import { roundsPerShot } from './clusterWeapons';
import { averageThroughShelter } from './clusterWeapons/projectileDamage';
import {
  minimumRangePenaltyForWeapon,
  weaponBracketAtDistance,
  weaponCanCoverTargetArc,
} from './combatProjection.targeting';
import {
  averageAutocannonDamage,
  type IClusterPilot,
} from './damage/expectedDamage';
import { damageAtRange } from './damage/rangeDamage';
import { averageHitDamage, infernoDamage } from './damage/targetHeat';
import { type determineArc, firingArcProjectionLabel } from './firingArcs';
import { representedWaterAttackInvalidStateForWeapon } from './underwaterAttacks';
import { zeroRangeAttackDetails } from './weaponAttackDistance';
import {
  type IAttackerArcContext,
  evaluateWeaponMountArc,
} from './weaponMountFiringArc';

/** What a projection reads of the firing unit. */
type IProjectedShooter = IClusterPilot &
  Partial<
    Pick<IUnitGameState, 'combatState' | 'smallUnitWeaponsById' | 'ammoState'>
  >;

/** What one shot costs and does, over `distance` hexes, to `target` and from
 * `shooter` when they are known. A hit that rolls on the cluster table with an
 * autocannon counts its average. `shelter` is what the building around the
 * target takes of each hit (`shelterAbsorption`). */
export function weaponImpactForStatus(
  weapon: IWeaponStatus,
  distance?: number,
  target?: IUnitGameState,
  shooter?: IProjectedShooter,
  shelter = 0,
): ICombatWeaponImpact {
  const ammoRemaining = weapon.ammoRemaining;
  const round = findAvailableAmmoBin(
    usableAmmo(shooter) ?? {},
    weapon.name,
    weapon.id,
  );
  const inAir =
    target && distance !== undefined
      ? airAttackValue(
          {
            ...weapon,
            weaponId: weapon.id,
            weaponName: weapon.name,
            attackValues: weapon.inFlight ? weapon.attackValues : undefined,
            shotsFired: shotsOfMode(weapon.mode),
            clusterRound: weapon.mode === 'Cluster',
            bin: round,
          },
          target,
          distance,
        )
      : undefined;
  const landsInAir =
    inAir &&
    attackValueGroups(inAir.value, inAir.groups).reduce(
      (sum, points) => sum + Math.max(0, points - shelter),
      0,
    );
  const listed = damageAtRange(
    weapon.name,
    weaponDamageValue(weapon),
    distance,
    weapon.inFlight,
  );
  const rated = {
    id: weapon.id,
    name: weapon.name,
    damage: listed,
    shortRange: weapon.ranges.short,
    mediumRange: weapon.ranges.medium,
  };
  const damage = ppcHitDamage(
    averageAutocannonDamage(rated, weapon.mode, distance, shooter),
    weapon.name,
    weapon.capacitor === 'charged',
    target,
  );
  const burned = target && infernoDamage(weapon, target, usableAmmo(shooter));
  const smallUnitDamage =
    target &&
    averageSmallUnitDamage(
      {
        attacker: shooter ?? {},
        target,
        facts: shooter?.smallUnitWeaponsById?.[weapon.id],
        weapon: rated,
        round,
        shotsFired: shotsOfMode(weapon.mode),
        clusterRound: weapon.mode === 'Cluster',
        distance: distance ?? 0,
      },
      shelter,
    );
  return {
    weaponId: weapon.id,
    weaponName: weapon.name,
    heat: weapon.heat,
    damage:
      landsInAir ??
      burned ??
      smallUnitDamage ??
      averageThroughShelter(
        weapon,
        listed,
        weapon.mode,
        target ? averageHitDamage({ ...weapon, damage }, target) : damage,
        shelter,
      ),
    ammoConsumed:
      ammoRemaining === undefined
        ? 0
        : roundsPerShot(weapon.id, weapon.name) * shotsOfMode(weapon.mode),
    ammoRemaining,
  };
}

function weaponDamageValue(weapon: IWeaponStatus): number {
  if (typeof weapon.damage === 'number') return weapon.damage;
  const parsed = Number.parseFloat(weapon.damage);
  return Number.isFinite(parsed) ? parsed : 0;
}

import type { SensorRangeCheck } from './weaponAttackRange';

import { ppcHitDamage } from './gameState/switchedEquipmentState';
import { averageSmallUnitDamage } from './smallUnitFire';

/** Both units as they stand on the board, as far as the caller knows them. */
interface IPlacedUnits {
  readonly attacker?: IUnitGameState;
  readonly target?: IUnitGameState;
}

interface IWeaponRangeOptions {
  readonly placed?: IPlacedUnits;
  /** What the building around the target takes of each hit. */
  readonly shelter?: number;
  readonly target?: IUnitGameState;
  readonly shooter?: IProjectedShooter;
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
  target,
  shooter,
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
  shelter,
  placed,
}: {
  readonly placed?: IPlacedUnits;
  readonly shelter?: number;
  readonly target?: IUnitGameState;
  readonly shooter?: IProjectedShooter;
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
  // No other range helps a gun that is silent under water.
  const silent = weapon.underWater === 'silent';
  const environmentInvalidState =
    silent || (inRange && inArc)
      ? representedWaterAttackInvalidStateForWeapon({
          grid,
          attackerPosition,
          targetPosition,
          attacker: placed?.attacker,
          target: placed?.target,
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
    ...weaponImpactForStatus(weapon, distance, target, shooter, shelter),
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
            silent,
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
  if (weapon.capacitor === 'charging')
    return `${weapon.name} is charging its capacitor`;
  if (weapon.ammoRemaining !== undefined && weapon.ammoRemaining <= 0) {
    return `No matching non-empty ammo bin for "${weapon.name}"`;
  }
  return undefined;
}

function weaponOptionBlockedReason({
  silent,
  inRange,
  inArc,
  environmentInvalidDetails,
  readinessBlockedReason,
  ruleBlockedReason,
  targetArc,
}: {
  readonly silent: boolean;
  readonly inRange: boolean;
  readonly inArc: boolean;
  readonly environmentInvalidDetails?: string;
  readonly readinessBlockedReason?: string;
  readonly ruleBlockedReason?: string;
  readonly targetArc: ReturnType<typeof determineArc>['arc'] | null;
}): string | undefined {
  if (silent) return environmentInvalidDetails;
  if (!inRange) return 'out of range';
  if (!inArc)
    return targetArc
      ? `out of ${firingArcProjectionLabel(targetArc)} arc`
      : 'no firing arc';
  return (
    environmentInvalidDetails ?? readinessBlockedReason ?? ruleBlockedReason
  );
}
