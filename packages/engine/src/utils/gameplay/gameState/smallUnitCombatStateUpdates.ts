import type { IDamageAppliedPayload, IUnitGameState } from '@/types/gameplay';

import {
  PLATOON_LOCATION,
  trooperIndexOf,
} from '../infantry/smallUnitLocations';

/**
 * The troopers a platoon or squad has left after a recorded hit. Any other
 * unit keeps its combat state as it is.
 */
export function applySmallUnitDamageToCombatState(
  combat: IUnitGameState['combatState'],
  payload: IDamageAppliedPayload,
): IUnitGameState['combatState'] {
  const { location, armorRemaining, structureRemaining } = payload;
  if (combat?.kind === 'platoon' && location === PLATOON_LOCATION)
    return {
      kind: 'platoon',
      state: {
        ...combat.state,
        survivingTroopers: structureRemaining,
        destroyed: structureRemaining === 0,
      },
    };
  const hit = trooperIndexOf(location);
  if (combat?.kind !== 'squad' || hit === undefined) return combat;
  const troopers = combat.state.troopers.map((trooper, index) =>
    index === hit
      ? {
          ...trooper,
          armorRemaining,
          alive: structureRemaining > 0,
        }
      : trooper,
  );
  return {
    kind: 'squad',
    state: {
      ...combat.state,
      troopers,
      destroyed: troopers.every(({ alive }) => !alive),
    },
  };
}
