import type {
  IEnvironmentalConditions,
  IGameState,
  IToHitModifierDetail,
  IWeaponStatus,
} from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';
import type { ILOSInterveningTerrainEffect } from '@/utils/gameplay/lineOfSight';

import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import { flightAttackModifier } from './aerospace/flightAttack';
import { buildEnvironmentalAttackModifiers } from './combatProjection.conditions';
import { isTagDesignatorWeapon } from './designatorMarkers';
import {
  ghostTargetEffect,
  ghostTargetModifiers,
} from './electronicWarfare/ghostTargets';
import { loadedSemiGuided } from './indirectFireSemiGuided';
import { unitAbilityIds } from './spaModifiers/canonicalize';
import {
  calculateEnhancedImagingTerrainModifier,
  calculateInterveningTerrainModifier,
} from './toHit/environmentModifiers';
import { probeRelief } from './toHit/probeRelief';

/** What the ground, the weather and electronics add to a previewed shot. */
export function buildAttackContextModifiers({
  state,
  attackerUnit,
  targetUnit,
  targetTerrainModifier,
  targetTerrainFeatures = [],
  interveningTerrainEffects,
  environmentalConditions,
  lineFrom,
  weapon,
}: {
  readonly state: IGameState;
  readonly attackerUnit: IGameState['units'][string];
  readonly targetUnit: IGameState['units'][string];
  readonly targetTerrainModifier?: IToHitModifierDetail | null;
  readonly targetTerrainFeatures?: readonly ITerrainFeature[];
  readonly interveningTerrainEffects: readonly ILOSInterveningTerrainEffect[];
  readonly environmentalConditions?: IEnvironmentalConditions;
  /** The spotter of an indirect shot; null for a beacon. */
  readonly lineFrom?: string | null;
  readonly weapon?: Pick<IWeaponStatus, 'id' | 'name'>;
}): readonly IToHitModifierDetail[] {
  return [
    calculateInterveningTerrainModifier(interveningTerrainEffects),
    targetTerrainModifier,
    calculateEnhancedImagingTerrainModifier({
      abilities: unitAbilityIds(attackerUnit),
      neuralInterfaceActive: attackerUnit.neuralInterfaceActive,
      targetTerrain: targetTerrainFeatures,
      target: targetUnit,
      interveningEffects: interveningTerrainEffects,
    }),
    ...probeRelief({
      state,
      attackerId: attackerUnit.id,
      targetId: targetUnit.id,
      interveningEffects: interveningTerrainEffects,
      targetTerrain: targetTerrainFeatures,
      lineFrom,
    }),
    ...ghostTargetModifiers(
      ghostTargetEffect(state, attackerUnit, targetUnit),
      {
        isTag: weapon !== undefined && isTagDesignatorWeapon(weapon),
        followsTag:
          targetUnit.tagDesignated === true &&
          weapon !== undefined &&
          loadedSemiGuided(usableAmmo(attackerUnit), weapon),
      },
    ),
    flightAttackModifier(attackerUnit, targetUnit, weapon?.name),
    ...buildEnvironmentalAttackModifiers({
      environmentalConditions,
      weapon,
      attackerUnit,
      targetUnit,
    }),
  ].filter(
    (modifier): modifier is IToHitModifierDetail =>
      modifier !== null && modifier !== undefined,
  );
}
