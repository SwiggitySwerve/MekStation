import type {
  IEnvironmentalConditions,
  IGameState,
  IHexGrid,
  IToHitModifier,
} from '@/types/gameplay';

import { buildEnvironmentalAttackModifiers } from '@/utils/gameplay/combatProjection.conditions';
import { directMortarModifiers } from '@/utils/gameplay/indirectFire';
import { terrainFeaturesAt } from '@/utils/gameplay/sessionTerrain';
import { unitAbilityIds } from '@/utils/gameplay/spaModifiers/canonicalize';
import {
  calculateEnhancedImagingTerrainModifier,
  type calculateToHit,
} from '@/utils/gameplay/toHit';
import { rangedTargetNumber } from '@/utils/gameplay/toHit/aggregation';
import { probeRelief } from '@/utils/gameplay/toHit/probeRelief';
import {
  applySemiGuidedTag,
  type ISemiGuidedTagToHitContext,
} from '@/utils/gameplay/toHit/semiGuidedTagModifiers';

import type { IWeapon } from '../../ai/types';
import type { validateLineOfSightForAttack } from './weaponAttackLineOfSight';

import { modifiersToPayload } from './weaponAttackHelpers';
import {
  calculateInterveningTerrainToHitModifier,
  calculateTargetTerrainToHitModifier,
} from './weaponAttackTerrainModifiers';

export function buildWeaponAttackModifierPayload(options: {
  readonly toHitCalc: ReturnType<typeof calculateToHit>;
  readonly indirectFirePenalty: number;
  readonly iNarcHomingModifier: IToHitModifier | null;
  readonly narcPodModifier?: IToHitModifier | null;
  readonly iNarcHaywireModifier: IToHitModifier | null;
  readonly grid: IHexGrid | undefined;
  readonly lineOfSight: ReturnType<typeof validateLineOfSightForAttack>;
  readonly targetPosition: IGameState['units'][string]['position'];
  readonly environmentalConditions: IEnvironmentalConditions | undefined;
  readonly weapon: IWeapon;
  readonly attacker: IGameState['units'][string];
  readonly target: IGameState['units'][string];
  readonly semiGuidedTagContext?: ISemiGuidedTagToHitContext;
  /** The battle the shot is fired in; without one no probe relief applies. */
  readonly currentState?: IGameState;
  /** The spotter of an indirect shot; null for a beacon. */
  readonly lineFrom?: string | null;
  readonly manifestsByUnit?: Parameters<
    typeof probeRelief
  >[0]['manifestsByUnit'];
}): {
  readonly toHitNumber: number;
  readonly modifiers: ReturnType<typeof modifiersToPayload>;
} {
  const {
    attacker,
    currentState,
    environmentalConditions,
    grid,
    iNarcHaywireModifier,
    iNarcHomingModifier,
    indirectFirePenalty,
    lineFrom,
    lineOfSight,
    manifestsByUnit,
    narcPodModifier,
    semiGuidedTagContext,
    target,
    targetPosition,
    toHitCalc,
    weapon,
  } = options;
  const baseModifiers = modifiersToPayload(toHitCalc.modifiers);
  const declaredModifiers =
    indirectFirePenalty > 0
      ? [
          ...baseModifiers,
          {
            name: 'Indirect fire',
            value: indirectFirePenalty,
            source: 'other' as const,
          },
        ]
      : baseModifiers;
  const guidanceAdjustedModifiers = [
    ...declaredModifiers,
    ...(iNarcHomingModifier ? [iNarcHomingModifier] : []),
    ...(narcPodModifier ? [narcPodModifier] : []),
    ...directMortarModifiers(
      weapon,
      semiGuidedTagContext?.isIndirectFire === true,
    ),
  ];
  const iNarcAdjustedModifiers =
    iNarcHaywireModifier !== null
      ? [...guidanceAdjustedModifiers, iNarcHaywireModifier]
      : guidanceAdjustedModifiers;
  const interveningTerrainModifier = calculateInterveningTerrainToHitModifier(
    grid,
    lineOfSight.losResult,
  );
  const targetTerrainModifier = calculateTargetTerrainToHitModifier(
    grid,
    targetPosition,
    target,
  );
  const imagingModifier = calculateEnhancedImagingTerrainModifier({
    abilities: unitAbilityIds(attacker),
    neuralInterfaceActive: attacker.neuralInterfaceActive,
    targetTerrain: terrainFeaturesAt(grid, targetPosition),
    target,
    interveningEffects: lineOfSight.losResult?.hasLOS
      ? lineOfSight.losResult.interveningTerrainEffects
      : [],
  });
  const relief =
    currentState &&
    probeRelief({
      state: currentState,
      attackerId: attacker.id,
      targetId: target.id,
      interveningEffects: lineOfSight.losResult?.hasLOS
        ? lineOfSight.losResult.interveningTerrainEffects
        : [],
      targetTerrain: terrainFeaturesAt(grid, targetPosition),
      lineFrom,
      manifestsByUnit,
    });
  const finalDeclaredModifiers = [
    ...iNarcAdjustedModifiers,
    ...(targetTerrainModifier ? [targetTerrainModifier] : []),
    ...(interveningTerrainModifier ? [interveningTerrainModifier] : []),
    ...(imagingModifier ? modifiersToPayload([imagingModifier]) : []),
    ...(relief ? modifiersToPayload(relief) : []),
  ];
  const environmentalModifiers = buildEnvironmentalAttackModifiers({
    environmentalConditions,
    weapon,
    attackerUnit: attacker,
    targetUnit: target,
  });
  const modifiers = applySemiGuidedTag<IToHitModifier>(semiGuidedTagContext, [
    ...finalDeclaredModifiers,
    ...modifiersToPayload(environmentalModifiers),
  ]);
  return { toHitNumber: rangedTargetNumber(modifiers), modifiers };
}
