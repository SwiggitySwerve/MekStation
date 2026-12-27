import type { IUnitGameState } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
import { representedUnitMoveRefusal } from '@/utils/gameplay/unitImmobility';

import { automaticWigeLandingContext } from './automaticWigeLanding';
import { isStuckMovementBlocked } from './stuckState';

/**
 * Which orders keep a unit in its hex this turn. Holding and passing leave
 * the same unit behind, so one of them is enough: holding, which also settles
 * a climb or conversion begun this turn. Two cases differ: a unit that may not
 * move can only pass, and holding lands a WiGE that passing leaves in the air.
 */
export function stayOrders(
  unit: IUnitGameState,
  movementMode?: string,
): 'hold' | 'pass' | 'both' {
  if (
    isStuckMovementBlocked(unit, MovementType.Stationary) ||
    representedUnitMoveRefusal(unit) !== null
  )
    return 'pass';
  return automaticWigeLandingContext(
    unit,
    MovementType.Stationary,
    [unit.position],
    unit.position,
    { movementMode },
  )
    ? 'both'
    : 'hold';
}
