import type {
  CombatFiringArc,
  IHexCoordinate,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { RangeBracket } from '@/types/gameplay';
import { classifyFiringArc } from '@/utils/overlays/arcClassifier';

import type { SensorRangeCheck } from './weaponAttackRange';

import {
  bestRangeBracket,
  weaponBracketAtDistance,
} from './combatProjection.targeting';
import { determineArc } from './firingArcs';
import {
  attackerArcContextFromToken,
  filterWeaponsInMountArc,
  resolveAttackerSummaryArc,
  resolveAttackerSummaryFacing,
} from './weaponMountFiringArc';

export interface IRangeArcState {
  readonly distance: number;
  readonly targetArc: ReturnType<typeof determineArc>['arc'] | null;
  readonly firingArc: CombatFiringArc;
  readonly weaponIdsInRange: readonly string[];
  readonly weaponIdsInArc: readonly string[];
  readonly rangeAndArcWeapons: readonly IWeaponStatus[];
  readonly rangeBracket: RangeBracket;
  readonly rangeBlockedReason?: string;
  readonly inRange: boolean;
  readonly inArc: boolean;
}

export function deriveRangeArcState({
  attacker,
  distance,
  targetFootprint,
  hex,
  operationalWeapons,
  sensorCheck,
}: {
  readonly sensorCheck?: SensorRangeCheck;
  readonly distance: number;
  readonly targetFootprint?: readonly IHexCoordinate[];
  readonly attacker: IUnitToken;
  readonly hex: IHexCoordinate;
  readonly operationalWeapons: readonly IWeaponStatus[];
}): IRangeArcState {
  const attackerContext = attackerArcContextFromToken(attacker);
  const summaryFacing = resolveAttackerSummaryFacing(
    attackerContext,
    operationalWeapons,
  );
  const targetArc = resolveAttackerSummaryArc(
    attackerContext,
    operationalWeapons,
    hex,
    distance,
  );
  const firingArc = classifyFiringArc(
    {
      coord: attacker.position,
      facing: summaryFacing,
      unitId: attacker.unitId,
      prone: attacker.isProne === true,
    },
    hex,
    { includeOrigin: targetArc !== null },
  ) as CombatFiringArc;
  let rangeBlockedReason: string | undefined;
  const weaponsInRange = operationalWeapons.filter((weapon) => {
    if (weaponBracketAtDistance(weapon, distance) === RangeBracket.OutOfRange)
      return false;
    const blocked = sensorCheck?.(
      weapon.ranges,
      distance,
      weapon.mode === 'Indirect',
    );
    rangeBlockedReason ??= blocked;
    return !blocked;
  });
  const weaponIdsInRange = weaponsInRange.map((weapon) => weapon.id);
  const weaponsInArc = filterWeaponsInMountArc(
    attackerContext,
    operationalWeapons,
    hex,
    distance,
    targetFootprint,
  );
  const weaponIdsInArc = weaponsInArc.map((weapon) => weapon.id);
  const rangeAndArcWeapons = weaponsInRange.filter((weapon) =>
    weaponsInArc.includes(weapon),
  );

  return {
    distance,
    targetArc,
    firingArc,
    weaponIdsInRange,
    weaponIdsInArc,
    rangeAndArcWeapons,
    rangeBracket: bestRangeBracket(
      operationalWeapons.map((weapon) =>
        weaponBracketAtDistance(weapon, distance),
      ),
    ),
    ...(rangeBlockedReason && !weaponIdsInRange.length
      ? { rangeBlockedReason }
      : {}),
    inRange: weaponIdsInRange.length > 0,
    inArc: weaponIdsInArc.length > 0,
  };
}

export function deriveUsableRangeBracket({
  availableWeapons,
  distance,
  fallbackRangeBracket,
}: {
  readonly availableWeapons: readonly IWeaponStatus[];
  readonly distance: number;
  readonly fallbackRangeBracket: RangeBracket;
}): RangeBracket {
  if (availableWeapons.length === 0) return fallbackRangeBracket;
  return bestRangeBracket(
    availableWeapons.map((weapon) => weaponBracketAtDistance(weapon, distance)),
  );
}
