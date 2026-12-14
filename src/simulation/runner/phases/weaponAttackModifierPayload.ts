import {
  type IEnvironmentalConditions,
  IGameState,
  IHexGrid,
  IToHitModifier,
} from '@/types/gameplay';
import { buildEnvironmentalAttackModifiers } from '@/utils/gameplay/combatProjection.conditions';
import { calculateToHit } from '@/utils/gameplay/toHit';
import { rangedTargetNumber } from '@/utils/gameplay/toHit/aggregation';

import type { IWeapon } from '../../ai/types';

import { modifiersToPayload } from './weaponAttackHelpers';
import { validateLineOfSightForAttack } from './weaponAttackLineOfSight';
import {
  calculateInterveningTerrainToHitModifier,
  calculateTargetTerrainToHitModifier,
} from './weaponAttackTerrainModifiers';

export function buildWeaponAttackModifierPayload(options: {
  readonly toHitCalc: ReturnType<typeof calculateToHit>;
  readonly indirectFirePenalty: number;
  readonly modeToHitModifier: IToHitModifier | null;
  readonly iNarcHomingModifier: IToHitModifier | null;
  readonly iNarcHaywireModifier: IToHitModifier | null;
  readonly grid: IHexGrid | undefined;
  readonly lineOfSight: ReturnType<typeof validateLineOfSightForAttack>;
  readonly targetPosition: IGameState['units'][string]['position'];
  readonly environmentalConditions: IEnvironmentalConditions | undefined;
  readonly weapon: IWeapon;
  readonly attacker: IGameState['units'][string];
  readonly target: IGameState['units'][string];
}): {
  readonly toHitNumber: number;
  readonly modifiers: ReturnType<typeof modifiersToPayload>;
} {
  const {
    attacker,
    environmentalConditions,
    grid,
    iNarcHaywireModifier,
    iNarcHomingModifier,
    indirectFirePenalty,
    lineOfSight,
    modeToHitModifier,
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
  const modeAdjustedModifiers =
    modeToHitModifier !== null
      ? [...declaredModifiers, modeToHitModifier]
      : declaredModifiers;
  const guidanceAdjustedModifiers =
    iNarcHomingModifier !== null
      ? [...modeAdjustedModifiers, iNarcHomingModifier]
      : modeAdjustedModifiers;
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
  const finalDeclaredModifiers = [
    ...iNarcAdjustedModifiers,
    ...(targetTerrainModifier ? [targetTerrainModifier] : []),
    ...(interveningTerrainModifier ? [interveningTerrainModifier] : []),
  ];
  const environmentalModifiers = buildEnvironmentalAttackModifiers({
    environmentalConditions,
    weapon,
    attackerUnit: attacker,
    targetUnit: target,
  });
  const modifiers = [
    ...finalDeclaredModifiers,
    ...modifiersToPayload(environmentalModifiers),
  ];
  return { toHitNumber: rangedTargetNumber(modifiers), modifiers };
}
