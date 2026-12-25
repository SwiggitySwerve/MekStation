import type {
  ICombatWeaponRangeOption,
  IGameState,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import {
  calculateLOS,
  type ILOSInterveningTerrainEffect,
} from '@/utils/gameplay/lineOfSight';

import { roundExpectedDamage } from './combatProjection.expectedDamage';
import { resolveCombatLineOfSightContext } from './combatProjection.los';
import { weaponBracketAtDistance } from './combatProjection.targeting';
import { deriveToHitProjection } from './combatProjection.toHit';
import { losOptionsForEndpoints } from './lineOfSight.occupied';
import { hasGunneryAptitude } from './naturalAptitude';
import { overheadArmsSight } from './overheadArms';
import {
  getTargetCoverInfo,
  targetCoverOptionsForUnitState,
} from './terrainCover';
import { getTwoD6HitProbability } from './toHit/forecast';

type ToHitProjectionInput = Parameters<typeof deriveToHitProjection>[0];
type ToHitProjection = NonNullable<ReturnType<typeof deriveToHitProjection>>;

function expectedDamageForWeapon(
  damage: number,
  toHitNumber: number,
  aptitude: boolean,
): number {
  return roundExpectedDamage(
    damage * (getTwoD6HitProbability(toHitNumber, aptitude) / 100),
  );
}

/**
 * The cover and intervening terrain each weapon shoots through. They differ
 * from the unit's own only for an Overhead Arms unit's arm weapons; an
 * indirect shot is judged from the spotter and keeps them.
 */
function armSight(input: {
  readonly combatState?: IGameState | null;
  readonly attacker: IUnitToken;
  readonly targetUnitId?: string;
  readonly grid?: ToHitProjectionInput['grid'];
  readonly losContext?: ToHitProjectionInput['losContext'];
  readonly optionalRules?: ToHitProjectionInput['optionalRules'];
  readonly targetPartialCover: boolean;
  readonly interveningTerrainEffects: readonly ILOSInterveningTerrainEffect[];
  readonly indirect: boolean;
}) {
  const { combatState, grid, targetPartialCover } = input;
  const unit = combatState?.units[input.attacker.unitId];
  const target = input.targetUnitId
    ? combatState?.units[input.targetUnitId]
    : undefined;
  const unchanged = {
    targetPartialCover,
    interveningTerrainEffects: input.interveningTerrainEffects,
  };
  return (weaponId: string): typeof unchanged => {
    if (!unit || !target || !grid || input.indirect) return unchanged;
    const context =
      input.losContext ??
      resolveCombatLineOfSightContext({
        grid,
        combatState,
        optionalRules: input.optionalRules,
      });
    const options = losOptionsForEndpoints(
      context,
      unit.id,
      target.id,
      combatState?.units,
    );
    const trace = (attackerHeightBonus: number) =>
      calculateLOS(
        unit.position,
        target.position,
        context.grid,
        undefined,
        undefined,
        { ...options, attackerHeightBonus },
      );
    const level = trace(0);
    const seen = overheadArmsSight(
      unit,
      unit.weaponLocationById?.[weaponId],
      level,
      () => trace(1),
    );
    if (seen === level) return unchanged;
    return {
      // Raising the shooter can take cover away, never add it.
      targetPartialCover:
        targetPartialCover &&
        getTargetCoverInfo(
          context.grid,
          unit.position,
          target.position,
          targetCoverOptionsForUnitState(target),
          seen,
        ).partialCover,
      interveningTerrainEffects: seen.interveningTerrainEffects,
    };
  };
}

export function withPerWeaponToHitProjections({
  enabled,
  options,
  firedTargetIds,
  firingFacts,
  attacker,
  targetUnitId,
  combatState,
  distance,
  weapons,
  targetPartialCover,
  targetAirborneTerrainFeatures,
  targetTerrainModifier,
  interveningTerrainEffects,
  indirectFire,
  grid,
  optionalRules,
  losContext,
  environmentalConditions,
}: {
  readonly enabled: boolean;
  readonly options: readonly ICombatWeaponRangeOption[];
  readonly attacker: IUnitToken;
  readonly targetUnitId?: string;
  readonly firedTargetIds?: readonly string[];
  readonly firingFacts?: ToHitProjectionInput['firingFacts'];
  readonly combatState?: IGameState | null;
  readonly distance: number;
  readonly weapons: readonly IWeaponStatus[];
  readonly targetPartialCover: boolean;
  readonly targetAirborneTerrainFeatures?: ToHitProjectionInput['targetAirborneTerrainFeatures'];
  readonly targetTerrainModifier: ToHitProjectionInput['targetTerrainModifier'];
  readonly interveningTerrainEffects: readonly ILOSInterveningTerrainEffect[];
  readonly indirectFire?: ToHitProjectionInput['indirectFire'];
  readonly grid?: ToHitProjectionInput['grid'];
  readonly optionalRules?: ToHitProjectionInput['optionalRules'];
  readonly losContext?: ToHitProjectionInput['losContext'];
  readonly environmentalConditions?: ToHitProjectionInput['environmentalConditions'];
}): readonly ICombatWeaponRangeOption[] {
  if (!enabled) return options;

  const projections = new Map<string, ToHitProjection>();
  const sightFor = armSight({
    combatState,
    attacker,
    targetUnitId,
    grid,
    losContext,
    optionalRules,
    targetPartialCover,
    interveningTerrainEffects,
    indirect: indirectFire?.available === true,
  });
  for (const weapon of weapons) {
    const sight = sightFor(weapon.id);
    const projection = deriveToHitProjection({
      attacker,
      targetUnitId,
      firedTargetIds,
      firingFacts,
      combatState,
      rangeBracket: weaponBracketAtDistance(weapon, distance),
      distance,
      weapons: [weapon],
      targetPartialCover: sight.targetPartialCover,
      targetAirborneTerrainFeatures,
      targetTerrainModifier,
      interveningTerrainEffects: sight.interveningTerrainEffects,
      indirectFire,
      grid,
      optionalRules,
      losContext,
      environmentalConditions,
    });
    if (projection) projections.set(weapon.id, projection);
  }

  return options.map((option) => {
    const projection = projections.get(option.weaponId);
    return projection
      ? {
          ...option,
          rangeBracket: projection.rangeBracket,
          toHitNumber: projection.toHitNumber,
          toHitModifiers: projection.toHitModifiers,
          toHitReason: projection.toHitReason,
          expectedDamage: expectedDamageForWeapon(
            option.damage,
            projection.toHitNumber,
            hasGunneryAptitude(combatState?.units[attacker.unitId]?.abilities),
          ),
        }
      : option;
  });
}
