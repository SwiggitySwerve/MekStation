import { GamePhase, type IGameSession } from '@/types/gameplay';

import { declaredAttacksForTurn } from './attackLegality';
import { tracksHeat } from './damage/plasmaCannon';
import {
  declaredMovementHeatForUnit,
  movementHeatWaits,
  standUpTryHeat,
} from './movement/declaredHeat';

/**
 * Heat the unit has made this turn that its own heat does not hold yet: its
 * move, its tries to stand and the shots it has declared. The Heat phase adds
 * them (MegaMek 48fcb2f64 HeatResolver.java:88-107). An older battle has the
 * move in the unit's heat already.
 */
export function heatToCome(
  session: Pick<IGameSession, 'events' | 'currentState'>,
  unitId: string,
): number {
  const { turn, phase, units } = session.currentState;
  const unit = units[unitId];
  if (!unit || !tracksHeat(unit) || phase === GamePhase.End) return 0;
  const turnEvents = session.events.filter((event) => event.turn === turn);
  const moved = movementHeatWaits(session.currentState)
    ? (declaredMovementHeatForUnit(turnEvents, unitId) ?? 0)
    : 0;
  return [...declaredAttacksForTurn(session, unitId)]
    .flatMap(({ weaponAttacks }) => weaponAttacks ?? [])
    .reduce(
      (sum, { heat }) => sum + heat,
      moved + standUpTryHeat(turnEvents, unit),
    );
}
