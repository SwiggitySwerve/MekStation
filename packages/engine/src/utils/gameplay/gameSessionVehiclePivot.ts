import {
  GamePhase,
  GameStatus,
  type Facing,
  type IGameSession,
} from '@/types/gameplay';

import { primaryTargetThisTurn } from './attackTargets';
import { createFacingChangedEvent } from './gameEvents';
import {
  getActivePhaseUnitId,
  isActivationComplete,
} from './gameSessionActivation';
import { appendEvent } from './gameSessionEvents';
import { isFacing } from './hexMath';
import { getUnitOperability } from './unitOperability';
import { hasAvailableTurret, isPrimaryTurretLocked } from './vehicleFiringArc';

/**
 * Record a primary turret pivot before firing. Only the secondary facing
 * changes. The current turn's log owns the pivot, even after turning back.
 * @spec openspec/specs/firing-arc-calculation/spec.md
 */
export function pivotVehicleTurret(
  session: IGameSession,
  unitId: string,
  secondaryFacing: Facing,
): IGameSession {
  const { phase, status, turn, units } = session.currentState;
  const unit = units[unitId];
  if (
    phase !== GamePhase.WeaponAttack ||
    status !== GameStatus.Active ||
    !isFacing(secondaryFacing) ||
    unit?.combatState?.kind !== 'vehicle' ||
    !hasAvailableTurret(unit) ||
    isPrimaryTurretLocked(unit.combatState.state) ||
    !getUnitOperability(unit).canAct ||
    isActivationComplete(unit) ||
    getActivePhaseUnitId(session) !== unitId ||
    (unit.secondaryFacing ?? unit.facing) === secondaryFacing ||
    primaryTargetThisTurn(session, unitId) !== undefined
  )
    return session;
  return appendEvent(
    session,
    createFacingChangedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId,
      payload: { secondaryFacing },
    }),
  );
}
