import {
  GamePhase,
  GameStatus,
  type Facing,
  type IFacingChangedPayload,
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
import {
  turretFacingOf,
  turretMayTurn,
  type VehicleTurret,
} from './vehicleTurretLifecycle';

/** The recorded facts of one turret turn. */
export function turretTurnPayload(
  turret: VehicleTurret,
  facing: Facing,
): Omit<IFacingChangedPayload, 'unitId'> {
  return turret === 'front'
    ? { frontTurretFacing: facing }
    : { secondaryFacing: facing };
}

/**
 * Turn a turret to any of the six facings before firing. The hull does not
 * move. The current turn's log owns a main turret's pivot. Only a battle that
 * takes its turns one by one waits for the unit's own.
 */
export function pivotVehicleTurret(
  session: IGameSession,
  unitId: string,
  facing: Facing,
  turret: VehicleTurret = 'main',
): IGameSession {
  const { phase, sequencedTurns, status, turn, units } = session.currentState;
  const unit = units[unitId];
  if (
    phase !== GamePhase.WeaponAttack ||
    status !== GameStatus.Active ||
    !isFacing(facing) ||
    !unit ||
    !turretMayTurn(unit, turret, session.events, turn) ||
    turretFacingOf(unit, turret) === facing ||
    isActivationComplete(unit) ||
    (sequencedTurns && getActivePhaseUnitId(session) !== unitId) ||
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
      payload: turretTurnPayload(turret, facing),
    }),
  );
}
