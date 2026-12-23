import type {
  ICombatWeaponRangeOption,
  IGameState,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';
import type { ILOSInterveningTerrainEffect } from '@/utils/gameplay/lineOfSight';

import { weaponBracketAtDistance } from './combatProjection.targeting';
import { deriveToHitProjection } from './combatProjection.toHit';
import { hasGunneryAptitude } from './naturalAptitude';
import { getTwoD6HitProbability } from './toHit/forecast';

type ToHitProjectionInput = Parameters<typeof deriveToHitProjection>[0];
type ToHitProjection = NonNullable<ReturnType<typeof deriveToHitProjection>>;

function expectedDamageForWeapon(
  damage: number,
  toHitNumber: number,
  aptitude: boolean,
): number {
  const expectedDamage =
    damage * (getTwoD6HitProbability(toHitNumber, aptitude) / 100);
  return Math.round(expectedDamage * 100) / 100;
}

export function withPerWeaponToHitProjections({
  enabled,
  options,
  primaryTargetId,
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
  readonly primaryTargetId?: string;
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
  for (const weapon of weapons) {
    const projection = deriveToHitProjection({
      attacker,
      targetUnitId,
      primaryTargetId,
      firingFacts,
      combatState,
      rangeBracket: weaponBracketAtDistance(weapon, distance),
      distance,
      weapons: [weapon],
      targetPartialCover,
      targetAirborneTerrainFeatures,
      targetTerrainModifier,
      interveningTerrainEffects,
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
