import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import { applyDestroyedLocationPhysicalEquipmentState } from '@/utils/gameplay/physicalAttacks/equipmentLifecycle';

import { applyCriticalHitToUnit } from './damageResolution';

/**
 * The unit with the locations it had lost and the critical hits it had taken
 * before this battle. Each hit folds the way it did when it landed, so a
 * damaged engine, gyro or weapon starts the battle as it ended the last one.
 */
export function applyCarriedDamage(
  unit: IUnitGameState,
  condition: IGameUnit['campaignCondition'],
): IUnitGameState {
  const lost = condition?.destroyedLocations ?? [];
  const hits = condition?.criticalHits ?? [];
  if (!lost.length && !hits.length) return unit;
  const vehicle = unit.combatState?.kind === 'vehicle' && unit.combatState;
  const without = applyDestroyedLocationPhysicalEquipmentState(
    {
      ...unit,
      destroyedLocations: [...lost],
      ...(vehicle && {
        combatState: {
          kind: 'vehicle' as const,
          state: {
            ...vehicle.state,
            destroyedLocations:
              lost as (typeof vehicle.state)['destroyedLocations'],
          },
        },
      }),
    },
    lost,
  );
  return hits.reduce(
    (state, hit) => applyCriticalHitToUnit(state, { ...hit, unitId: unit.id }),
    without,
  );
}
